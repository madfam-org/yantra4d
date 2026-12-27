/**
 * Client-side model for graph cartridge documents (.graph.json).
 *
 * Ported from sim4d's engine-core GraphManager (MPL-2.0, madfam-org/sim4d
 * @8780dd85) and relicensed into this AGPL-3.0 repo — MADFAM holds the whole
 * copyright. Two things were deliberately not carried over:
 *
 *   1. Sim4d stored connectivity twice — an `edges[]` array *and* per-node
 *      `inputs` — and kept them in sync by hand on every mutation. Yantra4D's
 *      format stores connectivity once, in `inputs`, and the UI derives edges
 *      from it. One representation cannot disagree with itself.
 *   2. Its `fromJSON` was a bare `JSON.parse` with no validation, so a
 *      malformed document failed later and elsewhere. Here, parsing validates
 *      against the same rules the server transpiler enforces, and says why
 *      (`graphValidation.ts`).
 *
 * The server remains the authority: this model exists so the editor can reject
 * a bad edit immediately instead of round-tripping to a render that will fail.
 */
import catalog from '../../config/graph-node-catalog.json'
import { english } from './graphWords'
import type { Said } from './graphWords'

/**
 * Socket types come from the catalog, not from this file: today `solid` and
 * `profile`, and whatever the engine adds next. Connections are checked by
 * equality, so a new socket type needs no change here.
 */
export type SocketType = string
/** `float`, `count`, `condition`, `points`, `path`, `series` and more: the catalog lists them. One the Studio does not know is edited by what it holds. */
export type ParamKind = string

export interface ParamSpec {
  kind: ParamKind
  default: unknown
  bindable: boolean
  /** G-EXPR: the param accepts an `{"expr": "..."}` value. Absent means no. */
  expr?: boolean
}

export interface NodeTypeSpec {
  output: SocketType
  inputs: Record<string, SocketType>
  params: Record<string, ParamSpec>
}

/** A param value worked out by a formula (G-EXPR). */
export interface ExpressionValue {
  expr: string
}

export type ParamValue = number | string | boolean | ExpressionValue | unknown[] | Record<string, unknown>

export interface NodePosition {
  x: number
  y: number
}

export interface GraphNode {
  id: string
  type: string
  params?: Record<string, ParamValue>
  inputs?: Record<string, string>
  meta?: Record<string, unknown>
}

/** A manifest parameter an expression may read (graph version 1.1). */
export interface DeclaredParameter {
  default: number | string | boolean
  /** String option → number, for select parameters whose options are not numeric. */
  map?: Record<string, number>
  /** `length`: the parameter is a text, and formulas read how many letters it has. */
  measure?: string
}

/** A named intermediate value (graph version 1.1), evaluated in list order. */
export interface DerivedValue {
  id: string
  expr: string
}

export interface GraphDoc {
  version: string
  units?: string
  meta?: Record<string, unknown>
  parameters?: Record<string, DeclaredParameter>
  derived?: DerivedValue[]
  nodes: GraphNode[]
  outputs: Record<string, string>
}

const rawCatalog = catalog as unknown as {
  nodes: Record<string, NodeTypeSpec>
  limits: {
    max_nodes: number
    max_outputs: number
    max_pattern_count: number
    max_parameters?: number
    max_derived?: number
    max_map_entries?: number
    max_polyline_points?: number
    max_revolve_extent_mm?: number
    max_samples?: number
    max_faces?: number
    max_text_length?: number
  }
  planes: string[]
  param_kinds?: Record<string, { reads?: string[]; literal?: string }>
}

export const NODE_TYPES = rawCatalog.nodes

/** The order people name settings in: how many, how large, turned how, placed where, and which corners last. */
const FIRST = ['when', 'text', 'count', 'around', 'rings', 'teeth', 'path', 'segments', 'points', 'w', 'width', 'd', 'length', 'diameter', 'size', 'module',
  'r', 'rx', 'ry', 'r1', 'r2', 'major', 'minor', 'radius', 'distance', 'thickness', 'factor', 'h', 'height', 'depth', 'pitch', 'sides', 'taper',
  'x', 'y', 'z', 'dx', 'dy', 'dz', 'angle', 'axis', 'wide', 'high']
const LAST = ['smooth', 'closed', 'font', 'style', 'centred', 'plane', 'corners', 'frenet', 'face', 'edges', 'faces', 'pick', 'rank', 'point', 'corner',
  'if_possible', 'trim', 'limit', 'instead', 'flank_points']

