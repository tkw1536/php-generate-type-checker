import type { TypeNode } from '../../parser/ast.ts';
import type { Block, Stmt, ValueRef } from '../ir/types.ts';
import {
  binExpr,
  boolLit,
  callExpr,
  failIfStmt,
  literalArg,
  refArg,
} from '../ir/index.ts';
import {
  isIterableKeyword,
  isListKeyword,
  isNonEmptyKeyword,
} from './ast/collection.ts';
import { isMixed, isNever } from './ast/classify.ts';
import { cannotBuild } from './errors.ts';
import type { EmitCtx } from './emitCtx.ts';
import {
  type EmitOptions,
  listElementType,
  stripTrailingTrueReturn,
} from './helpers.ts';

export function emitCollection(
  ctx: EmitCtx,
  node: Extract<TypeNode, { kind: 'collection' }>,
  subject: ValueRef,
  opts: EmitOptions,
): Block {
  rejectParameterizedIterable(node);

  if (isListKeyword(node.keyword)) {
    return emitList(ctx, node, subject);
  }
  if (isIterableKeyword(node.keyword) && !('key' in node)) {
    return emitBareIterable(node, subject);
  }
  if ('key' in node) {
    return emitKeyedEntries(ctx, node, subject);
  }
  return emitHomogeneousArray(ctx, node, subject, opts);
}

function rejectParameterizedIterable(
  node: Extract<TypeNode, { kind: 'collection' }>,
): void {
  if (isIterableKeyword(node.keyword) && 'key' in node) {
    cannotBuild(
      node,
      'Cannot generate a runtime check for parameterized iterable: validating keys or elements would require foreach iteration and is not side-effect-free',
    );
  }
  if ('value' in node && isIterableKeyword(node.keyword)) {
    cannotBuild(
      node,
      'Cannot generate a runtime check for parameterized iterable: validating keys or elements would require foreach iteration and is not side-effect-free',
    );
  }
}

export function emitPostfixArray(
  ctx: EmitCtx,
  node: Extract<TypeNode, { kind: 'array' }>,
  subject: ValueRef,
): Block {
  if (isNever(node.value)) {
    return [failIfStmt(binExpr('===', refArg(subject), literalArg('[]')))];
  }

  const out: Stmt[] = [
    failIfStmt(callExpr('is_array', [refArg(subject)])),
  ];

  if (node.value.kind === 'keyword' && node.value.keyword === 'mixed') {
    return out;
  }

  const valueRef = ctx.freshVar();
  const body = ctx.checkInValueLoop(node.value, valueRef);
  out.push(pushForeach(subject, valueRef, null, body));
  return out;
}

function emitList(
  ctx: EmitCtx,
  node: Extract<TypeNode, { kind: 'collection' }>,
  subject: ValueRef,
): Block {
  const nonEmpty = isNonEmptyKeyword(node.keyword);

  const element = listElementType(node);
  if (isNever(element)) {
    if (nonEmpty) {
      return [failIfStmt(boolLit(false))];
    }
    return [
      failIfStmt(binExpr('!==', refArg(subject), literalArg('[]'))),
    ];
  }

  const out = [...ctx.listGuards(subject, nonEmpty)];

  if (element.kind === 'keyword' && element.keyword === 'mixed') {
    return out;
  }

  const valueRef = ctx.freshVar();
  const body = ctx.checkInValueLoop(element, valueRef);
  out.push(pushForeach(subject, valueRef, null, body));
  return out;
}

function emitBareIterable(
  node: Extract<TypeNode, { kind: 'collection' }>,
  subject: ValueRef,
): Block {
  const nonEmpty = isNonEmptyKeyword(node.keyword);
  const out: Stmt[] = [
    failIfStmt(callExpr('is_iterable', [refArg(subject)])),
  ];
  if (nonEmpty) {
    out.push(
      failIfStmt(binExpr('!==', refArg(subject), literalArg('[]'))),
    );
  }
  return out;
}

function emitKeyedEntries(
  ctx: EmitCtx,
  node: Extract<
    TypeNode,
    { kind: 'collection'; key: TypeNode; value: TypeNode }
  >,
  subject: ValueRef,
): Block {
  const isClassStringMap = node.keyword === 'class-string-map';
  const keyType: TypeNode = isClassStringMap
    ? { kind: 'generic', name: 'class-string', typeArgs: [node.key] }
    : node.key;
  return emitForeachKeyed(
    ctx,
    subject,
    keyType,
    node.value,
    isNonEmptyKeyword(node.keyword),
    false,
    node.keyTemplate,
    isClassStringMap,
  );
}

function emitHomogeneousArray(
  ctx: EmitCtx,
  node: Extract<TypeNode, { kind: 'collection'; value: TypeNode }>,
  subject: ValueRef,
  opts: EmitOptions,
): Block {
  const nonEmpty = isNonEmptyKeyword(node.keyword);
  if (isNever(node.value)) {
    if (nonEmpty) {
      return [failIfStmt(boolLit(false))];
    }
    const emptyCheck = opts.insideShapeField
      ? binExpr('!==', refArg(subject), literalArg('[]'))
      : binExpr('===', refArg(subject), literalArg('[]'));
    return [failIfStmt(emptyCheck)];
  }

  if (isMixed(node.value)) {
    return [...ctx.arrayGuards(subject, nonEmpty, false)];
  }

  return [
    ...ctx.arrayGuards(subject, nonEmpty, false),
    ...emitForeachKeyed(ctx, subject, null, node.value, nonEmpty, true),
  ];
}

function emitForeachKeyed(
  ctx: EmitCtx,
  subject: ValueRef,
  key: TypeNode | null,
  value: TypeNode,
  nonEmpty: boolean,
  skipGuards: boolean,
  keyTemplate?: string,
  isClassStringMap = false,
): Block {
  const out: Stmt[] = [];
  if (!skipGuards) {
    out.push(...ctx.arrayGuards(subject, nonEmpty, false));
  }

  const valueRef = ctx.freshVar();
  const needKeyVar =
    keyTemplate !== undefined || (key !== null && !isMixed(key));
  const keyRef = needKeyVar ? ctx.freshVar() : null;
  const body: Stmt[] = [];

  if (keyRef !== null && key !== null && !isMixed(key)) {
    body.push(failIfStmt(ctx.booleanForType(key, keyRef)));
  }
  if (!isMixed(value)) {
    const valueBody =
      keyTemplate !== undefined && keyRef !== null
        ? ctx.withKeyTemplate(
            keyTemplate,
            { keyRef, isClassStringMap },
            () => ctx.checkInValueLoop(value, valueRef),
          )
        : ctx.checkInValueLoop(value, valueRef);
    body.push(...valueBody);
  }
  out.push(pushForeach(subject, valueRef, keyRef, body));
  return out;
}

function tempVarId(ref: ValueRef): number {
  if (ref.kind !== 'variable') {
    throw new Error('expected variable ValueRef from freshVar()');
  }
  return ref.id;
}

function pushForeach(
  iterable: ValueRef,
  valueRef: ValueRef,
  keyRef: ValueRef | null,
  body: Block,
): Stmt {
  return {
    kind: 'foreach',
    iterable,
    keyVar: keyRef === null ? null : tempVarId(keyRef),
    valueVar: tempVarId(valueRef),
    body: stripTrailingTrueReturn(body),
  };
}
