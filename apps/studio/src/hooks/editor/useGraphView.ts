import { useMemo, useState } from 'react'
import { nodePosition } from '../../lib/graph/graphDocument'
import type { GraphDoc, GraphNode } from '../../lib/graph/graphDocument'
import { FOLD_FROM, foldNode, foldTree, foldedView, openNode, openedAtFirst, reveal } from '../../lib/graph/graphFold'
import type { FoldTree, FoldedView } from '../../lib/graph/graphFold'
import { upstreamOf } from '../../lib/graph/graphReadOnly'

/** What is on screen: the parts of this mode, the whole document, one part, or one node with what it is made from. */
export type GraphScope = 'mode' | 'all' | `part:${string}` | `node:${string}`

export interface GraphView extends FoldedView {
  scope: GraphScope
  /** What can be chosen, `node:` scopes left out: those are asked for on the node itself. */
  scopes: GraphScope[]
  setScope: (scope: GraphScope) => void
  /** The nodes in the scope, before folding. */
  within: GraphNode[]
  /** The nodes the view ends in, left to right. */
  roots: string[]
  /** Large enough for folding to help. */
  large: boolean
  /** How many steps belong to a node, or 0 while the graph is small enough to show them all. */
  stepsOf: (id: string) => number
  isOpen: (id: string) => boolean
  /** Nodes the visitor opened: their cards keep the button that folds them again. */
  opened: Set<string>
  toggle: (id: string) => void
  openAll: () => void
  foldAll: () => void
  /** Goes up when what is shown is replaced rather than changed in one place. */
  epoch: number
}

interface Options {
  /** The parts of the mode on screen. */
  shownParts: string[]
  selectedId: string | null
  onSelect: (id: string | null) => void
  /** The author is building here: keep nodes no part uses in sight, and start from the whole document while it is small. */
  editing?: boolean
}

const NONE: Set<string> = new Set()

function nodesIn(doc: GraphDoc, ends: string[] | null, editing: boolean): GraphNode[] {
  if (ends === null) return doc.nodes
  const used = upstreamOf(doc.nodes, ends)
  if (used.size === doc.nodes.length) return doc.nodes
  if (!editing) return doc.nodes.filter((n) => used.has(n.id))
  const inParts = upstreamOf(doc.nodes, Object.values(doc.outputs))
  return doc.nodes.filter((n) => used.has(n.id) || !inParts.has(n.id))
}

/** The node ids a scope ends in, or null for the whole document. */
function endsOf(doc: GraphDoc, scope: GraphScope, shownParts: string[]): string[] | null {
  if (scope === 'all') return null
  if (scope === 'mode') return shownParts.flatMap((part) => doc.outputs[part] ?? [])
  const id = scope.slice(5)
  return scope.startsWith('part:') ? [doc.outputs[id]] : [id]
}

/**
 * What part of a graph is on screen, and how much of it is folded away. The
 * canvas, the list and the editor all read this, so they always show the same
 * cards. Nothing a visitor selects, finds or is sent to stays hidden.
 */
