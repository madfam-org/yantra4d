import { useState } from 'react'
import { X } from 'lucide-react'
import { useLanguage } from '../../../contexts/system/LanguageProvider'
import { AXES, LIMITS, PLANES, isExpressionValue, literalProblem, wholeValueExpressible } from '../../../lib/graph/graphDocument'
import type { GraphIssue, ParamSpec, ParamValue } from '../../../lib/graph/graphDocument'
import { expressionIdentifiers } from '../../../lib/graph/graphExpressions'
import type { ExpressionCheck, ManifestParameterLike } from '../../../lib/graph/graphExpressions'
import { EDGE_WORDS, FACE_WORDS, settingLabel } from './nodeWords'

export type ParamMode = 'literal' | 'bound' | 'expr'

export interface GraphParamFieldProps {
  nodeId: string
  name: string
  /** The param's name in the visitor's language; its id when there is none. */
  label?: string
  /** What a number here is measured in. */
  unit?: string
  spec: ParamSpec
  /** Stored value, or undefined when the node uses the catalog default. */
  value: ParamValue | undefined
  boundTo: string | null
  bindable: ManifestParameterLike[]
  /** Why binding is unavailable here (not a fork, …), or null when it is. */
  bindBlockedReason: string | null
  /** Evaluate an expression against the graph's declarations. */
  checkExpression: (expr: string) => ExpressionCheck
  /** Manifest parameter ids, to offer declaring an undeclared one. */
  /** The cartridge's own settings, which a formula may read. */
  settings: ManifestParameterLike[]
  issue?: GraphIssue
  onLiteral: (value: ParamValue) => void
  onReset: () => void
  onBind: (pid: string | null) => void
  onExpression: (expr: string) => void
  onDeclare: (id: string) => void
}

/** 16 px on a phone, or iOS zooms the page into the field. */
export const fieldClass =
  'h-11 w-full min-w-0 rounded-md border border-input bg-background px-2 font-mono text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 md:h-8 md:text-xs'

function display(value: unknown): string {
  if (value === undefined || value === null) return ''
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

/**
 * A text box that keeps what the author is typing ("-", "1.") while the
 * stored value only changes once the text parses. It re-syncs when the stored
 * value changes from outside (undo, text view, reset) — adjusted during render,
 * not in an effect.
 */
function useDraft(value: unknown) {
  const [draft, setDraft] = useState(display(value))
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    setDraft(display(value))
  }
  return [draft, setDraft] as const
}

const OTHER = '\u0000other'

/** Which edges or which face, in words; "Other…" takes the engine's own selector. */
function SelectorInput({ id, name, label, value, onLiteral }: {
  id: string
  name: string
  label: string
  value: unknown
  onLiteral: (value: ParamValue) => void
}) {
  const { t } = useLanguage()
  const isFace = name === 'face'
  const known = isFace ? FACE_WORDS : EDGE_WORDS
  const current = display(value)
  const [other, setOther] = useState(!(current in known))
  const [draft, setDraft] = useDraft(value)
  return (
    <div className="flex gap-1.5">
      <select id={id} aria-label={label} className={fieldClass} value={other ? OTHER : current}
        onChange={(e) => {
          setOther(e.target.value === OTHER)
          if (e.target.value !== OTHER) onLiteral(e.target.value)
        }}>
        {Object.entries(known).map(([selector, word]) => (
          <option key={selector} value={selector}>{t(`graph.${isFace ? 'face' : 'edges'}.${word}`)}</option>
        ))}
        <option value={OTHER}>{t('graph.selector_custom')}</option>
      </select>
      {other && (
        <input type="text" aria-label={`${label} (${t('graph.selector_custom')})`} className={fieldClass} spellCheck={false}
          placeholder={isFace ? '>X' : '|X'} value={draft}
          onChange={(e) => { setDraft(e.target.value); onLiteral(e.target.value) }} />
      )}
    </div>
  )
}

