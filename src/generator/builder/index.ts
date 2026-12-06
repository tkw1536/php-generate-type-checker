import type { TypeNode } from '../../parser/ast.ts';
import { formatType } from '../../parser/format.ts';
import type {
  Block,
  CheckerIR,
  CheckerProgram,
  ValueRef,
} from '../ir/types.ts';
import {
  boolLit,
  parameterRef,
  returnStmt,
  variableRef,
} from '../ir/index.ts';
import {
  booleanAtoms,
  booleanForType,
} from './boolean.ts';
import type {
  EmitCtx,
  KeyTemplateBinding,
  ResolvedGenericAlias,
} from './emitCtx.ts';
import { arrayGuards, listGuards } from './emitGuards.ts';
import { emitStatements } from './emitStatements.ts';
import { cannotBuild } from './errors.ts';
import {
  instantiateGenericAliasAst,
  type GenericAliasDef,
} from './genericAlias.ts';
import type { FunctionNameRegistry } from './registry/index.ts';

const MAX_GENERIC_INSTANTIATIONS = 16;

// ---------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------

export type BuilderOptions = {
  readonly aliasCheckerByName?: ReadonlyMap<string, string>;
  readonly genericAliasesByName?: ReadonlyMap<string, GenericAliasDef>;
  readonly recursiveAliasNames?: ReadonlySet<string>;
};

export class Builder {
  private readonly programs: Record<string, CheckerProgram> = {};
  private readonly order: string[] = [];
  private readonly entries: string[] = [];
  private readonly typesByName: Record<string, TypeNode> = {};
  private varCounter = 0;
  private readonly registry: FunctionNameRegistry;
  private readonly aliasCheckerByName?: ReadonlyMap<string, string>;
  private readonly genericAliasesByName?: ReadonlyMap<string, GenericAliasDef>;
  private readonly recursiveAliasNames: ReadonlySet<string>;
  private readonly keyTemplateStack = new Map<string, KeyTemplateBinding[]>();
  private readonly instantiatedGenericPrograms = new Map<string, string>();
  private readonly genericInstantiationCounts = new Map<string, number>();
  private readonly ctx: EmitCtx;

  constructor(registry: FunctionNameRegistry, options?: BuilderOptions) {
    this.registry = registry;
    this.aliasCheckerByName = options?.aliasCheckerByName;
    this.genericAliasesByName = options?.genericAliasesByName;
    this.recursiveAliasNames = options?.recursiveAliasNames ?? new Set();
    this.ctx = this.createCtx();
  }

  add(type: TypeNode): string {
    const name = this.registry.get(type);
    if (this.programs[name] === undefined) {
      this.emit(name, type);
    }
    this.promote(name);
    return name;
  }

  /** Add a root entry with an explicit function name (always promoted, even when types dedupe). */
  addEntry(explicitName: string, type: TypeNode): string {
    this.registry.reserveName(explicitName);
    if (this.programs[explicitName] === undefined) {
      this.emit(explicitName, type);
    }
    this.promote(explicitName);
    return explicitName;
  }

  build(): CheckerIR {
    return {
      programs: { ...this.programs },
      order: [...this.order],
      entries: [...this.entries],
    };
  }

  getTypesByName(): Record<string, TypeNode> {
    return { ...this.typesByName };
  }

  private createCtx(): EmitCtx {
    const ctx: EmitCtx = {
      aliasCheckerByName: this.aliasCheckerByName,
      getKeyTemplate: (name) => this.keyTemplateStack.get(name)?.at(-1),
      withKeyTemplate: (name, binding, fn) =>
        this.withKeyTemplate(name, binding, fn),
      resolveGenericAlias: (node) => this.resolveGenericAlias(node),
      freshVar: () => this.freshVar(),
      getOrEmitProgram: (type) => this.getOrEmitProgram(type),
      emitStatements: (type, subject, opts) =>
        emitStatements(ctx, type, subject, opts),
      booleanForType: (type, subject) => booleanForType(ctx, type, subject),
      booleanAtoms: (type, subject) => booleanAtoms(ctx, type, subject),
      checkShapeField: (type, fieldRef) => this.checkShapeField(type, fieldRef),
      checkInValueLoop: (type, valueRef) =>
        this.checkInValueLoop(type, valueRef),
      listGuards: (subject, nonEmpty) => listGuards(subject, nonEmpty),
      arrayGuards: (subject, nonEmpty, iterable) =>
        arrayGuards(subject, nonEmpty, iterable),
    };
    return ctx;
  }

