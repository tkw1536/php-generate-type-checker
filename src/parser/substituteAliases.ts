import type { ShapeField, ShapeRest, TypeNode } from './ast.ts';
import {
  TypeAliasResolveError,
  collectNamedAliasReferences,
  isBareAliasReference,
} from './aliasGraph.ts';

export function resolveAlias(
  name: string,
  rawByName: Map<string, TypeNode>,
  resolvedByName: Map<string, TypeNode>,
  resolving: Set<string>,
): TypeNode {
  const cached = resolvedByName.get(name);
  if (cached !== undefined) {
    return cached;
  }

  const raw = rawByName.get(name);
  if (raw === undefined) {
    throw new TypeAliasResolveError(`Unknown alias "${name}"`, name);
  }

  if (resolving.has(name)) {
    throw new TypeAliasResolveError(
      `Circular @phpstan-type reference involving "${name}"`,
      name,
    );
  }

  resolving.add(name);
  const resolved = substituteAliases(
    raw,
    rawByName,
    resolvedByName,
    resolving,
  );
  resolving.delete(name);
  resolvedByName.set(name, resolved);
  return resolved;
}

export function substituteAliases(
  node: TypeNode,
  aliases: Map<string, TypeNode>,
  resolvedByName: Map<string, TypeNode>,
  resolving: Set<string>,
): TypeNode {
  if (node.kind === 'named' && isBareAliasReference(node.name, aliases)) {
    return resolveAlias(node.name, aliases, resolvedByName, resolving);
  }
  return substituteComposite(node, aliases, resolvedByName, resolving);
}

function substituteComposite(
  node: TypeNode,
  aliases: Map<string, TypeNode>,
  resolvedByName: Map<string, TypeNode>,
  resolving: Set<string>,
): TypeNode {
  const sub = (t: TypeNode): TypeNode =>
    substituteAliases(t, aliases, resolvedByName, resolving);

  switch (node.kind) {
    case 'keyword':
    case 'named':
    case 'literal':
    case 'range':
    case 'unsupported':
    case 'callable':
      return node;
    case 'array':
      return { kind: 'array', value: sub(node.value) };
    case 'union':
      return { kind: 'union', types: node.types.map(sub) };
    case 'intersection':
      return { kind: 'intersection', types: node.types.map(sub) };
    case 'collection':
      return substituteCollection(node, sub);
    case 'shape': {
      const fields = node.fields.map((field) =>
        substituteShapeField(field, aliases, resolvedByName, resolving),
      );
      if (node.rest === undefined) {
        return { kind: 'shape', keyword: node.keyword, fields };
      }
      return {
        kind: 'shape',
        keyword: node.keyword,
        fields,
        rest: substituteShapeRest(node.rest, aliases, resolvedByName, resolving),
      };
    }
    case 'generic':
      return {
        kind: 'generic',
        name: node.name,
        typeArgs: node.typeArgs.map(sub),
      };
    default:
      throw new Error('never reached');
  }
}

function substituteCollection(
  node: Extract<TypeNode, { kind: 'collection' }>,
  sub: (t: TypeNode) => TypeNode,
): TypeNode {
  if ('key' in node) {
    return {
      kind: 'collection',
      keyword: node.keyword,
      key: sub(node.key),
      ...(node.keyTemplate === undefined
        ? {}
        : { keyTemplate: node.keyTemplate }),
      value: sub(node.value),
    };
  }
  return {
    kind: 'collection',
    keyword: node.keyword,
    value: sub(node.value),
  };
}

function substituteShapeField(
  field: ShapeField,
  aliases: Map<string, TypeNode>,
  resolvedByName: Map<string, TypeNode>,
  resolving: Set<string>,
): ShapeField {
  return {
    ...field,
    value: substituteAliases(field.value, aliases, resolvedByName, resolving),
  };
}

function substituteShapeRest(
  rest: ShapeRest,
  aliases: Map<string, TypeNode>,
  resolvedByName: Map<string, TypeNode>,
  resolving: Set<string>,
): ShapeRest {
  switch (rest.kind) {
    case 'any':
      return rest;
    case 'values':
      return {
        kind: 'values',
        value: substituteAliases(rest.value, aliases, resolvedByName, resolving),
      };
    case 'entries':
      return {
        kind: 'entries',
        key: substituteAliases(rest.key, aliases, resolvedByName, resolving),
        value: substituteAliases(rest.value, aliases, resolvedByName, resolving),
      };
    default:
      throw new Error('never reached');
  }
}

/** Substitute bare generic type parameter names in an AST (single-pass, non-recursive). */
export function substituteTypeParams(
  node: TypeNode,
  paramMap: ReadonlyMap<string, TypeNode>,
): TypeNode {
  if (paramMap.size === 0) {
    return node;
  }
  return replaceTypeParams(node, paramMap);
}

function replaceTypeParams(
  node: TypeNode,
  paramMap: ReadonlyMap<string, TypeNode>,
): TypeNode {
  if (node.kind === 'named' && !node.name.includes('\\')) {
    const mapped = paramMap.get(node.name);
    if (mapped !== undefined) {
      return mapped;
    }
  }
  const sub = (t: TypeNode): TypeNode => replaceTypeParams(t, paramMap);
  switch (node.kind) {
    case 'keyword':
    case 'named':
    case 'literal':
    case 'range':
    case 'unsupported':
    case 'callable':
      return node;
    case 'array':
      return { kind: 'array', value: sub(node.value) };
    case 'union':
      return { kind: 'union', types: node.types.map(sub) };
    case 'intersection':
      return { kind: 'intersection', types: node.types.map(sub) };
    case 'collection':
      return substituteCollection(node, sub);
    case 'shape':
      return {
        kind: 'shape',
        keyword: node.keyword,
        fields: node.fields.map((f) => ({ ...f, value: sub(f.value) })),
        ...(node.rest === undefined ? {} : { rest: replaceRestParams(node.rest, sub) }),
      };
    case 'generic':
      return {
        kind: 'generic',
        name: node.name,
        typeArgs: node.typeArgs.map(sub),
      };
    default:
      throw new Error('never reached');
  }
}

function replaceRestParams(
  rest: ShapeRest,
  sub: (t: TypeNode) => TypeNode,
): ShapeRest {
  switch (rest.kind) {
    case 'any':
      return rest;
    case 'values':
      return { kind: 'values', value: sub(rest.value) };
    case 'entries':
      return { kind: 'entries', key: sub(rest.key), value: sub(rest.value) };
    default:
      throw new Error('never reached');
  }
}

/** Returns alias names referenced as bare `named` nodes in an AST. */
export function namedAliasReferences(
  ast: TypeNode,
  aliasNames: Iterable<string>,
): string[] {
  const aliasSet = new Set(aliasNames);
  const refs = collectNamedAliasReferences(ast, aliasSet);
  return [...refs].toSorted();
}
