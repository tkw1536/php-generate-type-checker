import type { TypeNode } from '../../parser/ast.ts';
import type { GenericAliasParam } from '../../parser/genericAliasParams.ts';
import { substituteTypeParams } from '../../parser/substituteAliases.ts';
import { cannotBuild } from './errors.ts';

/** Concrete definition of a generic `@phpstan-type Name<...>` alias for instantiation. */
export type GenericAliasDef = {
  readonly name: string;
  readonly params: readonly GenericAliasParam[];
  readonly ast: TypeNode;
};

/** Instantiate a generic alias body with concrete type arguments and defaults. */
export function instantiateGenericAliasAst(
  node: Extract<TypeNode, { kind: 'generic' }>,
  def: GenericAliasDef,
): TypeNode {
  const requiredCount = def.params.filter(
    (p) => p.defaultType === undefined,
  ).length;
  if (node.typeArgs.length < requiredCount || node.typeArgs.length > def.params.length) {
    const expected =
      requiredCount === def.params.length
        ? String(requiredCount)
        : `${requiredCount}–${def.params.length}`;
    cannotBuild(
      node,
      `Generic @phpstan-type alias "${def.name}" expects ${expected} type argument(s), got ${node.typeArgs.length}`,
    );
  }

  const paramMap = new Map<string, TypeNode>();
  for (const [index, param] of def.params.entries()) {
    const provided = node.typeArgs[index];
    if (provided !== undefined) {
      paramMap.set(param.name, provided);
    } else if (param.defaultType !== undefined) {
      paramMap.set(param.name, substituteTypeParams(param.defaultType, paramMap));
    }
  }
  return substituteTypeParams(def.ast, paramMap);
}
