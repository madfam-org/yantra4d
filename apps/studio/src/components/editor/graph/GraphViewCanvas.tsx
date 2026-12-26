import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Background, ReactFlow, ReactFlowProvider, applyNodeChanges, useReactFlow } from '@xyflow/react'
import type { NodeChange, NodeMouseHandler } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useLanguage } from '../../../contexts/system/LanguageProvider'
import { NODE_TYPES, downstreamOf } from '../../../lib/graph/graphDocument'
import type { GraphDoc, GraphNode } from '../../../lib/graph/graphDocument'
import { CARD_WIDTH, COLUMN_GAP, buildOrder, layoutGraph, socketNames, wiredInputs } from '../../../lib/graph/graphLayout'
import { detour } from '../../../lib/graph/graphWire'
import type { PlacedCard } from '../../../lib/graph/graphWire'
import { chosenInput, partsByNode, upstreamOf } from '../../../lib/graph/graphReadOnly'
import type { ValueOf } from '../../../lib/graph/graphReadOnly'
import GraphNodeCard, { OUTPUT_HANDLE, WIRE_X, cardHeight } from './GraphNodeCard'
import type { GraphFlowNode } from './GraphNodeCard'
import GraphWire from './GraphWire'
import type { GraphFlowEdge } from './GraphWire'
import GraphZoomControls from './GraphZoomControls'
import { READABLE, controlsHeight, fitPadding, keepNodeFocus, moveDuration, openingView, panInto, useCanvasTheme, useFlowLabels } from './flowSettings'
import type { NodeWords } from './nodeWords'

export interface GraphViewCanvasProps {
  doc: GraphDoc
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
  partLabel: (partId: string) => string
  /** How much of the canvas the details lie over, so a selected node is never behind them. */
  covered: { bottom: number; right: number }
}

const nodeTypes = { graphNode: GraphNodeCard }
const edgeTypes = { wire: GraphWire }

const MARGIN = 20

/**
 * The graph as cards and wires, read-only: it opens at a size that can be read,
 * on the finished part when it is longer than the panel, and scrolls like a
 * page. Nothing here changes the document (no palette, no connecting, no
 * dragging, no delete key, no save).
 */
