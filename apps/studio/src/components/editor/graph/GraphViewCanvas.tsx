import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Background, MiniMap, ReactFlow, ReactFlowProvider, applyNodeChanges, useReactFlow } from '@xyflow/react'
import type { NodeChange, NodeMouseHandler } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useLanguage } from '../../../contexts/system/LanguageProvider'
import { cardsOf } from '../../../hooks/editor/useGraphView'
import type { GraphView } from '../../../hooks/editor/useGraphView'
import { NODE_TYPES, downstreamOf } from '../../../lib/graph/graphDocument'
import type { GraphDoc, GraphNode } from '../../../lib/graph/graphDocument'
import { isFoldedSocket } from '../../../lib/graph/graphFold'
import { CARD_WIDTH, COLUMN_GAP, buildOrder, layoutGraph, socketKind, socketsOf, wiredInputs } from '../../../lib/graph/graphLayout'
import { detour } from '../../../lib/graph/graphWire'
import type { PlacedCard } from '../../../lib/graph/graphWire'
import { chosenInput, partsByNode, upstreamOf } from '../../../lib/graph/graphReadOnly'
import type { ValueOf } from '../../../lib/graph/graphReadOnly'
import GraphNodeCard, { FOLDED_HANDLE, OUTPUT_HANDLE, WIRE_X, cardHeight } from './GraphNodeCard'
import type { GraphFlowNode } from './GraphNodeCard'
import GraphWire from './GraphWire'
import type { GraphFlowEdge } from './GraphWire'
import GraphZoomControls from './GraphZoomControls'
import { FLOW_CLASS, FoldToggle, MAP_FROM, MIN_ZOOM, READABLE, controlsHeight, fitPadding, focusSoon, heldView, keepNodeFocus, moveDuration, openingView, panInto, useCanvasTheme, useFlowLabels } from './flowSettings'
import type { NodeWords } from './nodeWords'

export interface GraphViewCanvasProps {
  doc: GraphDoc
  /** Which nodes are on screen, and which stand for their steps too. */
  view: GraphView
  words: NodeWords
  valueOf: ValueOf
  selectedId: string | null
  onSelect: (nodeId: string | null) => void
  /** Nodes set by the parameter the visitor is hovering, changing or following. */
  highlighted: Set<string>
  /** Nodes that a parameter sets at all. */
  adjustable: Set<string>
  /** Nodes on the side of a choice that is not taken with the current values. */
  unused: Set<string>
  /** Limits on the settings that the current values break. */
  broken: Set<string>
  partLabel: (partId: string) => string
  /** How much of the canvas the details lie over, so a selected node is never behind them. */
  covered: { bottom: number; right: number }
}

const nodeTypes = { graphNode: GraphNodeCard }
const edgeTypes = { wire: GraphWire }

const MARGIN = 20
/** Beyond this many cards, side by side never fits, and working it out would be wasted. */
const WIDE_UP_TO = 60
/** From this many cards on, only those in sight are drawn. */
const CULL_FROM = 80
/** Narrower than this, a map would cover what it helps to find. */
const MAP_WIDTH = 720

/**
 * The graph as cards and wires, read-only: it opens at a size that can be read,
 * on the finished part when it is longer than the panel, and scrolls like a
 * page. Nothing here changes the document (no palette, no connecting, no
 * dragging, no delete key, no save).
 */
