import type { TypeNode } from './ast.ts';
import {
  TypeAliasResolveError,
  findAliasGraphErrors,
  findFirstFailedAliasRef,
  findRecursiveAliases,
} from './aliasGraph.ts';
import { assignEntryNames } from './entryNames.ts';
import { extractInputTypes, type InputTypeEntry } from './extractInput.ts';
import {
  parseGenericAliasParams,
  type GenericAliasParam,
} from './genericAliasParams.ts';
import { LexerError } from './lexer.ts';
import { ParseError } from './parseError.ts';
import { parseType } from './index.ts';
import {
  resolveAlias,
  substituteAliases,
} from './substituteAliases.ts';

/** Successfully parsed checker input entry ready for codegen. */
export type ParsedCheckerEntryOk = {
  readonly ok: true;
  /** `@phpstan-type` alias name, or `null` for plain type expressions. */
  readonly aliasName: string | null;
  /** Generic type parameters on `@phpstan-type Name<...>`, when present. */
  readonly typeParams?: readonly GenericAliasParam[];
  readonly typeString: string;
  readonly ast: TypeNode;
  /** Pre-assigned entry function / method name. */
  readonly functionName: string;
  /** Text for `@phpstan-assert-if-true` (alias name or formatted type). */
  readonly docType: string;
};

/** Checker input entry that failed parsing or alias resolution. */
export type ParsedCheckerEntryError = {
  readonly ok: false;
  /** `@phpstan-type` alias name, or `null` for plain type expressions. */
  readonly aliasName: string | null;
  readonly typeString: string;
  readonly error: Error;
};

/** Parsed checker input entry (either valid AST or per-entry error). */
export type ParsedCheckerEntry =
  | ParsedCheckerEntryOk
  | ParsedCheckerEntryError;

export type ParseCheckerInputOptions = {
  /** When true, inline alias cross-references into each body. Default: false. */
  readonly resolveAliases?: boolean;
};

type RawEntryOutcome =
  | {
      readonly ok: true;
      readonly ast: TypeNode;
      readonly typeParams?: readonly GenericAliasParam[];
    }
  | { readonly ok: false; readonly error: Error };

/**
 * Parse mixed docblock / plain input into a uniform list of named entries.
 * Individual parse and alias errors are recorded on their entries rather than aborting sibling entries.
 */
export function parseCheckerInput(
  source: string,
  options?: ParseCheckerInputOptions,
): readonly ParsedCheckerEntry[] {
  const extracted = extractInputTypes(source);
  const rawOutcomes = parseEntryAsts(extracted);
  const resolved = resolveEntryOutcomes(
    extracted,
    rawOutcomes,
    options?.resolveAliases === true,
  );
  return finalizeParsedEntries(extracted, resolved);
}

function finalizeParsedEntries(
  extracted: readonly InputTypeEntry[],
  resolved: readonly RawEntryOutcome[],
): readonly ParsedCheckerEntry[] {
  const assignedByIndex = assignNamesForValidOutcomes(extracted, resolved);
  return extracted.map((entry, index): ParsedCheckerEntry => {
    const outcome = resolved[index];
    if (!outcome.ok) {
      return {
        ok: false,
        aliasName: entry.name,
        typeString: entry.typeString,
        error: outcome.error,
      };
    }
    const names = assignedByIndex.get(index)!;
    return {
      ok: true,
      aliasName: entry.name,
      ...(outcome.typeParams === undefined
        ? {}
        : { typeParams: outcome.typeParams }),
      typeString: entry.typeString,
      ast: outcome.ast,
      functionName: names.functionName,
      docType: names.docType,
    };
  });
}

function assignNamesForValidOutcomes(
  extracted: readonly InputTypeEntry[],
  resolved: readonly RawEntryOutcome[],
): Map<number, { readonly functionName: string; readonly docType: string }> {
  const validIndices: number[] = [];
  const validForNaming: { readonly aliasName: string | null; readonly typeString: string; readonly ast: TypeNode }[] = [];
  for (const [index, outcome] of resolved.entries()) {
    if (outcome.ok) {
      validIndices.push(index);
      validForNaming.push({ aliasName: extracted[index].name, typeString: extracted[index].typeString, ast: outcome.ast });
    }
  }
  const assigned = assignEntryNames(validForNaming);
  const byIndex = new Map<number, { readonly functionName: string; readonly docType: string }>();
  for (const [i, entryIndex] of validIndices.entries()) {
    byIndex.set(entryIndex, assigned[i]);
  }
  return byIndex;
}

function parseEntryAsts(
  entries: readonly InputTypeEntry[],
): RawEntryOutcome[] {
  return entries.map((entry, index): RawEntryOutcome => {
    try {
      const typeParams =
        entry.typeParamsRaw === undefined
          ? undefined
          : parseGenericAliasParams(
              entry.typeParamsRaw,
              entry.typeParamsStart ?? entry.start,
            );
      const ast = parseType(entry.typeString);
      return typeParams === undefined ? { ok: true, ast } : { ok: true, ast, typeParams };
    } catch (err) {
      return { ok: false, error: remapEntryParseError(err, entry, index) };
    }
  });
}