/** The names of a node's settings in reading order. The catalogue lists them by the alphabet; one it adds later goes in between. */
export function paramNames(spec: NodeTypeSpec | undefined): string[] {
  const rank = (name: string) => FIRST.includes(name) ? FIRST.indexOf(name) - FIRST.length : LAST.indexOf(name) + 1
  return Object.keys(spec?.params ?? {}).sort((a, b) => rank(a) - rank(b))
}
/** Names a formula of this kind may read besides the graph's own: `i`, the copy being placed, in a `series`. */
export function kindReads(kind: ParamKind): string[] {
  return rawCatalog.param_kinds?.[kind]?.reads ?? []
}
/** Every name that counts places somewhere, so no setting may be called that. */
export const COUNTERS = new Set(Object.keys(rawCatalog.param_kinds ?? {}).flatMap(kindReads))
const literalOf = (kind: ParamKind) => rawCatalog.param_kinds?.[kind]?.literal ?? ''
/** The words a value of this kind is one of, as the catalog lists them (`right | round`), or null for a kind that is no choice. */
export function kindChoices(kind: ParamKind): string[] | null {
  const literal = literalOf(kind)
  return literal.includes(' | ') ? literal.split(' | ') : null
}
/** Whether a path may also curve through several points or follow an ellipse. */
export const LONG_PIECES = literalOf('path').includes('through')
/** Whether a setting may be a text, whose letters a formula can count. */
export const HAS_TEXT = rawCatalog.param_kinds?.text !== undefined

/** Settings that matter only for some choices of another one. */
const ONLY_FOR: Record<string, [string, string[]]> = {
  rank: ['pick', ['by_radius']], point: ['pick', ['nearest', 'inside']], corner: ['pick', ['inside']],
}
/** Whether a setting does nothing with what the node has chosen: a box to look in, when every edge is taken. */
export function isIdle(node: GraphNode, param: string): boolean {
  const [by, choices] = ONLY_FOR[param] ?? []
  const spec = by === undefined ? undefined : paramSpec(node.type, by)
  if (by === undefined || choices === undefined || !spec) return false
  return !choices.includes(String(node.params?.[by] ?? spec.default))
}
/**
 * The engine's limits as the catalog states them. The Wave D limits fall back to
 * the engine's own constants (graph_engine.py MAX_GRAPH_PARAMETERS, MAX_DERIVED,
 * MAX_MAP_ENTRIES, MAX_POLYLINE_POINTS, MAX_REVOLVE_EXTENT, MAX_SAMPLES,
 * MAX_FACES, MAX_TEXT_LENGTH) for a catalog
 * generated before they were exported.
 */
export const LIMITS = {
  max_parameters: 128,
  max_derived: 256,
  max_map_entries: 64,
  max_polyline_points: 256,
  max_revolve_extent_mm: 1000,
  max_samples: 2000,
  max_faces: 512,
  max_text_length: 64,
  ...rawCatalog.limits,
} as Required<typeof rawCatalog.limits>
export const PLANES = rawCatalog.planes
export const AXES = ['x', 'y', 'z']
/** The two in-plane axes of each workplane — a revolve axis must be one of them. */
export const PLANE_AXES: Record<string, string[]> = { XY: ['x', 'y'], XZ: ['x', 'z'], YZ: ['y', 'z'] }

/**
 * Whether a param's whole value may be `{"expr": ...}`. A list (the points of an
 * outline, the pieces of a path) never is one: there the catalog's `expr` means
 * each number inside may be a formula.
 */
export function wholeValueExpressible(spec: ParamSpec | undefined): boolean {
  return spec?.expr === true && !Array.isArray(spec.default)
}

/**
 * A validation problem, addressed to whoever is editing the graph. `socket`,
 * `param` and `derivedId` say where on the node it is, so the editor can put
 * the marker on the exact row.
 */
export interface GraphIssue {
  /** The problem in English. */
  message: string
  /** The problem as a text to translate. */
  said?: Said
  nodeId?: string
  socket?: string
  param?: string
  /** Where inside a list the problem is: `[2, 'to', 0]` is the X the third piece of a path goes to. */
  at?: Array<string | number>
  derivedId?: string
}

export function graphIssue(said: Said, where: Omit<GraphIssue, 'message' | 'said'> = {}): GraphIssue {
  return { message: english(said), said, ...where }
}

export function isExpressionValue(value: unknown): value is ExpressionValue {
  return (
    typeof value === 'object' && value !== null && !Array.isArray(value) &&
    Object.keys(value).length === 1 && typeof (value as ExpressionValue).expr === 'string'
  )
}

