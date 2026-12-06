import type { TypeNode } from '../parser/ast.ts';
import {
  findFirstFailedAliasRef,
  findRecursiveAliases,
} from '../parser/aliasGraph.ts';
import {
  formatGenericAliasParams,
  type GenericAliasParam,
} from '../parser/genericAliasParams.ts';
import type {
  ParsedCheckerEntry,
  ParsedCheckerEntryOk,
} from '../parser/parseInput.ts';
import { Builder } from './builder/index.ts';
import type { GenericAliasDef } from './builder/genericAlias.ts';
import { createFunctionNameRegistry } from './builder/registry/index.ts';
import { GenerationError } from './errors.ts';
import type { GenerateCheckerOptions } from './options.ts';
import { unsealArrayShapesInType } from './unsealArrayShapes.ts';
import { unsafeStringArrayKeysInType } from './unsafeStringArrayKeys.ts';

export type BuildOptions = GenerateCheckerOptions & {
  readonly parameter?: string;
  readonly reservedNames?: readonly string[];
  /** Source text per root type (for error reporting). */
  readonly segmentSources?: readonly string[];
};

/** Per-entry compilation failure recorded during parse or IR build. */
export type EntryFailure = {
  readonly index: number;
  readonly aliasName: string | null;
  readonly typeString: string;
  readonly stage: 'parse' | 'build';
  readonly error: Error;
};

/**
 * Entry after option rewrites: input type drives assert docs; effective AST
 * drives IR / PHP generation (e.g. unsealed shapes).
 */
export type PreparedCheckerEntry = {
  readonly index: number;
  readonly functionName: string;
  readonly aliasName: string | null;
  readonly typeParams?: readonly GenericAliasParam[];
  readonly typeString: string;
  /** Text for `@phpstan-assert-if-true` (from the input type). */
  readonly docType: string;
  /** AST used for codegen (may differ from the parsed input). */
  readonly effectiveAst: TypeNode;
};

/** Partition parsed entries into valid entries and parse-stage failures. */
export function partitionParsedEntries(
  entries: readonly ParsedCheckerEntry[],
): {
  readonly okEntries: {
    readonly index: number;
    readonly entry: ParsedCheckerEntryOk;
  }[];
  readonly failuresByIndex: Map<number, EntryFailure>;
} {
  const failuresByIndex = new Map<number, EntryFailure>();
  const okEntries: {
    readonly index: number;
    readonly entry: ParsedCheckerEntryOk;
  }[] = [];

  for (const [index, entry] of entries.entries()) {
    if (entry.ok) {
      okEntries.push({ index, entry });
    } else {
      failuresByIndex.set(index, {
        index,
        aliasName: entry.aliasName,
        typeString: entry.typeString,
        stage: 'parse',
        error: entry.error,
      });
    }
  }
  return { okEntries, failuresByIndex };
}

/**
 * Keep assert docs from the input type; rewrite only the effective AST used
 * for IR / PHP generation.
 */
export function prepareEntriesForBuild(
  entries: readonly {
    readonly index: number;
    readonly entry: ParsedCheckerEntryOk;
  }[],
  options?: BuildOptions,
): readonly PreparedCheckerEntry[] {
  return entries.map(({ index, entry }) => ({
    index,
    functionName: entry.functionName,
    aliasName: entry.aliasName,
    ...(entry.typeParams === undefined ? {} : { typeParams: entry.typeParams }),
    typeString: entry.typeString,
    docType: entry.docType,
    effectiveAst: effectiveAstForOptions(entry.ast, options),
  }));
}

/** Apply generate-option AST rewrites (input type for asserts is unchanged). */
export function effectiveAstForOptions(
  ast: TypeNode,
  options?: BuildOptions,
): TypeNode {
  let result = ast;
  if (options?.unsafeStringArrayKeys === true) {
    result = unsafeStringArrayKeysInType(result);
  }
  if (options?.sealArrayShapes !== true) {
    result = unsealArrayShapesInType(result);
  }
  return result;
}

function registerAliasCheckers(
  entries: readonly PreparedCheckerEntry[],
  registry: ReturnType<typeof createFunctionNameRegistry>,
): {
  readonly aliasCheckerByName: Map<string, string>;
  readonly genericAliasesByName: Map<string, GenericAliasDef>;
  readonly recursiveAliasNames: ReadonlySet<string>;
} {
  const aliasCheckerByName = new Map<string, string>();
  const genericAliasesByName = new Map<string, GenericAliasDef>();
  const aliasGraphDefs: { readonly name: string; readonly ast: TypeNode }[] = [];

  for (const entry of entries) {
    if (entry.aliasName !== null) {
      aliasGraphDefs.push({ name: entry.aliasName, ast: entry.effectiveAst });
      if (entry.typeParams !== undefined && entry.typeParams.length > 0) {
        genericAliasesByName.set(entry.aliasName, {
          name: entry.aliasName,
          params: entry.typeParams,
          ast: entry.effectiveAst,
        });
        continue;
      }
      aliasCheckerByName.set(entry.aliasName, entry.functionName);
    }
    registry.set(entry.effectiveAst, entry.functionName);
  }
  return {
    aliasCheckerByName,
    genericAliasesByName,
    recursiveAliasNames: findRecursiveAliases(aliasGraphDefs),
  };
}

