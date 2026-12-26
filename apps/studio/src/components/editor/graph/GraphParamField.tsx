import { useState } from 'react'
import { useLanguage } from '../../../contexts/system/LanguageProvider'
import { LIMITS, isExpressionValue, kindChoices, kindReads, wholeValueExpressible } from '../../../lib/graph/graphDocument'
import type { DerivedValue, GraphDoc, GraphIssue, ParamSpec, ParamValue } from '../../../lib/graph/graphDocument'
import type { ExpressionCheck, ManifestParameterLike } from '../../../lib/graph/graphExpressions'
import { literalProblem } from '../../../lib/graph/graphValidation'
import { asLine, besideSetting, choiceWords, say } from '../../../lib/graph/graphWords'
import ConditionInput, { startingCondition } from './ConditionInput'
import FormulaInput from './FormulaInput'
import GridInput from './GridInput'
import OutlineInput from './OutlineInput'
import { CornersInput, FacesInput, PointInput } from './PlaceInputs'
import SeriesInput, { isStepped } from './SeriesInput'
import type { SeriesMode } from './SeriesInput'
import { formulaSayer, settingLabel } from './formulaWords'
import type { FormulaSayer } from './formulaWords'
import { TEXT_BUTTON, display, fieldClass, useDraft, wordFieldClass } from './paramInputs'
import { saySelector, selectorChoices } from './selectorWords'

export { TEXT_BUTTON, fieldClass }

export type ParamMode = SeriesMode | 'bound'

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
  /** Evaluate an expression against the graph's declarations, and names with a value only here. */
  checkExpression: (expr: string, also?: Record<string, number>) => ExpressionCheck
  /** The cartridge's own settings, which a formula may read. */
  settings: ManifestParameterLike[]
  /** What the graph declares, for the numbers its named options stand for. */
  parameters?: GraphDoc['parameters']
  derived?: DerivedValue[]
  sayer?: FormulaSayer
  /** How far each counter goes with the standard settings, for a value that differs from place to place. */
  counts?: Record<string, number>
  /** Whether `i` counts copies of a solid; otherwise it counts points. */
  countsCopies?: boolean
  /** A value in words, with its unit. */
  sayValue?: (value: unknown) => string
  issue?: GraphIssue
  onLiteral: (value: ParamValue) => void
  onReset: () => void
  onBind: (pid: string | null) => void
  /** `declare`: settings picked by name, which the graph has to declare to read them. */
  onExpression: (expr: string, declare?: string[]) => void
  onDeclare: (id: string) => void
}

const OTHER = '\u0000other'

/** Which edges or which faces, in words; "Other…" takes the engine's own selector. */
function SelectorInput({ id, name, label, value, onLiteral }: {
  id: string
  name: string
  label: string
  value: unknown
  onLiteral: (value: ParamValue) => void
}) {
  const { t } = useLanguage()
  const choices = selectorChoices(name)
  const current = display(value)
  const [other, setOther] = useState(!choices.includes(current))
  const [draft, setDraft] = useDraft(value)
  const said = saySelector(name, draft, t)
  return (
    <div className="space-y-1">
      <select id={id} aria-label={label} className={wordFieldClass} value={other ? OTHER : current}
        onChange={(e) => {
          setOther(e.target.value === OTHER)
          if (e.target.value !== OTHER) onLiteral(e.target.value)
        }}>
        {choices.map((selector) => <option key={selector} value={selector}>{saySelector(name, selector, t)}</option>)}
        <option value={OTHER}>{t('graph.selector_custom')}</option>
      </select>
      {other && (
        <>
          <input type="text" aria-label={`${label} (${t('graph.selector_custom')})`} className={fieldClass} autoCapitalize="none" spellCheck={false}
            placeholder={name === 'edges' ? '|Y and <X' : '>X'} value={draft}
            onChange={(e) => { setDraft(e.target.value); onLiteral(e.target.value) }} />
          {said !== draft && <div className="text-xs text-muted-foreground">{said}</div>}
        </>
      )}
    </div>
  )
}

