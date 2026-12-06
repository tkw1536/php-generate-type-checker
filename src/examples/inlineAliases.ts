import type { TypeNode } from '../parser/ast.ts';
import type { GenericAliasDef } from '../generator/builder/genericAlias.ts';
import {
  collectNamedAliasReferences,
  findRecursiveAliases,
} from '../parser/aliasGraph.ts';
import type { ParsedCheckerEntry } from '../parser/parseInput.ts';
import {
  resolveAlias,
  substituteAliases,
} from '../parser/substituteAliases.ts';

/** Alias definitions available for bounded-depth example & counterexample generation. */
export type ExampleAliasContext = {
  readonly aliases: ReadonlyMap<string, TypeNode>;
  readonly genericAliases: ReadonlyMap<string, GenericAliasDef>;
};

/** Collect concrete and generic `@phpstan-type` definitions from parsed entries. */
export function collectExampleAliasContext(
  entries: readonly ParsedCheckerEntry[],
): ExampleAliasContext {
  const aliases = new Map<string, TypeNode>();
  const genericAliases = new Map<string, GenericAliasDef>();
  for (const entry of entries) {
    if (!entry.ok || entry.aliasName === null) {
      continue;
    }
    if (entry.typeParams !== undefined && entry.typeParams.length > 0) {
      genericAliases.set(entry.aliasName, {
        name: entry.aliasName,
        params: entry.typeParams,
        ast: entry.ast,
      });
    } else {
      aliases.set(entry.aliasName, entry.ast);
    }
  }
  return { aliases, genericAliases };
}

/**
 * ASTs with non-recursive sibling `@phpstan-type` aliases substituted.
 * Returns `null` for parse-failed entries, generic aliases, and entries that are recursive or reference a recursive alias.
 */
export function astsWithAliasesInlined(
  entries: readonly ParsedCheckerEntry[],
): readonly (TypeNode | null)[] {
  const { rawByName, blockedNames } = collectInlineAliasMaps(entries);
  if (rawByName.size === 0 && blockedNames.size === 0) {
    return entries.map((entry) => (entry.ok ? entry.ast : null));
  }

  const resolvedByName = new Map<string, TypeNode>();
  const resolving = new Set<string>();
  for (const name of rawByName.keys()) {
    if (!referencesAny(rawByName.get(name)!, blockedNames, rawByName)) {
      resolveAlias(name, rawByName, resolvedByName, resolving);
    }
  }

  return entries.map((entry) =>
    resolveOneEntryForExamples(entry, rawByName, resolvedByName, blockedNames),
  );
}

function collectInlineAliasMaps(entries: readonly ParsedCheckerEntry[]): {
  readonly rawByName: Map<string, TypeNode>;
  readonly blockedNames: Set<string>;
} {
  const namedDefs: { readonly name: string; readonly ast: TypeNode }[] = [];
  const rawByName = new Map<string, TypeNode>();
  const genericNames = new Set<string>();

  for (const entry of entries) {
    if (!entry.ok || entry.aliasName === null) {
      continue;
    }
    namedDefs.push({ name: entry.aliasName, ast: entry.ast });
    if (entry.typeParams !== undefined && entry.typeParams.length > 0) {
      genericNames.add(entry.aliasName);
    } else {
      rawByName.set(entry.aliasName, entry.ast);
    }
  }

  const recursiveNames = findRecursiveAliases(namedDefs);
  for (const name of recursiveNames) {
    rawByName.delete(name);
  }
  return {
    rawByName,
    blockedNames: new Set<string>([...recursiveNames, ...genericNames]),
  };
}

function resolveOneEntryForExamples(
  entry: ParsedCheckerEntry,
  rawByName: Map<string, TypeNode>,
  resolvedByName: Map<string, TypeNode>,
  blockedNames: ReadonlySet<string>,
): TypeNode | null {
  if (!entry.ok || (entry.typeParams !== undefined && entry.typeParams.length > 0)) {
    return null;
  }
  if (entry.aliasName !== null) {
    return resolvedByName.get(entry.aliasName) ?? null;
  }
  if (referencesAny(entry.ast, blockedNames, rawByName)) {
    return null;
  }
  return substituteAliases(entry.ast, rawByName, resolvedByName, new Set());
}

function referencesAny(
  ast: TypeNode,
  targets: ReadonlySet<string>,
  rawByName: ReadonlyMap<string, TypeNode>,
): boolean {
  if (targets.size === 0) {
    return false;
  }
  const allNames = new Set<string>([...targets, ...rawByName.keys()]);
  const visited = new Set<string>();
  const stack = [...collectNamedAliasReferences(ast, allNames)];
  while (stack.length > 0) {
    const name = stack.pop()!;
    if (targets.has(name)) {
      return true;
    }
    if (visited.has(name)) {
      continue;
    }
    visited.add(name);
    const body = rawByName.get(name);
    if (body !== undefined) {
      for (const dep of collectNamedAliasReferences(body, allNames)) {
        stack.push(dep);
      }
    }
  }
  return false;
}
