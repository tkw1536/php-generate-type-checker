import { runGeneratePipeline } from '../generator/runPipeline.ts';
import { hasPhpstanTypeAliases } from '../parser/parseInput.ts';
import { TYPE_EXAMPLES } from './examples.ts';
import { readFragmentFromLocation } from './fragmentState.ts';
import {
  applyFragmentState,
  getEmitPhpstanTypeAliases,
  getGenerateOptions,
  getResolveAliases,
  getTypeInput,
  syncDocblockOptions,
  syncFragmentToLocation,
  wouldRunOptimizer,
} from './generateControls.ts';
import type { OutputPanelSet } from './outputPanel.ts';
import {
  syncOutputErrorStatus,
  syncOutputTabAfterGenerate,
} from './outputTabs.ts';

export const INPUT_DEBOUNCE_MS = 250;

function publishFatalError(
  panels: OutputPanelSet,
  err: unknown,
  typeString: string,
): void {
  syncDocblockOptions(false);
  panels.errors.setFatalError(err, typeString);
  panels.type.setEmpty('No parsed types — see the Errors tab.');
  panels.optimizeTrace.setEmpty('No rewrite trace — see the Errors tab.');
  panels.php.setEmpty('No PHP generated — see the Errors tab.');
  syncOutputErrorStatus(1);
  syncOutputTabAfterGenerate(false, true);
}

export function runGenerate(panels: OutputPanelSet): void {
  const typeString = getTypeInput();
  let result;
  try {
    const genOpts = getGenerateOptions();
    result = runGeneratePipeline(typeString, {
      ...genOpts,
      // UI Optimize checked ⇒ run optimizer (not prioritize readability).
      prioritizeReadabilityOverCompactness: !wouldRunOptimizer(),
      resolveAliases: getResolveAliases(),
      emitPhpstanTypeAliases: getEmitPhpstanTypeAliases(),
    });
  } catch (err) {
    publishFatalError(panels, err, typeString);
    return;
  }

  syncDocblockOptions(hasPhpstanTypeAliases(result.entries));
  const failedIndices = new Set(result.failures.map((f) => f.index));
  panels.type.setEntries(result.entries, typeString, failedIndices);

  const errorCount = result.failures.length;
  panels.errors.setErrors(result.failures, typeString);
  syncOutputErrorStatus(errorCount);

  const hasPhp = result.php !== '';
  if (hasPhp) {
    panels.php.setSuccess(result.php);
    panels.optimizeTrace.setTrace(result.steps, result.optimizeRan);
  } else {
    panels.php.setEmpty('No PHP generated — see the Errors tab.');
    panels.optimizeTrace.setEmpty('No rewrite trace — see the Errors tab.');
  }
  syncOutputTabAfterGenerate(hasPhp, errorCount > 0);
}

const generatingIndicator =
  document.querySelector<HTMLElement>('#output-generating');
const outputBody = document.querySelector<HTMLElement>('.panel-body--output');

function setGeneratingIndicator(pending: boolean): void {
  if (generatingIndicator) {
    generatingIndicator.hidden = !pending;
  }
  outputBody?.classList.toggle('panel-body--pending', pending);
}

// Browser timer id (DOM `number`); avoid NodeJS.Timeout when @types/node is loaded.
let generateTimeoutId: number | undefined;
let boundPanels: OutputPanelSet | undefined;

export function bindGeneratePanels(panels: OutputPanelSet): void {
  boundPanels = panels;
}

function requirePanels(): OutputPanelSet {
  if (boundPanels === undefined) {
    throw new Error('generate panels not bound');
  }
  return boundPanels;
}

export function onGenerateInputChanged(): void {
  syncFragmentToLocation();
  scheduleGenerate();
}

export function generateNow(): void {
  cancelScheduledGenerate();
  syncFragmentToLocation();
  runGenerate(requirePanels());
}

export function cancelScheduledGenerate(): void {
  if (generateTimeoutId !== undefined) {
    window.clearTimeout(generateTimeoutId);
    generateTimeoutId = undefined;
  }
  setGeneratingIndicator(false);
}

export function scheduleGenerate(): void {
  if (generateTimeoutId !== undefined) {
    window.clearTimeout(generateTimeoutId);
  }
  setGeneratingIndicator(true);
  generateTimeoutId = window.setTimeout(() => {
    generateTimeoutId = undefined;
    setGeneratingIndicator(false);
    runGenerate(requirePanels());
  }, INPUT_DEBOUNCE_MS);
}

export function initTypeInputFromFragment(): void {
  const typeInput = document.querySelector<HTMLTextAreaElement>('#type-input')!;
  const fromFragment = readFragmentFromLocation();
  if (fromFragment === null) {
    typeInput.value = TYPE_EXAMPLES[0].type;
  } else {
    applyFragmentState(fromFragment);
  }
  syncFragmentToLocation();
}
