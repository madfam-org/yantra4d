import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Background, MiniMap, ReactFlow, ReactFlowProvider, applyNodeChanges, useReactFlow } from '@xyflow/react'
import type { Connection, Edge, EdgeChange, FinalConnectionState, NodeChange, OnNodeDrag } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { AlignVerticalSpaceAround, Download, GitFork, Loader2, Maximize2, Minimize2, Redo2, Save, Shapes, Undo2, Variable, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLanguage } from '../../../contexts/system/LanguageProvider'
import { useGraphHistory } from '../../../hooks/editor/useGraphHistory'
import type { GraphMoment } from '../../../hooks/editor/useGraphHistory'
import { cardsOf, useGraphView } from '../../../hooks/editor/useGraphView'
import {
  NODE_TYPES,
  addNode,
  clearPositions,
  connect,
  connectionRefusal,
  connectionRules,
  disconnect,
  freezePositions,
  nodePosition,
  removeNode,
  serializeGraph,
  setNodePosition,
  setOutput,
} from '../../../lib/graph/graphDocument'
import type { GraphDoc, GraphIssue, GraphNode, NodePosition } from '../../../lib/graph/graphDocument'
import { bindingChanges, bindingConflicts, dropNodeBindings } from '../../../lib/graph/graphBindings'
import type { BindingMap } from '../../../lib/graph/graphBindings'
import { buildScope, checkExpression } from '../../../lib/graph/graphExpressions'
import type { ManifestParameterLike } from '../../../lib/graph/graphExpressions'
import { isFoldedSocket } from '../../../lib/graph/graphFold'
import { CARD_WIDTH, COLUMN_GAP, layoutGraph, nextFreePosition, socketKind, socketNames, socketsOf, wiredInputs } from '../../../lib/graph/graphLayout'
import { limitsBroken, nodesDrivenBy, parametersRead, partsByNode, unusedNow, upstreamOf, valueReader } from '../../../lib/graph/graphReadOnly'
import type { ValueOf } from '../../../lib/graph/graphReadOnly'
import { refusalWords, validateGraph } from '../../../lib/graph/graphValidation'
import { say } from '../../../lib/graph/graphWords'
import { detour } from '../../../lib/graph/graphWire'
import type { PlacedCard } from '../../../lib/graph/graphWire'
import GraphNodeCard, { FOLDED_HANDLE, OUTPUT_HANDLE, WIRE_X, cardHeight } from './GraphNodeCard'
import type { GraphFlowNode } from './GraphNodeCard'
import GraphWire from './GraphWire'
import type { GraphFlowEdge } from './GraphWire'
import GraphZoomControls from './GraphZoomControls'
import GraphPalette, { PALETTE_DRAG_TYPE } from './GraphPalette'
import GraphInspector from './GraphInspector'
import GraphDeclarations from './GraphDeclarations'
import GraphViewBar, { needsViewBar } from './GraphViewBar'
import GraphIssues from '../GraphIssues'
import { FLOW_CLASS, FoldToggle, MAP_FROM, MIN_ZOOM, controlsHeight, fitPadding, focusSoon, heldView, keepNodeFocus, moveDuration, openingView, panInto, useCanvasTheme, useFlowLabels } from './flowSettings'
import { useNodeWords } from './nodeWords'
import { useIsMobile } from '../../../hooks/system/useMediaQuery'

export type GraphSaveStatus = 'clean' | 'dirty' | 'saving' | 'saved' | 'error'

export interface GraphEditorProps {
  /** The .graph.json buffer. The editor is a view of it: every edit is emitted as new text. */
  content: string
  fileName: string
  /**
   * `layoutOnly` is true when only node positions changed — no geometry, so no
   * render. `bindings` is set when the same edit also changed the manifest
   * bindings (removing a bound node), so both are saved together.
   */
  onDocumentChange: (content: string, opts: { layoutOnly: boolean; bindings?: BindingMap }) => void
  manifestParameters: ManifestParameterLike[]
  partIds: string[]
  partLabel?: (partId: string) => string
  /** Parts the current mode builds: a graph too large to read at once opens on them. */
  shownParts?: string[]
  bindings: BindingMap
  bindable: ManifestParameterLike[]
  onBindingsChange: (map: BindingMap) => void
  /** Why bindings cannot be edited here, or null. */
  bindBlockedReason: string | null
  /** Why this project cannot be saved to (a commons cartridge…), or null. */
  saveBlockedReason: string | null
  saveStatus: GraphSaveStatus
  saveError?: string | null
  onSave: () => void
  onForkRequest?: () => void
  /** Selected node id, owned by the caller so the issue list can select a node. */
  selectedId: string | null
  onSelect: (nodeId: string | null) => void
}

