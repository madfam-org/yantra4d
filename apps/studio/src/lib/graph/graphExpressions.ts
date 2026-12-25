/**
 * G-EXPR on the client: expressions in node params, the parameters a graph
 * declares, and its ordered derived values.
 *
 * Expressions are read and worked out by `graphFormula.ts`, a mirror of the
 * engine's own. Identifiers are manifest parameter ids, and a graph must
 * declare every id it reads in its top-level `parameters` object; `derived`
 * entries may read declared parameters and EARLIER derived ids, and a node
 * expression may read both.
 *
 * Numbers and booleans are used as they are, a numeric string is parsed
 * ("608" → 608), and anything else needs the declaration's `map` (option →
 * number), which the author supplies. The editor never invents those numbers.
 */
import { COUNTERS, HAS_TEXT, LIMITS, graphIssue } from './graphDocument'
import type { DeclaredParameter, DerivedValue, GraphDoc, GraphIssue } from './graphDocument'
import { FormulaError, evaluateTree, namesIn, parseFormula, readFormula } from './graphFormula'
import { english } from './graphWords'
import type { Said } from './graphWords'

export const GRAPH_VERSION_WITH_DECLARATIONS = '1.1.0'

const IDENT_RE = /^[A-Za-z][A-Za-z0-9_]*$/
// Names the generated script already uses, and Python keywords: the engine
// refuses both as parameter or derived ids (graph_engine.py _identifier_rules).
const RESERVED = new Set([
  'cq', 'math', 'result', 'assembly', 'part', 'show_object', 'target_part', ...COUNTERS,
  'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class',
  'continue', 'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from', 'global',
  'if', 'import', 'in', 'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise',
  'return', 'try', 'while', 'with', 'yield',
])
// A map key / option value the engine accepts (graph_engine.py _OPTION_RE).
const OPTION_RE = /^[A-Za-z0-9_./ -]{0,64}$/
const DECLARATION_KEYS = new Set(['default', 'map', ...(HAS_TEXT ? ['measure'] : [])])

const UNPRINTABLE = /[\p{C}\p{Z}]/u
/** Why a text cannot be lettering, or null: the engine takes up to 64 letters, all of which can be printed. */
export function textProblem(value: unknown): Said | null {
  const max = LIMITS.max_text_length
  return typeof value === 'string' && [...value].length <= max && !UNPRINTABLE.test(value.replaceAll(' ', '')) ? null : { key: 'graph.wrong.text', values: { max } }
}

const has = (table: object, key: string) => Object.prototype.hasOwnProperty.call(table, key)

/** Why `id` cannot name a parameter or derived value, or null. */
export function identifierProblem(id: unknown): Said | null {
  if (typeof id !== 'string' || !IDENT_RE.test(id)) return { key: 'graph.wrong.identifier', values: { id: JSON.stringify(id ?? null) } }
  return RESERVED.has(id) ? { key: 'graph.wrong.reserved', values: { id } } : null
}

