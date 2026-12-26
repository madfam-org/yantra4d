import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, ListFilter, ListTree, Loader2, Maximize2, Minimize2, OctagonX, RotateCcw, Workflow, X } from 'lucide-react'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Button } from '@/components/ui/button'
import { useLanguage } from '../../contexts/system/LanguageProvider'
import { cardsOf, useGraphView } from '../../hooks/editor/useGraphView'
import type { GraphView } from '../../hooks/editor/useGraphView'
import GraphViewBar, { needsViewBar } from '../editor/graph/GraphViewBar'
import GraphViewCanvas from '../editor/graph/GraphViewCanvas'
import OutlineDrawing from '../editor/graph/OutlineDrawing'
import RuleOutline from '../editor/graph/RuleOutline'
import { focusSoon } from '../editor/graph/flowSettings'
import { NodeIcon, distinctNames, useNodeWords } from '../editor/graph/nodeWords'
import type { NodeWords } from '../editor/graph/nodeWords'
import { NODE_TYPES, consumersOf, isIdle, kindReads } from '../../lib/graph/graphDocument'
import { countsCopies } from '../../lib/graph/graphValidation'
import type { GraphDoc, GraphNode } from '../../lib/graph/graphDocument'
import type { BindingMap } from '../../lib/graph/graphBindings'
import { expressionIdentifiers } from '../../lib/graph/graphExpressions'
import type { ManifestParameterLike } from '../../lib/graph/graphExpressions'
import { readSteps } from '../../lib/graph/graphFormula'
import { buildOrder } from '../../lib/graph/graphLayout'
import { piecesFrom } from '../../lib/graph/graphOutline'
import {
  chosenInput,
  formatValue,
  limitsBroken,
  nodesDrivenBy,
  paramRows,
  partsByNode,
  readGraph,
  socketRows,
  unusedNow,
  valueReader,
} from '../../lib/graph/graphReadOnly'
import type { ParamRow, ValueOf } from '../../lib/graph/graphReadOnly'
import type { ModeGraphState } from '../../hooks/project/useModeGraph'

export type InsideLayout = 'canvas' | 'list'

export interface InsidePanelProps {
  state: ModeGraphState
  onRetry: () => void
  bindings: BindingMap
  /** Current manifest parameter values, so every node shows the sizes it has now. */
  values: Record<string, unknown>
  /** The settings themselves, whose names and options the formulas are said with. */
  parameters?: ManifestParameterLike[]
  /** A manifest parameter's label in the visitor's language. */
  labelOf: (parameterId: string) => string
  /** The parameter the visitor is hovering or changing, or null. */
  activeParamId: string | null
  /** The parts this mode builds; the rest of the document is left out until asked for. */
  partIds?: string[]
  partLabel?: (partId: string) => string
  unit?: 'mm' | 'in'
  /** Whether the graph has the whole stage; without `onExpandedChange` there is no such control. */
  expanded?: boolean
  onExpandedChange?: (expanded: boolean) => void
  /** The parts the selected node is, so the 3D view can point at them. */
  onPartsFocus?: (partIds: string[]) => void
}

const RAIL = 'h-12 rounded-md bg-muted p-0.5 md:h-9 md:p-1'
const RAIL_ITEM = 'h-11 whitespace-nowrap min-w-0 rounded-sm px-2.5 text-xs font-medium text-muted-foreground hover:bg-transparent hover:text-foreground data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-sm md:h-7'
const LINK = 'rounded-sm text-left underline decoration-border underline-offset-4 hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring min-h-[44px] md:min-h-0'
const NO_NODES: Set<string> = new Set()
const NO_PARTS: string[] = []
const NO_SETTINGS: ManifestParameterLike[] = []
/** More links than this in one place are not read; the rest wait behind a button. */
const LINKS = 6
/** In a graph this small there is nothing to gain from showing only a part of it. */
const MANY = 12
const ACTION = 'flex min-h-[44px] items-center gap-1.5 rounded-sm font-medium text-primary-readable hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-[28px]'
const NOTHING_COVERED = { bottom: 0, right: 0 }

