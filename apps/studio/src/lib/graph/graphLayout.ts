/**
 * Where each node is drawn.
 *
 * A graph reads top to bottom, like a recipe: what a part starts from at the
 * top, the finished part at the bottom. The first input of a node (the body
 * being worked on) stays in its own column and runs straight down; whatever is
 * added to it or cut from it arrives from the columns to its right. Because a
 * column is empty between a node and the one it feeds, no wire of a tree runs
 * behind an unrelated card, and the picture stays as narrow as the deepest
 * nesting rather than as wide as the number of shapes.
 *
 * Steps that only pass one shape along (outline → extrude → move) can be drawn
 * as one stack with no wire between them (`stacked`).
 *
 * A node the author has moved carries its position in `meta.position` and keeps
 * it. A graph with a loop has no reading order, so it falls back to a grid
 * rather than drawing nothing: the author needs to see the loop to break it.
 */
import { NODE_TYPES, nodePosition, topologicalOrder } from './graphDocument'
import type { GraphNode, NodePosition } from './graphDocument'

export const CARD_WIDTH = 212
export const COLUMN_GAP = 28
export const ROW_GAP = 36
/** Height of the lines a card may have; the card is styled to exactly these. */
export const CARD_LINE = 54
export const CARD_SOCKETS = 22
export const CARD_FOOT = 26

const COLUMN = CARD_WIDTH + COLUMN_GAP

export type StackPlace = 'single' | 'first' | 'middle' | 'last'

export interface FlowLayout {
  positions: Map<string, NodePosition>
  /** Where each node sits in its stack; every node is `single` when not stacked. */
  stack: Map<string, StackPlace>
  width: number
  height: number
}

export interface FlowOptions {
  /** The finished parts' nodes, in the order they are drawn, left to right. */
  roots?: string[]
  heightOf?: (node: GraphNode) => number
  /** Draw steps that only pass one shape along as one stack. */
  stacked?: boolean
  /**
   * `tall` tucks side branches under each other (a narrow panel); `wide` sets
   * them side by side (a full stage).
   */
  shape?: 'tall' | 'wide'
}

/** A node type's sockets, left to right: the body first, and a choice's "yes" before its "no". */
export function socketNames(type: string): string[] {
  const sockets = Object.keys(NODE_TYPES[type]?.inputs ?? {})
  return type === 'select' ? sockets.sort((a) => (a === 'if_true' ? -1 : 1)) : sockets
}

/** A node's sockets. A type the catalog lacks has the ones it is wired by, so it is drawn with its wires. */
export function socketsOf(node: Pick<GraphNode, 'type' | 'inputs'>): string[] {
  const sockets = socketNames(node.type)
  for (const socket of Object.keys(node.inputs ?? {})) if (!sockets.includes(socket)) sockets.push(socket)
  return sockets
}

/** What a socket takes: 'solid', 'profile'…; a solid for one the catalog does not know. */
export function socketKind(type: string, socket: string): string {
  return NODE_TYPES[type]?.inputs[socket] ?? 'solid'
}

/** The nodes wired into a node, in socket order, ignoring references to nothing. */
export function wiredInputs(node: GraphNode, byId: Map<string, GraphNode>): Array<{ socket: string; from: string }> {
  const inputs = node.inputs ?? {}
  return socketsOf(node).filter((s) => byId.has(inputs[s])).map((socket) => ({ socket, from: inputs[socket] }))
}

/** Nodes nothing else consumes, after the ones already named. */
function allRoots(nodes: GraphNode[], byId: Map<string, GraphNode>, named: string[]): string[] {
  const consumed = new Set(nodes.flatMap((n) => wiredInputs(n, byId).map((i) => i.from)))
  const roots = [...new Set(named.filter((id) => byId.has(id)))]
  for (const node of nodes) if (!consumed.has(node.id) && !roots.includes(node.id)) roots.push(node.id)
  return roots
}

/**
 * The order a person would build in: everything a node needs right before it,
 * one branch at a time, part after part. Falls back to document order when the
 * graph has a loop.
 */
