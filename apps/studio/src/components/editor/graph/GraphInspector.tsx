import { useId, useState } from 'react'
import { Trash2, Unplug, X } from 'lucide-react'
import { useLanguage } from '../../../contexts/system/LanguageProvider'
import {
  LIMITS,
  NODE_TYPES,
  clearNodeParam,
  connect,
  connectionProblem,
  disconnect,
  removeOutput,
  setNodeParam,
  setOutput,
} from '../../../lib/graph/graphDocument'
import type { GraphDoc, GraphIssue, GraphNode } from '../../../lib/graph/graphDocument'
import { socketNames } from '../../../lib/graph/graphLayout'
import { boundParameter, setBinding } from '../../../lib/graph/graphBindings'
import type { BindingMap } from '../../../lib/graph/graphBindings'
import { declareParameter } from '../../../lib/graph/graphExpressions'
import type { ExpressionCheck, ManifestParameterLike } from '../../../lib/graph/graphExpressions'
import GraphParamField, { TEXT_BUTTON, fieldClass } from './GraphParamField'
import { NodeIcon } from './nodeWords'
import type { NodeWords } from './nodeWords'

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
  checkExpression: (expr: string) => ExpressionCheck
  onDocChange: (doc: GraphDoc, field?: string) => void
  onBindingsChange: (map: BindingMap) => void
  onDelete: (nodeId: string) => void
  onClose: () => void
}

/** Edit the selected node: its params, its connections, the part it outputs, or delete it. */
export default function GraphInspector(props: GraphInspectorProps) {
  const { t } = useLanguage()
  const { doc, node, issues, bindings, words, partLabel } = props
  const heading = useId()
  const spec = NODE_TYPES[node.type]
  const outputsHere = Object.entries(doc.outputs).filter(([, ref]) => ref === node.id).map(([part]) => part)
  const [newPart, setNewPart] = useState('')

  if (!spec) {
    return (
      <div className="px-3 py-2 text-xs text-destructive-readable" data-testid="graph-inspector">
        {t('graph.unknown_type', { type: node.type })}
      </div>
    )
  }

  const declare = (id: string) => {
    if (Object.keys(doc.parameters ?? {}).length >= LIMITS.max_parameters) return
    const manifestParam = props.manifestParameters.find((p) => p.id === id)
    const fallback = manifestParam?.default
    const value = typeof fallback === 'number' || typeof fallback === 'boolean' || typeof fallback === 'string' ? fallback : 0
    props.onDocChange(declareParameter(doc, id, { default: value }))
  }

  const addPart = () => {
    const part = newPart.trim()
    if (!part) return
    props.onDocChange(setOutput(doc, part, node.id))
    setNewPart('')
  }

  const partChoices = props.partIds.filter((p) => !outputsHere.includes(p))

  /** What may be plugged into a socket: every node whose connection the model would accept. */
  const candidates = (socket: string) => doc.nodes.filter((n) => connectionProblem(doc, node.id, socket, n.id) === null)
  const nameOf = (id: string) => {
    const found = doc.nodes.find((n) => n.id === id)
    return found ? words.name(found) : id
  }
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
            aria-label={t('graph.delete_node', { id: node.id })}
            title={t('graph.delete')}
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
      </div>

      {issues.filter((i) => !i.param && !i.socket).map((issue, i) => (
        <div key={i} className="px-3 pb-2 text-destructive-readable" role="alert">{issue.message}</div>
      ))}

      {Object.keys(spec.inputs).length > 0 && (
        <section className={section} aria-label={t('graph.inputs')}>
          <h4 className="mb-1 font-medium text-muted-foreground">{t('graph.inputs')}</h4>
          <div className="space-y-1.5">
            {socketNames(node.type).map((socket) => {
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
                  {issue && ref !== undefined && <div className="text-destructive-readable" role="alert">{issue.message}</div>}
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
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-x-4">
            {Object.entries(spec.params).map(([name, paramSpec]) => (
              <GraphParamField
                key={name}
                nodeId={node.id}
                name={name}
                label={words.paramName(name)}
                unit={words.unitOf(node.type, name)}
                spec={paramSpec}
                value={node.params?.[name]}
                boundTo={boundParameter(bindings, node.id, name)}
                bindable={props.bindable}
                bindBlockedReason={props.bindBlockedReason}
                checkExpression={props.checkExpression}
                settings={props.manifestParameters}
                issue={issues.find((i) => i.param === name)}
                onLiteral={(value) => props.onDocChange(setNodeParam(doc, node.id, name, value), `literal:${node.id}:${name}`)}
                onReset={() => props.onDocChange(clearNodeParam(doc, node.id, name))}
                onBind={(pid) => props.onBindingsChange(setBinding(bindings, node.id, name, pid))}
                onExpression={(expr) => props.onDocChange(setNodeParam(doc, node.id, name, { expr }), `expr:${node.id}:${name}`)}
                onDeclare={declare}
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
