/** @vitest-environment happy-dom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bootApp,
  flushDebounce,
  phpCodeText,
  setInputValue,
} from '../test-utils/appTestHarness.ts';

async function showsErrorDisplayWhenTypeCannotBeParsed(): Promise<void> {
  await bootApp({ fakeTimers: true });

  setInputValue('array<string,');
  flushDebounce();

  const errorsTab = document.querySelector<HTMLButtonElement>(
    '#output-tab-errors',
  )!;
  expect(errorsTab.getAttribute('aria-selected')).toBe('true');

  const errorsBody = document.querySelector('#errors-output-body')!;
  expect(errorsBody.classList.contains('panel-body--error')).toBe(true);
  expect(errorsBody.querySelector('.error-display')).toBeTruthy();
  expect(errorsBody.textContent).toMatch(/Parse error/u);
  expect(errorsBody.textContent).not.toMatch(/Parse failed/u);

  const statusBtn = document.querySelector<HTMLButtonElement>(
    '#output-error-status',
  )!;
  expect(statusBtn.hidden).toBe(false);
  expect(statusBtn.textContent).toContain('1 error');

  const phpBody = document.querySelector('#php-output-body')!;
  expect(phpBody.classList.contains('panel-body--error')).toBe(false);
  expect(phpBody.textContent).toMatch(/No PHP generated/u);
}

async function showsNoTypesFoundWhenInputIsEmpty(): Promise<void> {
  await bootApp({ fakeTimers: true });

  setInputValue('');
  flushDebounce();

  const errorsBody = document.querySelector('#errors-output-body')!;
  expect(errorsBody.classList.contains('panel-body--error')).toBe(true);
  expect(errorsBody.querySelector('.error-display')).toBeTruthy();
  expect(errorsBody.textContent).toMatch(/No type definitions found/u);
  expect(errorsBody.textContent).toMatch(/Invalid input/u);

  const typeBody = document.querySelector('#type-output-body')!;
  expect(typeBody.classList.contains('panel-body--error')).toBe(false);
  expect(typeBody.textContent).toMatch(/No parsed types/u);
}

async function showsDuplicateAliasErrorOnErrorsPanel(): Promise<void> {
  await bootApp({ fakeTimers: true });

  const input = `/**
 * @phpstan-type UserAccount int
 * @phpstan-type UserAccount string
 */`;
  setInputValue(input);
  flushDebounce();

  const errorsBody = document.querySelector('#errors-output-body')!;
  expect(errorsBody.classList.contains('panel-body--error')).toBe(true);
  expect(errorsBody.textContent).toMatch(
    /Duplicate @phpstan-type alias "UserAccount"/u,
  );
  expect(errorsBody.textContent).toMatch(/Invalid input/u);
  // Caret should sit under the duplicate alias name.
  const nameIndex = input.lastIndexOf('UserAccount');
  const lineStart = input.lastIndexOf('\n', nameIndex) + 1;
  const col = nameIndex - lineStart;
  expect(errorsBody.innerHTML).toContain(
    `<pre class="error-caret">${' '.repeat(col)}^</pre>`,
  );
}

async function keepsValidPhpAndShowsErrorStatusOnPartialFailure(): Promise<void> {
  await bootApp({ fakeTimers: true });

  const input = `/**
 * @phpstan-type Good int
 * @phpstan-type Bad callable(int): void
 */`;
  setInputValue(input);
  flushDebounce();

  const phpTab = document.querySelector<HTMLButtonElement>('#output-tab-php')!;
  expect(phpTab.getAttribute('aria-selected')).toBe('true');
  expect(phpCodeText()).toContain('function isGood(mixed $value): bool');
  expect(phpCodeText()).not.toContain('isBad');

  const statusBtn = document.querySelector<HTMLButtonElement>(
    '#output-error-status',
  )!;
  expect(statusBtn.hidden).toBe(false);
  expect(statusBtn.textContent).toContain('1 error');

  statusBtn.click();
  const errorsTab = document.querySelector<HTMLButtonElement>(
    '#output-tab-errors',
  )!;
  expect(errorsTab.getAttribute('aria-selected')).toBe('true');
  expect(document.querySelector('#errors-output-body')?.textContent).toContain(
    'callable',
  );
}

async function revealsDocblockOptionsAndCanEmitAliases(): Promise<void> {
  await bootApp({ fakeTimers: true });

  const docblockOptions = document.querySelectorAll<HTMLElement>(
    '.generate-docblock-option',
  );
  // Default input is a @phpstan-type docblock, so alias options start visible.
  flushDebounce();
  expect([...docblockOptions].every((el) => el.hidden === false)).toBe(true);

  setInputValue('array<string>');
  flushDebounce();
  expect([...docblockOptions].every((el) => el.hidden === true)).toBe(true);

  const docblock = `/**
 * @phpstan-type UserId int
 */`;
  setInputValue(docblock);
  flushDebounce();

  expect([...docblockOptions].every((el) => el.hidden === false)).toBe(true);

  const emitAliases = document.querySelector<HTMLSelectElement>(
    '#generate-emit-aliases',
  )!;
  emitAliases.value = 'top';
  emitAliases.dispatchEvent(new Event('change', { bubbles: true }));

  expect(phpCodeText()).toContain('@phpstan-type');
  expect(phpCodeText()).toContain('UserId');

  emitAliases.value = 'local';
  emitAliases.dispatchEvent(new Event('change', { bubbles: true }));
  expect(phpCodeText()).toContain(' * @phpstan-type UserId int\n * @phpstan-assert-if-true UserId $value');
}

describe('app UI generate', () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
    window.location.hash = '';
  });

  it(
    'shows an error display when the type cannot be parsed',
    showsErrorDisplayWhenTypeCannotBeParsed,
  );

  it(
    'shows no types found when the input is empty',
    showsNoTypesFoundWhenInputIsEmpty,
  );

  it(
    'shows duplicate alias details on the Errors panel',
    showsDuplicateAliasErrorOnErrorsPanel,
  );

  it(
    'keeps valid PHP and shows toolbar error status on partial failure',
    keepsValidPhpAndShowsErrorStatusOnPartialFailure,
  );

  it(
    'reveals docblock options and can emit @phpstan-type aliases',
    revealsDocblockOptionsAndCanEmitAliases,
  );
});
