import {
  DEFAULT_EMIT_ALIASES_MODE,
  type CheckerOutputMode,
  type EmitAliasesMode,
} from '../generator/options.ts';
import {
  replaceLocationFragment,
  type AppFragmentState,
} from './fragmentState.ts';

export function getGenerateOutputMode(): CheckerOutputMode {
  const el = document.querySelector<HTMLSelectElement>('#generate-output-mode');
  const v = el?.value;
  if (
    v === 'function' ||
    v === 'public_static' ||
    v === 'protected_static' ||
    v === 'private_static'
  ) {
    return v;
  }
  return 'function';
}

export function getTypeInput(): string {
  const input = document.querySelector<HTMLTextAreaElement>('#type-input')!;
  return input.value;
}

export function getOptimize(): boolean {
  const el = document.querySelector<HTMLInputElement>(
    '#generate-prioritize-readability',
  );
  return el?.checked === true;
}

export function getVerbosePhpdoc(): boolean {
  const el = document.querySelector<HTMLInputElement>('#generate-verbose-phpdoc');
  return el?.checked === true;
}

export function getPhpHeader(): boolean {
  const el = document.querySelector<HTMLInputElement>('#generate-php-header');
  return el?.checked === true;
}

export function getEmitPhpstanTypeAliases(): EmitAliasesMode {
  const el = document.querySelector<HTMLSelectElement>('#generate-emit-aliases');
  const v = el?.value;
  if (v === 'none' || v === 'local' || v === 'top') {
    return v;
  }
  return DEFAULT_EMIT_ALIASES_MODE;
}

export function getResolveAliases(): boolean {
  const el = document.querySelector<HTMLInputElement>(
    '#generate-resolve-aliases',
  );
  return el?.checked === true;
}

export function getSealArrayShapes(): boolean {
  const el = document.querySelector<HTMLInputElement>(
    '#generate-seal-array-shapes',
  );
  return el?.checked === true;
}

export function getUnsafeStringArrayKeys(): boolean {
  const el = document.querySelector<HTMLInputElement>(
    '#generate-unsafe-string-array-keys',
  );
  return el?.checked === true;
}

export function hasUnsoundGenerateOptions(): boolean {
  return getUnsafeStringArrayKeys();
}

function getPrioritizeReadabilityOverCompactness(): boolean {
  return !getOptimize();
}

export function wouldRunOptimizer(): boolean {
  return getOptimize();
}

export function readUiFragmentState(): AppFragmentState {
  return {
    optimize: getOptimize(),
    verbosePhpdoc: getVerbosePhpdoc(),
    phpHeader: getPhpHeader(),
    unsafeStringArrayKeys: getUnsafeStringArrayKeys(),
    sealArrayShapes: getSealArrayShapes(),
    emit: getGenerateOutputMode(),
    emitAliases: getEmitPhpstanTypeAliases(),
    resolveAliases: getResolveAliases(),
    input: document.querySelector<HTMLTextAreaElement>('#type-input')!.value,
  };
}

export function applyFragmentState(
  fragment: Readonly<Partial<AppFragmentState>>,
): void {
  if (fragment.optimize !== undefined) {
    document.querySelector<HTMLInputElement>(
      '#generate-prioritize-readability',
    )!.checked = fragment.optimize;
  }
  if (fragment.verbosePhpdoc !== undefined) {
    document.querySelector<HTMLInputElement>(
      '#generate-verbose-phpdoc',
    )!.checked = fragment.verbosePhpdoc;
  }
  if (fragment.phpHeader !== undefined) {
    document.querySelector<HTMLInputElement>(
      '#generate-php-header',
    )!.checked = fragment.phpHeader;
  }
  if (fragment.unsafeStringArrayKeys !== undefined) {
    document.querySelector<HTMLInputElement>(
      '#generate-unsafe-string-array-keys',
    )!.checked = fragment.unsafeStringArrayKeys;
  }
  if (fragment.sealArrayShapes !== undefined) {
    document.querySelector<HTMLInputElement>(
      '#generate-seal-array-shapes',
    )!.checked = fragment.sealArrayShapes;
  }
  if (fragment.emit !== undefined) {
    document.querySelector<HTMLSelectElement>('#generate-output-mode')!.value =
      fragment.emit;
  }
  if (fragment.emitAliases !== undefined) {
    document.querySelector<HTMLSelectElement>('#generate-emit-aliases')!.value =
      fragment.emitAliases;
  }
  if (fragment.resolveAliases !== undefined) {
    document.querySelector<HTMLInputElement>(
      '#generate-resolve-aliases',
    )!.checked = fragment.resolveAliases;
  }
  if (fragment.input !== undefined) {
    document.querySelector<HTMLTextAreaElement>('#type-input')!.value =
      fragment.input;
  }
  syncUnsoundOptionsUi();
}

export function syncFragmentToLocation(): void {
  replaceLocationFragment(readUiFragmentState());
}

export function getGenerateOptions(): {
  readonly output: CheckerOutputMode;
  readonly prioritizeReadabilityOverCompactness: boolean;
  readonly verbosePhpdoc: boolean;
  readonly phpHeader: boolean;
  readonly unsafeStringArrayKeys: boolean;
  readonly sealArrayShapes: boolean;
} {
  return {
    output: getGenerateOutputMode(),
    prioritizeReadabilityOverCompactness:
      getPrioritizeReadabilityOverCompactness(),
    verbosePhpdoc: getVerbosePhpdoc(),
    phpHeader: getPhpHeader(),
    unsafeStringArrayKeys: getUnsafeStringArrayKeys(),
    sealArrayShapes: getSealArrayShapes(),
  };
}

/** Show alias options when the parse result includes `@phpstan-type` aliases. */
export function syncDocblockOptions(hasAliases: boolean): void {
  for (const el of document.querySelectorAll<HTMLElement>(
    '.generate-docblock-option',
  )) {
    el.hidden = !hasAliases;
  }
}

const PHP_WARNING_DEFAULT =
  'Always review generated PHP before using it in production.';
const PHP_WARNING_UNSOUND =
  'Generated code may be unsound because of selected options and can produce incorrect results at runtime. Always review it before using it in production.';

/** Sync UNSOUND badges and PHP output footer severity with unsound options. */
export function syncUnsoundOptionsUi(): void {
  const unsafeKeys = getUnsafeStringArrayKeys();
  const anyUnsound = hasUnsoundGenerateOptions();

  document
    .querySelector<HTMLElement>('#unsafe-string-array-keys-unsound-badge')
    ?.classList.toggle('option-unsound-badge--active', unsafeKeys);

  const warningText = document.querySelector<HTMLElement>(
    '#php-output-warning-text',
  );
  if (warningText !== null) {
    warningText.textContent = anyUnsound
      ? PHP_WARNING_UNSOUND
      : PHP_WARNING_DEFAULT;
  }

  const footer = document.querySelector<HTMLElement>('#output-footer');
  if (footer === null) {
    return;
  }
  const phpPaneActive =
    document.querySelector<HTMLElement>(
      '.output-footer-pane[data-output-footer="php"]',
    )?.classList.contains('active') === true;
  if (!phpPaneActive) {
    return;
  }
  footer.classList.toggle('panel-footer--warning', anyUnsound);
  footer.classList.toggle('panel-footer--caution', !anyUnsound);
}
