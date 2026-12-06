import type { TypeNode } from '../parser/ast.ts';
import { collectNamedAliasReferences } from '../parser/aliasGraph.ts';
import { formatGenericAliasParams } from '../parser/genericAliasParams.ts';
import { parseType } from '../parser/index.ts';
import type { PhpstanTypeAlias } from '../parser/phpstanTypeDocblock.ts';
import type { PreparedCheckerEntry } from './pipeline.entries.ts';
import { formatTypeForPhpstanDoc } from './render/phpdoc.ts';

function formatPreparedAlias(
  entry: PreparedCheckerEntry & { readonly aliasName: string },
): PhpstanTypeAlias {
  // Re-parse typeString so resolveAliases cannot substitute the emitted body.
  const typeString = formatTypeForPhpstanDoc(parseType(entry.typeString));
  if (entry.typeParams === undefined || entry.typeParams.length === 0) {
    return { name: entry.aliasName, typeString };
  }
  return {
    name: entry.aliasName,
    typeParamsString: formatGenericAliasParams(entry.typeParams),
    typeString,
  };
}

function collectTransitiveAliasNames(
  seeds: readonly TypeNode[],
  initialNames: readonly string[],
  allNamed: ReadonlyMap<string, PreparedCheckerEntry>,
  allNames: ReadonlySet<string>,
): Set<string> {
  const needed = new Set<string>(initialNames);
  const queue: TypeNode[] = [...seeds];
  for (const name of initialNames) {
    const target = allNamed.get(name);
    if (target !== undefined) {
      queue.push(target.effectiveAst);
    }
  }
  while (queue.length > 0) {
    const current = queue.pop()!;
    for (const ref of collectNamedAliasReferences(current, allNames)) {
      if (needed.has(ref)) {
        continue;
      }
      needed.add(ref);
      const target = allNamed.get(ref);
      if (target !== undefined) {
        queue.push(target.effectiveAst);
      }
    }
  }
  return needed;
}

/** Collect formatted `@phpstan-type` definitions for surviving entries and any generic aliases they reference. */
export function phpstanAliasesFromPrepared(
  surviving: readonly PreparedCheckerEntry[],
  allPrepared: readonly PreparedCheckerEntry[] = surviving,
): PhpstanTypeAlias[] {
  const allNamed = new Map<string, PreparedCheckerEntry>();
  for (const entry of allPrepared) {
    if (entry.aliasName !== null) {
      allNamed.set(entry.aliasName, entry);
    }
  }
  const allNames = new Set(allNamed.keys());
  const initialNames = surviving
    .map((e) => e.aliasName)
    .filter((n): n is string => n !== null);
  const needed = collectTransitiveAliasNames(
    surviving.map((e) => e.effectiveAst),
    initialNames,
    allNamed,
    allNames,
  );
  return allPrepared
    .filter(
      (entry): entry is PreparedCheckerEntry & { readonly aliasName: string } =>
        entry.aliasName !== null && needed.has(entry.aliasName),
    )
    .map((entry) => formatPreparedAlias(entry));
}

/** Compute per-program transitive `@phpstan-type` alias lists for `local` emission mode. */
export function phpstanAliasesByProgramName(
  surviving: readonly PreparedCheckerEntry[],
  allPrepared: readonly PreparedCheckerEntry[],
  typesByName: Readonly<Record<string, TypeNode>>,
): Readonly<Record<string, readonly PhpstanTypeAlias[]>> {
  const allNamed = new Map<string, PreparedCheckerEntry>();
  for (const entry of allPrepared) {
    if (entry.aliasName !== null) {
      allNamed.set(entry.aliasName, entry);
    }
  }
  const allNames = new Set(allNamed.keys());
  const formattedByName = new Map<string, PhpstanTypeAlias>();
  for (const alias of phpstanAliasesFromPrepared(surviving, allPrepared)) {
    formattedByName.set(alias.name, alias);
  }
  const entryAliasByFn = new Map<string, string>();
  for (const entry of surviving) {
    if (entry.aliasName !== null) {
      entryAliasByFn.set(entry.functionName, entry.aliasName);
    }
  }

  const out: Record<string, readonly PhpstanTypeAlias[]> = {};
  for (const [fnName, typeNode] of Object.entries(typesByName)) {
    const selfAlias = entryAliasByFn.get(fnName);
    const needed = collectTransitiveAliasNames(
      [typeNode],
      selfAlias === undefined ? [] : [selfAlias],
      allNamed,
      allNames,
    );
    const list = allPrepared
      .map((entry) =>
        entry.aliasName !== null && needed.has(entry.aliasName)
          ? formattedByName.get(entry.aliasName)
          : undefined,
      )
      .filter((a): a is PhpstanTypeAlias => a !== undefined);
    if (list.length > 0) {
      out[fnName] = list;
    }
  }
  return out;
}
