/**
 * Pure IR expression → PHP text / multiline layout helpers.
 */
import type { Arg, Expr } from '../ir/types.ts';
import { type PhpLine, line, shiftLines } from './context.ts';
import { renderValueRef } from './refs.ts';

export type RenderPhpOptions = {
  /** When true, `call_checker` prints as `self::Name(...)`. */
  readonly useSelfCalls?: boolean;
  /** IR temp id → PHP name from {@link assignTempNames}. */
  readonly tempNames?: ReadonlyMap<number, string>;
  /** Optional callee rename map (e.g. single-entry `mainFunctionName` override). */
  readonly renameCalls?: ReadonlyMap<string, string>;
};

/** PHP scalar keywords in generated checker output. */
export function renderPhpScalarLiteral(value: string): string {
  switch (value) {
    case 'true':
      return 'true';
    case 'false':
      return 'false';
    case 'null':
      return 'null';
    default:
      return value;
  }
}

export function isLeaf(expr: Expr): boolean {
  switch (expr.kind) {
    case 'bool':
    case 'call':
    case 'bin':
    case 'instanceof':
    case 'call_checker':
      return true;
    case 'not':
      return isLeaf(expr.expr);
    case 'and':
    case 'or':
      return false;
    default:
      return true;
  }
}

export function preferMultiline(expr: Expr): boolean {
  switch (expr.kind) {
    case 'and':
    case 'or':
      // 2 leaf operands stay one line; 3+ or any nested junction wrap.
      return (
        expr.exprs.length >= 3 || expr.exprs.some((e) => !isLeaf(e))
      );
    case 'not':
      return preferMultiline(expr.expr);
    case 'bin':
    case 'bool':
    case 'call':
    case 'call_checker':
    case 'instanceof':
      return false;
    default:
      throw new Error('never reached');
  }
}

function appendTrailingOperator(
  lines: readonly PhpLine[],
  suffix: string,
): PhpLine[] {
  if (lines.length === 0) {
    return [...lines];
  }
  const last = lines.at(-1);
  if (last === undefined) {
    return [...lines];
  }
  return [
    ...lines.slice(0, -1),
    { depth: last.depth, text: last.text + suffix },
  ];
}

function renderOperand(expr: Expr, opts: RenderPhpOptions): string {
  const text = renderExpr(expr, opts);
  return isLeaf(expr) ? text : `(${text})`;
}

function renderArg(arg: Arg, opts: RenderPhpOptions): string {
  switch (arg.kind) {
    case 'ref':
      return renderValueRef(arg.ref, opts.tempNames);
    case 'literal':
      return renderPhpScalarLiteral(arg.value);
    case 'call': {
      if (arg.name === '' && arg.args.length === 1) {
        return renderArg(arg.args[0], opts);
      }
      const args = arg.args.map((a) => renderArg(a, opts)).join(', ');
      return `${arg.name}(${args})`;
    }
    default:
      return '';
  }
}

export function renderExpr(expr: Expr, opts: RenderPhpOptions = {}): string {
  switch (expr.kind) {
    case 'bool':
      return expr.value ? 'true' : 'false';
    case 'not': {
      const child = expr.expr;
      if (
        child.kind === 'bin' &&
        child.op === '!==' &&
        child.right.kind === 'literal' &&
        child.right.value === '[]'
      ) {
        return renderExpr(
          { kind: 'bin', op: '===', left: child.left, right: child.right },
          opts,
        );
      }
      const inner = renderExpr(child, opts);
      if (child.kind === 'bin' || !isLeaf(child)) {
        return `!(${inner})`;
      }
      return `!${inner}`;
    }
    case 'and':
      return expr.exprs.map((e) => renderOperand(e, opts)).join(' && ');
    case 'or':
      return expr.exprs.map((e) => renderOperand(e, opts)).join(' || ');
    case 'call': {
      if (expr.name === '' && expr.args.length === 1) {
        return renderArg(expr.args[0], opts);
      }
      const args = expr.args.map((a) => renderArg(a, opts)).join(', ');
      return `${expr.name}(${args})`;
    }
    case 'bin':
      return `${renderArg(expr.left, opts)} ${expr.op} ${renderArg(expr.right, opts)}`;
    case 'instanceof':
      return `${renderArg(expr.subject, opts)} instanceof ${expr.className}`;
    case 'call_checker': {
      const path = renderValueRef(expr.subject, opts.tempNames);
      const target = opts.renameCalls?.get(expr.name) ?? expr.name;
      const name = opts.useSelfCalls === true ? `self::${target}` : target;
      return `${name}(${path})`;
    }
    default:
      return 'false';
  }
}

/** Operand of a multiline &&/|| chain; nested compounds get their own `( … )`. */
function renderCompoundOperandLines(
  expr: Expr,
  depth: number,
  opts: RenderPhpOptions,
): PhpLine[] {
  if (isLeaf(expr)) {
    return [line(depth, renderExpr(expr, opts))];
  }
  // Caller already wraps; avoid a second `( … )` from groupParens.
  const inner = renderExprLayout(expr, depth, opts, false);
  if (inner.length === 1) {
    return [line(depth, `(${inner[0].text})`)];
  }
  return [
    line(depth, '('),
    ...shiftLines(1, inner),
    line(depth, ')'),
  ];
}

export function renderJunctionLines(
  expr: Extract<Expr, { kind: 'and' }> | Extract<Expr, { kind: 'or' }>,
  depth: number,
  opts: RenderPhpOptions,
  groupParens: boolean,
): PhpLine[] {
  const suffix = expr.kind === 'and' ? ' &&' : ' ||';
  let lines: PhpLine[] = groupParens ? [line(depth, '(')] : [];
  const partDepth = groupParens ? depth + 1 : depth;

  for (let i = 0; i < expr.exprs.length; i++) {
    if (i > 0) {
      lines = appendTrailingOperator(lines, suffix);
    }
    const e = expr.exprs[i];
    if (isLeaf(e)) {
      lines.push(line(partDepth, renderExpr(e, opts)));
    } else {
      lines.push(...renderCompoundOperandLines(e, partDepth, opts));
    }
  }

  if (groupParens) {
    lines.push(line(depth, ')'));
  }
  return lines;
}

/**
 * @param groupParens Extra `( … )` around a compound &&/|| (omit inside `if (` or `!(`).
 */
export function renderExprLayout(
  expr: Expr,
  depth: number,
  opts: RenderPhpOptions,
  groupParens = true,
): PhpLine[] {
  switch (expr.kind) {
    case 'bool':
    case 'call':
    case 'bin':
    case 'instanceof':
    case 'call_checker':
      return [line(depth, renderExpr(expr, opts))];
    case 'not': {
      if (!preferMultiline(expr.expr)) {
        return [line(depth, renderExpr(expr, opts))];
      }
      return [
        line(depth, '!('),
        ...renderExprLayout(expr.expr, depth + 1, opts, false),
        line(depth, ')'),
      ];
    }
    case 'and':
    case 'or':
      if (expr.exprs.length === 1) {
        return renderExprLayout(expr.exprs[0], depth, opts, groupParens);
      }
      if (expr.exprs.every(isLeaf)) {
        return renderJunctionLines(expr, depth, opts, false);
      }
      return renderJunctionLines(expr, depth, opts, groupParens);
    default:
      return [line(depth, renderExpr(expr, opts))];
  }
}
