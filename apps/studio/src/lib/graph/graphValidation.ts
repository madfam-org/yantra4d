/**
 * What is wrong with a graph document, by the rules the server's transpiler
 * enforces (apps/api/services/engine/graph_engine.py): its structure, its
 * wires, every value and every formula. The server stays the authority; this
 * says the same thing while the author is still typing.
 *
 * Every problem carries a text to translate (`said`) and where it is: the node,
 * the socket or the setting, and the number inside a list.
 */
import {
  AXES,
  LIMITS,
  NODE_TYPES,
  PLANES,
  PLANE_AXES,
  dependenciesOf,
  findCycles,
  formulasIn,
  graphIssue,
  isExpressionValue,
  kindReads,
  stackRefusal,
  wholeValueExpressible,
} from './graphDocument'
import type { ConnectionRefusal, GraphDoc, GraphIssue, GraphNode, ParamKind, ParamSpec } from './graphDocument'
import { buildScope, checkExpression, expressionIdentifiers, requiredVersion, versionAtLeast11 } from './graphExpressions'
import type { ExpressionCheck } from './graphExpressions'
import { choicesMade, copiesOf, upstreamOf, valueReader } from './graphReadOnly'
import type { ValueOf } from './graphReadOnly'
import { kindWords, paramWords, socketWords, typeWords } from './graphWords'
import type { Said, SaidValue } from './graphWords'