function remapEntryParseError(
  err: unknown,
  entry: InputTypeEntry,
  expressionIndex: number,
): ParseError {
  if (err instanceof ParseError || err instanceof LexerError) {
    return new ParseError(err.message, entry.typeStart + err.pos, expressionIndex);
  }
  return new ParseError(
    err instanceof Error ? err.message : String(err),
    entry.typeStart,
    expressionIndex,
  );
}

function resolveEntryOutcomes(
  entries: readonly InputTypeEntry[],
  rawOutcomes: readonly RawEntryOutcome[],
  resolveAliases: boolean,
): RawEntryOutcome[] {
  const afterGraph = applyAliasGraphValidation(entries, rawOutcomes);
  return resolveAliases ? inlineSurvivingAliases(entries, afterGraph) : afterGraph;
}

function applyAliasGraphValidation(
  entries: readonly InputTypeEntry[],
  rawOutcomes: readonly RawEntryOutcome[],
): RawEntryOutcome[] {
  const namedDefs: { readonly name: string; readonly ast: TypeNode; readonly typeStart: number }[] = [];
  const failedAliasNames = new Set<string>();

  for (const [index, entry] of entries.entries()) {
    if (entry.name === null) {
      continue;
    }
    const outcome = rawOutcomes[index];
    if (outcome.ok) {
      namedDefs.push({ name: entry.name, ast: outcome.ast, typeStart: entry.typeStart });
    } else {
      failedAliasNames.add(entry.name);
    }
  }

  const graphErrors =
    namedDefs.length > 0
      ? findAliasGraphErrors(namedDefs, failedAliasNames)
      : new Map<string, TypeAliasResolveError>();
  for (const name of graphErrors.keys()) {
    failedAliasNames.add(name);
  }

  return rawOutcomes.map((outcome, index) =>
    applyGraphErrorToEntry(entries[index], outcome, graphErrors, failedAliasNames),
  );
}

function applyGraphErrorToEntry(
  entry: InputTypeEntry,
  outcome: RawEntryOutcome,
  graphErrors: ReadonlyMap<string, TypeAliasResolveError>,
  failedAliasNames: ReadonlySet<string>,
): RawEntryOutcome {
  if (!outcome.ok) {
    return outcome;
  }
  if (entry.name !== null) {
    const graphErr = graphErrors.get(entry.name);
    return graphErr === undefined ? outcome : { ok: false, error: graphErr };
  }
  const failedDep = findFirstFailedAliasRef(outcome.ast, failedAliasNames);
  if (failedDep === null) {
    return outcome;
  }
  return {
    ok: false,
    error: new TypeAliasResolveError(
      `Depends on failed @phpstan-type alias "${failedDep}"`,
      failedDep,
      entry.typeStart,
    ),
  };
}

function inlineSurvivingAliases(
  entries: readonly InputTypeEntry[],
  outcomes: readonly RawEntryOutcome[],
): RawEntryOutcome[] {
  const namedDefs: { readonly name: string; readonly ast: TypeNode }[] = [];
  for (const [index, entry] of entries.entries()) {
    const outcome = outcomes[index];
    if (entry.name !== null && outcome.ok) {
      namedDefs.push({ name: entry.name, ast: outcome.ast });
    }
  }
  const recursiveNames = findRecursiveAliases(namedDefs);

  const rawByName = new Map<string, TypeNode>();
  for (const [index, entry] of entries.entries()) {
    const outcome = outcomes[index];
    if (
      entry.name !== null &&
      outcome.ok &&
      outcome.typeParams === undefined &&
      !recursiveNames.has(entry.name)
    ) {
      rawByName.set(entry.name, outcome.ast);
    }
  }
  if (rawByName.size === 0) {
    return [...outcomes];
  }

  const resolvedByName = new Map<string, TypeNode>();
  const resolving = new Set<string>();
  for (const name of rawByName.keys()) {
    resolveAlias(name, rawByName, resolvedByName, resolving);
  }

  return outcomes.map((outcome, index): RawEntryOutcome => {
    if (!outcome.ok) {
      return outcome;
    }
    const entry = entries[index];
    if (entry.name !== null && resolvedByName.has(entry.name)) {
      return { ...outcome, ast: resolvedByName.get(entry.name)! };
    }
    return {
      ...outcome,
      ast: substituteAliases(outcome.ast, rawByName, resolvedByName, new Set()),
    };
  });
}

/** Whether the parse result includes any `@phpstan-type` alias. */
export function hasPhpstanTypeAliases(
  entries: readonly ParsedCheckerEntry[],
): boolean {
  return entries.some((entry) => entry.aliasName !== null);
}