  private withKeyTemplate(
    name: string,
    binding: KeyTemplateBinding,
    fn: () => Block,
  ): Block {
    let stack = this.keyTemplateStack.get(name);
    if (stack === undefined) {
      stack = [];
      this.keyTemplateStack.set(name, stack);
    }
    stack.push(binding);
    try {
      return fn();
    } finally {
      stack.pop();
    }
  }

  private resolveGenericAlias(
    node: Extract<TypeNode, { kind: 'generic' }>,
  ): ResolvedGenericAlias | null {
    const def = this.genericAliasesByName?.get(node.name);
    if (def === undefined) {
      return null;
    }
    const instantiatedAst = instantiateGenericAliasAst(node, def);
    if (!this.recursiveAliasNames.has(def.name)) {
      return { kind: 'inline', ast: instantiatedAst };
    }
    const key = formatType(node);
    const existing = this.instantiatedGenericPrograms.get(key);
    if (existing !== undefined) {
      return { kind: 'program', name: existing };
    }
    const count = (this.genericInstantiationCounts.get(def.name) ?? 0) + 1;
    if (count > MAX_GENERIC_INSTANTIATIONS) {
      cannotBuild(
        node,
        `Cannot generate a runtime check for recursive generic alias "${def.name}": exceeded maximum instantiation depth`,
      );
    }
    this.genericInstantiationCounts.set(def.name, count);
    const programName = this.registry.get(node);
    this.instantiatedGenericPrograms.set(key, programName);
    this.emit(programName, instantiatedAst, node);
    return { kind: 'program', name: programName };
  }

  private emit(
    name: string,
    type: TypeNode,
    docTypeNode: TypeNode = type,
  ): void {
    let targetType = type;
    if (type.kind === 'generic') {
      const def = this.genericAliasesByName?.get(type.name);
      if (def !== undefined) {
        const key = formatType(type);
        if (!this.instantiatedGenericPrograms.has(key)) {
          this.instantiatedGenericPrograms.set(key, name);
        }
        targetType = instantiateGenericAliasAst(type, def);
      }
    }
    const body = this.finishBody(this.checkAtRoot(targetType, parameterRef()));
    this.programs[name] = { body };
    this.typesByName[name] = docTypeNode;
    if (!this.order.includes(name)) {
      this.order.push(name);
    }
  }

  private promote(name: string): void {
    if (!this.entries.includes(name)) {
      this.entries.push(name);
    }
  }

  private getOrEmitProgram(type: TypeNode): string {
    const name = this.registry.get(type);
    if (this.programs[name] === undefined) {
      this.emit(name, type);
    }
    return name;
  }

  private freshVar(): ValueRef {
    return variableRef(this.varCounter++);
  }

  private finishBody(block: Block): Block {
    const last = block.at(-1);
    if (last?.kind === 'return') {
      return block;
    }
    return [...block, returnStmt(boolLit(true))];
  }

  private checkAtRoot(type: TypeNode, subject: ValueRef): Block {
    return emitStatements(this.ctx, type, subject, {
      insideShapeField: false,
    });
  }

  private checkInValueLoop(type: TypeNode, valueRef: ValueRef): Block {
    return emitStatements(this.ctx, type, valueRef, {
      insideShapeField: false,
    });
  }

  private checkShapeField(type: TypeNode, fieldRef: ValueRef): Block {
    return emitStatements(this.ctx, type, fieldRef, {
      insideShapeField: true,
    });
  }
}
