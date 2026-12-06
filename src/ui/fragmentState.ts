import type {
  CheckerOutputMode,
  EmitAliasesMode,
} from '../generator/options.ts';

export interface AppFragmentState {
  readonly optimize: boolean;
  readonly verbosePhpdoc: boolean;
  readonly unsafeStringArrayKeys: boolean;
  readonly sealArrayShapes: boolean;
  readonly emit: CheckerOutputMode;
  readonly emitAliases: EmitAliasesMode;
  readonly resolveAliases: boolean;
  readonly input: string;
}

const EMIT_MODES: ReadonlySet<string> = new Set([
  'function',
  'public_static',
  'protected_static',
  'private_static',
]);

function parseBoolParam(value: string | null): boolean | undefined {
  if (value === null) {
    return undefined;
  }
  if (value === '1' || value === 'true') {
    return true;
  }
  if (value === '0' || value === 'false') {
    return false;
  }
  return undefined;
}

function isCheckerOutputMode(value: string): value is CheckerOutputMode {
  return EMIT_MODES.has(value);
}

function parseEmitParam(value: string | null): CheckerOutputMode | undefined {
  if (value === null || !isCheckerOutputMode(value)) {
    return undefined;
  }
  return value;
}

/** Decode `aliases=none|local|top`, plus legacy `0`/`false` → `none` and `1`/`true` → `top`. */
function parseEmitAliasesParam(
  value: string | null,
): EmitAliasesMode | undefined {
  if (value === null) {
    return undefined;
  }
  if (value === 'none' || value === 'local' || value === 'top') {
    return value;
  }
  if (value === '1' || value === 'true') {
    return 'top';
  }
  if (value === '0' || value === 'false') {
    return 'none';
  }
  return undefined;
}

/**
 * Prefer `seal`; fall back to legacy `unseal` (inverted) for old URLs.
 */
function parseSealArrayShapes(
  seal: string | null,
  unseal: string | null,
): boolean | undefined {
  const sealParam = parseBoolParam(seal);
  if (sealParam !== undefined) {
    return sealParam;
  }
  const unsealParam = parseBoolParam(unseal);
  if (unsealParam !== undefined) {
    return !unsealParam;
  }
  return undefined;
}

/** Query-string-style payload for the URL fragment (no leading `#`). */
export function encodeFragmentState(state: AppFragmentState): string {
  const params = new URLSearchParams();
  params.set('optimize', state.optimize ? '1' : '0');
  params.set('verbose', state.verbosePhpdoc ? '1' : '0');
  params.set('unsafekeys', state.unsafeStringArrayKeys ? '1' : '0');
  params.set('seal', state.sealArrayShapes ? '1' : '0');
  params.set('emit', state.emit);
  params.set('aliases', state.emitAliases);
  params.set('resolve', state.resolveAliases ? '1' : '0');
  params.set('input', state.input);
  return params.toString();
}

export function decodeFragmentState(
  hash: string,
): Readonly<Partial<AppFragmentState>> | null {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!raw.trim()) {
    return null;
  }

  const params = new URLSearchParams(raw);
  const parsed = {
    optimize: parseBoolParam(params.get('optimize')),
    verbosePhpdoc: parseBoolParam(params.get('verbose')),
    unsafeStringArrayKeys: parseBoolParam(params.get('unsafekeys')),
    sealArrayShapes: parseSealArrayShapes(
      params.get('seal'),
      params.get('unseal'),
    ),
    emit: parseEmitParam(params.get('emit')),
    emitAliases: parseEmitAliasesParam(params.get('aliases')),
    resolveAliases: parseBoolParam(params.get('resolve')),
    input: params.get('input'),
  };

  if (
    parsed.optimize === undefined &&
    parsed.verbosePhpdoc === undefined &&
    parsed.unsafeStringArrayKeys === undefined &&
    parsed.sealArrayShapes === undefined &&
    parsed.emit === undefined &&
    parsed.emitAliases === undefined &&
    parsed.resolveAliases === undefined &&
    parsed.input === null
  ) {
    return null;
  }

  return buildPartialFragmentState(parsed);
}

function buildPartialFragmentState(parsed: {
  readonly optimize: boolean | undefined;
  readonly verbosePhpdoc: boolean | undefined;
  readonly unsafeStringArrayKeys: boolean | undefined;
  readonly sealArrayShapes: boolean | undefined;
  readonly emit: CheckerOutputMode | undefined;
  readonly emitAliases: EmitAliasesMode | undefined;
  readonly resolveAliases: boolean | undefined;
  readonly input: string | null;
}): Readonly<Partial<AppFragmentState>> {
  const state: {
    optimize?: boolean;
    verbosePhpdoc?: boolean;
    unsafeStringArrayKeys?: boolean;
    sealArrayShapes?: boolean;
    emit?: CheckerOutputMode;
    emitAliases?: EmitAliasesMode;
    resolveAliases?: boolean;
    input?: string;
  } = {};
  if (parsed.optimize !== undefined) {
    state.optimize = parsed.optimize;
  }
  if (parsed.verbosePhpdoc !== undefined) {
    state.verbosePhpdoc = parsed.verbosePhpdoc;
  }
  if (parsed.unsafeStringArrayKeys !== undefined) {
    state.unsafeStringArrayKeys = parsed.unsafeStringArrayKeys;
  }
  if (parsed.sealArrayShapes !== undefined) {
    state.sealArrayShapes = parsed.sealArrayShapes;
  }
  if (parsed.emit !== undefined) {
    state.emit = parsed.emit;
  }
  if (parsed.emitAliases !== undefined) {
    state.emitAliases = parsed.emitAliases;
  }
  if (parsed.resolveAliases !== undefined) {
    state.resolveAliases = parsed.resolveAliases;
  }
  if (parsed.input !== null) {
    state.input = parsed.input;
  }
  return state;
}

export function readFragmentFromLocation(): Readonly<Partial<AppFragmentState>> | null {
  return decodeFragmentState(window.location.hash);
}

export function replaceLocationFragment(state: AppFragmentState): void {
  const fragment = encodeFragmentState(state);
  const url = `${window.location.pathname}${window.location.search}#${fragment}`;
  window.history.replaceState(null, '', url);
}
