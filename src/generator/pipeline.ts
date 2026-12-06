import type { TypeNode } from '../parser/ast.ts';
import type { ParsedCheckerEntry } from '../parser/parseInput.ts';
import {
  formatPhpstanTypeAliasesBlock,
  type PhpstanTypeAlias,
} from '../parser/phpstanTypeDocblock.ts';
import { Builder } from './builder/index.ts';
import { createFunctionNameRegistry } from './builder/registry/index.ts';
import { GenerationError } from './errors.ts';
import type { CheckerIR } from './ir/types.ts';
import { optimize as optimizeIr } from './optimizer/index.ts';
import type { OptimizeResult } from './optimizer/stats/types.ts';
import {
  DEFAULT_CHECKER_OUTPUT,
  type GenerateCheckerOptions,
} from './options.ts';
import {
  effectiveAstForOptions,
  partitionParsedEntries,
  phpstanAliasesFromPrepared,
  prepareEntriesForBuild,
  propagateBuildFailures,
  tryBuildPreparedEntries,
  type BuildOptions,
  type EntryFailure,
} from './pipeline.entries.ts';
import { render } from './render/index.ts';
import { formatTypeForPhpstanDoc } from './render/phpdoc.ts';

export type BuildResult = {
  readonly ir: CheckerIR;
  /** Effective types used for codegen (per program name). */
  readonly typesByName: Readonly<Record<string, TypeNode>>;
  /** Assert doc text per entry function name (from input types). */
  readonly docStringsByName?: Readonly<Record<string, string>>;
  /** `@phpstan-type` alias definitions for optional re-emission. */
  readonly phpstanTypeAliases?: readonly PhpstanTypeAlias[];
  /** Per-entry parse or codegen failures (empty when all entries succeeded). */
  readonly failures: readonly EntryFailure[];
};

export type RenderCheckerInput = GenerateCheckerOptions & {
  readonly typeString: string;
  readonly typesByName: Readonly<Record<string, TypeNode>>;
  readonly docStringsByName?: Readonly<Record<string, string>>;
  /** When true, prepend a PHPDoc block of {@link phpstanTypeAliases} to the output. */
  readonly emitPhpstanTypeAliases?: boolean;
  readonly phpstanTypeAliases?: readonly PhpstanTypeAlias[];
};

/**
 * Build IR from {@link parseCheckerInput} results (single generate path).
 * Individual entry failures are collected in {@link BuildResult.failures} instead of aborting sibling entries.
 */
export function buildEntries(
  entries: readonly ParsedCheckerEntry[],
  options?: BuildOptions,
): BuildResult {
  if (entries.length === 0) {
    throw new GenerationError('No types to build');
  }
  const { okEntries, failuresByIndex } = partitionParsedEntries(entries);
  const prepared = prepareEntriesForBuild(okEntries, options);
  if (prepared.length === 0) {
    return emptyBuildResult(failuresByIndex);
  }

  const firstPass = tryBuildPreparedEntries(prepared, options);
  const failedIndices = new Set<number>(firstPass.failedIndices);
  const failedAliases = collectFailedAliasNames(firstPass.failures, failuresByIndex);
  propagateBuildFailures(prepared, failedIndices, failedAliases, failuresByIndex, options);

  const surviving = prepared.filter((entry) => !failedIndices.has(entry.index));
  if (surviving.length === 0) {
    return emptyBuildResult(failuresByIndex);
  }

  // Rebuild cleanly when any entry failed so no orphan helpers from failed entries remain in IR.
  const finalBuild =
    failedIndices.size === 0
      ? firstPass
      : tryBuildPreparedEntries(surviving, options);

  return {
    ir: finalBuild.builder.build(),
    typesByName: finalBuild.builder.getTypesByName(),
    docStringsByName: finalBuild.docStringsByName,
    phpstanTypeAliases: phpstanAliasesFromPrepared(surviving),
    failures: sortedFailures(failuresByIndex),
  };
}

function collectFailedAliasNames(
  failures: readonly EntryFailure[],
  failuresByIndex: Map<number, EntryFailure>,
): Set<string> {
  const names = new Set<string>();
  for (const failure of failures) {
    failuresByIndex.set(failure.index, failure);
    if (failure.aliasName !== null) {
      names.add(failure.aliasName);
    }
  }
  return names;
}

function emptyBuildResult(
  failuresByIndex: ReadonlyMap<number, EntryFailure>,
): BuildResult {
  return {
    ir: { programs: {}, order: [], entries: [] },
    typesByName: {},
    docStringsByName: {},
    phpstanTypeAliases: [],
    failures: sortedFailures(failuresByIndex),
  };
}

function sortedFailures(
  failuresByIndex: ReadonlyMap<number, EntryFailure>,
): readonly EntryFailure[] {
  return [...failuresByIndex.values()].toSorted((a, b) => a.index - b.index);
}

/** Build one combined IR for multiple root types (shared helpers; used by unit tests). */
export function buildMany(
  types: readonly TypeNode[],
  options?: BuildOptions,
): BuildResult {
  if (types.length === 0) {
    throw new GenerationError('No types to build');
  }
  const registry = createFunctionNameRegistry({
    reservedNames: options?.reservedNames ?? [],
  });
  const builder = new Builder(registry);
  const docStringsByName: Record<string, string> = {};
  for (const [i, tp] of types.entries()) {
    try {
      const effectiveAst = effectiveAstForOptions(tp, options);
      const name = builder.add(effectiveAst);
      // Assert docs always describe the input type, not option rewrites.
      docStringsByName[name] = formatTypeForPhpstanDoc(tp);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const typeDescription =
        err instanceof GenerationError ? err.typeDescription : undefined;
      const cause = err instanceof Error ? err : undefined;
      throw new GenerationError(
        message,
        typeDescription,
        {
          expressionIndex: i,
          segmentSource:
            options?.segmentSources?.[i] ??
            (err instanceof GenerationError ? err.segmentSource : undefined),
        },
        cause,
      );
    }
  }
  return {
    ir: builder.build(),
    typesByName: builder.getTypesByName(),
    docStringsByName,
    failures: [],
  };
}

export function optimize(ir: CheckerIR): OptimizeResult {
  return optimizeIr(ir);
}

export function renderChecker(
  ir: CheckerIR,
  input: RenderCheckerInput,
): string {
  if (ir.entries.length === 0 && ir.order.length === 0) {
    return '';
  }

  const docsByName: Record<string, string> = {};
  for (const [name, type] of Object.entries(input.typesByName)) {
    docsByName[name] =
      input.docStringsByName?.[name] ?? formatTypeForPhpstanDoc(type);
  }
  const firstEntry = ir.entries[0] ?? ir.order[0] ?? 'check';
  const entryDocType =
    docsByName[firstEntry] ??
    input.typeString.trim().replaceAll('*/', '* /');

  const aliasesToEmit =
    input.emitPhpstanTypeAliases === true &&
    input.phpstanTypeAliases !== undefined &&
    input.phpstanTypeAliases.length > 0
      ? input.phpstanTypeAliases
      : undefined;

  const mode = input.output ?? DEFAULT_CHECKER_OUTPUT;
  const isClassOutput = mode !== 'function';

  const php = render(ir, {
    ...input,
    entryDocType,
    docsByName,
    // Class modes own the alias block (merged with class PHPDoc when verbose).
    classPhpstanTypeAliases: isClassOutput ? aliasesToEmit : undefined,
  });

  if (!isClassOutput && aliasesToEmit !== undefined) {
    return formatPhpstanTypeAliasesBlock(aliasesToEmit) + php;
  }

  return php;
}
