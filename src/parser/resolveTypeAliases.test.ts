import { describe, expect, it } from 'vitest';
import { parseType } from './index.ts';
import type { TypeNode } from './ast.ts';
import {
  hasPhpstanTypeAliases,
  parseCheckerInput,
  type ParsedCheckerEntry,
} from './parseInput.ts';
import { namedAliasReferences } from "./substituteAliases.ts";

function aliasNames(defs: readonly ParsedCheckerEntry[]): string[] {
  return defs
    .map((d) => d.aliasName)
    .filter((name): name is string => name !== null);
}

function expectShape(
  node: TypeNode,
): Extract<TypeNode, { kind: 'shape' }> {
  expect(node.kind).toBe('shape');
  if (node.kind !== 'shape') {
    throw new Error('expected shape');
  }
  return node;
}

function expectIntersection(
  node: TypeNode,
): Extract<TypeNode, { kind: 'intersection' }> {
  expect(node.kind).toBe('intersection');
  if (node.kind !== 'intersection') {
    throw new Error('expected intersection');
  }
  return node;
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

const ANNOTATION_DOCBLOCK = `/**
 * @phpstan-type AnnotationBody \\stdClass&object{
 *   elements: list<\\DOMElement>,
 *   context?: mixed
 * }
 * @phpstan-type AnnotationTarget \\stdClass&object{
 *   ref?: list<string>,
 *   type?: string
 * }
 * @phpstan-type AnnotationInput \\stdClass&object{
 *   id?: string,
 *   body: AnnotationBody,
 *   target?: AnnotationTarget,
 *   certainty?: string
 * }
 * @phpstan-type Annotation \\stdClass&object{
 *   id?: string,
 *   body: AnnotationBody,
 *   target: AnnotationTarget,
 *   certainty?: string
 * }
 */`;

const FORWARD_REF_DOCBLOCK = `/**
 * @phpstan-type Outer array{inner: Inner}
 * @phpstan-type Inner int
 */`;

function expectOkEntry(
  defs: readonly ParsedCheckerEntry[],
  name: string,
): Extract<ParsedCheckerEntry, { readonly ok: true }> {
  const entry = defs.find((d) => d.aliasName === name);
  expect(entry?.ok).toBe(true);
  if (entry === undefined || !entry.ok) {
    throw new Error(`Expected valid alias ${name}`);
  }
  return entry;
}

function keepsForwardAliasReferencesAsNamed(): void {
  const defs = parseCheckerInput(FORWARD_REF_DOCBLOCK);
  expect(defs).toHaveLength(2);
  expect(hasPhpstanTypeAliases(defs)).toBe(true);
  const outer = expectOkEntry(defs, 'Outer');
  expect(namedAliasReferences(outer.ast, aliasNames(defs))).toEqual(['Inner']);
  expect(outer.ast).toEqual(parseType('array{inner: Inner}'));
}

function inlinesAliasCrossReferencesWhenResolveAliases(): void {
  const defs = parseCheckerInput(FORWARD_REF_DOCBLOCK, {
    resolveAliases: true,
  });
  const outer = expectOkEntry(defs, 'Outer');
  expect(namedAliasReferences(outer.ast, aliasNames(defs))).toEqual([]);
  expect(outer.ast).toEqual(parseType('array{inner: int}'));
}

function keepsPostListCrossReferencesAsNamed(): void {
  const defs = parseCheckerInput(POST_LIST_DOCBLOCK);
  const response = expectOkEntry(defs, 'PostListResponse');
  expect(namedAliasReferences(response.ast, aliasNames(defs))).toEqual([
    'PaginationMeta',
    'PostSummary',
  ]);
  const shape = expectShape(response.ast);
  const postsField = shape.fields.find((f) => f.key === 'posts');
  expect(postsField?.value).toEqual({
    kind: 'collection',
    keyword: 'list',
    value: { kind: 'named', name: 'PostSummary' },
  });
}

function keepsAnnotationAliasReferencesAsNamed(): void {
  const defs = parseCheckerInput(ANNOTATION_DOCBLOCK);
  const input = expectOkEntry(defs, 'AnnotationInput');
  expect(namedAliasReferences(input.ast, aliasNames(defs))).toEqual([
    'AnnotationBody',
    'AnnotationTarget',
  ]);
  const intersection = expectIntersection(input.ast);
  const shapeNode = expectShape(intersection.types[1]);
  const bodyField = shapeNode.fields.find((f) => f.key === 'body');
  expect(bodyField?.value).toEqual({
    kind: 'named',
    name: 'AnnotationBody',
  });
}

function preservesRealClassNamesWithLeadingBackslash(): void {
  const defs = parseCheckerInput(ANNOTATION_DOCBLOCK);
  const body = expectOkEntry(defs, 'AnnotationBody');
  const intersection = expectIntersection(body.ast);
  expect(intersection.types[0]).toEqual({
    kind: 'named',
    name: '\\stdClass',
  });
  const shapeNode = expectShape(intersection.types[1]);
  const elementsField = shapeNode.fields.find((f) => f.key === 'elements');
  expect(elementsField?.value).toEqual({
    kind: 'collection',
    keyword: 'list',
    value: { kind: 'named', name: '\\DOMElement' },
  });
}

function expectFailedEntry(
  entry: ParsedCheckerEntry,
): Extract<ParsedCheckerEntry, { readonly ok: false }> {
  expect(entry.ok).toBe(false);
  if (entry.ok) {
    throw new Error('expected failed entry');
  }
  return entry;
}

function recordsCircularAliasReferencesPerEntry(): void {
  const source = `/**
 * @phpstan-type A B
 * @phpstan-type B A
 * @phpstan-type Good int
 */`;
  const defs = parseCheckerInput(source);
  expect(defs).toHaveLength(3);
  const first = expectFailedEntry(defs[0]);
  const second = expectFailedEntry(defs[1]);
  expect(defs[2].ok).toBe(true);
  const callSiteInA =
    source.indexOf('@phpstan-type A B') + '@phpstan-type A '.length;
  const callSiteInB =
    source.indexOf('@phpstan-type B A') + '@phpstan-type B '.length;
  expect(first.error).toEqual(
    expect.objectContaining({
      name: 'TypeAliasResolveError',
      pos: callSiteInA,
    }),
  );
  expect(second.error).toEqual(
    expect.objectContaining({
      name: 'TypeAliasResolveError',
      pos: callSiteInB,
    }),
  );
}

function recordsSelfReferentialAliasAtReference(): void {
  const source = '/** @phpstan-type Referential Referential */';
  const defs = parseCheckerInput(source);
  expect(defs).toHaveLength(1);
  const failed = expectFailedEntry(defs[0]);
  expect(failed.error).toEqual(
    expect.objectContaining({
      name: 'TypeAliasResolveError',
      pos: source.lastIndexOf('Referential'),
    }),
  );
}

function attributesParseErrorsToAliasIndex(): void {
  const defs = parseCheckerInput(`/**
 * @phpstan-type Good int
 * @phpstan-type Bad array{
 */`);
  expect(defs).toHaveLength(2);
  expect(defs[0].ok).toBe(true);
  const failed = expectFailedEntry(defs[1]);
  expect(failed.error).toEqual(expect.objectContaining({ expressionIndex: 1 }));
}

describe('parseCheckerInput aliases', () => {
  it(
    'keeps forward alias references as named nodes',
    keepsForwardAliasReferencesAsNamed,
  );
  it(
    'inlines alias cross-references when resolveAliases is true',
    inlinesAliasCrossReferencesWhenResolveAliases,
  );
  it(
    'keeps post list cross-references as named nodes',
    keepsPostListCrossReferencesAsNamed,
  );
  it(
    'keeps annotation alias references as named nodes inside intersection shapes',
    keepsAnnotationAliasReferencesAsNamed,
  );
  it(
    'preserves real class names with leading backslash',
    preservesRealClassNamesWithLeadingBackslash,
  );
  it(
    'records circular alias references per entry without failing unrelated aliases',
    recordsCircularAliasReferencesPerEntry,
  );
  it(
    'records self-referential alias at the reference call site',
    recordsSelfReferentialAliasAtReference,
  );
  it('attributes parse errors to alias index', attributesParseErrorsToAliasIndex);
});
