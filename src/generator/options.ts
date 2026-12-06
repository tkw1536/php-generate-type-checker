export type CheckerOutputMode =
  | 'function'
  | 'public_static'
  | 'protected_static'
  | 'private_static';

/** Where to re-emit input `@phpstan-type` aliases in generated PHP. */
export type EmitAliasesMode = 'none' | 'local' | 'top';

export const DEFAULT_EMIT_ALIASES_MODE: EmitAliasesMode = 'local';

/** Normalize legacy boolean or 3-mode alias emission setting to {@link EmitAliasesMode}. */
export function normalizeEmitAliasesMode(
  value: EmitAliasesMode | boolean | undefined,
): EmitAliasesMode {
  if (value === true) {
    return 'top';
  }
  if (value === false || value === undefined) {
    return 'none';
  }
  return value;
}

export interface GenerateCheckerOptions {
  readonly output?: CheckerOutputMode;
  /**
   * Name of the emitted entry function or static method.
   * Defaults to `check` when not provided by the caller.
   */
  readonly mainFunctionName?: string;
  /**
   * When `true`, favor readable output: one `if` per guard, builder order (no hoisting).
   * When `false` (default), favor compact output: combined guards and hoisting for batching.
   */
  readonly prioritizeReadabilityOverCompactness?: boolean;
  /**
   * When `true`, emit a multi-line Drupal-style PHPDoc (method summary, `@param`,
   * `@return`, `@phpstan-assert-if-true`; for class output also a class summary).
   * When `false` (default), emit a one-line assert comment.
   */
  readonly verbosePhpdoc?: boolean;
  /**
   * When `true`, prepend `<?php declare(strict_types = 1);` so the output is a standalone PHP file.
   * When `false` (default), emit a snippet that can be pasted into an existing file.
   */
  readonly phpHeader?: boolean;
  /**
   * When `true`, keep array/list shapes without `...` sealed for runtime
   * codegen (reject unknown keys), matching PHPStan 2.2 bleeding-edge sealed
   * shapes. When `false` / omitted (default), those shapes are treated as
   * unsealed (extra keys allowed), matching PHPStan’s default today.
   * `@phpstan-assert-if-true` still uses the input type as written.
   */
  readonly sealArrayShapes?: boolean;
  /**
   * When `true`, rewrite `array` / `non-empty-array` keys that are exactly
   * `string` to `int|non-decimal-int-string` for runtime codegen only
   * (PHPStan `reportUnsafeArrayStringKeyCasting: detect`). Assert docs still
   * use the input type. When `false` (default), keep `string` key checks
   * (same runtime accept set as PHPStan default / `prevent` for real arrays).
   */
  readonly unsafeStringArrayKeys?: boolean;
}

export const DEFAULT_CHECKER_OUTPUT: CheckerOutputMode = 'function';