const ID_RE = /^[A-Za-z][A-Za-z0-9_]*$/
const VERSION_RE = /^1\.\d+(\.\d+)?$/
const SELECTOR_RE = /^[\w|<>%#()+.\- ]*$/
const MAX_SELECTOR = 120
const NODE_KEYS = new Set(['id', 'type', 'params', 'inputs', 'meta'])
const TOP_KEYS = new Set(['version', 'units', 'nodes', 'outputs', 'meta', 'parameters', 'derived'])
/** Python's own words: the engine writes a node's id into a script. */
const KEYWORDS = new Set((
  'False None True and as assert async await break class continue def del elif else except finally for from global '
  + 'if import in is lambda nonlocal not or pass raise return try while with yield'
).split(' '))

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const isCoordinate = (value: unknown) => isNumber(value) || isExpressionValue(value)
const isPair = (value: unknown) => Array.isArray(value) && value.length === 2 && value.every(isCoordinate)

/**
 * Check one literal value against its param kind — the same checks the
 * server's `_literal` makes before it emits a number. Returns why it is
 * wrong, or null. Unknown kinds are the engine's business, not ours.
 */
export function literalProblem(kind: ParamKind, value: unknown): Said | null {
  const oneOf = (choices: string[]): Said | null =>
    choices.includes(value as string) ? null : { key: 'graph.wrong.one_of', values: { choices: choices.map((c) => c.toUpperCase()) } }
  switch (kind) {
    case 'float':
    case 'series': return isNumber(value) ? null : { key: 'graph.wrong.number' }
    case 'count': {
      if (!Number.isInteger(value)) return { key: 'graph.wrong.whole' }
      const high = LIMITS.max_pattern_count
      return (value as number) >= 1 && (value as number) <= high ? null : { key: 'graph.wrong.between', values: { low: 1, high } }
    }
    case 'selector':
      if (typeof value !== 'string') return { key: 'graph.wrong.selector' }
      if (value.length > MAX_SELECTOR) return { key: 'graph.wrong.selector_long', values: { max: MAX_SELECTOR } }
      return SELECTOR_RE.test(value) ? null : { key: 'graph.wrong.selector' }
    case 'axis': return oneOf(AXES)
    case 'plane': return oneOf(PLANES)
    case 'condition': return typeof value === 'boolean' ? null : { key: 'graph.wrong.condition' }
    case 'points': {
      const high = LIMITS.max_polyline_points
      if (!Array.isArray(value) || value.length < 3 || value.length > high) return { key: 'graph.wrong.points', values: { low: 3, high } }
      const bad = value.findIndex((point) => !isPair(point))
      return bad < 0 ? null : { key: 'graph.wrong.point', values: { n: bad + 1 } }
    }
    case 'path': {
      const high = LIMITS.max_polyline_points
      if (!Array.isArray(value) || value.length < 2 || value.length > high) return { key: 'graph.wrong.pieces', values: { low: 2, high } }
      const bad = value.findIndex((piece) => !isPiece(piece))
      return bad < 0 ? null : { key: 'graph.wrong.piece', values: { n: bad + 1 } }
    }
    default: return null
  }
}

/** A piece of a path: a straight line `{to}`, or an arc `{via, to}`. */
function isPiece(piece: unknown): boolean {
  if (!isObject(piece) || !isPair(piece.to)) return false
  const keys = Object.keys(piece)
  return keys.length === 1 || (keys.length === 2 && isPair(piece.via))
}

/** What to call the place of a value: "Width", "Points, point 3 Y", "Pieces, piece 2 end X". */
function placeWords(type: string, param: string, at: Array<string | number>): SaidValue {
  const name = paramWords(type, param)
  if (at.length === 0) return name
  const [index, key, inner] = at
  const n = Number(index) + 1
  const axis = Number(at[at.length - 1]) === 0 ? 'X' : 'Y'
  const place: Said = inner === undefined
    ? { key: 'graph.point_coordinate', values: { n, axis } }
    : { key: key === 'via' ? 'graph.piece_through' : 'graph.piece_to', values: { n, axis } }
  return { key: 'graph.issue.inside', values: { name, place } }
}

/**
 * Why two nodes may not be connected. `nameOf` says what to call a node: its id
 * in a list of problems, its label on the canvas.
 */
export function refusalWords(
  refusal: ConnectionRefusal, source: string, target: GraphNode, nameOf: (id: string) => string = (id) => id,
): Said {
  const from = nameOf(source)
  switch (refusal.reason) {
    case 'no_node': return { key: 'graph.issue.no_node', values: { id: refusal.id } }
    case 'no_socket': return { key: 'graph.issue.no_socket', values: { type: typeWords(refusal.type), name: refusal.socket } }
    case 'kind': return {
      key: 'graph.refused_kind',
      values: { socket: socketWords(target.type, refusal.socket), needed: kindWords(refusal.needed), source: from, given: kindWords(refusal.given) },
    }
    case 'loop': return { key: 'graph.refused_loop', values: { source: from, target: nameOf(target.id) } }
    case 'stack_needed': return { key: 'graph.refused_stack_needed', values: { source: from, stack: typeWords('profile_stack') } }
    case 'stack_only': return { key: 'graph.refused_stack_only', values: { source: from, loft: typeWords('loft'), stack: typeWords('profile_stack') } }
    case 'outline_used': return { key: 'graph.refused_outline_used', values: { source: from, other: nameOf(refusal.other) } }
  }
}

/**
 * Validate a document against the rules the server transpiler enforces.
 * Returns every problem found rather than throwing on the first, so an editor
 * can show them all at once.
 */
export function validateGraph(doc: unknown): GraphIssue[] {
  if (!isObject(doc)) return [graphIssue({ key: 'graph.issue.not_object' })]
  const issues: GraphIssue[] = []
  const g = doc as Partial<GraphDoc>
  const push = (key: string, values?: Record<string, SaidValue>, where?: Omit<GraphIssue, 'message' | 'said'>) =>
    issues.push(graphIssue({ key, values }, where))

  if (typeof g.version !== 'string' || !VERSION_RE.test(g.version)) push('graph.issue.version', { value: JSON.stringify(g.version ?? null) })
  if (g.units !== undefined && g.units !== 'mm') push('graph.issue.units', { value: JSON.stringify(g.units) })
  const unknown = Object.keys(doc).filter((key) => !TOP_KEYS.has(key))
  if (unknown.length > 0) push('graph.issue.unknown_keys', { names: unknown })
  if (!Array.isArray(g.nodes) || g.nodes.length === 0) {
    push('graph.issue.no_nodes')
    return issues
  }
  if (g.nodes.length > LIMITS.max_nodes) push('graph.issue.too_many_nodes', { count: g.nodes.length, limit: LIMITS.max_nodes })

  const byId = new Map<string, GraphNode>()
  for (const node of g.nodes) {
    issues.push(...nodeIssues(node, byId))
    if (typeof node?.id === 'string' && !byId.has(node.id) && NODE_TYPES[node.type]) byId.set(node.id, node)
  }
  issues.push(...wireIssues(byId))
  issues.push(...formulaIssues(g, byId))
  for (const cycle of findCycles([...byId.values()])) push('graph.issue.loop', { names: cycle.join(' → ') })

  if (!isObject(g.outputs) || Object.keys(g.outputs).length === 0) {
    push('graph.issue.no_outputs')
    return issues
  }
  const parts = Object.entries(g.outputs)
  if (parts.length > LIMITS.max_outputs) push('graph.issue.too_many_outputs', { count: parts.length, limit: LIMITS.max_outputs })
  for (const [part, ref] of parts) {
    const source = byId.get(ref)
    if (!source) push('graph.issue.output_unknown', { part, id: String(ref) })
    else if (NODE_TYPES[source.type].output !== 'solid') push('graph.issue.output_outline', { part }, { nodeId: source.id })
  }
  return issues
}

/** What is wrong with one node by itself: its id, its type, what it holds and its literal values. */
function nodeIssues(node: GraphNode, before: Map<string, GraphNode>): GraphIssue[] {
  if (typeof node?.id !== 'string' || !ID_RE.test(node.id) || KEYWORDS.has(node.id)) {
    return [graphIssue({ key: 'graph.issue.node_id', values: { id: JSON.stringify(node?.id ?? null) } })]
  }
  const nodeId = node.id
  if (before.has(nodeId)) return [graphIssue({ key: 'graph.issue.node_twice', values: { id: nodeId } }, { nodeId })]
  const spec = NODE_TYPES[node.type]
  if (!spec) return [graphIssue({ key: 'graph.unknown_type', values: { type: String(node.type) } }, { nodeId })]

  const issues: GraphIssue[] = []
  const type = typeWords(node.type)
  const unknown = Object.keys(node).filter((key) => !NODE_KEYS.has(key))
  if (unknown.length > 0) issues.push(graphIssue({ key: 'graph.issue.unknown_keys', values: { names: unknown } }, { nodeId }))
  const misshapen = (['params', 'inputs'] as const).filter((name) => node[name] !== undefined && !isObject(node[name]))
  for (const name of misshapen) issues.push(graphIssue({ key: 'graph.issue.entry_object', values: { name } }, { nodeId }))
  if (misshapen.length > 0) return issues

  for (const socket of Object.keys(spec.inputs)) {
    if (node.inputs?.[socket] === undefined) {
      issues.push(graphIssue({ key: 'graph.issue.input_missing', values: { socket: socketWords(node.type, socket) } }, { nodeId, socket }))
    }
  }
  for (const socket of Object.keys(node.inputs ?? {})) {
    if (!spec.inputs[socket]) issues.push(graphIssue({ key: 'graph.issue.no_socket', values: { type, name: socket } }, { nodeId, socket }))
  }
  for (const [param, value] of Object.entries(node.params ?? {})) {
    const def = spec.params[param]
    const problem = def ? valueProblem(def, value) : null
    if (!def) issues.push(graphIssue({ key: 'graph.issue.no_param', values: { type, name: param } }, { nodeId, param }))
    else if (problem) issues.push(graphIssue({ key: 'graph.issue.at', values: { where: paramWords(node.type, param), problem } }, { nodeId, param }))
  }
  return issues
}

/** What is wrong with a stored value before any formula in it is worked out. */
function valueProblem(def: ParamSpec, value: unknown): Said | null {
  if (isExpressionValue(value)) {
    if (wholeValueExpressible(def)) return null
    return { key: def.expr === true ? 'graph.wrong.formula_whole' : 'graph.wrong.no_formula' }
  }
  if (def.expr !== true && formulasIn(value).length > 0) return { key: 'graph.wrong.no_formula' }
  return literalProblem(def.kind, value)
}

/** What is wrong between nodes: references, kinds, stacks, and an outline used twice. */
function wireIssues(byId: Map<string, GraphNode>): GraphIssue[] {
  const issues: GraphIssue[] = []
  const outlineUser = new Map<string, string>()
  for (const node of byId.values()) {
    const spec = NODE_TYPES[node.type]
    for (const [socket, ref] of Object.entries(node.inputs ?? {})) {
      const needed = spec.inputs[socket]
      if (!needed) continue
      const label = socketWords(node.type, socket)
      const wrong = (said: Said) => issues.push(graphIssue(said, { nodeId: node.id, socket }))
      if (ref === node.id) {
        wrong({ key: 'graph.issue.itself', values: { socket: label } })
        continue
      }
      const source = byId.get(ref)
      if (!source) {
        wrong({ key: 'graph.issue.input_unknown', values: { socket: label, id: String(ref) } })
        continue
      }
      const given = NODE_TYPES[source.type].output
      if (given !== needed) {
        wrong(refusalWords({ reason: 'kind', socket, needed, given }, ref, node))
        continue
      }
      if (given !== 'profile') continue
      const first = outlineUser.get(ref) ?? node.id
      outlineUser.set(ref, first)
      if (first !== node.id) wrong(refusalWords({ reason: 'outline_used', other: first }, ref, node))
      const stack = stackRefusal(source.type, node.type, socket)
      if (stack) wrong(refusalWords(stack, ref, node))
      const axis = revolveAxisProblem(node, source)
      if (axis) issues.push(graphIssue(axis, { nodeId: node.id, param: 'axis' }))
    }
  }
  return issues
}

/** The formulas: the settings they declare, the values worked out from them, and every node that reads one. */
function formulaIssues(g: Partial<GraphDoc>, byId: Map<string, GraphNode>): GraphIssue[] {
  const issues: GraphIssue[] = []
  const push = (key: string, values?: Record<string, SaidValue>) => issues.push(graphIssue({ key, values }))
  const declared = isObject(g.parameters) ? g.parameters : {}
  const derived = Array.isArray(g.derived) ? g.derived : []
  if (g.parameters !== undefined && !isObject(g.parameters)) push('graph.issue.entry_object', { name: 'parameters' })
  if (g.derived !== undefined && !Array.isArray(g.derived)) push('graph.issue.entry_list', { name: 'derived' })
  if (requiredVersion({ parameters: declared, derived }) === '1.1' && !versionAtLeast11(g.version)) push('graph.issue.version_low')
  const count = Object.keys(declared).length
  if (count > LIMITS.max_parameters) push('graph.issue.too_many_declared', { count, limit: LIMITS.max_parameters })
  if (derived.length > LIMITS.max_derived) push('graph.issue.too_many_derived', { count: derived.length, limit: LIMITS.max_derived })
  for (const [id, decl] of Object.entries(declared)) {
    const entries = isObject(decl?.map) ? Object.keys(decl.map).length : 0
    if (entries > LIMITS.max_map_entries) push('graph.issue.too_many_options', { id, count: entries, limit: LIMITS.max_map_entries })
  }

  const doc = { ...g, parameters: declared, derived, nodes: [...byId.values()], outputs: isObject(g.outputs) ? g.outputs : {} } as GraphDoc
  const { scope, issues: ofScope } = buildScope(doc)
  issues.push(...ofScope)
  const derivedIds = new Set(derived.map((d) => d?.id))
  const valueOf = valueReader(doc, {}, {})
  const built = builtNodes(doc, valueOf)

  // Names some formula reads. The engine refuses a declaration nothing reads (G-DEADPARAM).
  const read = new Set(derived.flatMap((entry) => (typeof entry?.expr === 'string' ? expressionIdentifiers(entry.expr) : [])))
  for (const node of byId.values()) {
    for (const [param, value] of Object.entries(node.params ?? {})) {
      const def = NODE_TYPES[node.type].params[param]
      if (def?.expr !== true || valueProblem(def, value)) continue
      for (const { expr, at } of formulasIn(value)) {
        for (const id of expressionIdentifiers(expr)) read.add(id)
        const reads = kindReads(def.kind)
        const check = (also: Record<string, number>) => checkExpression(expr, declared, scope, derivedIds, also)
        const problem = formulaProblem(check, reads, def.kind, built.has(node.id), copiesOf(node, valueOf))
        if (problem) {
          const where = placeWords(node.type, param, at)
          issues.push(graphIssue({ key: 'graph.issue.at', values: { where, problem } }, { nodeId: node.id, param, ...(at.length > 0 ? { at } : {}) }))
        }
      }
      if (def.kind === 'path' && built.has(node.id)) {
        const problem = flatArc(valueOf(node, param))
        if (problem) issues.push(graphIssue({ key: 'graph.issue.at', values: { where: paramWords(node.type, param), problem } }, { nodeId: node.id, param }))
      }
    }
    issues.push(...revolveIssues(node, byId))
  }
  for (const id of Object.keys(declared)) if (!read.has(id)) push('graph.issue.never_read', { id })
  for (const { id } of derived) {
    if (typeof id === 'string' && !read.has(id)) issues.push(graphIssue({ key: 'graph.issue.never_read', values: { id } }, { derivedId: id }))
  }
  return issues
}

/**
 * Why a formula cannot stand where it is, or null. How it is written always
 * matters; what it gives matters only on a node these settings build, because
 * the engine works out nothing else. A `series` is tried for every copy.
 */
function formulaProblem(
  check: (also: Record<string, number>) => ExpressionCheck, reads: string[], kind: ParamKind, built: boolean, copies: number,
): Said | null {
  for (let copy = 0; copy < (reads.length > 0 ? copies : 1); copy += 1) {
    const { value, problem, waits, readable } = check(Object.fromEntries(reads.map((name) => [name, copy])))
    if (problem && !readable) return problem
    if (!built || waits) return null
    const wrong = problem ?? (kind === 'condition' || Number.isFinite(Number(value)) ? null : { key: 'graph.wrong.not_finite' })
    if (wrong) return reads.length > 0 ? { key: 'graph.wrong.copy', values: { n: copy + 1, problem: wrong } } : wrong
  }
  return null
}

/**
 * The nodes the engine works out with the graph's own default settings. It
 * builds only what a part needs when there is something to leave out: several
 * parts, a choice or a limit.
 */
function builtNodes(doc: GraphDoc, valueOf: ValueOf): Set<string> {
  const onDemand = Object.keys(doc.outputs).length > 1 || doc.nodes.some((n) => n.type === 'select' || n.type === 'require')
  if (!onDemand) return new Set(doc.nodes.map((n) => n.id))
  return upstreamOf(choicesMade(doc.nodes, valueOf), Object.values(doc.outputs))
}

/** An arc needs three points that are not in one line; the kernel cannot draw it otherwise. */
function flatArc(pieces: unknown): Said | null {
  if (!Array.isArray(pieces)) return null
  const points = pieces.map((p) => (isObject(p) ? { via: p.via as number[] | undefined, to: p.to as number[] } : { via: undefined, to: [] }))
  for (const [index, { via, to }] of points.entries()) {
    const from = points[(index + points.length - 1) % points.length].to
    if (!via || ![...from, ...via, ...to].every(isNumber)) continue
    const [ax, ay, bx, by] = [via[0] - from[0], via[1] - from[1], to[0] - from[0], to[1] - from[1]]
    if (Math.abs(ax * by - ay * bx) < 1e-9 * Math.max(1, Math.hypot(ax, ay) * Math.hypot(bx, by))) {
      return { key: 'graph.wrong.flat_arc', values: { n: index + 1 } }
    }
  }
  return null
}

/** A revolve's axis must lie in its outline's plane (both are literals). */
function revolveAxisProblem(node: GraphNode, source: GraphNode): Said | null {
  if (node.type !== 'revolve') return null
  const axis = node.params?.axis ?? NODE_TYPES.revolve?.params.axis?.default
  const plane = String(source.params?.plane ?? NODE_TYPES[source.type].params.plane?.default ?? 'XY')
  if (!PLANE_AXES[plane] || typeof axis !== 'string' || !AXES.includes(axis) || PLANE_AXES[plane].includes(axis)) return null
  return { key: 'graph.issue.revolve_axis', values: { axis: axis.toUpperCase(), plane } }
}

/** What a revolve refuses at render, where it can already be told from literal values. */
function revolveIssues(node: GraphNode, byId: Map<string, GraphNode>): GraphIssue[] {
  if (node.type !== 'revolve') return []
  const issues: GraphIssue[] = []
  const angle = node.params?.angle
  if (isNumber(angle) && !(angle > 0 && angle <= 360)) {
    issues.push(graphIssue({ key: 'graph.issue.at', values: { where: paramWords(node.type, 'angle'), problem: { key: 'graph.wrong.turn' } } }, { nodeId: node.id, param: 'angle' }))
  }
  const points = byId.get(dependenciesOf(node)[0])?.params?.points
  if (Array.isArray(points) && points.every((p) => Array.isArray(p) && p.length === 2 && p.every(isNumber))) {
    const reach = Math.max(...points.map((p) => Math.hypot((p as number[])[0], (p as number[])[1])))
    const limit = LIMITS.max_revolve_extent_mm
    if (reach > limit) issues.push(graphIssue({ key: 'graph.issue.revolve_reach', values: { reach: Math.round(reach), limit } }, { nodeId: node.id }))
  }
  return issues
}

/** Parse and validate. Throws with every problem listed, not just the first. */
export function parseGraph(text: string): GraphDoc {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (err) {
    throw new Error(`That file is not valid JSON: ${(err as Error).message}`)
  }
  const issues = validateGraph(parsed)
  if (issues.length > 0) {
    throw new Error(
      `This graph has ${issues.length} problem${issues.length === 1 ? '' : 's'}:\n`
        + issues.map((i) => `• ${i.nodeId ? `${i.nodeId}: ` : ''}${i.message}`).join('\n'),
    )
  }
  return parsed as GraphDoc
}
