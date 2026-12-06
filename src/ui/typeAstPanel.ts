import {
  collectExampleAliasContext,
  type ExampleAliasContext,
} from '../examples/inlineAliases.ts';
import {
  formatTypeAstAstJson,
  formatTypeAstSourceJson,
} from '../generator/typeAstJson.ts';
import type { TypeNode } from '../parser/ast.ts';
import { formatGenericAliasParams } from '../parser/genericAliasParams.ts';
import type { ParsedCheckerEntry } from '../parser/parseInput.ts';
import { describeError } from '../describeError.ts';
import { renderErrorHtml } from './errorDisplay.ts';
import { setJsonTreeExpanded } from './jsonTreeExpand.ts';
import { renderExamplesDetail } from './typeAstExamples.ts';
import {
  leavesForEntry,
  renderAstDetail,
  renderDetailHeader,
  renderSourceDetail,
  renderTypeList,
  type TypeAstSelection,
} from './typeAstPanelDom.ts';

/** List label: alias name (with generic params when present), otherwise the source type string. */
export function typeListLabel(entry: ParsedCheckerEntry): string {
  if (entry.aliasName === null) {
    return entry.typeString;
  }
  if (entry.ok && entry.typeParams !== undefined && entry.typeParams.length > 0) {
    return `${entry.aliasName}${formatGenericAliasParams(entry.typeParams)}`;
  }
  return entry.aliasName;
}

/** Split list + detail for parsed checker entries (Type tab). */
export class TypeAstPanel {
  readonly tabId = 'type' as const;
  readonly bodyEl: HTMLElement;
  rawText = '';
  private entries: readonly ParsedCheckerEntry[] = [];
  private examplesAsts: readonly (TypeNode | null)[] = [];
  private aliasContext: ExampleAliasContext | undefined;
  private sourceText = '';
  private failedIndices: ReadonlySet<number> = new Set();
  private selected: TypeAstSelection = { entryIndex: 0, leaf: 'source' };

  constructor(bodyEl: HTMLElement) {
    this.bodyEl = bodyEl;
  }

  setEntries(
    entries: readonly ParsedCheckerEntry[],
    sourceText = '',
    failedIndices: ReadonlySet<number> = new Set(),
  ): void {
    this.bodyEl.classList.remove('panel-body--error');
    this.entries = entries;
    this.sourceText = sourceText;
    this.failedIndices = failedIndices;
    this.aliasContext = collectExampleAliasContext(entries);
    this.examplesAsts = entries.map((entry) =>
      entry.ok && (entry.typeParams === undefined || entry.typeParams.length === 0)
        ? entry.ast
        : null,
    );
    if (entries.length === 0) {
      this.setEmpty('No parsed types for this input.');
      return;
    }
    if (this.selected.entryIndex >= entries.length) {
      this.selected = { entryIndex: 0, leaf: 'source' };
    }
    this.render();
  }

  setEmpty(message: string): void {
    this.rawText = '';
    this.entries = [];
    this.examplesAsts = [];
    this.sourceText = '';
    this.selected = { entryIndex: 0, leaf: 'source' };
    this.bodyEl.classList.remove('panel-body--error');
    const p = document.createElement('p');
    p.className = 'type-ast-empty';
    p.textContent = message;
    this.bodyEl.replaceChildren(p);
  }

  /** Re-render while keeping selection and AST expand state. */
  refresh(): void {
    if (
      this.entries.length === 0 ||
      this.bodyEl.classList.contains('panel-body--error')
    ) {
      return;
    }
    this.render({ preserveExpansion: true });
  }

  setJsonTreeExpanded(expanded: boolean): void {
    const tree = this.bodyEl.querySelector<HTMLElement>('#type-output .json-tree');
    if (tree !== null) {
      setJsonTreeExpanded(tree, expanded);
    }
  }

  private clampSelection(): void {
    if (this.selected.entryIndex >= this.entries.length) {
      this.selected = { entryIndex: 0, leaf: 'source' };
      return;
    }
    const entry = this.entries[this.selected.entryIndex];
    const examplesAst = this.examplesAsts[this.selected.entryIndex] ?? null;
    const allowed = leavesForEntry(entry, examplesAst, this.aliasContext);
    if (!allowed.includes(this.selected.leaf)) {
      this.selected = {
        entryIndex: this.selected.entryIndex,
        leaf: 'source',
      };
    }
  }

  private render(options?: { readonly preserveExpansion?: boolean }): void {
    this.clampSelection();
    const entry = this.entries[this.selected.entryIndex];
    if (entry === undefined) {
      return;
    }
    const previousTree =
      options?.preserveExpansion === true && this.selected.leaf === 'ast'
        ? this.bodyEl.querySelector<HTMLElement>('#type-output .json-tree')
        : null;
    const root = document.createElement('div');
    root.className = 'type-ast';
    const detail = document.createElement('div');
    detail.className = 'type-ast-detail';
    detail.append(renderDetailHeader(typeListLabel(entry), this.selected.leaf));
    this.appendSelectedDetail(detail, entry, previousTree);
    root.append(
      renderTypeList(
        this.entries,
        this.examplesAsts,
        this.selected,
        this.failedIndices,
        typeListLabel,
        (selection) => {
          this.selected = selection;
          this.render();
        },
        this.aliasContext,
      ),
      detail,
    );
    this.bodyEl.replaceChildren(root);
  }

  private appendSelectedDetail(
    detail: HTMLElement,
    entry: ParsedCheckerEntry,
    previousTree: HTMLElement | null,
  ): void {
    if (this.selected.leaf === 'source') {
      this.rawText = formatTypeAstSourceJson(entry);
      detail.append(renderSourceDetail(entry));
      return;
    }
    if (this.selected.leaf === 'error' && !entry.ok) {
      const described = describeError(entry.error);
      this.rawText = described.message;
      const wrap = document.createElement('div');
      wrap.id = 'type-output';
      wrap.innerHTML = renderErrorHtml(described, this.sourceText);
      detail.append(wrap);
      return;
    }
    if (this.selected.leaf === 'ast' && entry.ok) {
      this.rawText = formatTypeAstAstJson(entry);
      detail.append(renderAstDetail(entry, previousTree));
      return;
    }
    const examplesAst = this.examplesAsts[this.selected.entryIndex];
    if (examplesAst !== null && examplesAst !== undefined) {
      const examples = renderExamplesDetail(examplesAst, this.aliasContext);
      this.rawText = examples.copyText;
      detail.append(examples.el);
    }
  }
}