export function buildOrder(nodes: GraphNode[], roots: string[] = []): string[] {
  if (!topologicalOrder(nodes)) return nodes.map((n) => n.id)
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const order: string[] = []
  const seen = new Set<string>()
  const visit = (id: string) => {
    if (seen.has(id)) return
    seen.add(id)
    for (const { from } of wiredInputs(byId.get(id)!, byId)) visit(from)
    order.push(id)
  }
  for (const root of allRoots(nodes, byId, roots)) visit(root)
  return order
}

interface Box {
  id: string
  column: number
  top: number
  bottom: number
}

/** Boxes by their column, so that only those that could meet are compared. */
function byColumn(boxes: Box[], into = new Map<number, Box[]>()): Map<number, Box[]> {
  for (const box of boxes) {
    const column = into.get(box.column)
    if (column) column.push(box)
    else into.set(box.column, [box])
  }
  return into
}

const meet = (p: Box, q: Box, up = 0) => p.top - up < q.bottom + ROW_GAP && q.top < p.bottom - up + ROW_GAP

/** Whether `block`, moved right by `columns`, meets any box in `fixed`. */
const overlaps = (fixed: Map<number, Box[]>, block: Box[], columns: number) =>
  block.some((p) => fixed.get(p.column + columns)?.some((q) => meet(p, q)))

/** How far up `block` must move so that none of its boxes meet one in `fixed`. */
function liftClear(block: Box[], fixed: Map<number, Box[]>): number {
  let up = 0
  for (let moved = true; moved;) {
    moved = false
    for (const p of block) {
      for (const q of fixed.get(p.column) ?? []) {
        if (!meet(p, q, up)) continue
        up = p.bottom + ROW_GAP - q.top
        moved = true
      }
    }
  }
  return up
}

function gridLayout(nodes: GraphNode[], heightOf: (n: GraphNode) => number): FlowLayout {
  const row = Math.max(0, ...nodes.map(heightOf)) + ROW_GAP
  const positions = new Map(nodes.map((n, i) => [n.id, { x: (i % 3) * COLUMN, y: Math.floor(i / 3) * row }]))
  return {
    positions,
    stack: new Map(nodes.map((n) => [n.id, 'single' as const])),
    width: Math.min(nodes.length, 3) * COLUMN,
    height: Math.ceil(nodes.length / 3) * row,
  }
}

export function layoutGraph(nodes: GraphNode[], options: FlowOptions = {}): FlowLayout {
  const { roots: named = [], heightOf = () => CARD_LINE, stacked = false, shape = 'tall' } = options
  const order = topologicalOrder(nodes)
  const layout = order ? flowLayout(nodes, named, heightOf, stacked, shape) : gridLayout(nodes, heightOf)
  if (!nodes.some((n) => nodePosition(n))) return layout

  // A card the author has not placed keeps its place beside the one it goes into.
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const shifts = new Map<string, NodePosition>()
  for (const id of order ? [...order].reverse() : byId.keys()) {
    const node = byId.get(id)!
    const flowed = layout.positions.get(id)!
    const stored = nodePosition(node)
    const shift = stored ? { x: stored.x - flowed.x, y: stored.y - flowed.y } : shifts.get(id)
    if (!shift) continue
    layout.positions.set(id, { x: flowed.x + shift.x, y: flowed.y + shift.y })
    if (order) for (const { from } of wiredInputs(node, byId)) if (!shifts.has(from)) shifts.set(from, shift)
  }
  return layout
}

