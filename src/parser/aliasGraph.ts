import type { TypeNode } from './ast.ts';

export class TypeAliasResolveError extends Error {
  readonly aliasName?: string;
  /** Absolute offset of a reference call site in the input, when known. */
  readonly pos?: number;

  constructor(message: string, aliasName?: string, pos?: number) {
    super(message);
    this.name = 'TypeAliasResolveError';
    this.aliasName = aliasName;
    this.pos = pos;
  }
}

export type AliasGraphDef = {
  readonly name: string;
  readonly ast: TypeNode;
  /** Absolute start of this alias's type body (reference call-site location). */
  readonly typeStart?: number;
};

/**
 * Find per-alias unguarded cycle errors and transitive dependency failures.
 * Cycles that cross a structural container (array, collection, shape) are valid guarded recursion.
 */
export function findAliasGraphErrors(
  defs: readonly AliasGraphDef[],
  initialFailedNames: ReadonlySet<string> = new Set(),
): ReadonlyMap<string, TypeAliasResolveError> {
  const { allGraph, unguardedGraph, typeStartByName } =
    buildAliasDependencyGraphs(defs, initialFailedNames);
  const errors = new Map<string, TypeAliasResolveError>();
  for (const def of defs) {
    if (canReachSelf(def.name, unguardedGraph)) {
      errors.set(
        def.name,
        new TypeAliasResolveError(
          `Circular @phpstan-type reference involving "${def.name}"`,
          def.name,
          typeStartByName.get(def.name),
        ),
      );
    }
  }
  propagateAliasGraphFailures(
    defs,
    allGraph,
    typeStartByName,
    initialFailedNames,
    errors,
  );
  return errors;
}

/** Return the set of alias names that participate in any cycle (direct or mutual). */
export function findRecursiveAliases(
  defs: readonly AliasGraphDef[],
): ReadonlySet<string> {
  const { allGraph } = buildAliasDependencyGraphs(defs, new Set());
  const recursive = new Set<string>();
  for (const def of defs) {
    if (canReachSelf(def.name, allGraph)) {
      recursive.add(def.name);
    }
  }
  return recursive;
}

function buildAliasDependencyGraphs(
  defs: readonly AliasGraphDef[],
  initialFailedNames: ReadonlySet<string>,
): {
  readonly allGraph: Map<string, Set<string>>;
  readonly unguardedGraph: Map<string, Set<string>>;
  readonly typeStartByName: Map<string, number>;
} {
  const allNames = new Set<string>(initialFailedNames);
  const allGraph = new Map<string, Set<string>>();
  const unguardedGraph = new Map<string, Set<string>>();
  const typeStartByName = new Map<string, number>();
  for (const def of defs) {
    allNames.add(def.name);
    if (def.typeStart !== undefined) {
      typeStartByName.set(def.name, def.typeStart);
    }
  }
  for (const def of defs) {
    allGraph.set(def.name, collectNamedAliasReferences(def.ast, allNames));
    unguardedGraph.set(def.name, collectUnguardedAliasReferences(def.ast, allNames));
  }
  return { allGraph, unguardedGraph, typeStartByName };
}

function propagateAliasGraphFailures(
  defs: readonly AliasGraphDef[],
  graph: ReadonlyMap<string, ReadonlySet<string>>,
  typeStartByName: ReadonlyMap<string, number>,
  initialFailedNames: ReadonlySet<string>,
  errors: Map<string, TypeAliasResolveError>,
): void {
  const failedNames = new Set<string>(initialFailedNames);
  for (const name of errors.keys()) {
    failedNames.add(name);
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const def of defs) {
      if (errors.has(def.name)) {
        continue;
      }
      const failedDep = firstFailedRef(graph.get(def.name), failedNames);
      if (failedDep !== null) {
        errors.set(
          def.name,
          new TypeAliasResolveError(
            `Depends on failed @phpstan-type alias "${failedDep}"`,
            def.name,
            typeStartByName.get(def.name),
          ),
        );
        failedNames.add(def.name);
        changed = true;
      }
    }
  }
}

