import type { TypeNode } from './ast.ts';
import { formatType } from './format.ts';
import { parseType } from './index.ts';
import { ParseError } from './parseError.ts';

/** Parsed generic type parameter on a `@phpstan-type Name<...>` declaration. */
export type GenericAliasParam = {
  readonly name: string;
  readonly bound?: TypeNode;
  readonly defaultType?: TypeNode;
};

const PARAM_NAME_RE = /^([A-Za-z_][A-Za-z0-9_]*)(.*)$/su;

/**
 * Split a balanced `<...>` generic parameter prefix off `rest`, returning the
 * raw inner parameter text and the remaining text after `>`.
 */
export function splitLeadingGenericParams(
  rest: string,
  basePos: number,
): {
  readonly rawParams: string;
  readonly after: string;
  readonly afterOffset: number;
} | null {
  if (!rest.startsWith('<')) {
    return null;
  }
  let angle = 0;
  let brace = 0;
  let paren = 0;
  for (let i = 0; i < rest.length; i++) {
    const ch = rest[i];
    if (ch === '<') angle++;
    else if (ch === '>') {
      angle--;
      if (angle === 0 && brace === 0 && paren === 0) {
        return {
          rawParams: rest.slice(1, i),
          after: rest.slice(i + 1),
          afterOffset: i + 1,
        };
      }
    } else if (ch === '{') brace++;
    else if (ch === '}') brace--;
    else if (ch === '(') paren++;
    else if (ch === ')') paren--;
  }
  throw new ParseError('Unterminated generic parameter list in @phpstan-type', basePos);
}

/** Parse the inner text of `<T1 [of Bound] [= Default], ...>` into typed parameters. */
export function parseGenericAliasParams(
  rawParams: string,
  basePos: number,
): readonly GenericAliasParam[] {
  const segments = splitTopLevel(rawParams, ',');
  if (segments.length === 0 || (segments.length === 1 && segments[0].text.trim() === '')) {
    throw new ParseError('Expected at least one generic type parameter', basePos);
  }
  const seen = new Set<string>();
  return segments.map((seg) => {
    const param = parseOneParam(seg.text, basePos + seg.offset);
    if (seen.has(param.name)) {
      throw new ParseError(
        `Duplicate generic type parameter "${param.name}"`,
        basePos + seg.offset,
      );
    }
    seen.add(param.name);
    return param;
  });
}

function parseOneParam(raw: string, basePos: number): GenericAliasParam {
  const lead = raw.length - raw.trimStart().length;
  const trimmed = raw.trim();
  const match = PARAM_NAME_RE.exec(trimmed);
  if (match === null) {
    throw new ParseError(`Invalid generic type parameter "${trimmed}"`, basePos + lead);
  }
  const name = match[1];
  const tail = match[2];
  const tailPos = basePos + lead + name.length;

  const eqIdx = findTopLevelChar(tail, '=');
  const beforeEq = eqIdx >= 0 ? tail.slice(0, eqIdx) : tail;
  const defaultPart = eqIdx >= 0 ? tail.slice(eqIdx + 1) : undefined;

  const bound = parseOptionalBound(beforeEq, tailPos);
  const defaultType =
    defaultPart === undefined
      ? undefined
      : parseSubType(defaultPart, tailPos + eqIdx + 1);

  return {
    name,
    ...(bound === undefined ? {} : { bound }),
    ...(defaultType === undefined ? {} : { defaultType }),
  };
}

function parseOptionalBound(beforeEq: string, basePos: number): TypeNode | undefined {
  const trimmed = beforeEq.trim();
  if (trimmed === '') {
    return undefined;
  }
  const ofMatch = /^of\s+(.*)$/isu.exec(trimmed);
  if (ofMatch === null) {
    throw new ParseError(
      `Expected "of <Bound>" or "= <Default>", got "${trimmed}"`,
      basePos,
    );
  }
  return parseSubType(ofMatch[1], basePos + beforeEq.indexOf(ofMatch[1]));
}

function parseSubType(raw: string, basePos: number): TypeNode {
  const lead = raw.length - raw.trimStart().length;
  const trimmed = raw.trim();
  if (trimmed === '') {
    throw new ParseError('Expected type expression in generic parameter', basePos + lead);
  }
  try {
    return parseType(trimmed);
  } catch (err) {
    if (err instanceof ParseError) {
      throw new ParseError(err.message, basePos + lead + err.pos);
    }
    throw err;
  }
}

function splitTopLevel(
  input: string,
  sep: string,
): { readonly text: string; readonly offset: number }[] {
  const out: { readonly text: string; readonly offset: number }[] = [];
  let angle = 0;
  let brace = 0;
  let paren = 0;
  let start = 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '<') angle++;
    else if (ch === '>') angle--;
    else if (ch === '{') brace++;
    else if (ch === '}') brace--;
    else if (ch === '(') paren++;
    else if (ch === ')') paren--;
    else if (ch === sep && angle === 0 && brace === 0 && paren === 0) {
      out.push({ text: input.slice(start, i), offset: start });
      start = i + 1;
    }
  }
  out.push({ text: input.slice(start), offset: start });
  return out;
}

function findTopLevelChar(input: string, target: string): number {
  let angle = 0;
  let brace = 0;
  let paren = 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '<') angle++;
    else if (ch === '>') angle--;
    else if (ch === '{') brace++;
    else if (ch === '}') brace--;
    else if (ch === '(') paren++;
    else if (ch === ')') paren--;
    else if (ch === target && angle === 0 && brace === 0 && paren === 0) {
      return i;
    }
  }
  return -1;
}

/** Format generic alias parameters back into `<T1 of Bound = Default, ...>`. */
export function formatGenericAliasParams(
  params: readonly GenericAliasParam[],
): string {
  if (params.length === 0) {
    return '';
  }
  const parts = params.map((param) => {
    let text = param.name;
    if (param.bound !== undefined) {
      text += ` of ${formatType(param.bound)}`;
    }
    if (param.defaultType !== undefined) {
      text += ` = ${formatType(param.defaultType)}`;
    }
    return text;
  });
  return `<${parts.join(', ')}>`;
}