// While a formula is still being typed it cannot be read as a tree, so its names
// are picked out of the text: a number is consumed before a name can start (`2abc`
// is the number 2, then `abc`), and a name followed by `(` is a function.
const TOKEN_RE = /(\d+(?:\.\d*)?|\.\d+)|([A-Za-z_$][A-Za-z0-9_$]*)(\s*\()?/g

/** Every distinct name an expression reads, in first-use order. Function names are not read. */
export function expressionIdentifiers(source: string): string[] {
  const tree = readFormula(source)
  if (tree) return [...namesIn(tree)]
  const names = [...source.matchAll(TOKEN_RE)].flatMap(([, , name, call]) => (name && !call ? [name] : []))
  return [...new Set(names)]
}

/** A manifest parameter, reduced to what declaring and binding need. */
export interface ManifestParameterLike {
  id: string
  type?: string
  default?: unknown
  options?: Array<{ value: unknown }>
  binding?: string | string[]
}

/**
 * The number (or boolean) a declared parameter contributes to the scope, or
 * undefined when it has none, which is a problem once an expression reads it.
 */
export function declaredValue(
  decl: DeclaredParameter,
  manifestDefault?: unknown,
): number | boolean | undefined {
  const raw = manifestDefault !== undefined ? manifestDefault : decl.default
  if (decl.measure !== undefined) return [...String(raw).trim()].length
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : undefined
  if (typeof raw === 'boolean') return raw
  if (typeof raw === 'string') {
    if (decl.map && has(decl.map, raw)) return decl.map[raw]
    if (raw.trim() !== '') {
      const parsed = Number(raw)
      if (Number.isFinite(parsed)) return parsed
    }
  }
  return undefined
}

/**
 * Why a declaration would be refused, or null: the engine accepts a number, a
 * boolean, or an option value that is numeric text or a key of `map`; map keys
 * are option values and map values finite numbers.
 */
export function declarationProblem(decl: DeclaredParameter): Said | null {
  if (HAS_TEXT && 'measure' in decl) {
    return decl.measure === 'length' && !('map' in decl) ? textProblem(decl.default) : { key: 'graph.wrong.measure' }
  }
  if (decl.map !== undefined) {
    if (typeof decl.map !== 'object' || decl.map === null || Object.keys(decl.map).length === 0) return { key: 'graph.wrong.map' }
    for (const [option, number] of Object.entries(decl.map)) {
      if (!OPTION_RE.test(option)) return { key: 'graph.wrong.map_option', values: { option } }
      if (typeof number !== 'number' || !Number.isFinite(number)) return { key: 'graph.wrong.map_number', values: { option } }
    }
  }
  const d = decl.default
  if (typeof d === 'boolean' || (typeof d === 'number' && Number.isFinite(d))) return null
  if (typeof d !== 'string' || !OPTION_RE.test(d)) return { key: 'graph.wrong.default' }
  const numeric = d.trim() !== '' && Number.isFinite(Number(d))
  return numeric || (decl.map && has(decl.map, d)) ? null : { key: 'graph.wrong.default_option', values: { option: d } }
}

/** A select parameter whose options are not all numeric needs a map to be read. */
export function needsMap(param: ManifestParameterLike): boolean {
  if (param.type !== 'select') return false
  const values = (param.options ?? []).map((o) => o.value)
  return values.some((v) => !(typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)))))
}

export interface ScopeResult {
  scope: Record<string, number | boolean>
  issues: GraphIssue[]
}

/**
 * Evaluate the graph's declarations into a scope. Manifest defaults, when
 * given, stand in for the declared fallbacks — that is what a render sees.
 */
export function buildScope(doc: Partial<GraphDoc>, manifestDefaults: Record<string, unknown> = {}): ScopeResult {
  const scope: Record<string, number | boolean> = {}
  const issues: GraphIssue[] = []
  const declared = doc.parameters ?? {}

  const about = (id: string, problem: Said) => issues.push(graphIssue({ key: 'graph.issue.at', values: { where: id, problem } }))

  for (const [id, decl] of Object.entries(declared)) {
    const idProblem = identifierProblem(id)
    if (idProblem) {
      issues.push(graphIssue({ key: 'graph.issue.declared_id', values: { problem: idProblem } }))
      continue
    }
    if (typeof decl !== 'object' || decl === null || !('default' in decl)) {
      about(id, { key: 'graph.wrong.no_default' })
      continue
    }
    const unknownKeys = Object.keys(decl).filter((k) => !DECLARATION_KEYS.has(k))
    if (unknownKeys.length > 0) about(id, { key: 'graph.wrong.unknown_keys', values: { names: unknownKeys } })
    const declProblem = declarationProblem(decl)
    if (declProblem) {
      about(id, declProblem)
      continue
    }
    const value = declaredValue(decl, manifestDefaults[id])
    if (value !== undefined) scope[id] = value
  }

  const seen = new Set<string>()
  for (const entry of Array.isArray(doc.derived) ? doc.derived : []) {
    const id = (entry as DerivedValue)?.id
    const wrong = (problem: Said) => issues.push(graphIssue({ key: 'graph.issue.at', values: { where: id, problem } }, { derivedId: id }))
    const idProblem = identifierProblem(id)
    if (idProblem) {
      issues.push(graphIssue({ key: 'graph.issue.derived_id', values: { problem: idProblem } }))
      continue
    }
    const keys = Object.keys(entry as object)
    if (keys.length !== 2 || !keys.includes('expr')) {
      wrong({ key: 'graph.wrong.derived_keys' })
      continue
    }
    if (seen.has(id) || has(declared, id)) {
      wrong({ key: 'graph.wrong.twice' })
      continue
    }
    const check = checkExpression(entry.expr, declared, scope, seen)
    seen.add(id)
    if (check.value !== undefined) scope[id] = check.value
    // A value missing because of a problem further up is that problem, not a second one.
    else if (check.problem && !check.waits) wrong(check.problem)
  }
  return { scope, issues }
}

