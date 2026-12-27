/**
 * Folding a large graph into the parts a person would name.
 *
 * A step belongs to a node when everything made from it goes through that node:
 * the circle and the height behind a drilled hole belong to the hole. Folding a
 * node hides what belongs to it and nothing else, so a shape used in two places
 * is never hidden inside one of them. (In graph terms this is the dominator
 * tree, read from the finished parts back.)
 *
 * Finished parts, and nodes nothing uses yet, are never hidden.
 */
import { dependenciesOf, topologicalOrder } from './graphDocument'
import type { GraphNode } from './graphDocument'

/** Up to this many nodes a graph is simply shown; beyond it, it opens with about this many cards. */
export const FOLD_FROM = 24
/** How many more cards opening one of them brings, when it holds that many. */
const OPEN_MORE = 8
/** The least a large graph opens with, when it has that many. */
const AT_LEAST = 8
/** From this many alike in a row, a row of steps is one thing to a reader: "40 teeth", "one of 12 versions". */
export const RUN = 4

export interface FoldTree {
  /** The node each step belongs to; null for one that stands on its own. */
  owner: Map<string, string | null>
  /** The steps right under each node, in document order. */
  steps: Map<string, string[]>
  /** How many steps belong to each node, at any depth. */
  size: Map<string, number>
  /** How many alike follow each other from each node down: a tooth added to teeth, a choice after a choice. */
  run: Map<string, number>
}

/** What belongs to what, or null for a graph with a loop, which has no such order. */
export function foldTree(nodes: GraphNode[], outputs: Iterable<string>): FoldTree | null {
  const order = topologicalOrder(nodes)
  if (!order) return null
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const consumers = new Map<string, string[]>(nodes.map((n) => [n.id, []]))
  for (const node of nodes) for (const from of new Set(dependenciesOf(node))) consumers.get(from)?.push(node.id)

  const finished = new Set(outputs)
  const owner = new Map<string, string | null>()
  const depth = new Map<string, number>()
  // Consumers before what they are made from, so every consumer's own owner is known.
  for (const id of [...order].reverse()) {
    const [first, ...others] = consumers.get(id) as string[]
    let common: string | null = finished.has(id) ? null : first ?? null
    for (const other of others) {
      let b: string | null = other
      while (common !== b && common !== null && b !== null) {
        if ((depth.get(common) as number) >= (depth.get(b) as number)) common = owner.get(common) ?? null
        else b = owner.get(b) ?? null
      }
      if (common !== b) common = null
    }
    owner.set(id, common)
    depth.set(id, common === null ? 0 : (depth.get(common) as number) + 1)
  }

  const steps = new Map<string, string[]>()
  for (const id of byId.keys()) {
    const of = owner.get(id)
    if (of) steps.set(of, [...(steps.get(of) ?? []), id])
  }
  const size = new Map<string, number>()
  const run = new Map<string, number>()
  for (const id of order) {
    const node = byId.get(id) as GraphNode
    const own = steps.get(id) ?? []
    size.set(id, own.reduce((sum, step) => sum + 1 + (size.get(step) ?? 0), 0))
    const alike = dependenciesOf(node).filter((from) => own.includes(from) && isAlike(node, byId.get(from) as GraphNode))
    run.set(id, 1 + Math.max(0, ...alike.map((from) => run.get(from) ?? 0)))
  }
  return { owner, steps, size, run }
}

/** Two choices in a row are one choice with more answers; anything else is alike when it has the same name too. */
function isAlike(a: GraphNode, b: GraphNode): boolean {
  return a.type === b.type && (a.type === 'select' || JSON.stringify(a.meta?.label) === JSON.stringify(b.meta?.label))
}

interface Opening {
  open: Set<string>
  /** Cards in view that still hide something, or nothing. */
  closed: string[]
  room: number
}

/** Open the node that hides the most, again and again, while the cards still fit. */
function openLargest(tree: FoldTree, { open, closed, room }: Opening, runs: boolean): Opening {
  const next = { open: new Set(open), closed: [...closed], room }
  for (;;) {
    let best = -1
    next.closed.forEach((id, i) => {
      const cards = (tree.steps.get(id) ?? []).length
      if (cards === 0 || cards > next.room || (!runs && (tree.run.get(id) as number) >= RUN)) return
      if (best < 0 || (tree.size.get(id) as number) > (tree.size.get(next.closed[best]) as number)) best = i
    })
    if (best < 0) return next
    const [id] = next.closed.splice(best, 1)
    const steps = tree.steps.get(id) as string[]
    next.open.add(id)
    next.room -= steps.length
    next.closed.push(...steps)
  }
}