function LiteralInput({ nodeId, name, title, unit, spec, value, issue, checkExpression, onLiteral }: {
  nodeId: string
  name: string
  title: string
  unit: string
  spec: ParamSpec
  value: unknown
  issue?: GraphIssue
  checkExpression: (expr: string) => ExpressionCheck
  onLiteral: (value: ParamValue) => void
}) {
  const { t } = useLanguage()
  const [draft, setDraft] = useDraft(value)
  const [jsonError, setJsonError] = useState<string | null>(null)
  const id = `graph-param-${nodeId}-${name}`
  const label = t('graph.param_value', { name: title })
  // A kind this editor does not know yet (the engine grows faster than the UI)
  // is edited by what it holds: a number, yes or no, a word; anything else as JSON.
  const choices = kindChoices(spec.kind)
  const kind = KNOWN_KINDS.has(spec.kind) ? spec.kind : ({ number: 'float', boolean: 'condition', string: 'text' }[typeof value as string] ?? 'json')

  if (kind === 'condition') {
    return (
      <select id={id} aria-label={label} className={wordFieldClass} value={String(value === true)}
        onChange={(e) => onLiteral(e.target.value === 'true')}>
        <option value="true">{t('graph.value.yes')}</option>
        <option value="false">{t('graph.value.no')}</option>
      </select>
    )
  }

  if (spec.kind === 'points' || spec.kind === 'path' || spec.kind === 'open_path') {
    return <OutlineInput nodeId={nodeId} name={name} kind={spec.kind} value={value} wrongAt={issue?.at} checkExpression={checkExpression} onLiteral={onLiteral} />
  }

  const Places = { point: PointInput, points3: CornersInput, faces: FacesInput }[spec.kind]
  if (Places) return <Places nodeId={nodeId} name={name} title={title} value={value} wrongAt={issue?.at} onLiteral={onLiteral} />

  if (choices) {
    const letters = spec.kind === 'plane' || spec.kind === 'axis'
    return (
      <select id={id} aria-label={label} className={letters ? fieldClass : wordFieldClass} value={display(value)} onChange={(e) => onLiteral(e.target.value)}>
        {choices.map((c) => <option key={c} value={c}>{letters ? c.toUpperCase() : asLine(say(choiceWords(spec.kind, c), t))}</option>)}
      </select>
    )
  }

  const whole = kind === 'count' || kind === 'samples'
  if (kind === 'float' || kind === 'series' || kind === 'grid' || whole) {
    return (
      <span className="relative block">
      <input
        id={id}
        aria-label={label}
        type="number"
        inputMode="decimal"
        step={whole ? 1 : 'any'}
        className={`${fieldClass} ${unit ? 'pr-9' : ''}`}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value)
          const parsed = Number(e.target.value)
          if (e.target.value.trim() !== '' && Number.isFinite(parsed)) {
            onLiteral(whole ? Math.trunc(parsed) : parsed)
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

  if (kind === 'text') {
    return <input id={id} aria-label={label} type="text" autoCapitalize="none" spellCheck={false} maxLength={LIMITS.max_text_length} className={wordFieldClass} value={draft}
      onChange={(e) => { setDraft(e.target.value); onLiteral(e.target.value) }} />
  }

  // Committed only when it parses.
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

/** One node param: a literal, a manifest binding, or (when the catalog allows) a formula. */
export default function GraphParamField(props: GraphParamFieldProps) {
  const { t, language } = useLanguage()
  const { nodeId, name, label = name, unit = '', spec, boundTo, bindable, bindBlockedReason, issue, counts = {}, countsCopies = true, sayValue = display } = props
  // A default may itself be a formula: the copies of a new "repeat" already grow by a step.
  const value = props.value
  const effective = value === undefined ? spec.default : value
  const isSeries = spec.kind === 'series'
  // A value that may differ from place to place: `i` counts copies or points, `j` rings of points.
  const isGrid = spec.kind === 'grid'
  const differs = isSeries || isGrid
  const start = Object.fromEntries(kindReads(spec.kind).map((counter) => [counter, 0]))
  const [plain, setPlain] = useState(false)
  const expr = isExpressionValue(effective) ? effective.expr : null
  const mode: ParamMode = boundTo ? 'bound' : expr === null ? 'literal' : isSeries && !plain && isStepped(expr) ? 'steps' : 'expr'
  const canExpress = wholeValueExpressible(spec)
  const canBind = spec.bindable
  const sayer = props.sayer ?? formulaSayer({ doc: null, settings: props.settings }, t, language, String)

  const switchMode = (next: ParamMode) => {
    if (next === mode) return
    setPlain(next === 'expr')
    if (mode === 'bound') props.onBind(null)
    if (next === 'literal') {
      const check = expr === null ? null : props.checkExpression(expr, differs ? start : undefined)
      if (check?.value !== undefined && literalProblem(spec.kind, check.value) === null) props.onLiteral(check.value)
      else if (isExpressionValue(spec.default)) props.onLiteral(0)
      else props.onReset()
    } else if (next === 'steps') {
      // The formula stays when it already is a start and a step.
      if (expr === null) props.onExpression(`${display(effective) || 0} + 10 * i`.replace(/^0 \+ /, ''))
      else if (!isStepped(expr)) props.onExpression('10 * i')
    } else if (next === 'expr') {
      if (expr !== null) return
      const first = spec.kind === 'condition' ? startingCondition(props.settings) : { expr: display(effective), declare: [] }
      props.onExpression(first.expr, first.declare)
    } else if (next === 'bound') {
      if (isExpressionValue(value)) props.onReset()
      const first = bindable[0]?.id ?? null
      if (first) props.onBind(first)
    }
  }

  const literalHint = mode === 'literal' ? literalProblem(spec.kind, effective) : null
  const modes: Array<{ mode: ParamMode; words: string; disabled?: boolean }> = [
    { mode: 'literal', words: !differs ? 'graph.mode_literal' : countsCopies && !isGrid ? 'graph.mode_same' : 'graph.mode_same_point' },
    ...(canBind ? [{ mode: 'bound' as const, words: 'graph.mode_bound', disabled: !!bindBlockedReason || bindable.length === 0 }] : []),
    ...(isSeries ? [{ mode: 'steps' as const, words: 'graph.mode_steps' }] : []),
    ...(canExpress ? [{ mode: 'expr' as const, words: spec.kind === 'condition' ? 'graph.mode_condition' : 'graph.mode_expr' }] : []),
  ]

  return (
    <div className={`py-1.5 ${WIDE.has(spec.kind) || (spec.kind === 'condition' && mode === 'expr') ? 'col-span-full' : ''}`} data-testid={`graph-param-row-${nodeId}-${name}`}>
      <div className="mb-1 flex items-center gap-2">
        <span className={`min-w-0 truncate font-medium ${issue ? 'text-destructive-readable' : ''}`} title={name}>{label}</span>
        {value !== undefined && mode !== 'bound' && (mode === 'literal' || differs) && (
          <button type="button" className={TEXT_BUTTON} onClick={props.onReset}>
            {t('graph.reset_default')}
          </button>
        )}
        {modes.length > 1 && (
          <select
            aria-label={t('graph.param_mode', { name: label })}
            className="ml-auto h-11 max-w-[60%] rounded-md border border-transparent bg-transparent px-1 text-base text-muted-foreground hover:border-input focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-7 md:text-xs"
            value={mode}
            onChange={(e) => switchMode(e.target.value as ParamMode)}
          >
            {modes.map((m) => <option key={m.mode} value={m.mode} disabled={m.disabled}>{t(m.words)}</option>)}
          </select>
        )}
      </div>

      {mode === 'literal' && (
        <LiteralInput nodeId={nodeId} name={name} title={label} unit={unit} spec={spec} value={effective} issue={issue}
          checkExpression={props.checkExpression} onLiteral={props.onLiteral} />
      )}

      {mode === 'bound' && (
        <div className="space-y-0.5">
          <select
            aria-label={t('graph.param_binding', { name: label })}
            className={wordFieldClass}
            value={boundTo ?? ''}
            disabled={!!bindBlockedReason}
            onChange={(e) => props.onBind(e.target.value || null)}
          >
            {bindable.map((p) => <option key={p.id} value={p.id}>{settingLabel(p, language)}</option>)}
          </select>
          <div className="text-xs text-muted-foreground">
            {t('graph.bound_default', { value: sayValue(effective) })}
          </div>
        </div>
      )}

      {expr !== null && (mode === 'steps' || (mode === 'expr' && isSeries)) && (
        <SeriesInput nodeId={nodeId} name={name} title={label} unit={unit} mode={mode} value={expr} copies={counts.i ?? 1} of={countsCopies ? 'copy' : 'point'} settings={props.settings}
          checkExpression={props.checkExpression} say={sayValue} onExpression={props.onExpression} onDeclare={props.onDeclare} />
      )}

      {expr !== null && mode === 'expr' && isGrid && (
        <GridInput nodeId={nodeId} name={name} title={label} value={expr} counts={counts} settings={props.settings}
          checkExpression={props.checkExpression} say={sayValue} onExpression={props.onExpression} onDeclare={props.onDeclare} />
      )}

      {expr !== null && mode === 'expr' && spec.kind === 'condition' && (
        <ConditionInput nodeId={nodeId} name={name} title={label} value={expr} settings={props.settings} parameters={props.parameters} derived={props.derived ?? []}
          say={sayer} checkExpression={props.checkExpression} onExpression={props.onExpression} onDeclare={props.onDeclare} />
      )}

      {expr !== null && mode === 'expr' && !differs && spec.kind !== 'condition' && (
        <FormulaInput nodeId={nodeId} name={name} title={label} value={expr} settings={props.settings} result={(now) => sayValue(Number(now))}
          checkExpression={props.checkExpression} onExpression={props.onExpression} onDeclare={props.onDeclare} />
      )}

      {issue && <div className="text-xs text-destructive-readable" role="alert">{issue.said ? besideSetting(issue.said, t) : issue.message}</div>}
      {!issue && literalHint && <div className="text-xs text-destructive-readable">{asLine(say(literalHint, t))}</div>}
    </div>
  )
}

const KNOWN_KINDS = new Set<string>(['float', 'count', 'samples', 'selector', 'condition', 'text', 'series', 'grid'])

/** Kinds whose editor needs the whole width of the panel. */
const WIDE = new Set(['points', 'path', 'open_path', 'points3', 'faces', 'series', 'grid'])
