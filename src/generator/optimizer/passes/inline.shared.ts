import type { CheckerIR, CheckerProgram, Expr } from '../../ir/types.ts';
import {
  collectCallCheckerNames,
  substituteExpr,
} from '../../ir/substitute.ts';
import { exprRewrite } from '../trace/rewrite.ts';
import type { ExprRewrite } from '../trace/types.ts';

export function isSingleReturn(
  program: CheckerProgram,
): program is CheckerProgram & {
  body: [{ kind: 'return'; expr: Expr }];
} {
  return program.body.length === 1 && program.body[0].kind === 'return';
}

export function getCallee(ir: CheckerIR, name: string): CheckerProgram | null {
  return ir.programs[name] ?? null;
}

function wouldRecurse(
  callee: CheckerProgram,
  currentProgram: string,
  ir: CheckerIR,
): boolean {
  const visited = new Set<string>();
  const stack = [...collectCallCheckerNames(callee.body)];
  while (stack.length > 0) {
    const nextName = stack.pop()!;
    if (nextName === currentProgram) {
      return true;
    }
    if (visited.has(nextName)) {
      continue;
    }
    visited.add(nextName);
    const nextProgram = ir.programs[nextName];
    if (nextProgram !== undefined) {
      for (const ref of collectCallCheckerNames(nextProgram.body)) {
        stack.push(ref);
      }
    }
  }
  return false;
}

export function canInline(
  calleeName: string,
  callee: CheckerProgram,
  currentProgram: string,
  ir: CheckerIR,
): boolean {
  if (calleeName === currentProgram) {
    return false;
  }
  if (ir.entries.includes(calleeName)) {
    return false;
  }
  if (wouldRecurse(callee, currentProgram, ir)) {
    return false;
  }
  return true;
}

export function inlineCallCheckerExpr(
  expr: Extract<Expr, { kind: 'call_checker' }>,
  ir: CheckerIR,
  programName: string,
): ExprRewrite | null {
  const callee = getCallee(ir, expr.name);
  if (callee === null || !canInline(expr.name, callee, programName, ir)) {
    return null;
  }
  if (!isSingleReturn(callee)) {
    return null;
  }
  const next = substituteExpr(callee.body[0].expr, expr.subject);
  return exprRewrite('inline.substitute', expr, next, [], {
    kind: 'inline',
    callee: expr.name,
  });
}

export function findFirstCallChecker(
  exprs: readonly Expr[],
): { index: number; call: Extract<Expr, { kind: 'call_checker' }> } | null {
  for (let i = 0; i < exprs.length; i++) {
    const e = exprs[i];
    if (e.kind === 'call_checker') {
      return { index: i, call: e };
    }
  }
  return null;
}