const nodeTypes = { graphNode: GraphNodeCard }
const edgeTypes = { wire: GraphWire }
const NO_PARTS: string[] = []
const NO_ISSUES: GraphIssue[] = []
/** From this many cards on, only those in sight are drawn. */
const CULL_FROM = 80
const TOOL = 'h-11 gap-1.5 px-2.5 text-xs md:h-8'
const ICON_TOOL = 'size-11 md:size-8'

function parse(content: string): { doc: GraphDoc | null; error: string | null } {
  try {
    const parsed = JSON.parse(content)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { doc: null, error: 'not-object' }
    }
    const doc = parsed as GraphDoc
    if (!Array.isArray(doc.nodes)) doc.nodes = []
    if (typeof doc.outputs !== 'object' || doc.outputs === null || Array.isArray(doc.outputs)) doc.outputs = {}
    if (!doc.nodes.every((n) => typeof n === 'object' && n !== null && typeof n.id === 'string')) {
      return { doc: null, error: 'bad-nodes' }
    }
    return { doc, error: null }
  } catch (err) {
    return { doc: null, error: (err as Error).message }
  }
}

function edgeId(source: string, target: string, socket: string) {
  return `${source}->${target}.${socket}`
}

function GraphEditorInner(props: GraphEditorProps) {
  const { t } = useLanguage()
  const colorMode = useCanvasTheme()
  const ariaLabelConfig = useFlowLabels(true)
  const flow = useReactFlow<GraphFlowNode, GraphFlowEdge>()
  const { doc } = useMemo(() => parse(props.content), [props.content])
  // A graph is written in millimetres whatever unit the visitor reads sizes in.
  const words = useNodeWords('mm', useMemo(() => ({ doc, settings: props.manifestParameters }), [doc, props.manifestParameters]))
  const { selectedId, onSelect: setSelectedId, onDocumentChange, onBindingsChange, bindings, partLabel = String, shownParts = NO_PARTS } = props
  // The palette starts open on an empty graph (there is nothing else to do) and
  // closed otherwise, so the canvas gets the room in a narrow editor column.
  const [paletteOpen, setPaletteOpen] = useState(() => (parse(props.content).doc?.nodes.length ?? 0) === 0)
  const [declarationsOpen, setDeclarationsOpen] = useState(false)
  const [notice, setNotice] = useState<{ text: string; refused: boolean } | null>(null)
  const view = useGraphView(doc, { shownParts, selectedId, onSelect: setSelectedId, editing: true })
  // A phone's bottom sheet leaves no room for a graph, so there it opens in the
  // whole window, with the details under the canvas instead of beside it.
  const phone = useIsMobile()
  const [expanded, setExpanded] = useState(phone)
  const beside = expanded && !phone
  const root = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLDivElement>(null)

  const faults = useMemo<GraphIssue[]>(() => (doc ? validateGraph(doc) : []), [doc])
  const issues = useMemo<GraphIssue[]>(() => (doc ? [...faults, ...bindingConflicts(doc, bindings)] : []), [doc, faults, bindings])
  const manifestDefaults = useMemo(
    () => Object.fromEntries(props.manifestParameters.map((p) => [p.id, p.default])),
    [props.manifestParameters],
  )
  const scope = useMemo(() => (doc ? buildScope(doc, manifestDefaults).scope : {}), [doc, manifestDefaults])
  const derivedIds = useMemo(() => (doc?.derived ?? []).map((d) => d.id), [doc])
  const checkExpr = useCallback(
    (expr: string, also?: Record<string, number>) => ({
      ...checkExpression(expr, doc?.parameters ?? {}, scope, derivedIds, also),
      reads: doc ? parametersRead(expr, doc) : [],
    }),
    [doc, scope, derivedIds],
  )
  const valueOf = useMemo<ValueOf>(() => (doc ? valueReader(doc, bindings, manifestDefaults) : () => undefined), [doc, bindings, manifestDefaults])
  // Problems and broken limits show on the card a node is folded into, too.
  const { issuesOf, broken } = useMemo(() => {
    const issuesOf = new Map<string, GraphIssue[]>()
    for (const issue of issues) {
      const card = issue.nodeId && view.cardOf.get(issue.nodeId)
      if (card) issuesOf.set(card, [...(issuesOf.get(card) ?? []), issue])
    }
    return { issuesOf, broken: doc ? limitsBroken(doc, valueOf, unusedNow(doc, valueOf)) : new Set<string>() }
  }, [doc, issues, valueOf, view.cardOf])

  // ── Every edit goes out through here, and can be taken back.
  const now = useMemo<GraphMoment>(() => ({ content: props.content, bindings }), [props.content, bindings])
  const restore = useCallback((moment: GraphMoment, layoutOnly: boolean) => {
    const changed = Object.keys(bindingChanges(bindings, moment.bindings)).length > 0
    onDocumentChange(moment.content, changed ? { layoutOnly: false, bindings: moment.bindings } : { layoutOnly })
    setNotice(null)
  }, [bindings, onDocumentChange])
  const { record, undo, redo, canUndo, canRedo } = useGraphHistory(now, restore)

  const emit = useCallback((next: GraphDoc, edit: { layoutOnly?: boolean; bindings?: BindingMap; field?: string } = {}) => {
    const { layoutOnly = false, bindings: map, field } = edit
    record(field ?? null, layoutOnly)
    setNotice(null)
    onDocumentChange(serializeGraph(next), map ? { layoutOnly, bindings: map } : { layoutOnly })
  }, [onDocumentChange, record])
  const changeBindings = useCallback((map: BindingMap) => {
    record(null)
    onBindingsChange(map)
  }, [record, onBindingsChange])

  // The keyboard belongs to the graph while the visitor works in it: pointing at
  // the canvas moves focus here, and so does removing the node that had it.
  const holdFocus = useCallback(() => {
    if (!canvas.current?.contains(document.activeElement)) canvas.current?.focus({ preventScroll: true })
  }, [])
  const startedWide = useRef(expanded)
  useEffect(() => { if (startedWide.current) canvas.current?.focus({ preventScroll: true }) }, [])
  const worked = useRef(false)
  useEffect(() => {
    if (worked.current && document.activeElement === document.body) canvas.current?.focus({ preventScroll: true })
  }, [doc])
  const onKeyDown = useCallback((event: React.KeyboardEvent) => {
    keepNodeFocus(event)
    if (event.key === 'Escape' && expanded) {
      // React Flow owns Escape on a selected node. A native select uses it to close its menu.
      if (event.nativeEvent.isComposing || (event.target as Element).closest('.react-flow__node, select')) return
      event.stopPropagation()
      setExpanded(false)
      return
    }
    const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes((event.target as HTMLElement).tagName)
    if (typing || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'z') return
    event.preventDefault()
    if (event.shiftKey) redo()
    else undo()
  }, [expanded, undo, redo])

  // ── Where the cards go. The graph lays itself out from its wires until the
  // author moves a card; from then on every card stays where it is.
  const roots = useMemo(() => Object.values(doc?.outputs ?? {}), [doc])
  const arranged = useMemo(() => Boolean(doc?.nodes.some((n) => nodePosition(n))), [doc])
  const { nodes: shown, folded, opened, stepsOf } = view
  const brokenCards = useMemo(() => cardsOf(view.cardOf, broken), [view.cardOf, broken])
  const { positions, cards } = useMemo(() => {
    const cards = new Map<string, PlacedCard>()
    if (!doc) return { positions: new Map<string, NodePosition>(), cards }
    const parts = partsByNode(doc)
    const heightOf = (n: GraphNode) => cardHeight({
      sockets: folded.has(n.id) ? 0 : socketsOf(n).length,
      parts: (parts.get(n.id) ?? []).length,
      issues: issuesOf.get(n.id)?.length ?? 0,
      steps: folded.has(n.id) || opened.has(n.id),
      limitBroken: brokenCards.has(n.id),
    })
    const { positions } = layoutGraph(shown, { roots, heightOf })
    for (const node of shown) cards.set(node.id, { id: node.id, ...positions.get(node.id)!, width: CARD_WIDTH, height: heightOf(node) })
    return { positions, cards }
  }, [doc, shown, folded, opened, roots, issuesOf, brokenCards])

  // ── Canvas nodes: derived from the document, with React Flow's own changes
  // (measuring, dragging) applied on top until the document changes again.
  const derivedNodes = useMemo<GraphFlowNode[]>(() => {
    if (!doc) return []
    const parts = partsByNode(doc)
    const fed = new Set(shown.flatMap((n) => Object.values(n.inputs ?? {})))
    const adjustable = cardsOf(view.cardOf, props.manifestParameters.flatMap((p) => [...nodesDrivenBy(doc, bindings, p.id)]))
    return shown.map((node) => {
      const name = words.name(node)
      const typeName = words.verb(node.type)
      const summary = words.summary(node, valueOf)
      const labels = (parts.get(node.id) ?? []).map(partLabel)
      const own = issuesOf.get(node.id) ?? NO_ISSUES
      const inside = folded.get(node.id)?.length
      return {
        id: node.id,
        type: 'graphNode' as const,
        position: positions.get(node.id) ?? { x: 0, y: 0 },
        selected: node.id === selectedId,
        className: 'rounded-md focus-visible:!outline focus-visible:!outline-2 focus-visible:!outline-offset-4 focus-visible:!outline-ring',
        ariaRole: 'group' as const,
        ariaLabel: [
          name,
          [typeName, summary].filter(Boolean).join(' '),
          ...(labels.length > 0 ? [t('inside.produces', { parts: labels.join(', ') })] : []),
          ...(brokenCards.has(node.id) ? [t('graph.limit_broken')] : []),
          ...(own.length > 0 ? [t(own.length === 1 ? 'graph.node_issue_count_one' : 'graph.node_issue_count', { count: own.length })] : []),
        ].join('. '),
        domAttributes: { 'aria-roledescription': undefined },
        data: {
          node,
          spec: NODE_TYPES[node.type],
          issues: own,
          name,
          typeName,
          summary,
          sockets: inside ? [] : socketsOf(node).map((socket) => ({ socket, type: socketKind(node.type, socket), label: words.socketName(node.type, socket) })),
          parts: labels,
          feeds: fed.has(node.id),
          adjustable: adjustable.has(node.id),
          stack: 'single' as const,
          steps: inside || opened.has(node.id) ? { count: inside ?? stepsOf(node.id), folded: inside !== undefined } : undefined,
          limitBroken: brokenCards.has(node.id),
        },
      }
    })
    // `stepsOf` only counts, and changes whenever the cards do.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, shown, folded, opened, issuesOf, brokenCards, selectedId, bindings, valueOf, props.manifestParameters, positions, words, partLabel, t])

  const [flowNodes, setFlowNodes] = useState<GraphFlowNode[]>(derivedNodes)
  const [flowSource, setFlowSource] = useState(derivedNodes)
  if (flowSource !== derivedNodes) {
    setFlowSource(derivedNodes)
    setFlowNodes((current) => {
      const measured = new Map(current.map((n) => [n.id, n]))
      return derivedNodes.map((n) => {
        const prev = measured.get(n.id)
        return prev?.measured ? { ...n, measured: prev.measured, width: prev.width, height: prev.height } : n
      })
    })
  }

  const edges = useMemo<GraphFlowEdge[]>(() => {
    if (!doc) return []
    const byId = new Map(shown.map((n) => [n.id, n]))
    const all = [...cards.values()]
    return shown.flatMap((node) => wiredInputs(node, byId).map(({ socket, from }) => ({
      id: edgeId(from, node.id, socket),
      type: 'wire' as const,
      source: from,
      sourceHandle: OUTPUT_HANDLE,
      target: node.id,
      targetHandle: isFoldedSocket(socket) ? FOLDED_HANDLE : socket,
      // A wire into a folded card belongs to a step inside it: open the card to change it.
      ...(isFoldedSocket(socket) ? { deletable: false, selectable: false, focusable: false } : {}),
      ariaLabel: t('graph.edge_label', { source: words.name(byId.get(from)!), target: words.name(node) }),
      data: {
        via: detour(cards.get(from)!, cards.get(node.id)!, WIRE_X, all, COLUMN_GAP),
        outline: NODE_TYPES[byId.get(from)!.type]?.output !== 'solid',
        active: from === selectedId || node.id === selectedId,
      },
    })))
  }, [doc, shown, cards, words, selectedId, t])

  // ── Keep the node being worked on in view: a new one, one picked in the list
  // of problems, one the inspector would push out of sight.
  const [size, setSize] = useState({ width: 0, height: 0, expanded: false })
  useLayoutEffect(() => {
    const el = canvas.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => setSize({ width: el.clientWidth, height: el.clientHeight, expanded }))
    observer.observe(el)
    return () => observer.disconnect()
  }, [expanded])
  // The side pane and the full window each open on their own best view, and so
  // does what the visitor asks to see instead. A card opened or folded stays
  // under the pointer while the others move around it.
  const openedIn = useRef<string | null>(null)
  const [touched, setTouched] = useState<{ id: string } | null>(null)
  const drawn = useRef<{ cards: Map<string, PlacedCard>; touched: typeof touched } | null>(null)
  useEffect(() => {
    if (!doc || size.width === 0 || size.height === 0) return
    const before = drawn.current
    drawn.current = { cards, touched }
    const from = flow.getViewport()
    let to = from
    const opening = `${size.expanded} ${view.epoch}`
    let wanted = selectedId ? [selectedId] : []
    if (openedIn.current !== opening) {
      openedIn.current = opening
      const ends = view.scope === 'all' ? shownParts.flatMap((part) => doc.outputs[part] ?? []) : view.roots
      const part = [...upstreamOf(shown, ends)].flatMap((id) => cards.get(id) ?? [])
      if (cards.size > 0) to = openingView(size, [...cards.values()], part, cards.get(ends[0] ?? roots[0]))
    } else if (touched && before && before.touched !== touched) {
      to = heldView(from, before.cards, cards, [touched.id])
      const steps = Object.values(doc.nodes.find((n) => n.id === touched.id)?.inputs ?? {})
      wanted = [touched.id, ...(folded.has(touched.id) ? [] : steps)]
    }
    const found = wanted.flatMap((id) => cards.get(id) ?? [])
    if (to !== from) void flow.setViewport(to, { duration: touched === before?.touched ? moveDuration() : 0 })
    if (found.length === 0) return
    const next = panInto(to, { width: size.width, height: size.height - controlsHeight() }, found)
    if (next.x !== to.x || next.y !== to.y || next.zoom !== to.zoom) void flow.setViewport(next, { duration: moveDuration() })
  }, [doc, shown, folded, shownParts, roots, view.epoch, view.scope, view.roots, touched, selectedId, cards, size, flow])
  const { toggle } = view
  const toggleCard = (id: string) => { setTouched({ id }); toggle(id) }
  const goTo = (id: string) => { setSelectedId(id); focusSoon(canvas.current, id) }

  const onNodesChange = useCallback((changes: NodeChange<GraphFlowNode>[]) => {
    // React Flow reports a click on another node as two changes, in either
    // order: the new node selected and the old one deselected. Fold them.
    let next = selectedId
    for (const change of changes) {
      if (change.type !== 'select') continue
      if (change.selected) next = change.id
      else if (next === change.id) next = null
    }
    if (next !== selectedId) setSelectedId(next)
    setFlowNodes((nodes) => applyNodeChanges(changes.filter((c) => c.type !== 'remove'), nodes))
  }, [selectedId, setSelectedId])

  const onNodeDragStop = useCallback<OnNodeDrag<GraphFlowNode>>((_e, _node, dragged) => {
    if (!doc) return
    let next = arranged ? doc : freezePositions(doc, positions)
    let changed = false
    for (const n of dragged) {
      const was = positions.get(n.id)
      if (was && Math.round(was.x) === Math.round(n.position.x) && Math.round(was.y) === Math.round(n.position.y)) continue
      next = setNodePosition(next, n.id, n.position)
      changed = true
      // The steps folded into a card go where it goes.
      for (const step of was ? folded.get(n.id) ?? [] : []) {
        const at = nodePosition(doc.nodes.find((s) => s.id === step)!)
        if (at) next = setNodePosition(next, step, { x: at.x + n.position.x - was!.x, y: at.y + n.position.y - was!.y })
      }
    }
    if (changed) emit(next, { layoutOnly: true })
  }, [doc, arranged, positions, folded, emit])

  /** Remove cards: a folded one with the steps that are only there for it. */
  const removeNodes = useCallback((cards: string[]) => {
    if (!doc || cards.length === 0) return
    const ids = cards.flatMap((id) => [id, ...(folded.get(id) ?? [])])
    let next = doc
    let map = bindings
    for (const id of ids) {
      next = removeNode(next, id)
      map = dropNodeBindings(map, id)
    }
    if (ids.includes(selectedId ?? '')) setSelectedId(null)
    const bindingsChanged = Object.keys(bindingChanges(bindings, map)).length > 0
    emit(next, { bindings: bindingsChanged ? map : undefined })
    const steps = ids.length - cards.length
    if (steps > 0) setNotice({ text: t(steps === 1 ? 'graph.removed_steps_one' : 'graph.removed_steps', { count: steps }), refused: false })
  }, [doc, folded, emit, bindings, selectedId, setSelectedId, t])

  /** Connect, or say in the visitor's language why these two do not go together. */
  const tryConnect = useCallback((source: string, target: string, socket: string) => {
    if (!doc) return
    const refusal = connectionRefusal(doc, target, socket, source)
    if (!refusal) {
      emit(connect(doc, target, socket, source))
      if (folded.has(target)) toggle(target)
      return
    }
    const nameOf = (id: string) => { const n = doc.nodes.find((x) => x.id === id); return n ? words.name(n) : id }
    const node = doc.nodes.find((n) => n.id === target)
    if (node) setNotice({ text: say(refusalWords(refusal, source, node, nameOf), t), refused: true })
  }, [doc, folded, toggle, emit, t, words])

  const onConnect = useCallback((conn: Connection) => {
    if (conn.targetHandle) tryConnect(conn.source, conn.target, conn.targetHandle)
  }, [tryConnect])

  const isValidConnection = useCallback((conn: Connection | Edge) => {
    if (!doc || !conn.targetHandle) return false
    return connectionRefusal(doc, conn.target, conn.targetHandle, conn.source) === null
  }, [doc])

  // A wire let go on a card, not on a dot, still means that card; one let go on
  // a dot that cannot take it gets a reason instead of silence.
  const onConnectEnd = useCallback((event: MouseEvent | TouchEvent, state: FinalConnectionState) => {
    if (!doc || state.isValid || !state.fromHandle) return
    const from = state.fromHandle.nodeId
    const over = state.toHandle?.nodeId ?? nodeUnder(event)
    if (!over || over === from) return
    const outward = state.fromHandle.type === 'source'
    const [source, target] = outward ? [from, over] : [over, from]
    const node = doc.nodes.find((n) => n.id === target)
    if (!node) return
    const aimed = outward ? state.toHandle?.type === 'target' && state.toHandle.id : state.fromHandle.id
    if (aimed) { tryConnect(source, target, aimed); return }
    // Only a free input is filled by guessing: replacing one has to be meant.
    const sockets = socketNames(node.type)
    const refusalOf = connectionRules(doc, target)
    const fitting = sockets.filter((s) => refusalOf(s, source) === null)
    const free = (s: string) => !node.inputs?.[s]
    const socket = fitting.find(free) ?? (fitting.length === 0 ? sockets.find(free) ?? sockets[0] : undefined)
    if (socket) tryConnect(source, target, socket)
    else if (sockets.length > 0) setNotice({ text: t('graph.refused_full', { target: words.name(node) }), refused: true })
  }, [doc, tryConnect, t, words])

  const onEdgesChange = useCallback((changes: EdgeChange<GraphFlowEdge>[]) => {
    if (!doc) return
    const removed = changes.filter((c) => c.type === 'remove')
    if (removed.length === 0) return
    let next = doc
    for (const change of removed) {
      const edge = edges.find((e) => e.id === change.id)
      if (edge?.targetHandle) next = disconnect(next, edge.target, edge.targetHandle)
    }
    emit(next)
  }, [doc, edges, emit])

  const add = useCallback((type: string, at?: NodePosition) => {
    if (!doc) return
    let next = addNode(doc, type)
    const created = next.nodes[next.nodes.length - 1]
    // An operation on one shape, added while a shape is selected, is meant for
    // that shape. If it was the finished part, the result now is.
    const sockets = socketNames(type)
    if (!at && selectedId && sockets.length === 1 && connectionRefusal(next, created.id, sockets[0], selectedId) === null) {
      next = connect(next, created.id, sockets[0], selectedId)
      if (NODE_TYPES[type].output === 'solid') {
        for (const [part, ref] of Object.entries(doc.outputs)) if (ref === selectedId) next = setOutput(next, part, created.id)
      }
    }
    if (at) next = setNodePosition(arranged ? next : freezePositions(next, positions), created.id, at)
    else if (arranged) next = setNodePosition(next, created.id, nextFreePosition(positions.values()))
    setSelectedId(created.id)
    emit(next)
  }, [doc, selectedId, arranged, positions, emit, setSelectedId])

  const onDrop = useCallback((event: React.DragEvent) => {
    const type = event.dataTransfer.getData(PALETTE_DRAG_TYPE)
    if (!type || !NODE_TYPES[type]) return
    event.preventDefault()
    add(type, flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }))
  }, [add, flow])

  const exportGraph = useCallback(() => {
    if (!doc) return
    const blob = new Blob([serializeGraph(doc)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = props.fileName.endsWith('.graph.json') ? props.fileName : `${props.fileName}.graph.json`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }, [doc, props.fileName])

  if (!doc) {
    return (
      <div className="flex h-full items-center justify-center px-6 text-center text-xs text-muted-foreground" role="status">
        {t('graph.unparseable')}
      </div>
    )
  }

  const selected = doc.nodes.find((n) => n.id === selectedId) ?? null
  const statusText = {
    clean: t('graph.status_clean'),
    dirty: t('graph.status_dirty'),
    saving: t('graph.status_saving'),
    saved: t('graph.status_saved'),
    error: props.saveError ?? t('graph.status_error'),
  }[props.saveStatus]
  const wrapFocus = (last: boolean) => {
    const stops = root.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input, select, textarea, summary, [tabindex="0"]')
    const inside = [...(stops ?? [])].filter((el) => !el.dataset.edge)
    inside[last ? inside.length - 1 : 0]?.focus()
  }

  return (
    <div
      ref={root}
      className={expanded ? 'fixed inset-0 z-50 flex flex-col bg-background' : 'flex h-full min-h-0 flex-col'}
      role={expanded ? 'dialog' : undefined}
      aria-modal={expanded || undefined}
      aria-label={expanded ? props.fileName : undefined}
      data-testid="graph-editor"
      data-own-undo
      data-escape-layer={expanded || undefined}
      onKeyDown={onKeyDown}
      onPointerDown={() => { worked.current = true }}
    >
      {expanded && <span tabIndex={0} data-edge="start" onFocus={() => wrapFocus(true)} />}
      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border px-2 py-1" role="toolbar" aria-label={t('graph.toolbar')}>
        <Button size="sm" variant={paletteOpen ? 'secondary' : 'ghost'} className={TOOL}
          aria-pressed={paletteOpen} onClick={() => setPaletteOpen((v) => !v)}>
          <Shapes className="size-3.5" aria-hidden="true" /> {t('graph.palette')}
        </Button>
        <Button size="sm" variant={declarationsOpen ? 'secondary' : 'ghost'} className={TOOL}
          aria-pressed={declarationsOpen} onClick={() => setDeclarationsOpen((v) => !v)}>
          <Variable className="size-3.5" aria-hidden="true" /> {t('graph.declarations')}
        </Button>
        <Button size="icon" variant="ghost" className={ICON_TOOL} disabled={!canUndo} onClick={undo} aria-label={t('graph.undo')} title={t('graph.undo')}>
          <Undo2 className="size-4" aria-hidden="true" />
        </Button>
        <Button size="icon" variant="ghost" className={ICON_TOOL} disabled={!canRedo} onClick={redo} aria-label={t('graph.redo')} title={t('graph.redo')}>
          <Redo2 className="size-4" aria-hidden="true" />
        </Button>
        <Button size="icon" variant="ghost" className={ICON_TOOL} disabled={!arranged} onClick={() => emit(clearPositions(doc), { layoutOnly: true })}
          aria-label={t('graph.tidy')} title={t('graph.tidy_hint')}>
          <AlignVerticalSpaceAround className="size-4" aria-hidden="true" />
        </Button>
        <Button size="icon" variant="ghost" className={ICON_TOOL} onClick={exportGraph} aria-label={t('graph.export')} title={t('graph.export')}>
          <Download className="size-4" aria-hidden="true" />
        </Button>
        <span className={`ml-auto min-w-0 text-xs ${props.saveStatus === 'error' ? 'text-destructive-readable' : 'text-muted-foreground'}`}
          role="status" data-testid="graph-save-status">
          {props.saveBlockedReason ?? statusText}
        </span>
        {props.saveBlockedReason ? (
          props.onForkRequest && (
            <Button size="sm" variant="outline" className={TOOL} onClick={() => { setExpanded(false); props.onForkRequest?.() }}>
              <GitFork className="size-3.5" aria-hidden="true" /> {t('graph.fork_to_save')}
            </Button>
          )
        ) : (
          <Button size="sm" variant="outline" className={TOOL}
            disabled={props.saveStatus === 'saving' || props.saveStatus === 'clean'} onClick={props.onSave}>
            {props.saveStatus === 'saving' ? <Loader2 className="size-3.5 motion-safe:animate-spin" aria-hidden="true" /> : <Save className="size-3.5" aria-hidden="true" />}
            {t('graph.save')}
          </Button>
        )}
        <Button size="icon" variant="ghost" className={ICON_TOOL} onClick={() => setExpanded((v) => !v)}
          aria-label={t(expanded ? 'graph.collapse' : 'graph.expand')} title={t(expanded ? 'graph.collapse' : 'graph.expand')}>
          {expanded ? <Minimize2 className="size-4" aria-hidden="true" /> : <Maximize2 className="size-4" aria-hidden="true" />}
        </Button>
      </div>

      {needsViewBar(doc, view) && <GraphViewBar doc={doc} view={view} words={words} valueOf={valueOf} partLabel={partLabel} onPick={goTo} />}

      <div className={beside ? 'flex min-h-0 flex-1' : 'flex min-h-0 flex-1 flex-col'}>
        {(paletteOpen || declarationsOpen) && (
          <div className={beside ? 'w-80 shrink-0 overflow-y-auto border-r border-border' : 'max-h-[50%] shrink-0 overflow-y-auto border-b border-border'}>
            {paletteOpen && <GraphPalette words={words} onAdd={(type) => add(type)} tall={beside} />}
            {declarationsOpen && (
              <GraphDeclarations
                doc={doc}
                manifestParameters={props.manifestParameters}
                scope={scope}
                issues={issues}
                onDocChange={(next, field) => emit(next, { field })}
              />
            )}
          </div>
        )}

        <div ref={canvas} tabIndex={-1} className="relative min-h-[160px] min-w-0 flex-1 outline-none" data-testid="graph-canvas"
          onPointerDown={holdFocus}
          onDragOver={(e) => { if (e.dataTransfer.types.includes(PALETTE_DRAG_TYPE)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' } }}
          onDrop={onDrop}>
          {/* Over the canvas, so a wire that is refused does not move the cards under the pointer. */}
          {notice && (
            <div role={notice.refused ? 'alert' : 'status'} data-testid="graph-notice"
              className={`absolute inset-x-2 top-2 z-20 mx-auto flex max-w-lg items-start gap-2 rounded-md border bg-card px-3 py-1.5 text-xs leading-5 ${notice.refused ? 'border-destructive-readable text-destructive-readable' : 'border-border'}`}>
              <span className="min-w-0 flex-1 self-center">{notice.text}</span>
              <button type="button" className="flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:size-6"
                onClick={() => setNotice(null)} aria-label={t('graph.dismiss')}>
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
          {doc.nodes.length === 0 && (
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center px-6 text-center text-sm text-muted-foreground">
              {t('graph.empty')}
            </div>
          )}
          {/* Sized by the canvas around it: a percentage height is nothing in a sheet that only has a maximum. */}
          <div className="absolute inset-0">
            <FoldToggle.Provider value={toggleCard}>
            <ReactFlow<GraphFlowNode, GraphFlowEdge>
              nodes={flowNodes}
              edges={edges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onNodesDelete={(deleted) => removeNodes(deleted.map((n) => n.id))}
              onNodeDragStop={onNodeDragStop}
              onConnect={onConnect}
              onConnectEnd={onConnectEnd}
              isValidConnection={isValidConnection}
              onPaneClick={() => setSelectedId(null)}
              connectionRadius={28}
              panOnScroll
              zoomOnDoubleClick={false}
              minZoom={MIN_ZOOM}
              colorMode={colorMode}
              ariaLabelConfig={ariaLabelConfig}
              deleteKeyCode={['Backspace', 'Delete']}
              proOptions={{ hideAttribution: false }}
              className={FLOW_CLASS}
              attributionPosition="bottom-left"
              onlyRenderVisibleElements={shown.length >= CULL_FROM}
            >
              <Background gap={16} size={1} />
              {shown.length >= MAP_FROM && beside && (
                <MiniMap pannable zoomable position="top-right" className="!bg-card" style={{ width: 140, height: 100 }} />
              )}
            </ReactFlow>
            </FoldToggle.Provider>
          </div>
          <GraphZoomControls
            onZoomIn={() => void flow.zoomIn({ duration: moveDuration() })}
            onZoomOut={() => void flow.zoomOut({ duration: moveDuration() })}
            onFit={() => void flow.fitView({ padding: fitPadding(), minZoom: MIN_ZOOM, maxZoom: 1, duration: moveDuration() })}
          />
        </div>

        {selected ? (
          <div className={beside ? 'w-96 shrink-0 overflow-y-auto border-l border-border' : 'max-h-[45%] shrink-0 overflow-y-auto border-t border-border'}>
            <GraphInspector
              key={selected.id}
              doc={doc}
              node={selected}
              words={words}
              partLabel={partLabel}
              issues={issues.filter((i) => i.nodeId === selected.id)}
              bindings={bindings}
              bindable={props.bindable}
              bindBlockedReason={props.bindBlockedReason}
              manifestParameters={props.manifestParameters}
              partIds={props.partIds}
              checkExpression={checkExpr}
              valueOf={valueOf}
              view={{ ...view, toggle: toggleCard }}
              limitBroken={broken.has(selected.id)}
              onDocChange={(next, field) => emit(next, { field })}
              onBindingsChange={changeBindings}
              onDelete={(id) => removeNodes([id])}
              onClose={() => { setSelectedId(null); canvas.current?.focus({ preventScroll: true }) }}
            />
          </div>
        ) : !beside && doc.nodes.length > 0 && (
          <p className="shrink-0 border-t border-border px-3 py-2 text-xs leading-5 text-muted-foreground">{t('graph.select_hint')}</p>
        )}
      </div>
      {/* The list of problems under the side pane is behind the full window. */}
      {expanded && faults.length > 0 && <GraphIssues content={props.content} onSelectNode={setSelectedId} />}
      {expanded && <span tabIndex={0} data-edge="end" onFocus={() => wrapFocus(false)} />}
    </div>
  )
}

/** What is under the pointer, for a wire let go over a card rather than exactly on a dot. */
function nodeUnder(event: MouseEvent | TouchEvent): string | null {
  const at = 'changedTouches' in event ? event.changedTouches[0] : event
  const element = document.elementFromPoint?.(at.clientX, at.clientY)
  return element?.closest<HTMLElement>('.react-flow__node')?.dataset.id ?? null
}

/**
 * The writable graph editor: palette, wires by dragging or from a list, undo,
 * node params as literals, manifest bindings or expressions, declarations,
 * and save/export. Every edit goes through the immutable model in
 * `lib/graph/graphDocument.ts`, and the validator runs on every edit.
 */
export default function GraphEditor(props: GraphEditorProps) {
  return (
    <ReactFlowProvider>
      <GraphEditorInner {...props} />
    </ReactFlowProvider>
  )
}
