import { hasUnsoundGenerateOptions } from './generateControls.ts';
import {
  getActiveOutputTab,
  isOutputTabId,
  setActiveOutputTab,
  syncCopyButton,
  type OutputTabId,
} from './outputPanel.ts';

let autoSwitchedToErrors = false;

export function activateOutputTab(
  tabId: OutputTabId,
  options?: { readonly focus?: boolean; readonly auto?: boolean },
): void {
  if (options?.auto !== true) {
    autoSwitchedToErrors = false;
  }
  const tabButtons = document.querySelectorAll<HTMLButtonElement>(
    '.output-tab[data-output-tab]',
  );
  const tabPanels = document.querySelectorAll<HTMLElement>(
    '.output-tab-panel[data-output-panel]',
  );

  setActiveOutputTab(tabId);

  tabButtons.forEach((btn) => {
    const active = btn.dataset.outputTab === tabId;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
    btn.tabIndex = active ? 0 : -1;
    if (active && options?.focus === true) {
      btn.focus();
    }
  });

  tabPanels.forEach((panel) => {
    const active = panel.dataset.outputPanel === tabId;
    panel.classList.toggle('active', active);
    panel.hidden = !active;
    panel.tabIndex = active ? 0 : -1;
  });

  syncOutputFooter(tabId);
  syncCopyButton();
}

/** Update the toolbar error status pill and subtle dot on the Errors tab. */
export function syncOutputErrorStatus(errorCount: number): void {
  const hasError = errorCount > 0;
  const label = errorCount === 1 ? '1 error' : `${errorCount} errors`;

  const errorsTab = document.querySelector<HTMLButtonElement>(
    '#output-tab-errors',
  );
  if (errorsTab !== null) {
    errorsTab.classList.toggle('output-tab--has-error', hasError);
    if (hasError) {
      errorsTab.dataset.errorCount = String(errorCount);
      errorsTab.title = label;
    } else {
      delete errorsTab.dataset.errorCount;
      errorsTab.removeAttribute('title');
    }
  }

  const statusBtn = document.querySelector<HTMLButtonElement>(
    '#output-error-status',
  );
  if (statusBtn !== null) {
    statusBtn.hidden = !hasError;
    statusBtn.textContent = hasError ? `! ${label}` : '';
    if (hasError) {
      statusBtn.setAttribute('aria-label', `${label} — view Errors tab`);
    } else {
      statusBtn.removeAttribute('aria-label');
    }
  }
}

/** Auto-switch to Errors from PHP/Trace when no PHP was generated, and restore to PHP once errors clear. */
export function syncOutputTabAfterGenerate(
  hasPhp: boolean,
  hasErrors: boolean,
): void {
  const active = getActiveOutputTab();
  if (!hasPhp && hasErrors) {
    if (active === 'php' || active === 'optimize-trace') {
      autoSwitchedToErrors = true;
      activateOutputTab('errors', { auto: true });
    }
    return;
  }
  if (!hasErrors && autoSwitchedToErrors && active === 'errors') {
    autoSwitchedToErrors = false;
    activateOutputTab('php', { auto: true });
  }
}

function syncOutputFooter(tabId: OutputTabId): void {
  const footer = document.querySelector<HTMLElement>('#output-footer');
  const panes = document.querySelectorAll<HTMLElement>(
    '.output-footer-pane[data-output-footer]',
  );
  panes.forEach((pane) => {
    const active = pane.dataset.outputFooter === tabId;
    pane.classList.toggle('active', active);
    pane.hidden = !active;
  });
  if (footer !== null) {
    const unsound = hasUnsoundGenerateOptions();
    const phpUnsound = tabId === 'php' && unsound;
    const phpCaution = tabId === 'php' && !unsound;
    footer.classList.toggle('panel-footer--warning', phpUnsound);
    footer.classList.toggle('panel-footer--caution', phpCaution);
    footer.classList.toggle('panel-footer--info', tabId !== 'php');
  }
}

export function setupOutputTabs(): void {
  const tablist = document.querySelector<HTMLElement>('.output-tabs');
  const tabButtons = [
    ...document.querySelectorAll<HTMLButtonElement>(
      '.output-tab[data-output-tab]',
    ),
  ];

  tabButtons.forEach((button) => {
    button.addEventListener('click', () => {
      const tabId = button.dataset.outputTab;
      if (tabId === undefined || tabId === '' || !isOutputTabId(tabId)) {
        return;
      }
      activateOutputTab(tabId);
    });
  });

  tablist?.addEventListener('keydown', (event) => {
    handleOutputTabKeydown(event, tabButtons);
  });

  const statusBtn = document.querySelector<HTMLButtonElement>(
    '#output-error-status',
  );
  statusBtn?.addEventListener('click', () => {
    activateOutputTab('errors');
  });

  autoSwitchedToErrors = false;
  activateOutputTab(getActiveOutputTab());
}

function handleOutputTabKeydown(
  event: KeyboardEvent,
  tabButtons: readonly HTMLButtonElement[],
): void {
  const target = event.target;
  if (
    !(target instanceof HTMLButtonElement) ||
    target.dataset.outputTab === undefined ||
    target.dataset.outputTab === ''
  ) {
    return;
  }

  const currentIndex = tabButtons.indexOf(target);
  if (currentIndex < 0) {
    return;
  }

  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    const tabId = target.dataset.outputTab;
    if (tabId !== undefined && tabId !== '' && isOutputTabId(tabId)) {
      activateOutputTab(tabId);
    }
    return;
  }

  const nextIndex = nextTabIndex(event.key, currentIndex, tabButtons.length);
  if (nextIndex === undefined) {
    return;
  }

  event.preventDefault();
  tabButtons[nextIndex]?.focus();
}

function nextTabIndex(
  key: string,
  currentIndex: number,
  length: number,
): number | undefined {
  switch (key) {
    case 'ArrowLeft':
      return (currentIndex - 1 + length) % length;
    case 'ArrowRight':
      return (currentIndex + 1) % length;
    case 'Home':
      return 0;
    case 'End':
      return length - 1;
    default:
      return undefined;
  }
}