export interface ExpressionCheck {
  value?: number | boolean
  /** Why there is no value. */
  problem?: Said
  /** The formula itself is fine, but something it reads has no value yet. */
  waits?: boolean
  /** The formula can be read; it is this set of values it cannot be worked out with. */
  readable?: boolean
  /** Identifiers that are neither declared parameters nor (earlier) derived ids. */
  undeclared: string[]
  /** The settings it depends on, through derived values too. */
  reads?: string[]
}

/**
 * Validate one expression against what it may read: the declared parameters,
 * the derived ids listed in `derivedIds`, and `also`, names with a value only
 * here (`i`, the copy being placed). Evaluates it with `scope`.
 */
export function checkExpression(
  source: unknown,
  declared: Record<string, DeclaredParameter>,
  scope: Record<string, number | boolean>,
  derivedIds: Iterable<string>,
  also: Record<string, number> = {},
): ExpressionCheck {
  if (typeof source !== 'string' || source.trim() === '') return { problem: { key: 'graph.wrong.empty' }, undeclared: [] }
  const derived = derivedIds instanceof Set ? derivedIds : new Set(derivedIds)
  const undeclared = expressionIdentifiers(source).filter((id) => !has(declared, id) && !derived.has(id) && !has(also, id))
  try {
    const tree = parseFormula(source)
    if (undeclared.length > 0) return { problem: { key: 'graph.wrong.undeclared', values: { names: undeclared } }, undeclared }
    return { value: evaluateTree(tree, Object.keys(also).length > 0 ? { ...scope, ...also } : scope), undeclared }
  } catch (error) {
    if (!(error instanceof FormulaError)) throw error
    const { code, values } = error
    return {
      problem: { key: `graph.formula.${code}`, values },
      ...(code === 'missing' ? { waits: true } : {}),
      ...(code === 'missing' || code === 'zero' ? { readable: true } : {}),
      undeclared,
    }
  }
}

/**
 * One formula at many places: what it gives at each, in order, and the first
 * one it gives nothing at. The names it may read have already been checked.
 */
export function evaluateAt(source: string, scope: Record<string, number | boolean>, places: Array<Record<string, number>>): Array<number | boolean | Said> {
  const tree = readFormula(source)
  if (!tree) return []
  const here = { ...scope }
  return places.map((place) => {
    try {
      return evaluateTree(tree, Object.assign(here, place))
    } catch (error) {
      if (!(error instanceof FormulaError)) throw error
      return { key: `graph.formula.${error.code}`, values: error.values }
    }
  })
}

/** How a graph declares a setting that a formula starts to read: a text is read as how many letters it has. */
export function declarationFor(parameter: ManifestParameterLike | undefined): DeclaredParameter {
  const fallback = parameter?.default
  if (HAS_TEXT && parameter?.type === 'text') return { default: String(fallback ?? ''), measure: 'length' }
  return { default: typeof fallback === 'number' || typeof fallback === 'boolean' || typeof fallback === 'string' ? fallback : 0 }
}