/**
 * "Inside": how a cartridge is put together, read-only, beside the 3D view. The
 * canvas and an ordered list show the same nodes (the canvas is never the only
 * way to read the graph); selecting one says what it does, what it is made
 * from and what sets it. Choosing a setting, or touching its slider, marks the
 * nodes it sets.
 */
export default function InsidePanel(props: InsidePanelProps) {
  const {
    state, onRetry, bindings, values, labelOf, activeParamId,
    parameters = NO_SETTINGS, partIds = NO_PARTS, partLabel = String, unit = 'mm', expanded = false, onExpandedChange, onPartsFocus,
  } = props
  const { t } = useLanguage()
  const [layout, setLayout] = useState<InsideLayout>('canvas')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [followed, setFollowed] = useState('')

  const content = state.status === 'ready' ? state.graph.content : null
  const doc = useMemo(() => (content === null ? null : readGraph(content)), [content])
  const words = useNodeWords(unit, useMemo(() => ({ doc, settings: parameters }), [doc, parameters]))
  const view = useGraphView(doc, { shownParts: partIds, selectedId, onSelect: setSelectedId })
  const { within, roots } = view
  const valueOf = useMemo<ValueOf>(() => (doc ? valueReader(doc, bindings, values) : () => undefined), [doc, bindings, values])
  // Which side of a choice is in use depends on what the view ends in.
  const { unused, broken } = useMemo(() => {
    if (!doc) return { unused: NO_NODES, broken: NO_NODES }
    const here = { ...doc, nodes: within, outputs: Object.fromEntries(roots.map((id) => [id, id])) }
    const unused = unusedNow(here, valueOf)
    return { unused, broken: limitsBroken(here, valueOf, unused) }
  }, [doc, within, roots, valueOf])

  // Which nodes each setting sets, for the settings that set any.
  const setBy = useMemo(() => {
    const sets = new Map<string, Set<string>>()
    if (!doc) return sets
    const here = new Set(within.map((n) => n.id))
    for (const id of new Set([...Object.keys(doc.parameters ?? {}), ...Object.keys(bindings)])) {
      const nodes = new Set([...nodesDrivenBy(doc, bindings, id)].filter((n) => here.has(n)))
      if (nodes.size > 0) sets.set(id, nodes)
    }
    return sets
  }, [doc, within, bindings])
  const adjustable = useMemo(() => new Set([...setBy.values()].flatMap((nodes) => [...nodes])), [setBy])
  const shownParam = activeParamId ?? (followed || null)
  const highlighted = (shownParam && setBy.get(shownParam)) || NO_NODES

  const selected = doc?.nodes.find((n) => n.id === selectedId) ?? null
  const focusedParts = useMemo(() => (doc && selected ? partsByNode(doc).get(selected.id) ?? NO_PARTS : NO_PARTS), [doc, selected])
  useEffect(() => { onPartsFocus?.(focusedParts) }, [focusedParts, onPartsFocus])
  useEffect(() => () => onPartsFocus?.(NO_PARTS), [onPartsFocus])

  // The details lie over the bottom of the canvas, so opening them moves nothing;
  // the canvas is told how much they cover.
  const details = useRef<HTMLDivElement>(null)
  const [measured, setMeasured] = useState(NOTHING_COVERED)
  const open = selected !== null
  useLayoutEffect(() => {
    const el = details.current
    if (!open || !el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      setMeasured(expanded ? { bottom: 0, right: el.offsetWidth } : { bottom: el.offsetHeight, right: 0 })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [open, expanded])
  const covered = open ? measured : NOTHING_COVERED

  const count = within.length
  const total = doc?.nodes.length ?? 0
  const panel = useRef<HTMLElement>(null)
  const goTo = useCallback((id: string) => {
    setSelectedId(id)
    focusSoon(panel.current, id)
  }, [])

  const follow = (setBy.size > 0 || shownParam) && (
    <>
      {setBy.size > 0 && (
        <select
          value={shownParam && setBy.has(shownParam) ? shownParam : ''}
          onChange={(e) => setFollowed(e.target.value)}
          aria-label={t('inside.trace_label')}
          data-testid="inside-follow"
          className="h-11 min-w-0 max-w-full flex-[1_1_8rem] truncate rounded-md border border-input bg-background px-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:max-w-[16rem] md:h-8 md:text-xs"
        >
          <option value="">{t('inside.trace_choose')}</option>
          {[...setBy.keys()].map((id) => <option key={id} value={id}>{labelOf(id)}</option>)}
        </select>
      )}
      <p role="status" aria-live="polite" data-testid="inside-link">
        {shownParam && (highlighted.size > 0
          ? <span className="font-medium text-primary-readable">{t(highlighted.size === 1 ? 'inside.drives_one' : 'inside.drives', { label: labelOf(shownParam), count: highlighted.size })}</span>
          : <span className="text-muted-foreground"><span className="text-foreground">{labelOf(shownParam)}</span>{' · '}{t('inside.drives_none')}</span>)}
      </p>
    </>
  )

  return (
    <section ref={panel} className="flex h-full min-h-0 flex-col bg-background" aria-labelledby="inside-title" data-testid="inside-panel">
      <header className="flex items-start gap-x-3 border-b border-border px-3 py-2">
        <div className="min-w-0 flex-1">
          <h2 id="inside-title" className="text-sm font-semibold leading-5">{t('inside.title')}</h2>
          {state.status === 'ready' && doc && (
            <p className="text-pretty text-xs leading-[18px] text-muted-foreground" data-testid="inside-summary">
              {count < total
                ? t('inside.node_count_mode', { count, total })
                : t(count === 1 ? 'inside.node_count_one' : 'inside.node_count', { count })}
              {' · '}
              {state.graph.role === 'twin' && state.graph.script
                ? t('inside.role_twin', { script: state.graph.script })
                : t('inside.role_source')}
            </p>
          )}
        </div>
        {doc && (
          <ToggleGroup
            type="single"
            value={layout}
            onValueChange={(v: string) => { if (v) setLayout(v as InsideLayout) }}
            className={RAIL}
            aria-label={t('inside.layout')}
          >
            <ToggleGroupItem value="canvas" className={RAIL_ITEM}>
              <Workflow aria-hidden="true" className="!size-3.5" /> {t('inside.layout_canvas')}
            </ToggleGroupItem>
            <ToggleGroupItem value="list" className={RAIL_ITEM}>
              <ListTree aria-hidden="true" className="!size-3.5" /> {t('inside.layout_list')}
            </ToggleGroupItem>
          </ToggleGroup>
        )}
        {onExpandedChange && (
          <Button size="icon" variant="outline" className="size-9 shrink-0" onClick={() => onExpandedChange(!expanded)}
            aria-label={t(expanded ? 'inside.collapse' : 'inside.expand')} title={t(expanded ? 'inside.collapse' : 'inside.expand')}>
            {expanded ? <Minimize2 className="size-4" aria-hidden="true" /> : <Maximize2 className="size-4" aria-hidden="true" />}
          </Button>
        )}
      </header>

      {doc && (needsViewBar(doc, view)
        ? <GraphViewBar doc={doc} view={view} words={words} valueOf={valueOf} partLabel={partLabel} onPick={goTo}>{follow}</GraphViewBar>
        : follow && <div className="flex flex-wrap items-center gap-x-3 border-b border-border px-3 py-1.5 text-xs">{follow}</div>)}

      <div className="relative min-h-0 flex-1">
        {state.status === 'loading' || state.status === 'idle' ? (
          <div className="flex h-full items-center justify-center gap-2 text-xs text-muted-foreground" role="status">
            <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" aria-hidden="true" />
            {t('inside.loading')}
          </div>
        ) : state.status === 'error' ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center" role="alert">
            <p className="max-w-[40ch] text-sm">{t('inside.error')}</p>
            <Button size="sm" variant="outline" className="h-11 gap-1.5 md:h-10" onClick={onRetry}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> {t('inside.retry')}
            </Button>
          </div>
        ) : !doc ? (
          <div className="flex h-full items-center justify-center px-6 text-center text-sm" role="status">
            {t('inside.unreadable')}
          </div>
        ) : layout === 'canvas' ? (
          <GraphViewCanvas
            doc={doc}
            view={view}
            words={words}
            valueOf={valueOf}
            selectedId={selectedId}
            onSelect={setSelectedId}
            highlighted={highlighted}
            adjustable={adjustable}
            unused={unused}
            broken={broken}
            partLabel={partLabel}
            covered={covered}
          />
        ) : (
          <NodeList doc={doc} view={view} words={words} valueOf={valueOf} selectedId={selectedId} onSelect={setSelectedId}
            highlighted={highlighted} unused={unused} broken={broken} partLabel={partLabel} covered={covered.bottom} />
        )}

        {doc && selected && (
          <div ref={details} className={`absolute z-20 overflow-y-auto border-border bg-background ${expanded ? 'inset-y-0 right-0 w-96 border-l' : 'inset-x-0 bottom-0 max-h-[50%] border-t'}`} data-testid="inside-details">
            <NodeDetails
              doc={doc}
              view={view}
              node={selected}
              words={words}
              valueOf={valueOf}
              bindings={bindings}
              values={values}
              labelOf={labelOf}
              partLabel={partLabel}
              activeParamId={shownParam}
              unused={unused.has(selected.id)}
              broken={broken.has(selected.id)}
              onSelect={setSelectedId}
            />
          </div>
        )}
      </div>

      {doc && !selected && (
        <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">{t('inside.select_hint')}</p>
      )}
    </section>
  )
}

interface NodeListProps {
  doc: GraphDoc
  view: GraphView
  words: NodeWords
  valueOf: ValueOf
  selectedId: string | null
  onSelect: (id: string | null) => void
  highlighted: Set<string>
  unused: Set<string>
  broken: Set<string>
  partLabel: (partId: string) => string
  covered: number
}

/** The same cards as the canvas, in the order they are built, one branch at a time. */
function NodeList({ doc, view, words, valueOf, selectedId, onSelect, highlighted, unused, broken, partLabel, covered }: NodeListProps) {
  const { t } = useLanguage()
  const { nodes, folded, opened, cardOf, roots } = view
  const order = useMemo(() => buildOrder(nodes, roots), [nodes, roots])
  const numberOf = new Map(order.map((id, index) => [id, index + 1]))
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const parts = partsByNode(doc)
  const driven = cardsOf(cardOf, highlighted)
  const limits = cardsOf(cardOf, broken)
  const current = useRef<HTMLLIElement>(null)
  useEffect(() => { current.current?.scrollIntoView?.({ block: 'nearest' }) }, [selectedId, covered])
  return (
    <ol className="h-full overflow-y-auto p-2" style={{ paddingBottom: covered + 8, scrollPaddingBottom: covered + 8 }} aria-label={t('inside.list_label')} data-testid="inside-node-list">
      {order.map((id, index) => {
        const node = byId.get(id)
        if (!node) return null
        const isSelected = id === selectedId
        const isDriven = driven.has(id)
        const inside = folded.get(id)?.length
        const steps = inside ?? (opened.has(id) ? view.stepsOf(id) : 0)
        const Chevron = inside ? ChevronRight : ChevronDown
        const produces = (parts.get(id) ?? []).map(partLabel)
        const from = socketRows(node).map((s) => s.from).filter((f): f is string => f !== null && byId.has(f))
        // What came just before needs no saying; anything further up does.
        const elsewhere = from.length > 1 || (from.length === 1 && order[index - 1] !== from[0])
        const sources = from.slice(0, LINKS).map((f) => `${numberOf.get(f)} ${words.name(byId.get(f)!)}`)
        if (from.length > LINKS) sources.push(t('graph.more', { count: from.length - LINKS }))
        return (
          <li key={id} ref={isSelected ? current : undefined} className="flex items-stretch [contain-intrinsic-size:auto_44px] [content-visibility:auto]">
            <button
              type="button"
              aria-pressed={isSelected}
              data-highlighted={isDriven ? 'true' : 'false'}
              data-node={id}
              onClick={() => onSelect(isSelected ? null : id)}
              className={[
                'flex min-h-[44px] min-w-0 flex-1 items-center gap-3 rounded-md px-2 py-1.5 text-left text-xs transition-colors motion-reduce:transition-none',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                isSelected ? 'bg-accent text-accent-foreground' : 'hover:bg-muted',
              ].join(' ')}
            >
              <span className={`w-6 shrink-0 text-right font-mono tabular-nums ${isDriven ? 'font-semibold text-primary-readable' : 'text-muted-foreground'}`}>{index + 1}</span>
              <NodeIcon type={node.type} className={`size-4 shrink-0 ${isDriven ? 'text-primary-readable' : unused.has(id) ? 'text-muted-foreground' : ''}`} />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span className={`text-[13px] font-medium ${unused.has(id) ? 'text-muted-foreground' : ''}`} data-testid="inside-list-name">{words.name(node)}</span>
                  <span className="text-muted-foreground">{words.verb(node.type)} <span className="tabular-nums text-foreground">{words.summary(node, valueOf)}</span></span>
                </span>
                {limits.has(id) && <span className="block text-destructive-readable">{t('graph.limit_broken')}</span>}
                {(elsewhere || unused.has(id)) && (
                  <span className="block text-muted-foreground">
                    {[elsewhere ? sources.join(' + ') : '', unused.has(id) ? t('inside.unused_now') : ''].filter(Boolean).join(' · ')}
                  </span>
                )}
              </span>
              {produces.length > 0 && (
                <span className="shrink-0 rounded-sm bg-foreground px-1.5 py-0.5 font-medium text-background">{t('inside.produces', { parts: produces.join(', ') })}</span>
              )}
            </button>
            {steps > 0 && (
              <button type="button" aria-expanded={!inside} onClick={() => view.toggle(id)} data-testid={`inside-list-steps-${id}`}
                className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                <Chevron className="size-3.5" aria-hidden="true" />
                {t(`graph.${inside ? 'steps' : 'steps_fold'}${steps === 1 ? '_one' : ''}`, { count: steps })}
              </button>
            )}
          </li>
        )
      })}
    </ol>
  )
}

interface NodeDetailsProps {
  doc: GraphDoc
  view: GraphView
  node: GraphNode
  words: NodeWords
  valueOf: ValueOf
  bindings: BindingMap
  values: Record<string, unknown>
  labelOf: (parameterId: string) => string
  partLabel: (partId: string) => string
  activeParamId: string | null
  unused: boolean
  broken: boolean
  onSelect: (id: string | null) => void
}

/** What the selected node does, what it is made from, what sets it and where it goes. */
function NodeDetails(props: NodeDetailsProps) {
  const { doc, view, node, words, valueOf, bindings, values, labelOf, partLabel, activeParamId, unused, broken, onSelect } = props
  const { t } = useLanguage()
  const sockets = socketRows(node)
  const rows = paramRows(doc, node, bindings, values)
  const produces = (partsByNode(doc).get(node.id) ?? []).map(partLabel)
  const known = Boolean(NODE_TYPES[node.type])
  const sentence = words.does(node.type)
  const chosen = chosenInput(node, valueOf)
  const nameOf = useMemo(() => distinctNames(doc.nodes, words), [doc, words])
  const consumers = useMemo(() => consumersOf(doc.nodes), [doc.nodes])
  const goesInto = consumers.get(node.id) ?? []
  const steps = view.stepsOf(node.id)
  const isFolded = view.folded.has(node.id)
  const alone = view.scope === `node:${node.id}`

  return (
    <div className="space-y-3 px-3 pb-3 pt-2 text-xs leading-5" data-testid="inside-node-details">
      <div>
        <div className="flex items-center gap-2">
          <NodeIcon type={node.type} className="size-4 shrink-0" />
          <h3 className="min-w-0 flex-1 truncate text-sm font-semibold">{words.name(node)}</h3>
          <span className="max-w-[40%] truncate font-mono text-muted-foreground" title={`${node.id} · ${node.type}`}>{node.id}</span>
          <Button size="icon" variant="ghost" className="-mr-1.5 size-11 shrink-0 md:size-8" onClick={() => onSelect(null)} aria-label={t('inside.close_details')}>
            <X className="size-4" aria-hidden="true" />
          </Button>
        </div>
        <p className="max-w-[65ch] text-pretty"><span className="font-medium">{words.typeName(node.type)}.</span> {sentence}</p>
        {!known && <p className="text-muted-foreground">{t('inside.unknown_type')}</p>}
        {produces.length > 0 && <p className="font-medium">{t('inside.produces', { parts: produces.join(', ') })}</p>}
        {unused && <p className="text-muted-foreground">{t('inside.unused_now')}</p>}
        {broken && (
          <p className="flex gap-1.5 font-medium text-destructive-readable">
            <OctagonX className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> {t('inside.limit_broken')}
          </p>
        )}
        {(steps > 0 || (sockets.length > 0 && !alone && view.within.length > MANY)) && (
          <p className="flex flex-wrap gap-x-4">
            {steps > 0 && (
              <button type="button" className={ACTION} aria-expanded={!isFolded} onClick={() => view.toggle(node.id)}>
                {isFolded ? <ChevronRight className="size-3.5" aria-hidden="true" /> : <ChevronDown className="size-3.5" aria-hidden="true" />}
                {t(`graph.steps_${isFolded ? 'show' : 'fold'}${steps === 1 ? '_one' : ''}`, { count: steps })}
              </button>
            )}
            {sockets.length > 0 && !alone && view.within.length > MANY && (
              <button type="button" className={ACTION} onClick={() => view.setScope(`node:${node.id}`)}>
                <ListFilter className="size-3.5" aria-hidden="true" /> {t('graph.only_this')}
              </button>
            )}
          </p>
        )}
      </div>

      {rows.length > 0 && (
        <div>
          <h4 className="font-medium text-muted-foreground">{t('inside.parameters')}</h4>
          <RuleOutline node={node} valueOf={valueOf} />
          <dl className="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4">
            {rows.filter((row) => !isIdle(node, row.name)).map((row) => (
              <ParamLine key={row.name} row={row} label={words.paramName(node.type, row.name)} type={node.type}
                kind={NODE_TYPES[node.type]?.params?.[row.name]?.kind} now={valueOf(node, row.name)}
                value={words.value(node.type, row.name, valueOf(node, row.name))} formula={row.source.kind === 'expression' ? words.say.formula(row.source.expr) : null} labelOf={labelOf} activeParamId={activeParamId} />
            ))}
          </dl>
        </div>
      )}

      {sockets.length > 0 && (
        <div>
          <h4 className="font-medium text-muted-foreground">{t('inside.inputs')}</h4>
          <dl className="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] items-baseline gap-x-4">
            {sockets.map((s) => (
              <div key={s.socket} className="contents">
                <dt>{words.socketName(node.type, s.socket)}</dt>
                <dd>
                  {s.from ? (
                    <button type="button" className={LINK} onClick={() => onSelect(s.from)}>{nameOf(s.from)}</button>
                  ) : (
                    <span className="text-muted-foreground">{t('inside.unconnected')}</span>
                  )}
                  {chosen === s.socket && <span className="ml-2 text-muted-foreground">{t('inside.in_use')}</span>}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {goesInto.length > 0 && (
        <div>
          <h4 className="font-medium text-muted-foreground">{t('inside.used_by')}</h4>
          <NodeLinks key={node.id} ids={goesInto} nameOf={nameOf} onSelect={onSelect} />
        </div>
      )}
    </div>
  )
}

/** Links to other nodes: the first few, and the rest when asked. */
function NodeLinks({ ids, nameOf, onSelect }: { ids: string[]; nameOf: (id: string) => string; onSelect: (id: string) => void }) {
  const { t } = useLanguage()
  const [all, setAll] = useState(ids.length <= LINKS + 1)
  return (
    <p className="flex flex-wrap gap-x-3">
      {(all ? ids : ids.slice(0, LINKS)).map((id) => <button key={id} type="button" className={LINK} onClick={() => onSelect(id)}>{nameOf(id)}</button>)}
      {!all && <button type="button" className={ACTION} onClick={() => setAll(true)}>{t('graph.more', { count: ids.length - LINKS })}</button>}
    </p>
  )
}

interface ParamLineProps {
  row: ParamRow
  label: string
  type: string
  kind: string | undefined
  /** Its value with the visitor's settings, and that value in words. */
  now: unknown
  value: string
  /** The formula in words, for a value that is worked out. */
  formula: string | null
  labelOf: (id: string) => string
  activeParamId: string | null
}

/** One setting: its value now, then the sliders it comes from and the formula that works it out. */
function ParamLine({ row, label, type, kind, now, value, formula, labelOf, activeParamId }: ParamLineProps) {
  const { t } = useLanguage()
  const { source } = row
  const active = activeParamId !== null && (
    (source.kind === 'bound' && source.parameterId === activeParamId)
    || (source.kind === 'expression' && source.reads.includes(activeParamId))
  )
  const outline = kind === 'points' || kind === 'path' || kind === 'open_path'
  const pieces = outline ? piecesFrom(now) : null
  // The list of values already says how far each copy goes when the step is a plain number.
  const steps = kind === 'series' && source.kind === 'expression' ? readSteps(source.expr) : null
  const evident = steps !== null && Number.isFinite(Number(steps.step)) && Number.isFinite(Number(steps.first))
  const read = source.kind === 'expression' ? expressionIdentifiers(source.expr) : []
  const counts = kindReads(kind ?? '').some((counter) => read.includes(counter))
  const counted = kind === 'grid' ? 'inside.grid_ij' : countsCopies(type) ? 'inside.series_i' : 'inside.series_i_point'
  const plain = source.kind === 'expression' && source.reads.length === 1 && source.expr.trim() === source.reads[0]
  return (
    <div className="contents" data-testid={`inside-param-${row.name}`} data-source={source.kind} data-active={active ? 'true' : 'false'}>
      <dt className={active ? 'font-semibold text-primary-readable' : ''}>{label}</dt>
      <dd className="min-w-0 break-words">
        <span className={`font-mono tabular-nums ${active ? 'font-semibold text-primary-readable' : ''}`}>{value || formatValue(source.kind === 'expression' ? undefined : source.value) || '–'}</span>{' '}
        <span className="ml-2 text-muted-foreground">
          {source.kind === 'bound' && t('inside.source_bound', { label: labelOf(source.parameterId) })}
          {source.kind === 'expression' && source.reads.length > 0 && t('inside.source_reads', { labels: source.reads.map(labelOf).join(', ') })}
          {source.kind === 'literal' && t('inside.source_literal')}
          {source.kind === 'default' && t('inside.source_default')}
        </span>
        {pieces && <span className="mb-1 mt-0.5 block max-w-[20rem]"><OutlineDrawing pieces={pieces} open={kind === 'open_path'} label={`${label}: ${value}`} /></span>}
        {source.kind === 'expression' && formula && !plain && !outline && !evident && formula !== value && (
          <span className="block text-muted-foreground" title={source.expr}>{formula}{counts && <> · {t(counted)}</>}</span>
        )}
      </dd>
    </div>
  )
}