/** Every formula inside a value, and where: the value itself, or a number in a list. */
export function formulasIn(value: unknown, at: Array<string | number> = []): Array<{ expr: string; at: Array<string | number> }> {
  if (isExpressionValue(value)) return [{ expr: value.expr, at }]
  if (typeof value !== 'object' || value === null) return []
  const entries: Array<[string | number, unknown]> = Array.isArray(value) ? [...value.entries()] : Object.entries(value)
  return entries.flatMap(([key, inner]) => formulasIn(inner, [...at, key]))
}

/** The catalog spec of one param, or undefined. */
export function paramSpec(type: string, name: string): ParamSpec | undefined {
  return NODE_TYPES[type]?.params[name]
}

/** Whether the catalog lets this param take an expression. */
export function isExpressible(type: string, name: string): boolean {
  return wholeValueExpressible(paramSpec(type, name))
}

export function nodeTypeNames(): string[] {
  return Object.keys(NODE_TYPES).sort()
}

/** Node types grouped for a palette: producers of profiles vs solids. */
export function nodeTypesByOutput(output: SocketType): string[] {
  return nodeTypeNames().filter((t) => NODE_TYPES[t].output === output)
}

export function emptyGraph(): GraphDoc {
  return { version: '1.0.0', units: 'mm', nodes: [], outputs: {} }
}

/** Default params for a node type, straight from the server's own defaults. */
export function defaultParams(type: string): Record<string, ParamValue> {
  const spec = NODE_TYPES[type]
  if (!spec) return {}
  const params: Record<string, ParamValue> = {}
  for (const [name, def] of Object.entries(spec.params)) params[name] = structuredCloneValue(def.default) as ParamValue
  return params
}

function structuredCloneValue(value: unknown): unknown {
  return typeof value === 'object' && value !== null ? JSON.parse(JSON.stringify(value)) : value
}

/** Every dependency cycle, each as the node ids involved. */
export function findCycles(nodes: GraphNode[]): string[][] {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const state = new Map<string, 'visiting' | 'done'>()
  const cycles: string[][] = []
  const seen = new Set<string>()

  // Iterative depth-first search: a deeply chained graph must not blow the stack.
  for (const start of byId.keys()) {
    if (state.get(start)) continue
    const path: string[] = []
    const stack: Array<{ id: string; deps: string[]; i: number }> = [
      { id: start, deps: dependenciesOf(byId.get(start)!), i: 0 },
    ]
    state.set(start, 'visiting')
    path.push(start)

    while (stack.length > 0) {
      const frame = stack[stack.length - 1]
      if (frame.i >= frame.deps.length) {
        state.set(frame.id, 'done')
        stack.pop()
        path.pop()
        continue
      }
      const next = frame.deps[frame.i++]
      if (!byId.has(next)) continue
      if (state.get(next) === 'visiting') {
        const cycle = path.slice(path.indexOf(next))
        const key = [...cycle].sort().join(',')
        if (!seen.has(key)) {
          seen.add(key)
          cycles.push(cycle)
        }
        continue
      }
      if (state.get(next) === 'done') continue
      state.set(next, 'visiting')
      path.push(next)
      stack.push({ id: next, deps: dependenciesOf(byId.get(next)!), i: 0 })
    }
  }
  return cycles
}

export function dependenciesOf(node: GraphNode): string[] {
  return Object.values(node.inputs ?? {})
}

/**
 * Node ids in dependency order — every node after the ones it consumes.
 * Returns null when the graph contains a cycle.
 */
export function topologicalOrder(nodes: GraphNode[]): string[] | null {
  const known = new Set(nodes.map((n) => n.id))
  const built = new Set<string>()
  let remaining = nodes
  // Pass after pass over what is left, in document order: the order the engine writes its script in.
  while (remaining.length > 0) {
    const waiting = remaining.filter((node) => {
      if (dependenciesOf(node).some((dep) => known.has(dep) && !built.has(dep))) return true
      built.add(node.id)
      return false
    })
    if (waiting.length === remaining.length) return null
    remaining = waiting
  }
  return [...built]
}

/**
 * Depth of each node — 0 for nodes with no inputs, otherwise one past the
 * deepest thing it consumes. Laying a graph out by depth puts sources on the
 * left and the final solid on the right, which is how these graphs read.
 * Returns null when the graph contains a cycle, since depth is then undefined.
 */
export function dependencyDepth(nodes: GraphNode[]): Map<string, number> | null {
  const order = topologicalOrder(nodes)
  if (!order) return null
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const depth = new Map<string, number>()
  for (const id of order) {
    const deps = dependenciesOf(byId.get(id)!).filter((d) => byId.has(d))
    depth.set(id, deps.length === 0 ? 0 : Math.max(...deps.map((d) => depth.get(d) ?? 0)) + 1)
  }
  return depth
}

