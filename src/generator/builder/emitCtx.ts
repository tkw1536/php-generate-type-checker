import type { TypeNode } from '../../parser/ast.ts';
import type { Block, Expr, Stmt, ValueRef } from '../ir/types.ts';
import type { EmitOptions } from './helpers.ts';

/** Runtime binding for an array-key template variable (`array<T of Bound, V>` / `class-string-map<T of X, V>`). */
export type KeyTemplateBinding = {
  readonly keyRef: ValueRef;
  readonly isClassStringMap: boolean;
};

/** Result of resolving a `generic` node against defined generic `@phpstan-type` aliases. */
export type ResolvedGenericAlias =
  | { readonly kind: 'inline'; readonly ast: TypeNode }
  | { readonly kind: 'program'; readonly name: string };

/** Shared builder context for emit helpers (mutual recursion via ctx). */
export type EmitCtx = {
  readonly aliasCheckerByName?: ReadonlyMap<string, string>;
  readonly getKeyTemplate: (name: string) => KeyTemplateBinding | undefined;
  readonly withKeyTemplate: (
    name: string,
    binding: KeyTemplateBinding,
    fn: () => Block,
  ) => Block;
  readonly resolveGenericAlias: (
    node: Extract<TypeNode, { kind: 'generic' }>,
  ) => ResolvedGenericAlias | null;
  readonly freshVar: () => ValueRef;
  readonly getOrEmitProgram: (type: TypeNode) => string;
  readonly emitStatements: (
    type: TypeNode,
    subject: ValueRef,
    opts: EmitOptions,
  ) => Block;
  readonly booleanForType: (type: TypeNode, subject: ValueRef) => Expr;
  readonly booleanAtoms: (
    type: TypeNode,
    subject: ValueRef,
  ) => readonly Expr[];
  readonly checkShapeField: (type: TypeNode, fieldRef: ValueRef) => Block;
  readonly checkInValueLoop: (type: TypeNode, valueRef: ValueRef) => Block;
  readonly listGuards: (subject: ValueRef, nonEmpty: boolean) => Stmt[];
  readonly arrayGuards: (
    subject: ValueRef,
    nonEmpty: boolean,
    iterable: boolean,
  ) => Stmt[];
};
