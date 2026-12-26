import { useId, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, ListFilter, OctagonX, Trash2, Unplug, X } from 'lucide-react'
import { useLanguage } from '../../../contexts/system/LanguageProvider'
import {
  LIMITS,
  NODE_TYPES,
  clearNodeParam,
  connect,
  connectionRules,
  disconnect,
  isIdle,
  removeOutput,
  paramNames,
  setNodeParam,
  setOutput,
} from '../../../lib/graph/graphDocument'
import type { GraphDoc, GraphIssue, GraphNode, NodeTypeSpec } from '../../../lib/graph/graphDocument'
import type { GraphView } from '../../../hooks/editor/useGraphView'
import { socketsOf } from '../../../lib/graph/graphLayout'
import { boundParameter, setBinding, textParameters } from '../../../lib/graph/graphBindings'
import type { BindingMap } from '../../../lib/graph/graphBindings'
import { declarationFor, declareParameter } from '../../../lib/graph/graphExpressions'
import type { ExpressionCheck, ManifestParameterLike } from '../../../lib/graph/graphExpressions'
import { countsOf } from '../../../lib/graph/graphReadOnly'
import { countsCopies } from '../../../lib/graph/graphValidation'
import type { ValueOf } from '../../../lib/graph/graphReadOnly'
import { besideSetting, say } from '../../../lib/graph/graphWords'
import GraphParamField, { TEXT_BUTTON, fieldClass } from './GraphParamField'
import { NodeIcon, distinctNames } from './nodeWords'
import RuleOutline from './RuleOutline'
import type { NodeWords } from './nodeWords'

const ACTION = 'flex min-h-[44px] items-center gap-1.5 rounded-sm font-medium text-primary-readable hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-[28px]'

interface GraphInspectorProps {
  doc: GraphDoc
  node: GraphNode
  words: NodeWords
  partLabel: (partId: string) => string
  issues: GraphIssue[]
  bindings: BindingMap
  bindable: ManifestParameterLike[]
  bindBlockedReason: string | null
  manifestParameters: ManifestParameterLike[]
  partIds: string[]
  checkExpression: (expr: string, also?: Record<string, number>) => ExpressionCheck
  /** What each setting is worth with the standard settings. */
  valueOf: ValueOf
  view: GraphView
  /** The standard settings break this limit. */
  limitBroken?: boolean
  onDocChange: (doc: GraphDoc, field?: string) => void
  onBindingsChange: (map: BindingMap) => void
  onDelete: (nodeId: string) => void
  onClose: () => void
}

/** What can be said of a type the catalog lacks: the inputs and settings this node has. */
function specFromNode(node: GraphNode): NodeTypeSpec {
  return {
    inputs: Object.fromEntries(Object.keys(node.inputs ?? {}).map((socket) => [socket, 'solid'])),
    output: 'solid',
    params: Object.fromEntries(Object.entries(node.params ?? {}).map(([name, value]) => [name, { kind: 'other', default: value, bindable: false }])),
  } as NodeTypeSpec
}