/** The nodes each node goes into, in document order. */
export function consumersOf(nodes: GraphNode[]): Map<string, string[]> {
  const users = new Map<string, string[]>()
  for (const node of nodes) {
    for (const from of new Set(dependenciesOf(node))) {
      const known = users.get(from)
      if (known) known.push(node.id)
      else users.set(from, [node.id])
    }
  }
  return users
}

/** Ids of every node downstream of the given ones, themselves included. */
export function downstreamOf(nodes: GraphNode[], ...nodeIds: string[]): Set<string> {
  const users = consumersOf(nodes)
  const found = new Set<string>(nodeIds)
  for (const id of found) for (const user of users.get(id) ?? []) found.add(user)
  return found
}

/** A node id not already used, derived from the type name. */
export function uniqueNodeId(nodes: GraphNode[], type: string): string {
  const base = type.replace(/[^A-Za-z0-9_]/g, '_')
  const used = new Set(nodes.map((n) => n.id))
  for (let i = 1; ; i += 1) {
    const candidate = `${base}_${i}`
    if (!used.has(candidate)) return candidate
  }
}

// ── Immutable edits ───────────────────────────────────────────────────────────
// Each returns a new document; React state updates stay predictable and undo
// is a matter of keeping previous values.

export function addNode(doc: GraphDoc, type: string, id?: string): GraphDoc {
  if (!NODE_TYPES[type]) throw new Error(`Unknown node type "${type}"`)
  const nodeId = id ?? uniqueNodeId(doc.nodes, type)
  const node: GraphNode = { id: nodeId, type, params: defaultParams(type) }
  if (Object.keys(NODE_TYPES[type].inputs).length > 0) node.inputs = {}
  return { ...doc, nodes: [...doc.nodes, node] }
}

/** Remove a node, and every reference to it from inputs and outputs. */
export function removeNode(doc: GraphDoc, nodeId: string): GraphDoc {
  const nodes = doc.nodes
    .filter((n) => n.id !== nodeId)
    .map((n) => {
      if (!n.inputs) return n
      const kept = Object.entries(n.inputs).filter(([, ref]) => ref !== nodeId)
      if (kept.length === Object.keys(n.inputs).length) return n
      return { ...n, inputs: Object.fromEntries(kept) }
    })
  const outputs = Object.fromEntries(Object.entries(doc.outputs).filter(([, ref]) => ref !== nodeId))
  return { ...doc, nodes, outputs }
}

export function setNodeParam(doc: GraphDoc, nodeId: string, name: string, value: ParamValue): GraphDoc {
  return {
    ...doc,
    nodes: doc.nodes.map((n) =>
      n.id === nodeId ? { ...n, params: { ...(n.params ?? {}), [name]: value } } : n,
    ),
  }
}

/** Revert a param to the catalog default by removing the stored value. */
export function clearNodeParam(doc: GraphDoc, nodeId: string, name: string): GraphDoc {
  return {
    ...doc,
    nodes: doc.nodes.map((n) => {
      if (n.id !== nodeId || !n.params || !(name in n.params)) return n
      const { [name]: _removed, ...rest } = n.params
      return { ...n, params: rest }
    }),
  }
}

/**
 * Where the editor drew a node. Stored in `meta`, which the renderer ignores,
 * so moving a node never changes the geometry or the render cache key.
 */
export function setNodePosition(doc: GraphDoc, nodeId: string, position: NodePosition): GraphDoc {
  return { ...doc, nodes: doc.nodes.map((n) => (n.id === nodeId ? placed(n, position) : n)) }
}

function placed(node: GraphNode, at: NodePosition): GraphNode {
  return { ...node, meta: { ...(node.meta ?? {}), position: { x: Math.round(at.x), y: Math.round(at.y) } } }
}

/** Keep every node where it is drawn now, so moving one leaves the others alone. */
export function freezePositions(doc: GraphDoc, positions: Map<string, NodePosition>): GraphDoc {
  return { ...doc, nodes: doc.nodes.map((n) => (positions.has(n.id) ? placed(n, positions.get(n.id)!) : n)) }
}

/** Forget every stored place, so the graph is laid out from its wires again. */
export function clearPositions(doc: GraphDoc): GraphDoc {
  return {
    ...doc,
    nodes: doc.nodes.map((n) => {
      if (!n.meta || !('position' in n.meta)) return n
      const { position: _position, ...meta } = n.meta
      const { meta: _meta, ...node } = n
      return Object.keys(meta).length > 0 ? { ...node, meta } : node
    }),
  }
}

