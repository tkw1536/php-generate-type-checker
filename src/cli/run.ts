import { astsWithAliasesInlined } from '../examples/inlineAliases.ts';
import {
  packExamplesPhp,
  renameExampleHarness,
} from '../examples/pack.ts';
import type { EntryFailure } from '../generator/pipeline.entries.ts';
import { formatTypeAstJson } from '../generator/typeAstJson.ts';
import { runGeneratePipeline } from '../generator/runPipeline.ts';
import {
  parseCheckerInput,
  type ParsedCheckerEntry,
} from '../parser/parseInput.ts';
import type { CliArgs } from './args.ts';
import { formatCliError } from './formatError.ts';

/** Result of running the CLI against a source input. */
export type CliRunResult = {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
};

/**
 * Run generate (or parse-only for `--type` / `--examples`) and return STDOUT, STDERR, and exit code.
 * Maps stable CLI flags onto the same options bag as the UI.
 */
export function runCli(source: string, args: CliArgs): CliRunResult {
  if (args.printType) {
    const entries = parseCheckerInput(source, {
      resolveAliases: args.resolveAliases,
    });
    const parseErrors = collectParseErrors(entries);
    return {
      stdout: formatTypeAstJson(entries),
      stderr: formatErrorList(parseErrors, source),
      exitCode: parseErrors.length > 0 ? 1 : 0,
    };
  }

  if (args.printExamples) {
    return formatExamplesCli(source);
  }

  const result = runGeneratePipeline(source, {
    output: args.emit,
    // UI Optimize on ⇒ prioritizeReadabilityOverCompactness off.
    prioritizeReadabilityOverCompactness: !args.optimize,
    verbosePhpdoc: args.verbosePhpdoc,
    phpHeader: args.phpHeader,
    emitPhpstanTypeAliases: args.emitAliases,
    resolveAliases: args.resolveAliases,
    sealArrayShapes: args.sealArrayShapes,
    unsafeStringArrayKeys: args.unsafeStringArrayKeys,
  });

  const stderr = formatFailureList(result.failures, source);
  const exitCode = result.failures.length > 0 ? 1 : 0;

  if (args.printTrace) {
    return {
      stdout: result.php === '' ? '' : JSON.stringify(result.steps, null, 2),
      stderr,
      exitCode,
    };
  }
  return {
    stdout: result.php,
    stderr,
    exitCode,
  };
}

function collectParseErrors(entries: readonly ParsedCheckerEntry[]): Error[] {
  const errors: Error[] = [];
  for (const entry of entries) {
    if (!entry.ok) {
      errors.push(entry.error);
    }
  }
  return errors;
}

function formatErrorList(errors: readonly Error[], source: string): string {
  if (errors.length === 0) {
    return '';
  }
  return errors.map((err) => formatCliError(err, source)).join('\n');
}

function formatFailureList(
  failures: readonly EntryFailure[],
  source: string,
): string {
  return formatErrorList(
    failures.map((f) => f.error),
    source,
  );
}

/** Pack examples with sibling aliases inlined (ignores checker resolveAliases). */
function formatExamplesCli(source: string): CliRunResult {
  const entries = parseCheckerInput(source);
  const parseErrors = collectParseErrors(entries);
  const stderr = formatErrorList(parseErrors, source);
  const exitCode = parseErrors.length > 0 ? 1 : 0;

  const asts = astsWithAliasesInlined(entries);
  const packed: string[] = [];
  for (const ast of asts) {
    if (ast === null) {
      continue;
    }
    const body = packExamplesPhp(ast);
    if (body !== null && body !== '') {
      packed.push(body);
    }
  }
  if (packed.length === 0) {
    return { stdout: '', stderr, exitCode };
  }
  if (packed.length === 1) {
    const only = packed[0];
    if (only === undefined) {
      throw new Error('never reached');
    }
    return { stdout: only, stderr, exitCode };
  }
  return {
    stdout: packed
      .map((body, index) => renameExampleHarness(body, index))
      .join('\n'),
    stderr,
    exitCode,
  };
}
