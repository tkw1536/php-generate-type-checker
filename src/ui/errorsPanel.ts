import { describeError } from '../describeError.ts';
import type { EntryFailure } from '../generator/pipeline.entries.ts';
import { renderErrorHtml, renderErrorsHtml } from './errorDisplay.ts';

/** Dedicated Errors tab displaying all parse, alias, and generation errors. */
export class ErrorsPanel {
  readonly tabId = 'errors' as const;
  readonly bodyEl: HTMLElement;
  rawText = '';

  constructor(bodyEl: HTMLElement) {
    this.bodyEl = bodyEl;
  }

  clear(): void {
    this.rawText = '';
    this.bodyEl.classList.remove('panel-body--error');
    this.bodyEl.innerHTML =
      '<p class="errors-empty">No errors — all types compiled successfully.</p>';
  }

  setFatalError(err: unknown, sourceText: string): void {
    const described = describeError(err);
    this.rawText = described.message;
    this.bodyEl.classList.add('panel-body--error');
    this.bodyEl.innerHTML = renderErrorHtml(described, sourceText);
  }

  setErrors(failures: readonly EntryFailure[], sourceText: string): void {
    if (failures.length === 0) {
      this.clear();
      return;
    }
    this.rawText = failures
      .map((f) => describeError(f.error).message)
      .join('\n');
    this.bodyEl.classList.add('panel-body--error');
    this.bodyEl.innerHTML = renderErrorsHtml(failures, sourceText);
  }
}