/** Version a document must declare given what it uses. */
export function requiredVersion(doc: Partial<GraphDoc>): '1.0' | '1.1' {
  const usesDeclarations =
    (doc.parameters !== undefined && Object.keys(doc.parameters).length > 0) ||
    (Array.isArray(doc.derived) && doc.derived.length > 0)
  return usesDeclarations ? '1.1' : '1.0'
}

/** Whether `version` (e.g. "1.1.0") is at least 1.1. */
export function versionAtLeast11(version: unknown): boolean {
  if (typeof version !== 'string') return false
  const minor = Number(version.split('.')[1])
  return Number.isFinite(minor) && minor >= 1
}

// ── Immutable edits on the declarations ───────────────────────────────────────

function withDeclarations(doc: GraphDoc, next: Partial<GraphDoc>): GraphDoc {
  const merged: GraphDoc = { ...doc, ...next }
  if (merged.parameters && Object.keys(merged.parameters).length === 0) delete merged.parameters
  if (merged.derived && merged.derived.length === 0) delete merged.derived
  if (requiredVersion(merged) === '1.1' && !versionAtLeast11(merged.version)) {
    merged.version = GRAPH_VERSION_WITH_DECLARATIONS
  }
  return merged
}

/** Declare a manifest parameter so expressions may read it. */
export function declareParameter(doc: GraphDoc, id: string, decl: DeclaredParameter): GraphDoc {
  const problem = identifierProblem(id)
  if (problem) throw new Error(english(problem))
  return withDeclarations(doc, { parameters: { ...(doc.parameters ?? {}), [id]: decl } })
}

export function undeclareParameter(doc: GraphDoc, id: string): GraphDoc {
  const { [id]: _removed, ...rest } = doc.parameters ?? {}
  return withDeclarations(doc, { parameters: rest })
}

/** Set (or, with null, clear) a declared parameter's option → number map. */
export function setParameterMap(doc: GraphDoc, id: string, map: Record<string, number> | null): GraphDoc {
  const decl = doc.parameters?.[id]
  if (!decl) throw new Error(`"${id}" is not declared`)
  const next: DeclaredParameter = { default: decl.default }
  if (map && Object.keys(map).length > 0) next.map = map
  return withDeclarations(doc, { parameters: { ...doc.parameters, [id]: next } })
}

export function addDerived(doc: GraphDoc, id: string, expr: string): GraphDoc {
  const problem = identifierProblem(id)
  if (problem) throw new Error(english(problem))
  const derived = doc.derived ?? []
  if (derived.some((d) => d.id === id) || (doc.parameters && id in doc.parameters)) {
    throw new Error(`"${id}" is already defined`)
  }
  return withDeclarations(doc, { derived: [...derived, { id, expr }] })
}

export function setDerivedExpr(doc: GraphDoc, id: string, expr: string): GraphDoc {
  return withDeclarations(doc, {
    derived: (doc.derived ?? []).map((d) => (d.id === id ? { ...d, expr } : d)),
  })
}

export function removeDerived(doc: GraphDoc, id: string): GraphDoc {
  return withDeclarations(doc, { derived: (doc.derived ?? []).filter((d) => d.id !== id) })
}

/** Move a derived value one place earlier (-1) or later (+1). Order matters. */
export function moveDerived(doc: GraphDoc, id: string, delta: -1 | 1): GraphDoc {
  const derived = [...(doc.derived ?? [])]
  const from = derived.findIndex((d) => d.id === id)
  const to = from + delta
  if (from < 0 || to < 0 || to >= derived.length) return doc
  const [entry] = derived.splice(from, 1)
  derived.splice(to, 0, entry)
  return withDeclarations(doc, { derived })
}