function GraphViewCanvasInner(props: GraphViewCanvasProps) {
  const { doc, view, words, valueOf, selectedId, onSelect, partLabel, covered } = props
  const { t } = useLanguage()
  const colorMode = useCanvasTheme()
  const ariaLabelConfig = useFlowLabels(false)
  const flow = useReactFlow<GraphFlowNode, GraphFlowEdge>()
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const { nodes: shown, cardOf, folded, roots, opened, stepsOf } = view
  // A mark on a step that is folded away is a mark on the card it is folded into.
  const highlighted = useMemo(() => cardsOf(cardOf, props.highlighted), [cardOf, props.highlighted])
  const adjustable = useMemo(() => cardsOf(cardOf, props.adjustable), [cardOf, props.adjustable])
  const broken = useMemo(() => cardsOf(cardOf, props.broken), [cardOf, props.broken])
  const { unused } = props

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const read = () => setSize((s) => (s.width === el.clientWidth && s.height === el.clientHeight ? s : { width: el.clientWidth, height: el.clientHeight }))
    read()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(read)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // ── Where everything goes: narrow and long, or side by side, whichever is larger on screen.
  const { layout, cards } = useMemo(() => {
    // With steps folded away, the places the author chose are far apart: the graph lays itself out instead.
    const nodes = folded.size === 0 ? shown : shown.map((n) => ({ ...n, meta: { ...n.meta, position: undefined } }))
    const byId = new Map(nodes.map((n) => [n.id, n]))
    const parts = partsByNode(doc)
    const heightOf = (n: GraphNode) => cardHeight({
      sockets: folded.has(n.id) ? 0 : socketsOf(n).length,
      parts: (parts.get(n.id) ?? []).length,
      issues: 0,
      steps: folded.has(n.id) || opened.has(n.id),
      limitBroken: broken.has(n.id),
    })
    const tall = layoutGraph(nodes, { roots, heightOf, stacked: true, shape: 'tall' })
    const wide = nodes.length > WIDE_UP_TO ? null : layoutGraph(nodes, { roots, heightOf, stacked: true, shape: 'wide' })
    const scale = (l: typeof tall) => Math.min(1, (size.width - 2 * MARGIN) / l.width, (size.height - 2 * MARGIN) / l.height)
    const fitsWide = wide !== null && size.width > 0 && wide.width * READABLE <= size.width - 2 * MARGIN
    const chosen = fitsWide && scale(wide) > scale(tall) ? wide : tall
    const placed = new Map<string, PlacedCard>()
    for (const [id, at] of chosen.positions) placed.set(id, { id, ...at, width: CARD_WIDTH, height: heightOf(byId.get(id)!) })
    return { layout: chosen, cards: placed }
  }, [doc, shown, folded, opened, broken, roots, size])

  const order = useMemo(() => buildOrder(shown, roots), [shown, roots])
  const path = useMemo(() => {
    if (!selectedId) return null
    return new Set([...upstreamOf(shown, [selectedId]), ...downstreamOf(shown, selectedId)])
  }, [shown, selectedId])
  const reached = useMemo(() => downstreamOf(shown, ...highlighted), [shown, highlighted])

  const derivedNodes = useMemo<GraphFlowNode[]>(() => {
    const byId = new Map(shown.map((n) => [n.id, n]))
    const parts = partsByNode(doc)
    const fed = new Set(shown.flatMap((n) => Object.values(n.inputs ?? {})))
    return order.map((id, index) => {
      const node = byId.get(id)!
      const spec = NODE_TYPES[node.type]
      const chosen = chosenInput(node, valueOf)
      const name = words.name(node)
      const typeName = words.verb(node.type)
      const summary = words.summary(node, valueOf)
      const labels = (parts.get(id) ?? []).map(partLabel)
      const inside = folded.get(id)?.length
      const steps = inside || opened.has(id) ? { count: inside ?? stepsOf(id), folded: inside !== undefined } : undefined
      return {
        id,
        type: 'graphNode' as const,
        position: layout.positions.get(id) ?? { x: 0, y: 0 },
        selected: id === selectedId,
        draggable: false,
        connectable: false,
        deletable: false,
        className: 'rounded-md focus-visible:!outline focus-visible:!outline-2 focus-visible:!outline-offset-4 focus-visible:!outline-ring',
        ariaRole: 'button' as const,
        ariaLabel: [
          `${index + 1}. ${name}`,
          [words.verb(node.type), summary].filter(Boolean).join(' '),
          ...(labels.length > 0 ? [t('inside.produces', { parts: labels.join(', ') })] : []),
          ...(inside ? [t(inside === 1 ? 'graph.steps_one' : 'graph.steps', { count: inside })] : []),
          ...(broken.has(id) ? [t('graph.limit_broken')] : []),
          ...(unused.has(id) ? [t('inside.unused_now')] : []),
        ].join('. '),
        domAttributes: { 'aria-pressed': id === selectedId, 'aria-expanded': steps && !steps.folded, 'aria-roledescription': undefined },
        data: {
          node,
          spec,
          issues: [],
          name,
          typeName,
          summary,
          sockets: inside ? [] : socketsOf(node).map((socket) => ({
            socket, type: socketKind(node.type, socket), label: words.socketName(node.type, socket), chosen: chosen === null ? undefined : chosen === socket,
          })),
          parts: labels,
          feeds: fed.has(id),
          adjustable: adjustable.has(id),
          stack: layout.stack.get(id) ?? 'single',
          highlighted: highlighted.has(id),
          unused: unused.has(id),
          steps,
          limitBroken: broken.has(id),
        },
      }
    })
  }, [doc, shown, folded, opened, stepsOf, order, layout, words, valueOf, selectedId, highlighted, adjustable, unused, broken, partLabel, t])

  // React Flow measures every node after it mounts and hides a node it has not
  // measured. New node objects (a hover mark, a selection) would drop those
  // measurements and blank the canvas for a frame on every slider move, so the
  // last measurements are carried onto each new set, as the editor does.
  const [nodes, setNodes] = useState<GraphFlowNode[]>(derivedNodes)
  const [nodesSource, setNodesSource] = useState(derivedNodes)
  if (nodesSource !== derivedNodes) {
    setNodesSource(derivedNodes)
    setNodes((current) => {
      const measured = new Map(current.map((n) => [n.id, n]))
      return derivedNodes.map((n) => {
        const prev = measured.get(n.id)
        return prev?.measured ? { ...n, measured: prev.measured, width: prev.width, height: prev.height } : n
      })
    })
  }

  // Only measurements and selection are taken from React Flow: a move or a
  // removal changes nothing. Enter, Space and Escape arrive as selections.
  const onNodesChange = useCallback((changes: NodeChange<GraphFlowNode>[]) => {
    const dimensions = changes.filter((c) => c.type === 'dimensions')
    if (dimensions.length > 0) setNodes((current) => applyNodeChanges(dimensions, current))
    let next = selectedId
    for (const change of changes) {
      if (change.type !== 'select') continue
      if (change.selected) next = change.id
      else if (next === change.id) next = null
    }
    if (next !== selectedId) onSelect(next)
  }, [selectedId, onSelect])

  const edges = useMemo<GraphFlowEdge[]>(() => {
    const byId = new Map(shown.map((n) => [n.id, n]))
    const all = [...cards.values()]
    return shown.flatMap((node) => {
      const place = layout.stack.get(node.id)
      // Inside a stack the cards touch; there is no wire to draw.
      if (place === 'middle' || place === 'last') return []
      const chosen = chosenInput(node, valueOf)
      return wiredInputs(node, byId).map(({ socket, from }) => ({
        id: `${from}->${node.id}.${socket}`,
        type: 'wire' as const,
        source: from,
        sourceHandle: OUTPUT_HANDLE,
        target: node.id,
        targetHandle: isFoldedSocket(socket) ? FOLDED_HANDLE : socket,
        deletable: false,
        focusable: false,
        selectable: false,
        // Each node says what it is made from and what it goes into, so the
        // wires are not read out one by one before the first node.
        ariaLabel: null as unknown as undefined,
        domAttributes: { 'aria-hidden': true },
        data: {
          via: detour(cards.get(from)!, cards.get(node.id)!, WIRE_X, all, COLUMN_GAP),
          outline: NODE_TYPES[byId.get(from)!.type]?.output !== 'solid',
          active: path ? path.has(from) && path.has(node.id) : reached.has(from),
          unused: unused.has(from) || (chosen !== null && chosen !== socket && !isFoldedSocket(socket)),
        },
      }))
    })
  }, [shown, cards, layout, valueOf, unused, path, reached])

  // ── The view: open readable, stay readable, and leave the visitor's own panning alone.
  const moved = useRef(false)
  const open = useCallback(() => {
    const all = [...cards.values()]
    if (size.width === 0 || size.height === 0 || all.length === 0) return
    void flow.setViewport(openingView(size, all, all, roots[0] ? cards.get(roots[0]) : undefined))
  }, [flow, size, cards, roots])
  // Opening or folding a card moves the others around it: the one the visitor is at stays under their finger.
  const [touched, setTouched] = useState<string | null>(null)
  const drawn = useRef<{ cards: Map<string, PlacedCard>; size: typeof size; epoch: number } | null>(null)
  useEffect(() => {
    const before = drawn.current
    drawn.current = { cards, size, epoch: view.epoch }
    // The side pane and the whole stage each open on their own best view; a small change of size does not.
    const replaced = before === null || before.epoch !== view.epoch || Math.abs(before.size.width - size.width) > 200
    if (replaced) moved.current = false
    if (!replaced && before.cards !== cards) {
      void flow.setViewport(heldView(flow.getViewport(), before.cards, cards, [touched, selectedId, ...roots]))
    } else if ((replaced || before.size !== size) && !moved.current) open()
  }, [open, cards, size, view.epoch, touched, selectedId, roots, flow])

  // Bring cards into the part of the canvas nothing covers, moving no more than needed.
  const show = useCallback((ids: string[]) => {
    const wanted = ids.flatMap((id) => cards.get(id) ?? [])
    if (wanted.length === 0 || size.height === 0) return
    const from = flow.getViewport()
    const to = panInto(from, { width: size.width - covered.right, height: size.height - covered.bottom - controlsHeight() }, wanted)
    if (to.x === from.x && to.y === from.y && to.zoom === from.zoom) return
    moved.current = true // closing the details must not take the visitor back to where the view opened
    void flow.setViewport(to, { duration: moveDuration() })
  }, [cards, flow, size, covered.right, covered.bottom])

  const toggle = useCallback((id: string) => {
    setTouched(id)
    moved.current = true
    view.toggle(id)
  }, [view])
  // What a card held comes into view with it, once: later the visitor is reading something else.
  const justOpened = touched !== null && opened.has(touched) ? touched : null
  const presented = useRef<string | null>(null)
  useEffect(() => {
    if (justOpened === presented.current) return
    presented.current = justOpened
    if (!justOpened) return
    const card = doc.nodes.find((n) => n.id === justOpened)
    show([justOpened, ...Object.values(card?.inputs ?? {})].filter((id) => cardOf.get(id) === id))
  }, [justOpened, doc, cardOf, show])

  // A node selected from the list, a link or the keyboard, or one the details would cover, comes into view.
  useEffect(() => { if (selectedId) show([selectedId]) }, [selectedId, show])

  // So do the nodes a slider sets, once it is clear the visitor means that slider.
  useEffect(() => {
    if (highlighted.size === 0) return
    const timer = setTimeout(() => show(order.filter((id) => highlighted.has(id))), 250)
    return () => clearTimeout(timer)
  }, [highlighted, order, show])

  const onNodeClick = useCallback<NodeMouseHandler<GraphFlowNode>>((_e, node) => {
    onSelect(node.id === selectedId ? null : node.id)
  }, [onSelect, selectedId])

  /**
   * Arrow keys walk the wires: up to what a node is made from, opening it when
   * that is folded away; down to what it goes into; across to its neighbours.
   * Plus and minus open and fold.
   */
  const onKeyDown = useCallback((event: React.KeyboardEvent) => {
    keepNodeFocus(event)
    const id = (event.target as HTMLElement).closest<HTMLElement>('.react-flow__node')?.dataset.id
    const node = doc.nodes.find((n) => n.id === id)
    if (!node) return
    if ((['+', '='].includes(event.key) && folded.has(node.id)) || (event.key === '-' && stepsOf(node.id) > 0 && !folded.has(node.id))) {
      event.preventDefault()
      toggle(node.id)
      return
    }
    if (!event.key.startsWith('Arrow')) return
    const whole = new Map(view.within.map((n) => [n.id, n]))
    const cardsById = new Map(shown.map((n) => [n.id, n]))
    const above = wiredInputs(node, whole).map((i) => i.from)
    const below = shown.filter((n) => wiredInputs(n, cardsById).some((i) => i.from === node.id))
    const beside = below[0] ? wiredInputs(below[0], cardsById).map((i) => i.from) : []
    const at = beside.indexOf(node.id)
    const next = { ArrowUp: above[0], ArrowDown: below[0]?.id, ArrowLeft: beside[at - 1], ArrowRight: above[1] ?? beside[at + 1] }[event.key]
    if (!next) return
    event.preventDefault()
    onSelect(next)
    focusSoon(box.current, next)
  }, [doc, view.within, shown, folded, stepsOf, toggle, onSelect])

  const zoomBy = (factor: number) => {
    moved.current = true
    void flow.zoomTo(Math.min(2, Math.max(MIN_ZOOM, flow.getZoom() * factor)), { duration: moveDuration() })
  }

  return (
    <div ref={box} className="relative h-full min-h-[160px]" data-testid="graph-view-canvas" aria-label={t('inside.canvas_label')} role="group" onKeyDown={onKeyDown}>
      <FoldToggle.Provider value={toggle}>
      <ReactFlow<GraphFlowNode, GraphFlowEdge>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onNodeClick={onNodeClick}
        onPaneClick={() => onSelect(null)}
        onMoveStart={(event) => { if (event) moved.current = true }}
        nodesDraggable={false}
        nodesConnectable={false}
        edgesFocusable={false}
        elementsSelectable
        deleteKeyCode={null}
        panOnScroll
        zoomOnDoubleClick={false}
        minZoom={MIN_ZOOM}
        colorMode={colorMode}
        ariaLabelConfig={ariaLabelConfig}
        proOptions={{ hideAttribution: false }}
        className={FLOW_CLASS}
        attributionPosition="bottom-left"
        onlyRenderVisibleElements={shown.length >= CULL_FROM}
      >
        <Background gap={16} size={1} />
        {shown.length >= MAP_FROM && size.width >= MAP_WIDTH && (
          <MiniMap pannable zoomable position="top-left" className="!bg-card" style={{ width: 140, height: 100 }} />
        )}
      </ReactFlow>
      </FoldToggle.Provider>
      <GraphZoomControls
        covered={covered}
        onZoomIn={() => zoomBy(1.25)}
        onZoomOut={() => zoomBy(0.8)}
        onFit={() => { moved.current = true; void flow.fitView({ padding: fitPadding(covered), minZoom: MIN_ZOOM, maxZoom: 1, duration: moveDuration() }) }}
      />
    </div>
  )
}

export default function GraphViewCanvas(props: GraphViewCanvasProps) {
  return (
    <ReactFlowProvider>
      <GraphViewCanvasInner {...props} />
    </ReactFlowProvider>
  )
}
