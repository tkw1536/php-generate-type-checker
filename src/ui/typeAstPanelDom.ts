import type { ExampleAliasContext } from '../examples/inlineAliases.ts';
import type { TypeNode } from '../parser/ast.ts';
import type {
  ParsedCheckerEntry,
  ParsedCheckerEntryOk,
} from '../parser/parseInput.ts';
import {
  applyExpansionState,
  collectExpansionState,
} from './jsonTreeExpand.ts';
import { renderJsonTree } from './jsonTreeView.ts';
import { astHasExampleValues } from './typeAstExamples.ts';

/** Selectable leaf under a parsed type group. */
export type TypeAstLeaf = 'source' | 'ast' | 'examples' | 'error';

export type TypeAstSelection = {
  readonly entryIndex: number;
  readonly leaf: TypeAstLeaf;
};

/** Source + Error for parse-failed entries; Source / AST (+ optional Examples) for valid entries. */
export function leavesForEntry(
  entry: ParsedCheckerEntry,
  examplesAst: TypeNode | null,
  aliasContext?: ExampleAliasContext,
): readonly TypeAstLeaf[] {
  if (!entry.ok) {
    return ['source', 'error'];
  }
  if (examplesAst === null || !astHasExampleValues(examplesAst, aliasContext)) {
    return ['source', 'ast'];
  }
  return ['source', 'ast', 'examples'];
}

function leafLabel(leaf: TypeAstLeaf): string {
  switch (leaf) {
    case 'source':
      return 'Source';
    case 'ast':
      return 'AST';
    case 'examples':
      return 'Examples';
    case 'error':
      return 'Error';
    default:
      throw new Error('never reached');
  }
}

function selectionEquals(a: TypeAstSelection, b: TypeAstSelection): boolean {
  return a.entryIndex === b.entryIndex && a.leaf === b.leaf;
}

function appendCollapseSpacer(row: HTMLElement): void {
  const spacer = document.createElement('span');
  spacer.className = 'type-ast-collapse-spacer';
  spacer.setAttribute('aria-hidden', 'true');
  row.append(spacer);
}

function appendLeafButton(
  row: HTMLElement,
  leaf: TypeAstLeaf,
  selected: TypeAstSelection,
  entryIndex: number,
  onSelect: (selection: TypeAstSelection) => void,
): void {
  const item = document.createElement('button');
  item.type = 'button';
  item.className = 'type-ast-item type-ast-item--nested';
  item.setAttribute('role', 'option');
  const selection: TypeAstSelection = { entryIndex, leaf };
  const active = selectionEquals(selection, selected);
  item.classList.toggle('active', active);
  item.setAttribute('aria-selected', active ? 'true' : 'false');
  item.tabIndex = active ? 0 : -1;
  item.textContent = leafLabel(leaf);
  item.addEventListener('click', () => {
    onSelect(selection);
  });
  row.append(item);
}

export function renderTypeList(
  entries: readonly ParsedCheckerEntry[],
  examplesAsts: readonly (TypeNode | null)[],
  selected: TypeAstSelection,
  failedIndices: ReadonlySet<number>,
  labelFor: (entry: ParsedCheckerEntry) => string,
  onSelect: (selection: TypeAstSelection) => void,
  aliasContext?: ExampleAliasContext,
): HTMLElement {
  const root = document.createElement('div');
  root.className = 'type-ast-list';
  root.setAttribute('role', 'listbox');
  root.setAttribute('aria-label', 'Parsed types');

  for (const [entryIndex, entry] of entries.entries()) {
    const hasError = !entry.ok || failedIndices.has(entryIndex);
    const heading = document.createElement('div');
    heading.className = hasError
      ? 'type-ast-group type-ast-group--error'
      : 'type-ast-group';
    heading.textContent = labelFor(entry);
    if (hasError) {
      const badge = document.createElement('span');
      badge.className = 'type-ast-error-badge';
      badge.setAttribute(
        'aria-label',
        entry.ok ? 'Did not generate a checker' : 'Parse error',
      );
      badge.title = entry.ok ? 'Did not generate a checker' : 'Parse error';
      badge.textContent = '!';
      heading.append(badge);
    }
    root.append(heading);

    for (const leaf of leavesForEntry(
      entry,
      examplesAsts[entryIndex] ?? null,
      aliasContext,
    )) {
      const row = document.createElement('div');
      row.className = 'type-ast-item-row type-ast-item-row--nested';
      appendCollapseSpacer(row);
      appendLeafButton(row, leaf, selected, entryIndex, onSelect);
      root.append(row);
    }
  }
  return root;
}

export function renderDetailHeader(
  label: string,
  leaf: TypeAstLeaf,
): HTMLElement {
  const wrap = document.createElement('div');
  const meta = document.createElement('div');
  meta.className = 'type-ast-meta';
  meta.textContent = label;

  const titleRow = document.createElement('div');
  titleRow.className = 'type-ast-title';
  const title = document.createElement('span');
  title.className = 'type-ast-title-text';
  title.textContent = leafLabel(leaf);
  titleRow.append(title);

  wrap.append(meta, titleRow);
  return wrap;
}

function appendSourceField(
  parent: HTMLElement,
  label: string,
  value: string,
): void {
  const line = document.createElement('div');
  line.className = 'type-ast-source-line';
  const labelEl = document.createElement('span');
  labelEl.className = 'type-ast-source-label';
  labelEl.textContent = label;
  const valueEl = document.createElement('code');
  valueEl.className = 'type-ast-source-value';
  valueEl.textContent = value;
  line.append(labelEl, valueEl);
  parent.append(line);
}

export function renderSourceDetail(entry: ParsedCheckerEntry): HTMLElement {
  const body = document.createElement('div');
  body.className = 'type-ast-source';
  body.id = 'type-output';
  body.setAttribute('aria-label', 'Parsed type source');
  appendSourceField(body, 'Alias', entry.aliasName ?? '(none)');
  appendSourceField(body, 'Type string', entry.typeString);
  return body;
}

export function renderAstDetail(
  entry: ParsedCheckerEntryOk,
  previousTree: HTMLElement | null,
): HTMLElement {
  const pre = document.createElement('pre');
  pre.className = 'output-pre type-ast-json';
  pre.id = 'type-output';
  pre.setAttribute('aria-label', 'Parsed type AST JSON');
  const tree = renderJsonTree(entry.ast);
  if (previousTree !== null) {
    applyExpansionState(tree, collectExpansionState(previousTree));
  }
  pre.append(tree);
  return pre;
}