function LiteralInput({ nodeId, name, title, unit, spec, value, onLiteral }: {
  nodeId: string
  name: string
  title: string
  unit: string
  spec: ParamSpec
  value: unknown
  onLiteral: (value: ParamValue) => void
}) {
  const { t } = useLanguage()
  const [draft, setDraft] = useDraft(value)
  const [jsonError, setJsonError] = useState<string | null>(null)
  const id = `graph-param-${nodeId}-${name}`
  const label = t('graph.param_value', { name: title })

  if (spec.kind === 'condition') {
    return (
      <select id={id} aria-label={label} className={fieldClass} value={String(value === true)}
        onChange={(e) => onLiteral(e.target.value === 'true')}>
        <option value="true">{t('graph.value.yes')}</option>
        <option value="false">{t('graph.value.no')}</option>
      </select>
    )
  }

  if (spec.kind === 'points') {
    return <PointsInput nodeId={nodeId} name={name} spec={spec} value={value} onLiteral={onLiteral} />
  }

  if (spec.kind === 'plane' || spec.kind === 'axis') {
    const choices = spec.kind === 'plane' ? PLANES : AXES
    return (
      <select id={id} aria-label={label} className={fieldClass} value={display(value)} onChange={(e) => onLiteral(e.target.value)}>
        {choices.map((c) => <option key={c} value={c}>{c.toUpperCase()}</option>)}
      </select>
    )
  }

  if (spec.kind === 'float' || spec.kind === 'count') {
    return (
      <span className="relative block">
      <input
        id={id}
        aria-label={label}
        type="number"
        inputMode="decimal"
        step={spec.kind === 'count' ? 1 : 'any'}
        className={`${fieldClass} ${unit ? 'pr-9' : ''}`}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value)
          const parsed = Number(e.target.value)
          if (e.target.value.trim() !== '' && Number.isFinite(parsed)) {
            onLiteral(spec.kind === 'count' ? Math.trunc(parsed) : parsed)
          }
        }}
      />
      {unit && <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground" aria-hidden="true">{unit}</span>}
      </span>
    )
  }

  if (spec.kind === 'selector') {
    return <SelectorInput id={id} name={name} label={label} value={value} onLiteral={onLiteral} />
  }

  // A kind this editor does not know yet (the engine grows faster than the UI):
  // edit it as JSON, committed only when it parses.
  return (
    <div>
      <textarea
        id={id}
        aria-label={label}
        className={`${fieldClass} !h-auto min-h-[72px] py-1.5`}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value)
          try {
            onLiteral(JSON.parse(e.target.value) as ParamValue)
            setJsonError(null)
          } catch (err) {
            setJsonError((err as Error).message)
          }
        }}
      />
      {jsonError && <div className="text-xs text-destructive-readable">{t('graph.json_invalid')}</div>}
    </div>
  )
}

/** A small action inside the inspector. */
export const TEXT_BUTTON = 'min-h-[44px] rounded-sm text-muted-foreground underline underline-offset-4 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30 md:min-h-[24px]'

type Coordinate = number | { expr: string }

function coordText(c: unknown): string {
  return isExpressionValue(c) ? c.expr : display(c)
}

/**
 * A polyline's points, one row per [x, y]. A coordinate that reads as a number
 * is a literal; anything else is an expression — offered only when the catalog
 * marks the points param expressible, which is how the engine reads it too.
 */
