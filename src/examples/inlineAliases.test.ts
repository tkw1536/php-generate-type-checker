import { describe, expect, it } from 'vitest';
import type { TypeNode } from '../parser/ast.ts';
import {
  parseCheckerInput,
  type ParsedCheckerEntry,
  type ParsedCheckerEntryOk,
} from '../parser/parseInput.ts';
import { generateExamples } from './generate.ts';
import { generateNonExamples } from './generate.non.ts';
import { astsWithAliasesInlined } from './inlineAliases.ts';
import { unresolvedNamedTypes } from './named.ts';
import { packExamplesPhp } from './pack.ts';

function requireOkEntry(entry: ParsedCheckerEntry): ParsedCheckerEntryOk {
  if (!entry.ok) {
    throw entry.error;
  }
  return entry;
}

function requireAst(ast: TypeNode | null): TypeNode {
  if (ast === null) {
    throw new Error('expected resolved AST');
  }
  return ast;
}

const POST_LIST_DOCBLOCK = `/**
 * @phpstan-type PostSummary array{
 *   id: positive-int,
 *   slug: non-empty-string,
 *   title: string
 * }
 * @phpstan-type PaginationMeta array{
 *   page: positive-int,
 *   perPage: positive-int,
 *   total: int
 * }
 * @phpstan-type PostListResponse array{
 *   posts: list<PostSummary>,
 *   meta: PaginationMeta
 * }
 */`;

function leavesPlainTypesUnchanged(): void {
  const entries = parseCheckerInput('int');
  const first = requireOkEntry(entries[0]);
  expect(astsWithAliasesInlined(entries)).toEqual([first.ast]);
}

function inlinesSiblingAliasesWithoutResolveAliases(): void {
  const entries = parseCheckerInput(POST_LIST_DOCBLOCK);
  const responseIndex = entries.findIndex(
    (e) => e.aliasName === 'PostListResponse',
  );
  const response = requireOkEntry(entries[responseIndex]);
  expect(unresolvedNamedTypes(response.ast, [])).toEqual([
    'PostSummary',
    'PaginationMeta',
  ]);
  expect(generateExamples(response.ast)).toEqual([]);

  const responseAst = requireAst(astsWithAliasesInlined(entries)[responseIndex]);
  expect(unresolvedNamedTypes(responseAst, [])).toEqual([]);
  expect(generateExamples(responseAst).length).toBeGreaterThan(0);
  expect(generateNonExamples(responseAst).length).toBeGreaterThan(0);
  const packed = packExamplesPhp(responseAst);
  expect(packed).toEqual(expect.any(String));
  expect(packed).not.toBe('');
  expect(packed).toContain(
    'array{posts: list<array{id: positive-int, slug: non-empty-string, title: string}>, meta: array{page: positive-int, perPage: positive-int, total: int}}',
  );
}

function returnsNullForFailedEntries(): void {
  const entries = parseCheckerInput(`/**
 * @phpstan-type Good int
 * @phpstan-type Bad array{
 */`);
  const asts = astsWithAliasesInlined(entries);
  expect(asts[0]).toEqual({ kind: 'keyword', keyword: 'int' });
  expect(asts[1]).toBeNull();
}

describe('astsWithAliasesInlined', () => {
  it('leaves plain types unchanged', leavesPlainTypesUnchanged);
  it(
    'inlines sibling aliases without resolveAliases on parse',
    inlinesSiblingAliasesWithoutResolveAliases,
  );
  it(
    'returns null for failed entries while still inlining valid siblings',
    returnsNullForFailedEntries,
  );
});