/** Edit the selected node: its params, its connections, the part it outputs, or delete it. */
export default function GraphInspector(props: GraphInspectorProps) {
  const { t } = useLanguage()
  const { doc, node, issues, bindings, words, partLabel, view } = props
  const heading = useId()
  const spec = NODE_TYPES[node.type] ?? specFromNode(node)
  const nameOf = useMemo(() => distinctNames(doc.nodes, words), [doc, words])
  const refusalOf = useMemo(() => connectionRules(doc, node.id), [doc, node.id])
  const outputsHere = Object.entries(doc.outputs).filter(([, ref]) => ref === node.id).map(([part]) => part)
  const [newPart, setNewPart] = useState('')

  const declaring = (to: GraphDoc, id: string): GraphDoc => {
    if (to.parameters?.[id] !== undefined || Object.keys(to.parameters ?? {}).length >= LIMITS.max_parameters) return to
    return declareParameter(to, id, declarationFor(props.manifestParameters.find((p) => p.id === id)))
  }

  const addPart = () => {
    const part = newPart.trim()
    if (!part) return
    props.onDocChange(setOutput(doc, part, node.id))
    setNewPart('')
  }

  const partChoices = props.partIds.filter((p) => !outputsHere.includes(p))

  /** What may be plugged into a socket: every node whose connection the model would accept. */
  const candidates = (socket: string) => doc.nodes.filter((n) => refusalOf(socket, n.id) === null)
  const steps = view.stepsOf(node.id)
  const folded = view.folded.has(node.id)
  const deleteWords = folded ? t(steps === 1 ? 'graph.delete_steps_one' : 'graph.delete_steps', { count: steps }) : t('graph.delete')
  const canNarrow = view.large && socketsOf(node).length > 0 && view.scope !== `node:${node.id}`
  const section = 'border-t border-border px-3 py-2'

  return (
    <section className="text-xs leading-5" data-testid="graph-inspector" aria-labelledby={heading}>
      <div className="px-3 py-2">
        <div className="flex items-center gap-2">
          <NodeIcon type={node.type} className="size-4 shrink-0" />
          <h3 id={heading} className="min-w-0 flex-1 truncate text-sm font-semibold">{words.name(node)}</h3>
          <span className="max-w-[40%] truncate font-mono text-muted-foreground" title={`${node.id} · ${node.type}`}>{node.id}</span>
          <button
            type="button"
            className="flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-destructive-readable focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:size-8"
            onClick={() => props.onDelete(node.id)}
            aria-label={folded ? deleteWords : t('graph.delete_node', { id: node.id })}
            title={deleteWords}
          >
            <Trash2 className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            className="-mr-1.5 flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:size-8"
            onClick={props.onClose}
            aria-label={t('inside.close_details')}
            title={t('inside.close_details')}
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <p className="max-w-[65ch] text-pretty"><span className="font-medium">{words.typeName(node.type)}.</span> {words.does(node.type)}</p>
        {props.limitBroken && (
          <p className="flex gap-1.5 font-medium text-destructive-readable">
            <OctagonX className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> {t('graph.limit_broken_standard')}
          </p>
        )}
        {(steps > 0 || canNarrow) && (
          <p className="flex flex-wrap gap-x-4">
            {steps > 0 && (
              <button type="button" className={ACTION} aria-expanded={!folded} onClick={() => view.toggle(node.id)}>
                {folded ? <ChevronRight className="size-3.5" aria-hidden="true" /> : <ChevronDown className="size-3.5" aria-hidden="true" />}
                {t(`graph.steps_${folded ? 'show' : 'fold'}${steps === 1 ? '_one' : ''}`, { count: steps })}
              </button>
            )}
            {canNarrow && (
              <button type="button" className={ACTION} onClick={() => view.setScope(`node:${node.id}`)}>
                <ListFilter className="size-3.5" aria-hidden="true" /> {t('graph.only_this')}
              </button>
            )}
          </p>
        )}
      </div>

      {issues.filter((i) => !i.param && !i.socket).map((issue, i) => (
        <div key={i} className="px-3 pb-2 text-destructive-readable" role="alert">{issue.said ? say(issue.said, t) : issue.message}</div>
      ))}

      {Object.keys(spec.inputs).length > 0 && (
        <section className={section} aria-label={t('graph.inputs')}>
          <h4 className="mb-1 font-medium text-muted-foreground">{t('graph.inputs')}</h4>
          <div className="space-y-1.5">
            {socketsOf(node).map((socket) => {
              const ref = node.inputs?.[socket]
              const issue = issues.find((i) => i.socket === socket)
              const label = words.socketName(node.type, socket)
              const choices = candidates(socket)
              const listed = ref !== undefined && !choices.some((n) => n.id === ref) ? [ref, ...choices.map((n) => n.id)] : choices.map((n) => n.id)
              return (
                <div key={socket}>
                  <div className="flex items-center gap-1.5">
                    <span className={`w-24 shrink-0 truncate ${issue ? 'font-medium text-destructive-readable' : ''}`} title={label}>{label}</span>
                    <select
                      aria-label={t('graph.connect_from', { socket: label })}
                      className={`${fieldClass} font-sans`}
                      value={ref ?? ''}
                      disabled={listed.length === 0}
                      onChange={(e) => props.onDocChange(e.target.value ? connect(doc, node.id, socket, e.target.value) : disconnect(doc, node.id, socket))}
                    >
                      <option value="">{t(listed.length === 0 ? 'graph.connect_none' : 'graph.connect_choose')}</option>
                      {listed.map((id) => <option key={id} value={id}>{nameOf(id)}</option>)}
                    </select>
                    {ref && (
                      <button
                        type="button"
                        className="flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:size-8"
                        onClick={() => props.onDocChange(disconnect(doc, node.id, socket))}
                        aria-label={t('graph.disconnect', { socket: label })}
                        title={t('graph.disconnect', { socket: label })}
                      >
                        <Unplug className="size-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  {issue && ref !== undefined && <div className="text-destructive-readable" role="alert">{issue.said ? besideSetting(issue.said, t) : issue.message}</div>}
                </div>
              )
            })}
          </div>
        </section>
      )}

      {Object.keys(spec.params).length > 0 && (
        <section className={section} aria-label={t('graph.params')}>
          <h4 className="font-medium text-muted-foreground">{t('graph.params')}</h4>
          {props.bindBlockedReason && <p className="text-muted-foreground">{props.bindBlockedReason}</p>}
          <RuleOutline node={node} valueOf={props.valueOf} />
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-x-4">
            {paramNames(spec).filter((name) => !isIdle(node, name) || issues.some((i) => i.param === name)).map((name) => (
              <GraphParamField
                key={name}
                nodeId={node.id}
                name={name}
                label={words.paramName(node.type, name)}
                unit={words.unitOf(node.type, name)}
                spec={spec.params[name]}
                value={node.params?.[name]}
                boundTo={boundParameter(bindings, node.id, name)}
                bindable={spec.params[name].kind === 'text' ? textParameters(props.manifestParameters) : props.bindable}
                bindBlockedReason={props.bindBlockedReason}
                checkExpression={props.checkExpression}
                settings={props.manifestParameters}
                parameters={doc.parameters}
                derived={doc.derived}
                sayer={words.say}
                counts={countsOf(node, props.valueOf)}
                countsCopies={countsCopies(node.type)}
                sayValue={(value) => words.value(node.type, name, value)}
                issue={issues.find((i) => i.param === name)}
                onLiteral={(value) => props.onDocChange(setNodeParam(doc, node.id, name, value), `literal:${node.id}:${name}`)}
                onReset={() => props.onDocChange(clearNodeParam(doc, node.id, name))}
                onBind={(pid) => props.onBindingsChange(setBinding(bindings, node.id, name, pid))}
                onExpression={(expr, declare = []) => props.onDocChange(declare.reduce(declaring, setNodeParam(doc, node.id, name, { expr })), `expr:${node.id}:${name}`)}
                onDeclare={(id) => props.onDocChange(declaring(doc, id))}
              />
            ))}
          </div>
        </section>
      )}

      {spec.output === 'solid' && (
        <section className={section} aria-label={t('graph.output_parts')}>
          <h4 className="mb-1 font-medium text-muted-foreground">{t('graph.output_parts')}</h4>
          {outputsHere.map((part) => (
            <div key={part} className="flex items-center gap-2">
              <span className="font-medium">{partLabel(part)}</span>
              <span className="font-mono text-muted-foreground">{part}</span>
              <button type="button" className={`ml-auto ${TEXT_BUTTON}`} onClick={() => props.onDocChange(removeOutput(doc, part))}>
                {t('graph.remove_output')}
              </button>
            </div>
          ))}
          <div className="mt-0.5 flex items-center gap-1.5">
            <input
              list={`graph-parts-${node.id}`}
              aria-label={t('graph.output_part_id')}
              placeholder={t('graph.output_part_id')}
              className={fieldClass}
              value={newPart}
              onChange={(e) => setNewPart(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') addPart() }}
            />
            <datalist id={`graph-parts-${node.id}`}>
              {partChoices.map((p) => <option key={p} value={p}>{partLabel(p)}</option>)}
            </datalist>
            <button
              type="button"
              className="h-11 shrink-0 rounded-md border border-input px-3 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 md:h-8"
              onClick={addPart}
              disabled={!newPart.trim()}
            >
              {t('graph.set_output')}
            </button>
          </div>
        </section>
      )}
    </section>
  )
}
