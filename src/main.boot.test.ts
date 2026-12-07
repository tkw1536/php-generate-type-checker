/** @vitest-environment happy-dom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeFragmentState } from './ui/fragmentState.ts';
import { TYPE_EXAMPLES } from './ui/examples.ts';
import {
  bootApp,
  flushDebounce,
  phpCodeText,
  setInputValue,
  themeToggleLabel,
  typeInput,
} from '../test-utils/appTestHarness.ts';

function resetDom(): void {
  vi.useRealTimers();
  document.body.innerHTML = '';
  window.location.hash = '';
}

async function bootsWithDefaultTypeAndPhp(): Promise<void> {
  await bootApp();

  expect(typeInput().value).toBe(TYPE_EXAMPLES[0].type);

  const phpTab = document.querySelector('#output-tab-php')!;
  expect(phpTab.getAttribute('aria-selected')).toBe('true');
  expect(phpTab.classList.contains('active')).toBe(true);

  const phpPanel = document.querySelector<HTMLElement>('#output-panel-php')!;
  expect(phpPanel.hidden).toBe(false);
  expect(phpPanel.classList.contains('active')).toBe(true);

  expect(phpCodeText()).toContain('function');
  expect(
    document.querySelector<HTMLButtonElement>('#output-copy')!.disabled,
  ).toBe(false);
}

async function restoresControlsFromUrlFragment(): Promise<void> {
  const fragment = encodeFragmentState({
    optimize: true,
    verbosePhpdoc: true,
    phpHeader: true,
    unsafeStringArrayKeys: true,
    sealArrayShapes: true,
    emit: 'public_static',
    emitAliases: 'none',
    resolveAliases: false,
    input: 'int',
  });

  await bootApp({ hash: `#${fragment}` });

  expect(typeInput().value).toBe('int');
  expect(
    document.querySelector<HTMLInputElement>(
      '#generate-prioritize-readability',
    )!.checked,
  ).toBe(true);
  expect(
    document.querySelector<HTMLInputElement>('#generate-verbose-phpdoc')!
      .checked,
  ).toBe(true);
  expect(
    document.querySelector<HTMLInputElement>('#generate-php-header')!.checked,
  ).toBe(true);
  expect(
    document.querySelector<HTMLInputElement>(
      '#generate-unsafe-string-array-keys',
    )!.checked,
  ).toBe(true);
  expect(
    document.querySelector<HTMLInputElement>('#generate-seal-array-shapes')!
      .checked,
  ).toBe(true);
  expect(
    document.querySelector<HTMLSelectElement>('#generate-output-mode')!.value,
  ).toBe('public_static');

  const php = phpCodeText();
  expect(php.startsWith('<?php declare(strict_types = 1);\n\n')).toBe(true);
  expect(php).toContain('public static function');
  expect(php).toMatch(/function isInt\b/u);
  expect(php).toContain('Checks if the given value is an int.');
  expect(php).toContain('@return bool');
}

async function togglesThemeOnDocument(): Promise<void> {
  await bootApp();

  const toggle = document.querySelector<HTMLButtonElement>('#theme-toggle')!;
  const before = document.documentElement.dataset.theme;
  expect(['light', 'dark']).toContain(before);

  toggle.click();

  const after = document.documentElement.dataset.theme;
  expect(after).not.toBe(before);
  expect(toggle.getAttribute('aria-label')).toBe(themeToggleLabel(after));
}

async function loadsExampleIntoTextarea(): Promise<void> {
  await bootApp();

  const select = document.querySelector<HTMLSelectElement>('#type-example')!;
  const option = [...select.options].find(
    (o) => o.value === 'array<string, string>',
  );
  expect(option).toBeTruthy();

  select.value = option!.value;
  select.dispatchEvent(new Event('change', { bubbles: true }));

  expect(typeInput().value).toBe('array<string, string>');
  expect(select.value).toBe('');
  expect(phpCodeText()).toContain('function');
  expect(window.location.hash).toContain(
    encodeURIComponent('array<string, string>').replaceAll('%20', '+'),
  );
}

async function debouncesInputThenUpdatesPhpAndHash(): Promise<void> {
  await bootApp({ fakeTimers: true });

  const generating = document.querySelector<HTMLElement>(
    '#output-generating',
  )!;
  expect(generating.hidden).toBe(true);

  setInputValue('string');

  expect(generating.hidden).toBe(false);
  expect(
    document
      .querySelector('.panel-body--output')!
      .classList.contains('panel-body--pending'),
  ).toBe(true);

  flushDebounce();

  expect(generating.hidden).toBe(true);
  expect(phpCodeText()).toContain('function');
  expect(phpCodeText().toLowerCase()).toContain('string');
  expect(window.location.hash).toContain('input=string');
}

async function updatesPhpWhenOptionsChange(): Promise<void> {
  await bootApp();

  const optimize = document.querySelector<HTMLInputElement>(
    '#generate-prioritize-readability',
  )!;
  optimize.checked = false;
  optimize.dispatchEvent(new Event('change', { bubbles: true }));

  document.querySelector<HTMLButtonElement>('#output-tab-type')!.click();
  expect(
    document.querySelector<HTMLButtonElement>('#output-copy')!.hidden,
  ).toBe(true);
  expect(document.querySelector('.type-ast-group')?.textContent).toBe(
    'UserAddress',
  );

  document.querySelector<HTMLButtonElement>('#output-tab-php')!.click();
  expect(
    document.querySelector<HTMLButtonElement>('#output-copy')!.hidden,
  ).toBe(false);

  const verbose = document.querySelector<HTMLInputElement>(
    '#generate-verbose-phpdoc',
  )!;
  verbose.checked = true;
  verbose.dispatchEvent(new Event('change', { bubbles: true }));
  expect(phpCodeText()).toContain('@return bool');
  expect(phpCodeText()).toContain('TRUE if the given value is');

  const emit = document.querySelector<HTMLSelectElement>(
    '#generate-output-mode',
  )!;
  emit.value = 'public_static';
  emit.dispatchEvent(new Event('change', { bubbles: true }));
  expect(phpCodeText()).toContain('public static function');
}

async function togglesMobileOptionsDrawer(): Promise<void> {
  await bootApp();
  for (const [toggleSel, footerSel] of [
    ['#generate-options-toggle', '.panel-footer--generate'],
    ['#output-footer-toggle', '#output-footer'],
  ] as const) {
    const toggle = document.querySelector<HTMLButtonElement>(toggleSel)!;
    const footer = document.querySelector<HTMLElement>(footerSel)!;

    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(footer.classList.contains('panel-footer--expanded')).toBe(false);

    toggle.click();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(footer.classList.contains('panel-footer--expanded')).toBe(true);

    toggle.click();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(footer.classList.contains('panel-footer--expanded')).toBe(false);
  }
}

describe('app UI boot', () => {
  afterEach(resetDom);

  it(
    'boots with default type, PHP tab active, and generated PHP',
    bootsWithDefaultTypeAndPhp,
  );
  it(
    'restores controls and output from the URL fragment',
    restoresControlsFromUrlFragment,
  );
  it(
    'toggles theme on the document and updates the button label',
    togglesThemeOnDocument,
  );
  it(
    'loads an example into the textarea and regenerates immediately',
    loadsExampleIntoTextarea,
  );
  it(
    'debounces input: shows generating, then updates PHP and hash',
    debouncesInputThenUpdatesPhpAndHash,
  );
  it(
    'updates PHP when optimize, verbose PHPDoc, and emit options change',
    updatesPhpWhenOptionsChange,
  );
  it(
    'toggles the mobile options drawer expanded state',
    togglesMobileOptionsDrawer,
  );
});