/** The nodes that are open when a graph is first shown: a row of steps that are alike stays one card. */
export function openedAtFirst(tree: FoldTree): Set<string> {
  if (tree.owner.size <= FOLD_FROM) return new Set(tree.steps.keys())
  const top = [...tree.owner].filter(([, of]) => of === null).map(([id]) => id)
  let view = openLargest(tree, { open: new Set(), closed: top, room: Math.max(0, FOLD_FROM - top.length) }, false)
  const shown = () => FOLD_FROM - view.room
  if (shown() < AT_LEAST) {
    // All of it is one such row: show the end of the row after all.
    const more = openLargest(tree, { ...view, room: AT_LEAST - shown() }, true)
    view = openLargest(tree, { ...more, room: view.room - (AT_LEAST - shown() - more.room) }, false)
  }
  return view.open
}

/** Open one node: the steps right under it, and the largest of those too while there are only a few. */
export function openNode(tree: FoldTree, open: Set<string>, id: string): Set<string> {
  const steps = tree.steps.get(id) ?? []
  return openLargest(tree, { open: new Set(open).add(id), closed: steps, room: Math.max(0, OPEN_MORE - steps.length) }, true).open
}

/** Fold one node, and everything under it, so that it opens again as it did the first time. */
export function foldNode(tree: FoldTree, open: Set<string>, id: string): Set<string> {
  const next = new Set(open)
  const todo = [id]
  while (todo.length > 0) {
    const of = todo.pop() as string
    next.delete(of)
    todo.push(...(tree.steps.get(of) ?? []))
  }
  return next
}

/** Open whatever hides this node. The same set when nothing does. */
export function reveal(tree: FoldTree, open: Set<string>, id: string): Set<string> {
  const hiding: string[] = []
  for (let of = tree.owner.get(id); of; of = tree.owner.get(of)) if (!open.has(of)) hiding.push(of)
  return hiding.length === 0 ? open : new Set([...open, ...hiding])
}

export interface FoldedView {
  /** The cards to draw. A folded one is wired to the shapes from outside that its steps use. */
  nodes: GraphNode[]
  /** The steps hidden in each folded card. */
  folded: Map<string, string[]>
  /** The card a node is seen in: itself, or the one it is folded into. */
  cardOf: Map<string, string>
}

const FOLDED_SOCKET = '+'
/** Whether a wire enters a folded card as a whole rather than one of its sockets. */
export const isFoldedSocket = (socket: string) => socket.startsWith(FOLDED_SOCKET)

/** The graph as it is seen with only these nodes open. */
export function foldedView(nodes: GraphNode[], tree: FoldTree | null, open: Set<string>): FoldedView {
  const cardOf = new Map<string, string>()
  if (!tree) return { nodes, folded: new Map(), cardOf: new Map(nodes.map((n) => [n.id, n.id])) }
  const cardFor = (id: string): string => {
    const known = cardOf.get(id)
    if (known !== undefined) return known
    const of = tree.owner.get(id)
    const above = of ? cardFor(of) : null
    const card = above === null || (above === of && open.has(of as string)) ? id : above
    cardOf.set(id, card)
    return card
  }
  const folded = new Map<string, string[]>()
  for (const node of nodes) {
    const card = cardFor(node.id)
    if (card !== node.id) folded.set(card, [...(folded.get(card) ?? []), node.id])
  }
  if (folded.size === 0) return { nodes, folded, cardOf }

  const byId = new Map(nodes.map((n) => [n.id, n]))
  const cards = nodes.filter((n) => cardOf.get(n.id) === n.id).map((node) => {
    const inside = folded.get(node.id)
    if (!inside) return node
    const outside = new Set([node.id, ...inside].flatMap((id) => dependenciesOf(byId.get(id) as GraphNode))
      .filter((from) => cardOf.has(from)).map((from) => cardOf.get(from) as string))
    outside.delete(node.id)
    return { ...node, inputs: Object.fromEntries([...outside].map((from, i) => [`${FOLDED_SOCKET}${i}`, from])) }
  })
  return { nodes: cards, folded, cardOf }
}