function GraphViewCanvasInner(props: GraphViewCanvasProps) {
  const { doc, words, valueOf, selectedId, onSelect, highlighted, adjustable, unused, partLabel, covered } = props
  const { t } = useLanguage()
  const colorMode = useCanvasTheme()
  const ariaLabelConfig = useFlowLabels(false)
  const flow = useReactFlow<GraphFlowNode, GraphFlowEdge>()
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const roots = useMemo(() => Object.values(doc.outputs), [doc])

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
    const byId = new Map(doc.nodes.map((n) => [n.id, n]))
    const parts = partsByNode(doc)
    const heightOf = (n: GraphNode) => cardHeight({ sockets: Object.keys(NODE_TYPES[n.type]?.inputs ?? {}).length, parts: (parts.get(n.id) ?? []).length, issues: 0 })
    const tall = layoutGraph(doc.nodes, { roots, heightOf, stacked: true, shape: 'tall' })
    const wide = layoutGraph(doc.nodes, { roots, heightOf, stacked: true, shape: 'wide' })
    const scale = (l: typeof tall) => Math.min(1, (size.width - 2 * MARGIN) / l.width, (size.height - 2 * MARGIN) / l.height)
    const fitsWide = size.width > 0 && wide.width * READABLE <= size.width - 2 * MARGIN
    const chosen = fitsWide && scale(wide) > scale(tall) ? wide : tall
    const placed = new Map<string, PlacedCard>()
    for (const [id, at] of chosen.positions) placed.set(id, { id, ...at, width: CARD_WIDTH, height: heightOf(byId.get(id)!) })
    return { layout: chosen, cards: placed }
  }, [doc, roots, size])

  const order = useMemo(() => buildOrder(doc.nodes, roots), [doc, roots])
  const path = useMemo(() => {
    if (!selectedId) return null
    return new Set([...upstreamOf(doc.nodes, [selectedId]), ...downstreamOf(doc.nodes, selectedId)])
  }, [doc, selectedId])
  const reached = useMemo(() => {
    const found = new Set<string>()
    for (const id of highlighted) for (const below of downstreamOf(doc.nodes, id)) found.add(below)
    return found
  }, [doc, highlighted])

  const derivedNodes = useMemo<GraphFlowNode[]>(() => {
    const byId = new Map(doc.nodes.map((n) => [n.id, n]))
    const parts = partsByNode(doc)
    const fed = new Set(doc.nodes.flatMap((n) => Object.values(n.inputs ?? {})))
    return order.map((id, index) => {
      const node = byId.get(id)!
      const spec = NODE_TYPES[node.type]
      const chosen = chosenInput(node, valueOf)
      const name = words.name(node)
      const typeName = words.verb(node.type)
      const summary = words.summary(node, valueOf)
      const labels = (parts.get(id) ?? []).map(partLabel)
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
          ...(unused.has(id) ? [t('inside.unused_now')] : []),
        ].join('. '),
        domAttributes: { 'aria-pressed': id === selectedId, 'aria-roledescription': undefined },
        data: {
          node,
          spec,
          issues: [],
          name,
          typeName,
          summary,
          sockets: socketNames(node.type).map((socket) => ({
            socket, type: spec.inputs[socket], label: words.socketName(node.type, socket), chosen: chosen === null ? undefined : chosen === socket,
          })),
          parts: labels,
          feeds: fed.has(id),
          adjustable: adjustable.has(id),
          stack: layout.stack.get(id) ?? 'single',
          highlighted: highlighted.has(id),
          unused: unused.has(id),
        },
      }
    })
  }, [doc, order, layout, words, valueOf, selectedId, highlighted, adjustable, unused, partLabel, t])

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
    const byId = new Map(doc.nodes.map((n) => [n.id, n]))
    const all = [...cards.values()]
    return doc.nodes.flatMap((node) => {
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
        targetHandle: socket,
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
          unused: unused.has(from) || (chosen !== null && chosen !== socket),
        },
      }))
    })
  }, [doc, cards, layout, valueOf, unused, path, reached])

  // ── The view: open readable, stay readable, and leave the visitor's own panning alone.
  const moved = useRef(false)
  const open = useCallback(() => {
    if (size.width === 0 || size.height === 0) return
    const all = [...cards.values()]
    if (all.length === 0) return
    void flow.setViewport(openingView(size, all, all, roots[0] ? cards.get(roots[0]) : undefined))
  }, [flow, size, cards, roots])
  useEffect(() => { moved.current = false }, [layout])
  useEffect(() => { if (!moved.current) open() }, [open])

  // Bring cards into the part of the canvas nothing covers, moving no more than needed.
  const show = useCallback((ids: string[]) => {
    const wanted = ids.flatMap((id) => cards.get(id) ?? [])
    if (wanted.length === 0 || size.height === 0) return
    const from = flow.getViewport()
    const to = panInto(from, { width: size.width - covered.right, height: size.height - covered.bottom - controlsHeight() }, wanted)
    if (to.x !== from.x || to.y !== from.y || to.zoom !== from.zoom) void flow.setViewport(to, { duration: moveDuration() })
  }, [cards, flow, size, covered.right, covered.bottom])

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

  /** Arrow keys walk the wires: up to what a node is made from, down to what it goes into, across to its neighbours. */
  const onKeyDown = useCallback((event: React.KeyboardEvent) => {
    keepNodeFocus(event)
    const id = (event.target as HTMLElement).closest<HTMLElement>('.react-flow__node')?.dataset.id
    const node = doc.nodes.find((n) => n.id === id)
    if (!node || !event.key.startsWith('Arrow')) return
    const byId = new Map(doc.nodes.map((n) => [n.id, n]))
    const above = wiredInputs(node, byId).map((i) => i.from)
    const below = doc.nodes.filter((n) => wiredInputs(n, byId).some((i) => i.from === node.id))
    const beside = below[0] ? wiredInputs(below[0], byId).map((i) => i.from) : []
    const at = beside.indexOf(node.id)
    const next = { ArrowUp: above[0], ArrowDown: below[0]?.id, ArrowLeft: beside[at - 1], ArrowRight: above[1] ?? beside[at + 1] }[event.key]
    if (!next) return
    event.preventDefault()
    onSelect(next)
    box.current?.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(next)}"]`)?.focus({ preventScroll: true })
  }, [doc, onSelect])

  const zoomBy = (factor: number) => {
    moved.current = true
    void flow.zoomTo(Math.min(2, Math.max(0.05, flow.getZoom() * factor)), { duration: moveDuration() })
  }

  return (
    <div ref={box} className="relative h-full min-h-[160px]" data-testid="graph-view-canvas" aria-label={t('inside.canvas_label')} role="group" onKeyDown={onKeyDown}>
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
        minZoom={0.05}
        colorMode={colorMode}
        ariaLabelConfig={ariaLabelConfig}
        proOptions={{ hideAttribution: false }}
        attributionPosition="bottom-left"
      >
        <Background gap={16} size={1} />
      </ReactFlow>
      <GraphZoomControls
        covered={covered}
        onZoomIn={() => zoomBy(1.25)}
        onZoomOut={() => zoomBy(0.8)}
        onFit={() => { moved.current = true; void flow.fitView({ padding: fitPadding(covered), minZoom: 0.05, maxZoom: 1, duration: moveDuration() }) }}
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