function flowLayout(
  nodes: GraphNode[],
  named: string[],
  heightOf: (n: GraphNode) => number,
  stacked: boolean,
  shape: 'tall' | 'wide',
): FlowLayout {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const roots = allRoots(nodes, byId, named)
  const consumers = new Map<string, string[]>()
  for (const node of nodes) {
    for (const { from } of wiredInputs(node, byId)) consumers.set(from, [...(consumers.get(from) ?? []), node.id])
  }

  // A stack is a run of nodes where each takes one shape and is the only one to use it.
  const stackOf = new Map<string, string[]>()
  for (const id of buildOrder(nodes, named)) {
    const inputs = wiredInputs(byId.get(id)!, byId)
    const before = inputs.length === 1 ? inputs[0].from : null
    const joins = stacked && before !== null && consumers.get(before)!.length === 1 && !named.includes(before)
    const run = joins ? stackOf.get(before)! : []
    run.push(id)
    stackOf.set(id, run)
  }
  const headOf = (id: string) => stackOf.get(id)![0]
  const tailOf = (id: string) => stackOf.get(id)![stackOf.get(id)!.length - 1]

  // Steps to the finished part, so a shape used twice is drawn above both uses.
  const distance = new Map<string, number>()
  for (const id of [...buildOrder(nodes, named)].reverse()) {
    distance.set(id, Math.max(-1, ...(consumers.get(id) ?? []).map((c) => distance.get(c) ?? 0)) + 1)
  }
  const ownerOf = (id: string) => (consumers.get(id) ?? []).reduce<string | null>(
    (best, c) => (best === null || distance.get(c)! > distance.get(best)! ? c : best), null)

  /** The boxes of a stack and everything above it; the stack's bottom is at 0, column 0. */
  const place = (tail: string): Box[] => {
    const run = stackOf.get(tail)!
    const boxes: Box[] = []
    let bottom = 0
    for (const id of [...run].reverse()) {
      const top = bottom - heightOf(byId.get(id)!)
      boxes.push({ id, column: 0, top, bottom })
      bottom = top
    }
    const base = bottom - ROW_GAP
    const head = run[0]
    const owned = [...new Set(wiredInputs(byId.get(head)!, byId).map((i) => i.from))]
      .filter((from) => ownerOf(from) === head)
      .map((from) => place(tailOf(from)).map((b) => ({ ...b, top: b.top + base, bottom: b.bottom + base })))
    if (owned.length === 0) return boxes
    const [body, ...sides] = owned
    const settled = byColumn(shape === 'wide' ? body : [])
    for (const side of sides) {
      let column = 1
      while (overlaps(settled, side, column)) column += 1
      byColumn(side.map((b) => ({ ...b, column: b.column + column })), settled)
    }
    if (shape === 'tall') {
      const up = liftClear(body, settled)
      byColumn(body.map((b) => ({ ...b, top: b.top - up, bottom: b.bottom - up })), settled)
    }
    return [...boxes, ...[...settled.values()].flat()]
  }

  // What no finished part uses, such as a node just added, stands to the right of them all.
  const all: Box[] = []
  const settled = new Map<number, Box[]>()
  let first = 0
  for (const root of roots) {
    if (first === 0 && all.length > 0 && !named.includes(root)) first = Math.max(...settled.keys()) + 1
    const tree = place(tailOf(root))
    let column = first
    while (overlaps(settled, tree, column)) column += 1
    const placed = tree.map((b) => ({ ...b, column: b.column + column }))
    all.push(...placed)
    byColumn(placed, settled)
  }

  const top = Math.min(0, ...all.map((b) => b.top))
  const stack = new Map<string, StackPlace>()
  for (const id of stackOf.keys()) {
    const run = stackOf.get(id)!
    stack.set(id, run.length === 1 ? 'single' : id === headOf(id) ? 'first' : id === run[run.length - 1] ? 'last' : 'middle')
  }
  return {
    positions: new Map(all.map((b) => [b.id, { x: b.column * COLUMN, y: b.top - top }])),
    stack,
    width: all.length ? (Math.max(...all.map((b) => b.column)) + 1) * COLUMN - COLUMN_GAP : 0,
    height: 0 - top,
  }
}

/** A free spot for a new node: right of everything, level with the lowest one. */
export function nextFreePosition(positions: Iterable<NodePosition>): NodePosition {
  const all = [...positions]
  if (all.length === 0) return { x: 0, y: 0 }
  return { x: Math.max(...all.map((p) => p.x)) + COLUMN, y: Math.max(...all.map((p) => p.y)) }
}