/** Return the first bare reference to any name in {@link failedAliasNames}, or null. */
export function findFirstFailedAliasRef(
  ast: TypeNode,
  failedAliasNames: ReadonlySet<string>,
): string | null {
  if (failedAliasNames.size === 0) {
    return null;
  }
  const refs = collectNamedAliasReferences(ast, failedAliasNames);
  for (const ref of refs) {
    return ref;
  }
  return null;
}

function firstFailedRef(
  deps: ReadonlySet<string> | undefined,
  failedNames: ReadonlySet<string>,
): string | null {
  if (deps === undefined) {
    return null;
  }
  for (const dep of deps) {
    if (failedNames.has(dep)) {
      return dep;
    }
  }
  return null;
}

function canReachSelf(
  start: string,
  graph: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  const visited = new Set<string>();
  const stack = [...(graph.get(start) ?? [])];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current === start) {
      return true;
    }
    if (visited.has(current)) {
      continue;
    }
    visited.add(current);
    const next = graph.get(current);
    if (next !== undefined) {
      for (const dep of next) {
        stack.push(dep);
      }
    }
  }
  return false;
}

/** Collect alias names referenced without crossing a structural container (unguarded edges). */
function collectUnguardedAliasReferences(
  node: TypeNode,
  aliasNames: ReadonlySet<string>,
): Set<string> {
  const out = new Set<string>();
  walkUnguardedAliasReferences(node, aliasNames, out);
  return out;
}

function walkUnguardedAliasReferences(
  node: TypeNode,
  aliasNames: ReadonlySet<string>,
  out: Set<string>,
): void {
  if (node.kind === 'named' && isBareAliasReference(node.name, aliasNames)) {
    out.add(node.name);
    return;
  }
  if (node.kind === 'generic' && isBareAliasReference(node.name, aliasNames)) {
    out.add(node.name);
    return;
  }
  if (node.kind === 'union' || node.kind === 'intersection') {
    for (const member of node.types) {
      walkUnguardedAliasReferences(member, aliasNames, out);
    }
  }
}

export function collectNamedAliasReferences(
  node: TypeNode,
  aliasNames: ReadonlySet<string>,
): Set<string> {
  const out = new Set<string>();
  walkNamedAliasReferences(node, aliasNames, out);
  return out;
}

function walkNamedAliasReferences(
  node: TypeNode,
  aliasNames: ReadonlySet<string>,
  out: Set<string>,
): void {
  switch (node.kind) {
    case 'named':
      if (isBareAliasReference(node.name, aliasNames)) {
        out.add(node.name);
      }
      break;
    case 'keyword':
    case 'literal':
    case 'range':
    case 'unsupported':
    case 'callable':
      break;
    case 'array':
      walkNamedAliasReferences(node.value, aliasNames, out);
      break;
    case 'union':
    case 'intersection':
      for (const member of node.types) {
        walkNamedAliasReferences(member, aliasNames, out);
      }
      break;
    case 'collection':
      if ('key' in node) {
        walkNamedAliasReferences(node.key, aliasNames, out);
      }
      walkNamedAliasReferences(node.value, aliasNames, out);
      break;
    case 'shape':
      for (const field of node.fields) {
        walkNamedAliasReferences(field.value, aliasNames, out);
      }
      walkShapeRestAliasReferences(node, aliasNames, out);
      break;
    case 'generic':
      if (isBareAliasReference(node.name, aliasNames)) {
        out.add(node.name);
      }
      for (const arg of node.typeArgs) {
        walkNamedAliasReferences(arg, aliasNames, out);
      }
      break;
    default:
      throw new Error('never reached');
  }
}

function walkShapeRestAliasReferences(
  node: Extract<TypeNode, { kind: 'shape' }>,
  aliasNames: ReadonlySet<string>,
  out: Set<string>,
): void {
  if (node.rest === undefined || node.rest.kind === 'any') {
    return;
  }
  if (node.rest.kind === 'values') {
    walkNamedAliasReferences(node.rest.value, aliasNames, out);
    return;
  }
  walkNamedAliasReferences(node.rest.key, aliasNames, out);
  walkNamedAliasReferences(node.rest.value, aliasNames, out);
}

export function isBareAliasReference(
  name: string,
  aliasNames: ReadonlySet<string> | ReadonlyMap<string, TypeNode>,
): boolean {
  return !name.includes('\\') && aliasNames.has(name);
}
