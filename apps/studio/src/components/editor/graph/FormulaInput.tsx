import { useRef } from 'react'
import { useLanguage } from '../../../contexts/system/LanguageProvider'
import { expressionIdentifiers } from '../../../lib/graph/graphExpressions'
import type { ExpressionCheck, ManifestParameterLike } from '../../../lib/graph/graphExpressions'
import { FORMULA_FUNCTIONS } from '../../../lib/graph/graphFormula'
import { asLine, say } from '../../../lib/graph/graphWords'
import { settingLabel } from './formulaWords'
import { TEXT_BUTTON, fieldClass, useDraft } from './paramInputs'

interface FormulaInputProps {
  nodeId: string
  name: string
  title: string
  value: string
  checkExpression: (expr: string) => ExpressionCheck
  settings: ManifestParameterLike[]
  /** Names with a value only in this formula, such as `i`. */
  extra?: string[]
  /** What the formula gives, in words; its bare value without it. */
  result?: (value: number | boolean) => string
  onExpression: (expr: string, declare?: string[]) => void
  onDeclare: (id: string) => void
}

/** A formula as it is written, what it gives, and everything it may use. */
export default function FormulaInput(props: FormulaInputProps) {
  const { nodeId, name, title, value, checkExpression, settings, extra = [], result = String, onExpression, onDeclare } = props
  const { t, language } = useLanguage()
  const [draft, setDraft] = useDraft(value)
  const field = useRef<HTMLInputElement>(null)
  const check = checkExpression(draft)
  const manifestIds = settings.map((p) => p.id)
  const reads = (check.reads ?? expressionIdentifiers(draft)).flatMap((id) => settings.find((p) => p.id === id) ?? []).map((p) => settingLabel(p, language))
  const declarable = check.undeclared.filter((id) => manifestIds.includes(id))
  const unknown = check.undeclared.filter((id) => !manifestIds.includes(id))
  const write = (text: string, declare?: string[]) => { setDraft(text); onExpression(text, declare) }

  /** Put a name or a function where the cursor is, and go on typing there. */
  const insert = (text: string, declare?: string[]) => {
    const [from, to] = [field.current?.selectionStart ?? draft.length, field.current?.selectionEnd ?? draft.length]
    const spaced = from > 0 && !/[\s(]$/.test(draft.slice(0, from)) ? ` ${text}` : text
    write(draft.slice(0, from) + spaced + draft.slice(to), declare)
    const cursor = from + spaced.length - (text.endsWith(')') ? 1 : 0)
    requestAnimationFrame(() => { field.current?.focus(); field.current?.setSelectionRange(cursor, cursor) })
  }

  return (
    <div className="space-y-0.5">
      <input
        ref={field}
        aria-label={t('graph.param_expression', { name: title })}
        data-testid={`graph-expr-${nodeId}-${name}`}
        type="text"
        autoCapitalize="none"
        spellCheck={false}
        className={fieldClass}
        value={draft}
        placeholder={extra.length > 0 ? '20 * i' : 'width / 2 - wall'}
        onChange={(e) => write(e.target.value)}
      />
      {check.problem && !(declarable.length > 0 || unknown.length > 0)
        ? <div className="text-xs text-destructive-readable">{asLine(say(check.problem, t))}</div>
        : check.value !== undefined && (
          <div className="text-xs text-muted-foreground">
            <span className="tabular-nums text-foreground">= {result(check.value)}</span>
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
      <details className="text-xs" data-testid={`graph-formula-help-${nodeId}-${name}`}>
        <summary className={`${TEXT_BUTTON} cursor-pointer content-center`}>{t('graph.formula_help')}</summary>
        <div className="space-y-2 pb-1 pt-1">
          <p className="text-pretty text-muted-foreground">{t('graph.formula_help_text')}</p>
          {settings.length > 0 && (
            <div className="flex flex-wrap gap-1" role="group" aria-label={t('graph.formula_settings')}>
              {settings.map((s) => (
                <button key={s.id} type="button" className={CHIP} onClick={() => insert(s.id, [s.id])} title={settingLabel(s, language)}>
                  <span className="font-mono">{s.id}</span>
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-1" role="group" aria-label={t('graph.formula_functions')}>
            {Object.keys(FORMULA_FUNCTIONS).map((fn) => (
              <button key={fn} type="button" className={CHIP} onClick={() => insert(`${fn}()`)} title={t(`graph.function.${fn}`)}
                aria-label={`${fn}: ${t(`graph.function.${fn}`)}`}>
                <span className="font-mono">{fn}</span>
              </button>
            ))}
          </div>
        </div>
      </details>
    </div>
  )
}

const CHIP = 'min-h-[44px] rounded-md border border-border bg-background px-2 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-[28px]'