/** Build each prepared entry, collecting per-entry `GenerationError`s without aborting siblings. */
export function tryBuildPreparedEntries(
  entries: readonly PreparedCheckerEntry[],
  options?: BuildOptions,
  allPreparedForContext: readonly PreparedCheckerEntry[] = entries,
): {
  readonly builder: Builder;
  readonly docStringsByName: Record<string, string>;
  readonly failedIndices: readonly number[];
  readonly failures: readonly EntryFailure[];
  readonly genericOnlyIndices: ReadonlySet<number>;
} {
  const registry = createFunctionNameRegistry({
    reservedNames: options?.reservedNames ?? [],
  });
  const ctx = registerAliasCheckers(allPreparedForContext, registry);
  const builder = new Builder(registry, ctx);
  const docStringsByName: Record<string, string> = {};
  const failedIndices: number[] = [];
  const failures: EntryFailure[] = [];
  const genericOnlyIndices = new Set<number>();

  for (const entry of entries) {
    if (entry.typeParams !== undefined && entry.typeParams.length > 0) {
      failedIndices.push(entry.index);
      genericOnlyIndices.add(entry.index);
      failures.push(genericAliasFailure(entry, options));
      continue;
    }
    try {
      builder.addEntry(entry.functionName, entry.effectiveAst);
      docStringsByName[entry.functionName] = entry.docType;
    } catch (err) {
      failedIndices.push(entry.index);
      failures.push(buildEntryFailure(entry, err, options));
    }
  }
  return { builder, docStringsByName, failedIndices, failures, genericOnlyIndices };
}

function buildEntryFailure(
  entry: PreparedCheckerEntry,
  err: unknown,
  options?: BuildOptions,
): EntryFailure {
  return {
    index: entry.index,
    aliasName: entry.aliasName,
    typeString: entry.typeString,
    stage: 'build',
    error: wrapBuildEntryError(err, entry.index, entry, options),
  };
}

function genericAliasFailure(
  entry: PreparedCheckerEntry,
  options?: BuildOptions,
): EntryFailure {
  const label = `${entry.aliasName ?? 'type'}${formatGenericAliasParams(entry.typeParams ?? [])}`;
  return {
    index: entry.index,
    aliasName: entry.aliasName,
    typeString: entry.typeString,
    stage: 'build',
    error: new GenerationError(
      `Cannot generate a runtime check for generic @phpstan-type alias "${label}": instantiate it with concrete type arguments`,
      label,
      {
        expressionIndex: entry.index,
        segmentSource: options?.segmentSources?.[entry.index] ?? entry.typeString,
      },
    ),
  };
}

/** Mark any surviving entry that transitively references a build-failed alias as failed. */
export function propagateBuildFailures(
  entries: readonly PreparedCheckerEntry[],
  failedIndices: Set<number>,
  failedAliases: Set<string>,
  failuresByIndex: Map<number, EntryFailure>,
  options?: BuildOptions,
): void {
  if (failedAliases.size === 0) {
    return;
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const entry of entries) {
      if (failedIndices.has(entry.index)) {
        continue;
      }
      const failedDep = findFirstFailedAliasRef(entry.effectiveAst, failedAliases);
      if (failedDep === null) {
        continue;
      }
      failedIndices.add(entry.index);
      if (entry.aliasName !== null) {
        failedAliases.add(entry.aliasName);
      }
      failuresByIndex.set(entry.index, {
        index: entry.index,
        aliasName: entry.aliasName,
        typeString: entry.typeString,
        stage: 'build',
        error: new GenerationError(
          `Cannot generate a runtime check: depends on failed @phpstan-type alias "${failedDep}"`,
          failedDep,
          {
            expressionIndex: entry.index,
            segmentSource:
              options?.segmentSources?.[entry.index] ?? entry.typeString,
          },
        ),
      });
      changed = true;
    }
  }
}

function wrapBuildEntryError(
  err: unknown,
  index: number,
  entry: PreparedCheckerEntry,
  options?: BuildOptions,
): GenerationError {
  const message = err instanceof Error ? err.message : String(err);
  const typeDescription =
    err instanceof GenerationError ? err.typeDescription : undefined;
  const cause = err instanceof Error ? err : undefined;
  return new GenerationError(
    message,
    typeDescription,
    {
      expressionIndex: index,
      segmentSource:
        options?.segmentSources?.[index] ??
        entry.typeString ??
        (err instanceof GenerationError ? err.segmentSource : undefined),
    },
    cause,
  );
}
