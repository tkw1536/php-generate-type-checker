import {
  hasPhpstanTypeAliases,
  parseCheckerInput,
  type ParsedCheckerEntry,
} from '../parser/parseInput.ts';
import type { TraceStep } from './optimizer/trace/types.ts';
import {
  normalizeEmitAliasesMode,
  type EmitAliasesMode,
  type GenerateCheckerOptions,
} from './options.ts';
import { buildEntries, optimize, renderChecker } from './pipeline.ts';
import type { EntryFailure } from './pipeline.entries.ts';

/** Same option bag as `generateChecker`; local to avoid importing `index`. */
type PipelineOptions = GenerateCheckerOptions & {
  readonly emitPhpstanTypeAliases?: EmitAliasesMode | boolean;
  readonly resolveAliases?: boolean;
};

/**
 * Parse → build → optional optimize → render.
 * Same stage sequence as the UI; keeps optimizer steps for Trace and per-entry failures.
 */
export function runGeneratePipeline(
  typeString: string,
  options?: PipelineOptions,
): {
  readonly entries: readonly ParsedCheckerEntry[];
  readonly php: string;
  readonly optimizeRan: boolean;
  readonly steps: readonly TraceStep[];
  readonly failures: readonly EntryFailure[];
} {
  const entries = parseCheckerInput(typeString, {
    resolveAliases: options?.resolveAliases,
  });
  const built = buildEntries(entries, {
    ...options,
    segmentSources: entries.map((e) => e.typeString),
  });

  const hasPrograms = built.ir.entries.length > 0 || built.ir.order.length > 0;
  // Match UI Optimize: skip when favoring readability over compactness or when all entries failed.
  const skipOptimize =
    !hasPrograms || options?.prioritizeReadabilityOverCompactness === true;
  const optimized = skipOptimize ? null : optimize(built.ir);
  const ir = optimized?.ir ?? built.ir;
  const steps = optimized?.steps ?? [];

  const php = hasPrograms
    ? renderChecker(ir, {
        ...options,
        typeString: typeString.trim(),
        typesByName: built.typesByName,
        docStringsByName: built.docStringsByName,
        phpstanTypeAliases: built.phpstanTypeAliases,
        phpstanTypeAliasesByName: built.phpstanTypeAliasesByName,
        emitPhpstanTypeAliases: hasPhpstanTypeAliases(entries)
          ? normalizeEmitAliasesMode(options?.emitPhpstanTypeAliases)
          : 'none',
      })
    : '';

  return {
    entries,
    php,
    optimizeRan: optimized !== null,
    steps,
    failures: built.failures,
  };
}
