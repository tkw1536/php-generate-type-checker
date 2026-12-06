import type { PhpstanTypeAlias } from '../../parser/phpstanTypeDocblock.ts';
import type { CheckerIR } from '../ir/types.ts';
import { DEFAULT_CHECKER_OUTPUT, type GenerateCheckerOptions } from '../options.ts';
import {
  wrapChecker,
  wrapMultipleEntries,
  type EntryRenderSpec,
  type HelperRenderSpec,
} from './output.ts';
import { renderProgramBody } from './php.ts';

export type RenderOptions = GenerateCheckerOptions & {
  readonly entryDocType: string;
  readonly docsByName: Readonly<Record<string, string>>;
  /** Aliases to attach on the class PHPDoc (class output, `top` mode). */
  readonly classPhpstanTypeAliases?: readonly PhpstanTypeAlias[];
  /** Per-program aliases to attach inside each function/method PHPDoc (`local` mode). */
  readonly localPhpstanTypeAliasesByName?: Readonly<
    Record<string, readonly PhpstanTypeAlias[]>
  >;
};

export function render(ir: CheckerIR, options: RenderOptions): string {
  return new Renderer().render(ir, options);
}

class Renderer {
  render(ir: CheckerIR, options: RenderOptions): string {
    const mode = options.output ?? DEFAULT_CHECKER_OUTPUT;
    const useSelfCalls = mode !== 'function';
    const renameCalls = singleEntryRenameMap(ir, options.mainFunctionName);
    const helpers = collectHelpers(ir, options, useSelfCalls, renameCalls);
    const entrySpecs = collectEntries(ir, options, useSelfCalls, renameCalls);
    const extras = {
      phpstanTypeAliases: options.classPhpstanTypeAliases ?? [],
    };

    if (entrySpecs.length === 0) {
      return '';
    }
    if (entrySpecs.length === 1) {
      const entry = entrySpecs[0];
      return wrapChecker(
        entry.docType,
        entry.body,
        { ...options, output: mode, mainFunctionName: entry.functionName },
        helpers,
        { ...extras, entryLocalAliases: entry.localAliases },
      );
    }
    return wrapMultipleEntries(
      entrySpecs,
      { ...options, output: mode },
      helpers,
      extras,
    );
  }
}

function singleEntryRenameMap(
  ir: CheckerIR,
  mainFunctionName: string | undefined,
): ReadonlyMap<string, string> | undefined {
  if (mainFunctionName === undefined) {
    return undefined;
  }
  const entryNames =
    ir.entries.length > 0
      ? ir.entries
      : ir.order[0] === undefined
        ? []
        : [ir.order[0]];
  if (entryNames.length !== 1 || entryNames[0] === mainFunctionName) {
    return undefined;
  }
  return new Map([[entryNames[0], mainFunctionName]]);
}

function collectHelpers(
  ir: CheckerIR,
  options: RenderOptions,
  useSelfCalls: boolean,
  renameCalls: ReadonlyMap<string, string> | undefined,
): HelperRenderSpec[] {
  const entrySet = new Set(ir.entries);
  const helpers: HelperRenderSpec[] = [];
  for (const name of ir.order) {
    if (entrySet.has(name)) {
      continue;
    }
    const program = ir.programs[name];
    const docType = options.docsByName[name];
    if (program === undefined || docType === undefined) {
      continue;
    }
    const localAliases = options.localPhpstanTypeAliasesByName?.[name];
    helpers.push({
      functionName: name,
      docType,
      body: renderProgramBody(program, { useSelfCalls, renameCalls }),
      ...(localAliases === undefined ? {} : { localAliases }),
    });
  }
  return helpers;
}

function collectEntries(
  ir: CheckerIR,
  options: RenderOptions,
  useSelfCalls: boolean,
  renameCalls: ReadonlyMap<string, string> | undefined,
): EntryRenderSpec[] {
  const entryNames =
    ir.entries.length > 0
      ? ir.entries
      : ir.order[0] === undefined
        ? []
        : [ir.order[0]];
  const entrySpecs: EntryRenderSpec[] = [];
  for (const name of entryNames) {
    const program = ir.programs[name];
    if (program === undefined) {
      continue;
    }
    const docType =
      options.docsByName[name] ??
      (entryNames.length === 1 ? options.entryDocType : name);
    const functionName =
      entryNames.length === 1 ? (options.mainFunctionName ?? name) : name;
    const localAliases = options.localPhpstanTypeAliasesByName?.[name];
    entrySpecs.push({
      functionName,
      docType,
      body: renderProgramBody(program, { useSelfCalls, renameCalls }),
      ...(localAliases === undefined ? {} : { localAliases }),
    });
  }
  return entrySpecs;
}
