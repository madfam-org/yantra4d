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
  LONG_PIECES,
  NODE_TYPES,
  PLANE_AXES,
  dependenciesOf,
  findCycles,
  formulasIn,
  graphIssue,
  isExpressionValue,
  kindChoices,
  kindReads,
  stackRefusal,
  wholeValueExpressible,
} from './graphDocument'
import type { ConnectionRefusal, GraphDoc, GraphIssue, GraphNode, ParamKind, ParamSpec } from './graphDocument'
import { buildScope, checkExpression, evaluateAt, expressionIdentifiers, requiredVersion, textProblem, versionAtLeast11 } from './graphExpressions'
import { choicesMade, countsOf, placesOf, upstreamOf, valueReader } from './graphReadOnly'
import type { ValueOf } from './graphReadOnly'
import { choiceWords, kindWords, paramWords, socketWords, typeWords } from './graphWords'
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
const isPlace = (value: unknown, size: number) => Array.isArray(value) && value.length === size && value.every(isCoordinate)
const isPair = (value: unknown) => isPlace(value, 2)

/**
 * Check one literal value against its param kind — the same checks the
 * server's `_literal` makes before it emits a number. Returns why it is
 * wrong, or null. Unknown kinds are the engine's business, not ours.
 */
export function literalProblem(kind: ParamKind, value: unknown): Said | null {
  /** A list with so many entries, each of them right; `entry` says which one is not. */
  const list = (low: number, high: number, right: (entry: unknown, index: number) => boolean, size: string, entry: string): Said | null => {
    if (!Array.isArray(value) || value.length < low || value.length > high) return { key: size, values: { low, high } }
    const bad = value.findIndex((v, index) => !right(v, index))
    return bad < 0 ? null : { key: entry, values: { n: bad + 1 } }
  }
  const most = LIMITS.max_polyline_points
  switch (kind) {
    case 'float':
    case 'series':
    case 'grid': return isNumber(value) ? null : { key: 'graph.wrong.number' }
    case 'count':
    case 'samples': {
      if (!Number.isInteger(value)) return { key: 'graph.wrong.whole' }
      const [low, high] = kind === 'count' ? [1, LIMITS.max_pattern_count] : [3, LIMITS.max_samples]
      return (value as number) >= low && (value as number) <= high ? null : { key: 'graph.wrong.between', values: { low, high } }
    }
    case 'selector':
      if (typeof value !== 'string') return { key: 'graph.wrong.selector' }
      if (value.length > MAX_SELECTOR) return { key: 'graph.wrong.selector_long', values: { max: MAX_SELECTOR } }
      return SELECTOR_RE.test(value) ? null : { key: 'graph.wrong.selector' }
    case 'condition': return typeof value === 'boolean' ? null : { key: 'graph.wrong.condition' }
    case 'text': return textProblem(value)
    case 'point': return isPlace(value, 3) ? null : { key: 'graph.wrong.place' }
    case 'points': return list(3, most, isPair, 'graph.wrong.points', 'graph.wrong.point')
    case 'points3': return list(3, most, (point) => isPlace(point, 3), 'graph.wrong.points', 'graph.wrong.point3')
    case 'path': return list(2, most, isPiece, 'graph.wrong.pieces', 'graph.wrong.piece')
    case 'open_path':
      if (Array.isArray(value) && isPiece(value[0]) && Object.keys(value[0] as object).length > 1) return { key: 'graph.wrong.start' }
      return list(2, most, isPiece, 'graph.wrong.pieces', 'graph.wrong.piece')
    case 'faces': return list(4, LIMITS.max_faces, isFace, 'graph.wrong.faces', 'graph.wrong.face')
    default: {
      // An axis, a plane, a font and the like: one of the words the catalog lists.
      const choices = kindChoices(kind)
      if (!choices || choices.includes(value as string)) return null
      const said = kind === 'axis' || kind === 'plane' ? choices.map((c) => c.toUpperCase()) : choices.map((c) => choiceWords(kind, c))
      return { key: 'graph.wrong.one_of', values: { choices: said } }
    }
  }
}

/** A face of a solid: three or more different corners, by their numbers. */
const isFace = (face: unknown) => Array.isArray(face) && face.length >= 3 && face.length <= LIMITS.max_polyline_points
  && face.every((n) => Number.isInteger(n) && n >= 0) && new Set(face).size === face.length

/**
 * A piece of a path: a straight line `{to}`, an arc `{via, to}`, a smooth curve
 * `{through, to}`, or a piece of an ellipse `{centre, radii, to}`.
 */
function isPiece(piece: unknown): boolean {
  if (!isObject(piece) || !isPair(piece.to)) return false
  const { via, through, centre, radii } = piece
  switch (Object.keys(piece).filter((key) => key !== 'to').sort().join()) {
    case '': return true
    case 'via': return isPair(via)
    case 'through': return LONG_PIECES && Array.isArray(through) && through.length >= 1 && through.length <= LIMITS.max_polyline_points && through.every(isPair)
    case 'centre,radii': return LONG_PIECES && isPair(centre) && isPair(radii)
    default: return false
  }
}

/** What the parts of a piece are called where one of their numbers is meant. */
const PIECE_PLACES: Record<string, string> = { via: 'graph.piece_through', through: 'graph.piece_curve', centre: 'graph.piece_centre', radii: 'graph.piece_radius' }