function PointsInput({ nodeId, name, spec, value, onLiteral }: {
  nodeId: string
  name: string
  spec: ParamSpec
  value: unknown
  onLiteral: (value: ParamValue) => void
}) {
  const { t } = useLanguage()
  const points: Coordinate[][] = Array.isArray(value)
    ? value.map((p) => (Array.isArray(p) ? [p[0] as Coordinate, p[1] as Coordinate] : [0, 0]))
    : []
  const max = LIMITS.max_polyline_points
  const commit = (next: Coordinate[][]) => onLiteral(next as unknown as ParamValue)
  const parse = (text: string): Coordinate | null => {
    const n = Number(text)
    if (text.trim() !== '' && Number.isFinite(n)) return n
    return spec.expr === true && text.trim() !== '' ? { expr: text } : null
  }

  return (
    <div className="space-y-0.5" data-testid={`graph-points-${nodeId}-${name}`}>
      {points.map((point, i) => (
        <div key={i} className="flex items-center gap-1">
          <span className="w-5 text-right font-mono text-muted-foreground">{i + 1}</span>
          {[0, 1].map((axis) => (
            <CoordinateInput
              key={axis}
              label={t('graph.point_coordinate', { n: i + 1, axis: axis === 0 ? 'x' : 'y' })}
              value={coordText(point[axis])}
              onCommit={(text) => {
                const parsed = parse(text)
                if (parsed === null) return
                commit(points.map((p, j) => (j === i ? (axis === 0 ? [parsed, p[1]] : [p[0], parsed]) : p)))
              }}
            />
          ))}
          <button type="button" className="flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30 md:size-8"
            aria-label={t('graph.point_remove', { n: i + 1 })} disabled={points.length <= 3}
            onClick={() => commit(points.filter((_, j) => j !== i))}><X className="size-3.5" aria-hidden="true" /></button>
        </div>
      ))}
      <button type="button" className={TEXT_BUTTON} disabled={points.length >= max}
        onClick={() => commit([...points, [0, 0]])}>
        {t('graph.point_add')}
      </button>
    </div>
  )
}

function CoordinateInput({ label, value, onCommit }: { label: string; value: string; onCommit: (text: string) => void }) {
  const [draft, setDraft] = useDraft(value)
  return (
    <input
      aria-label={label}
      type="text"
      spellCheck={false}
      className={`${fieldClass} flex-1`}
      value={draft}
      onChange={(e) => { setDraft(e.target.value); onCommit(e.target.value) }}
    />
  )
}

function ExpressionInput({ nodeId, name, title, value, checkExpression, settings, onExpression, onDeclare }: {
  nodeId: string
  name: string
  title: string
  value: string
  checkExpression: (expr: string) => ExpressionCheck
  settings: ManifestParameterLike[]
  onExpression: (expr: string) => void
  onDeclare: (id: string) => void
}) {
  const { t, language } = useLanguage()
  const [draft, setDraft] = useDraft(value)
  const check = checkExpression(draft)
  const manifestIds = settings.map((p) => p.id)
  const reads = expressionIdentifiers(draft).flatMap((id) => settings.find((p) => p.id === id) ?? []).map((p) => settingLabel(p, language))
  const declarable = check.undeclared.filter((id) => manifestIds.includes(id))
  const unknown = check.undeclared.filter((id) => !manifestIds.includes(id))

  return (
    <div className="space-y-0.5">
      <input
        aria-label={t('graph.param_expression', { name: title })}
        data-testid={`graph-expr-${nodeId}-${name}`}
        type="text"
        spellCheck={false}
        className={fieldClass}
        value={draft}
        placeholder="width / 2 - wall"
        onChange={(e) => { setDraft(e.target.value); onExpression(e.target.value) }}
      />
      {check.error ? (
        <div className="text-xs text-destructive-readable">{check.error}</div>
      ) : (
        <div className="text-xs text-muted-foreground">
          <span className="font-mono">= {String(check.value)}</span>
          {reads.length > 0 && <span className="ml-2">{t('inside.source_reads', { labels: reads.join(', ') })}</span>}
        </div>
      )}
      {declarable.map((id) => (
        <button key={id} type="button" className={`mr-2 ${TEXT_BUTTON}`} onClick={() => onDeclare(id)}>
          {t('graph.declare_parameter', { id })}
        </button>
      ))}
      {unknown.length > 0 && (
        <div className="text-xs text-destructive-readable">{t('graph.not_a_manifest_parameter', { ids: unknown.join(', ') })}</div>
      )}
    </div>
  )
}