/** The stored editor position of a node, if it has a valid one. */
export function nodePosition(node: GraphNode): NodePosition | null {
  const pos = node.meta?.position as Partial<NodePosition> | undefined
  if (!pos || typeof pos.x !== 'number' || typeof pos.y !== 'number') return null
  if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y)) return null
  return { x: pos.x, y: pos.y }
}

export type ConnectionRefusal =
  | { reason: 'no_node'; id: string }
  | { reason: 'no_socket'; type: string; socket: string }
  | { reason: 'kind'; socket: string; needed: string; given: string }
  | { reason: 'loop' }
  | { reason: 'stack_needed' }
  | { reason: 'stack_only' }
  | { reason: 'outline_used'; other: string }

/**
 * A stack is several outlines, which only a loft or a taller stack can read,
 * and a loft of a single outline has nothing to join.
 */
export function stackRefusal(sourceType: string, targetType: string, socket: string): ConnectionRefusal | null {
  if (NODE_TYPES[sourceType]?.output !== 'profile') return null
  const stacked = sourceType === 'profile_stack'
  if (stacked === (targetType === 'loft') || (targetType === 'profile_stack' && socket === 'lower')) return null
  return { reason: stacked ? 'stack_only' : 'stack_needed' }
}

/**
 * What may be connected to one node: `(socket, source)` gives null, or why not.
 * The rules `connect()` enforces, as facts an interface can put in the visitor's
 * language. Built once per node, so asking it about every node of a large graph
 * stays quick.
 */
export function connectionRules(doc: GraphDoc, targetId: string): (socket: string, sourceId: string) => ConnectionRefusal | null {
  const byId = new Map(doc.nodes.map((n) => [n.id, n]))
  const target = byId.get(targetId)
  const below = target ? downstreamOf(doc.nodes, targetId) : new Set<string>()
  const users = consumersOf(doc.nodes)
  return (socket, sourceId) => {
    if (!target) return { reason: 'no_node', id: targetId }
    const spec = NODE_TYPES[target.type]
    // Of a type the catalog lacks, only the inputs it already has are known, and not what they take.
    const needed = spec ? spec.inputs[socket] : target.inputs?.[socket] !== undefined ? 'any' : undefined
    if (!needed) return { reason: 'no_socket', type: target.type, socket }
    const source = byId.get(sourceId)
    if (!source) return { reason: 'no_node', id: sourceId }
    const given = NODE_TYPES[source.type]?.output
    if (needed !== 'any' && given !== needed) return { reason: 'kind', socket, needed, given: given ?? '' }
    if (below.has(sourceId)) return { reason: 'loop' }
    const stack = stackRefusal(source.type, target.type, socket)
    if (stack) return stack
    const other = given === 'profile' ? (users.get(sourceId) ?? []).find((id) => id !== targetId) : undefined
    return other ? { reason: 'outline_used', other } : null
  }
}

/** Why source → target.socket may not be connected, or null when it may. */
export function connectionRefusal(doc: GraphDoc, targetId: string, socket: string, sourceId: string): ConnectionRefusal | null {
  return connectionRules(doc, targetId)(socket, sourceId)
}

/** Connect source → target.socket, refusing a connection that would loop. */
export function connect(doc: GraphDoc, targetId: string, socket: string, sourceId: string): GraphDoc {
  const refusal = connectionRefusal(doc, targetId, socket, sourceId)
  if (refusal) throw new Error(`Cannot connect "${sourceId}" to "${targetId}.${socket}": ${JSON.stringify(refusal)}`)
  return {
    ...doc,
    nodes: doc.nodes.map((n) =>
      n.id === targetId ? { ...n, inputs: { ...(n.inputs ?? {}), [socket]: sourceId } } : n,
    ),
  }
}

export function disconnect(doc: GraphDoc, targetId: string, socket: string): GraphDoc {
  return {
    ...doc,
    nodes: doc.nodes.map((n) => {
      if (n.id !== targetId || !n.inputs) return n
      const { [socket]: _removed, ...rest } = n.inputs
      return { ...n, inputs: rest }
    }),
  }
}

export function setOutput(doc: GraphDoc, partId: string, nodeId: string): GraphDoc {
  return { ...doc, outputs: { ...doc.outputs, [partId]: nodeId } }
}

export function removeOutput(doc: GraphDoc, partId: string): GraphDoc {
  const { [partId]: _removed, ...rest } = doc.outputs
  return { ...doc, outputs: rest }
}

export function serializeGraph(doc: GraphDoc): string {
  return `${JSON.stringify(doc, null, 2)}\n`
}