/** What to call the place of a value: "Width", "Points, point 3 Y", "Pieces, piece 2 end X", "Corner of the box, Z". */
function placeWords(type: string, param: string, at: Array<string | number>): SaidValue {
  const name = paramWords(type, param)
  if (at.length === 0) return name
  const axis = 'XYZ'[Number(at[at.length - 1])]
  if (at.length === 1) return { key: 'graph.issue.inside', values: { name, place: axis } }
  const n = Number(at[0]) + 1
  const place: Said = at.length === 2
    ? { key: 'graph.point_coordinate', values: { n, axis } }
    : { key: PIECE_PLACES[at[1]] ?? 'graph.piece_to', values: { n, axis, ...(at.length === 4 ? { point: Number(at[2]) + 1 } : {}) } }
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
      if (!def || valueProblem(def, value)) continue
      for (const { expr, at } of formulasIn(value)) {
        for (const id of expressionIdentifiers(expr)) read.add(id)
        // Every copy, or every point: a formula may be fine for the first and not for the last.
        const reads = kindReads(def.kind)
        const places = reads.length > 0 ? placesOf(countsOf(node, valueOf), reads) : [{}]
        const problem = formulaProblem(expr, { declared, scope, derivedIds }, def.kind, built.has(node.id), places, countsCopies(node.type))
        if (problem) {
          const where = placeWords(node.type, param, at)
          issues.push(graphIssue({ key: 'graph.issue.at', values: { where, problem } }, { nodeId: node.id, param, ...(at.length > 0 ? { at } : {}) }))
        }
      }
      if (built.has(node.id)) {
        const problem = shapeProblem(def.kind, () => valueOf(node, param), () => valueOf(node, 'points'))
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
 * the engine works out nothing else. `places` is where it is tried.
 */
function formulaProblem(
  expr: string,
  { declared, scope, derivedIds }: { declared: NonNullable<GraphDoc['parameters']>; scope: Record<string, number | boolean>; derivedIds: Set<string> },
  kind: ParamKind, built: boolean, places: Array<Record<string, number>>, copies: boolean,
): Said | null {
  const { problem, waits, readable } = checkExpression(expr, declared, scope, derivedIds, places[0])
  if (problem && !readable) return problem
  if (!built || waits) return null
  const given = evaluateAt(expr, scope, places)
  const at = given.findIndex((value) => typeof value === 'object' || (kind !== 'condition' && !Number.isFinite(Number(value))))
  if (at < 0) return null
  const value = given[at]
  const wrong: Said = typeof value === 'object' ? value : { key: 'graph.wrong.not_finite' }
  const { i, j } = places[at]
  if (i === undefined) return wrong
  if (j !== undefined) return { key: 'graph.wrong.ring_point', values: { ring: j + 1, n: i + 1, problem: wrong } }
  return { key: copies ? 'graph.wrong.copy' : 'graph.wrong.at_point', values: { n: i + 1, problem: wrong } }
}

/** Whether `i` counts copies of a solid on this type of node, and not the points of an outline. */
export function countsCopies(type: string): boolean {
  return NODE_TYPES[type]?.params.count?.kind !== 'samples'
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

/** What the kernel cannot make of a list whose every number is fine by itself. */
function shapeProblem(kind: ParamKind, value: () => unknown, points: () => unknown): Said | null {
  if (kind === 'faces') return strayFace(value(), points())
  if (kind !== 'path' && kind !== 'open_path') return null
  const pieces = value()
  return flatArc(pieces) ?? offEllipse(pieces)
}

/** An arc needs three points that are not in one line; the kernel cannot draw it otherwise. */
function flatArc(pieces: unknown): Said | null {
  if (!Array.isArray(pieces)) return null
  const points = pieces.map((p) => (isObject(p) && Array.isArray(p.to) ? { via: p.via as number[] | undefined, to: p.to as number[] } : { via: undefined, to: [] }))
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

/** A piece of an ellipse has to start and end on that ellipse; the engine cannot draw it otherwise. */
function offEllipse(pieces: unknown): Said | null {
  if (!Array.isArray(pieces)) return null
  for (const [index, piece] of pieces.entries()) {
    const from = (pieces[(index + pieces.length - 1) % pieces.length] as { to?: unknown })?.to
    const { centre, radii, to } = (piece ?? {}) as Record<string, unknown>
    if (!centre || ![centre, radii, from, to].every((pair) => Array.isArray(pair) && pair.length === 2 && pair.every(isNumber))) continue
    const [[cx, cy], [rx, ry], ...ends] = [centre, radii, from, to] as number[][]
    if (!(rx > 0) || !(ry > 0)) return { key: 'graph.wrong.ellipse_size', values: { n: index + 1 } }
    if (ends.some(([x, y]) => Math.abs(Math.hypot((x - cx) / rx, (y - cy) / ry) - 1) > 1e-6)) return { key: 'graph.wrong.off_ellipse', values: { n: index + 1 } }
  }
  return null
}

/** A face may only name corners that are there. */
function strayFace(faces: unknown, points: unknown): Said | null {
  if (!Array.isArray(faces) || !Array.isArray(points)) return null
  for (const [index, face] of (faces as number[][]).entries()) {
    const corner = face.find((n) => n >= points.length)
    if (corner !== undefined) return { key: 'graph.wrong.face_corner', values: { n: index + 1, corner: corner + 1 } }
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
