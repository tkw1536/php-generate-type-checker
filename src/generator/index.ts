import type { EmitAliasesMode, GenerateCheckerOptions } from './options.ts';
import { runGeneratePipeline } from './runPipeline.ts';

export type GenerateCheckerOptionsWithAliases = GenerateCheckerOptions & {
  readonly emitPhpstanTypeAliases?: EmitAliasesMode | boolean;
  /** Inline alias cross-references instead of calling entry checkers. Default: false. */
  readonly resolveAliases?: boolean;
};

/**
 * PHP-only convenience for goldens and callers that do not need Trace.
 * Live UI/CLI use {@link runGeneratePipeline} so steps are retained.
 */
export function generateChecker(
  typeString: string,
  options?: GenerateCheckerOptionsWithAliases,
): string {
  const result = runGeneratePipeline(typeString, options);
  if (result.php === '' && result.failures.length > 0) {
    throw result.failures[0].error;
  }
  return result.php;
}