/** One node param: a literal, a manifest binding, or (when the catalog allows) an expression. */
export default function GraphParamField(props: GraphParamFieldProps) {
  const { t, language } = useLanguage()
  const { nodeId, name, label = name, unit = '', spec, value, boundTo, bindable, bindBlockedReason, issue } = props
  const effective = value === undefined ? spec.default : value
  const mode: ParamMode = isExpressionValue(value) ? 'expr' : boundTo ? 'bound' : 'literal'
  const canExpress = wholeValueExpressible(spec)
  const canBind = spec.bindable

  const switchMode = (next: ParamMode) => {
    if (next === mode) return
    if (mode === 'bound') props.onBind(null)
    if (next === 'literal') {
      if (isExpressionValue(value)) {
        const check = props.checkExpression(value.expr)
        if (check.value !== undefined && literalProblem(spec.kind, check.value) === null) props.onLiteral(check.value)
        else props.onReset()
      }
    } else if (next === 'expr') {
      props.onExpression(display(isExpressionValue(effective) ? effective.expr : effective))
    } else if (next === 'bound') {
      if (isExpressionValue(value)) props.onReset()
      const first = bindable[0]?.id ?? null
      if (first) props.onBind(first)
    }
  }

  const literalHint = mode === 'literal' && !isExpressionValue(effective) ? literalProblem(spec.kind, effective) : null

  return (
    <div className="py-1.5" data-testid={`graph-param-row-${nodeId}-${name}`}>
      <div className="mb-1 flex items-center gap-2">
        <span className={`min-w-0 truncate font-medium ${issue ? 'text-destructive-readable' : ''}`} title={name}>{label}</span>
        {value !== undefined && mode === 'literal' && (
          <button type="button" className={TEXT_BUTTON} onClick={props.onReset}>
            {t('graph.reset_default')}
          </button>
        )}
        {(canBind || canExpress) && (
          <select
            aria-label={t('graph.param_mode', { name: label })}
            className="ml-auto h-11 max-w-[60%] rounded-md border border-transparent bg-transparent px-1 text-base text-muted-foreground hover:border-input focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-7 md:text-xs"
            value={mode}
            onChange={(e) => switchMode(e.target.value as ParamMode)}
          >
            <option value="literal">{t('graph.mode_literal')}</option>
            {canBind && (
              <option value="bound" disabled={!!bindBlockedReason || bindable.length === 0}>
                {t('graph.mode_bound')}
              </option>
            )}
            {canExpress && <option value="expr">{t('graph.mode_expr')}</option>}
          </select>
        )}
      </div>

      {mode === 'literal' && (
        <LiteralInput nodeId={nodeId} name={name} title={label} unit={unit} spec={spec} value={effective} onLiteral={props.onLiteral} />
      )}

      {mode === 'bound' && (
        <div className="space-y-0.5">
          <select
            aria-label={t('graph.param_binding', { name: label })}
            className={fieldClass}
            value={boundTo ?? ''}
            disabled={!!bindBlockedReason}
            onChange={(e) => props.onBind(e.target.value || null)}
          >
            {bindable.map((p) => <option key={p.id} value={p.id}>{settingLabel(p, language)}</option>)}
          </select>
          <div className="text-xs text-muted-foreground">
            {t('graph.bound_default', { value: display(effective) })}
          </div>
        </div>
      )}

      {mode === 'expr' && isExpressionValue(value) && (
        <ExpressionInput
          nodeId={nodeId}
          name={name}
          title={label}
          value={value.expr}
          checkExpression={props.checkExpression}
          settings={props.settings}
          onExpression={props.onExpression}
          onDeclare={props.onDeclare}
        />
      )}

      {issue && <div className="text-xs text-destructive-readable" role="alert">{issue.message}</div>}
      {!issue && literalHint && <div className="text-xs text-destructive-readable">{literalHint}</div>}
    </div>
  )
}