export function useGraphView(doc: GraphDoc | null, { shownParts, selectedId, onSelect, editing = false }: Options): GraphView {
  const [chosen, setChosen] = useState<GraphScope | null>(null)

  const scopes = useMemo<GraphScope[]>(() => {
    if (!doc) return ['all']
    const parts = Object.keys(doc.outputs)
    const here = shownParts.filter((part) => doc.outputs[part] !== undefined)
    const ofMode = here.length > 0 && nodesIn(doc, endsOf(doc, 'mode', here), false).length < doc.nodes.length
    return [
      ...(ofMode && here.length > 1 ? ['mode' as const] : []),
      ...(parts.length > 1 ? [...here, ...parts.filter((p) => !here.includes(p))].map((part) => `part:${part}` as const) : ofMode ? ['mode' as const] : []),
      'all',
    ]
  }, [doc, shownParts])

  const exists = (scope: GraphScope | null): scope is GraphScope => scope !== null
    && (scope.startsWith('node:') ? Boolean(doc?.nodes.some((n) => n.id === scope.slice(5))) : scopes.includes(scope))
  const start = editing && (doc?.nodes.length ?? 0) <= FOLD_FROM ? 'all' : scopes[0]
  // An author keeps the scope the graph opened with, or a graph being built would jump when it grows.
  const [first, setFirst] = useState<GraphScope | null>(null)
  if (doc && editing && (first === null || !scopes.includes(first))) setFirst(start)
  // A visitor who goes to another mode sees that mode, unless they asked for everything.
  const partsNow = shownParts.join('\n')
  const [partsSeen, setPartsSeen] = useState(partsNow)
  if (partsSeen !== partsNow) {
    setPartsSeen(partsNow)
    if (!editing && chosen !== 'all') setChosen(null)
  }
  const scope = exists(chosen) ? chosen : editing && exists(first) ? first : start

  const { nodes, roots, tree } = useMemo(() => {
    if (!doc) return { nodes: [] as GraphNode[], roots: [] as string[], tree: null as FoldTree | null }
    const ends = endsOf(doc, scope, shownParts)
    const nodes = nodesIn(doc, ends, editing)
    const roots = [...new Set(ends ?? Object.values(doc.outputs))]
    return { nodes, roots, tree: foldTree(nodes, new Set([...roots, ...Object.values(doc.outputs)])) }
  }, [doc, scope, shownParts, editing])
  const large = nodes.length > FOLD_FROM && tree !== null

  // What is kept is the closed ones, so a node the author adds is never born folded.
  const allFolded = () => {
    if (!tree || !large) return NONE
    const open = openedAtFirst(tree)
    return new Set([...tree.steps.keys()].filter((id) => !open.has(id)))
  }
  // A graph whose author placed every node opens as they arranged it.
  const closedAtFirst = () => (editing && nodes.every((n) => nodePosition(n)) ? NONE : allFolded())
  // Until the graph has loaded there is nothing to fold.
  const loaded = doc !== null
  const [fold, setFold] = useState(() => ({ scope: loaded ? scope : null as GraphScope | null, closed: closedAtFirst(), opened: NONE, epoch: 0 }))
  let { closed } = fold
  if (loaded && fold.scope !== scope) {
    closed = closedAtFirst()
    setFold({ scope, closed, opened: NONE, epoch: fold.epoch + 1 })
  }
  const open = useMemo(() => new Set(tree ? [...tree.steps.keys()].filter((id) => !closed.has(id)) : []), [tree, closed])

  // Whatever is selected is on screen, however it was selected.
  if (selectedId && doc) {
    if (tree && nodes.some((n) => n.id === selectedId)) {
      const shown = reveal(tree, open, selectedId)
      if (shown !== open) {
        const now = [...shown].filter((id) => !open.has(id))
        setFold({ ...fold, scope, closed: new Set([...closed].filter((id) => !shown.has(id))), opened: new Set([...fold.opened, ...now]) })
      }
    } else if (scope !== 'all' && doc.nodes.some((n) => n.id === selectedId)) setChosen('all')
  }

  const shown = useMemo(() => foldedView(nodes, tree, open), [nodes, tree, open])

  const change = (next: Set<string>, opened: Set<string>) => {
    const owners = tree ? [...tree.steps.keys()] : []
    setFold({ ...fold, scope, closed: new Set(owners.filter((id) => !next.has(id))), opened })
  }

  return {
    ...shown,
    scope,
    scopes,
    setScope: (next) => {
      setChosen(next)
      if (!doc || !selectedId) return
      if (!nodesIn(doc, endsOf(doc, next, shownParts), editing).some((n) => n.id === selectedId)) onSelect(null)
    },
    within: nodes,
    epoch: fold.epoch,
    roots,
    large,
    stepsOf: (id) => (large ? tree?.size.get(id) ?? 0 : 0),
    isOpen: (id) => open.has(id),
    opened: fold.opened,
    toggle: (id) => {
      if (!tree) return
      if (!open.has(id)) { change(openNode(tree, open, id), new Set(fold.opened).add(id)); return }
      // What is folded away cannot stay selected; the card it went into can.
      for (let of = selectedId ? tree.owner.get(selectedId) : null; of; of = tree.owner.get(of)) if (of === id) onSelect(id)
      const next = foldNode(tree, open, id)
      change(next, new Set([...fold.opened].filter((other) => next.has(other))))
    },
    openAll: () => setFold({ scope, closed: NONE, opened: NONE, epoch: fold.epoch + 1 }),
    foldAll: () => {
      const closed = allFolded()
      setFold({ scope, closed, opened: NONE, epoch: fold.epoch + 1 })
      if (tree && selectedId && reveal(tree, new Set([...tree.steps.keys()].filter((id) => !closed.has(id))), selectedId).size > tree.steps.size - closed.size) onSelect(null)
    },
  }
}

/** The cards that stand for these nodes. */
export function cardsOf(cardOf: Map<string, string>, ids: Iterable<string>): Set<string> {
  const cards = new Set<string>()
  for (const id of ids) {
    const card = cardOf.get(id)
    if (card) cards.add(card)
  }
  return cards
}
