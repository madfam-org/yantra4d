import { useState } from 'react'
import { X } from 'lucide-react'
import { useLanguage } from '../../../contexts/system/LanguageProvider'
import type { DerivedValue, GraphDoc } from '../../../lib/graph/graphDocument'
import type { ExpressionCheck, ManifestParameterLike } from '../../../lib/graph/graphExpressions'
import { readComparisons, writeComparisons } from '../../../lib/graph/graphFormula'
import type { Comparing } from '../../../lib/graph/graphFormula'
import FormulaInput from './FormulaInput'
import { PIECE, inLanguage, settingLabel } from './formulaWords'
import type { FormulaSayer } from './formulaWords'
import { ICON_BUTTON, NumberOrFormulaInput, TEXT_BUTTON, wordFieldClass } from './paramInputs'

const NUMBER_SIGNS = ['>=', '<=', '>', '<', '==', '!=']
const OPTION_SIGNS = ['==', '!=']
const SWITCH_SIGNS = ['on', 'off']
const SIGN_WORDS: Record<string, string> = {
  '>=': 'graph.sign.at_least', '<=': 'graph.sign.at_most', '>': 'graph.sign.more', '<': 'graph.sign.less',
  '==': 'graph.sign.is', '!=': 'graph.sign.is_not', on: 'graph.sign.on', off: 'graph.sign.off',
}
const TYPED = '\u0000typed'

const isSwitch = (s: ManifestParameterLike) => s.type === 'checkbox' || typeof s.default === 'boolean'

/** A setting's options with the number each stands for in a formula. */
function optionNumbers(setting: ManifestParameterLike | undefined, parameters: GraphDoc['parameters'], language: string) {
  if (!setting) return []
  const map = parameters?.[setting.id]?.map ?? {}
  return (setting.options ?? [])
    .map((o) => ({ number: String(map[String(o.value)] ?? Number(o.value)), label: inLanguage((o as { label?: unknown }).label, language) ?? String(o.value) }))
    .filter((o) => o.number !== 'NaN')
}

/** A first condition to change: the first setting that is a number, at least what it is now. */
export function startingCondition(settings: ManifestParameterLike[]): { expr: string; declare: string[] } {
  const setting = settings.find((s) => typeof s.default === 'number') ?? settings.find(isSwitch)
  if (!setting) return { expr: '1 > 0', declare: [] }
  return { expr: isSwitch(setting) ? setting.id : `${setting.id} >= ${setting.default}`, declare: [setting.id] }
}

interface ConditionInputProps {
  nodeId: string
  name: string
  title: string
  value: string
  settings: ManifestParameterLike[]
  parameters: GraphDoc['parameters']
  derived: DerivedValue[]
  say: FormulaSayer
  checkExpression: (expr: string) => ExpressionCheck
  onExpression: (expr: string, declare?: string[]) => void
  onDeclare: (id: string) => void
}

/**
 * A condition as plain lines that must all hold: "Size | is at least | 11".
 * One that says more than that is edited as a formula, and either can be.
 */
export default function ConditionInput(props: ConditionInputProps) {
  const { nodeId, name, title, value, settings, parameters, derived, say, checkExpression, onExpression, onDeclare } = props
  const { t, language } = useLanguage()
  const [rows, setRows] = useState<Comparing[] | null>(() => readComparisons(value))
  const [asFormula, setAsFormula] = useState(rows === null)
  // The line whose left side is being written out rather than picked.
  const [writing, setWriting] = useState<number | null>(null)
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    if (!rows || writeComparisons(rows) !== value) setRows(readComparisons(value))
  }

  const answer = (now: number | boolean) => t(now ? 'graph.value.yes' : 'graph.value.no')
  if (asFormula || rows === null) {
    return (
      <div className="space-y-0.5">
        <FormulaInput nodeId={nodeId} name={name} title={title} value={value} settings={settings} checkExpression={checkExpression}
          result={answer} onExpression={onExpression} onDeclare={onDeclare} />
        {rows !== null && <button type="button" className={TEXT_BUTTON} onClick={() => setAsFormula(false)}>{t('graph.condition_rows')}</button>}
      </div>
    )
  }

  const change = (next: Comparing[], declare: string[] = []) => {
    setRows(next)
    const whole = next.every((r) => r.left.trim() && (SWITCH_SIGNS.includes(r.sign) || r.right.trim()))
    if (whole) onExpression(writeComparisons(next), declare)
  }
  const named = derived.map((d) => d.id).filter((id) => !PIECE.test(id) || rows.some((r) => r.left === id))
  const check = checkExpression(value)

  return (
    <div className="space-y-1" data-testid={`graph-condition-${nodeId}-${name}`}>
      <ul className="space-y-1.5" aria-label={title}>
        {rows.map((row, index) => {
          const n = index + 1
          const setting = settings.find((s) => s.id === row.left)
          const options = optionNumbers(setting, parameters, language)
          const kinds = setting && isSwitch(setting) ? SWITCH_SIGNS : options.length > 0 ? OPTION_SIGNS : NUMBER_SIGNS
          const signs = kinds.includes(row.sign) ? kinds : [...kinds, row.sign]
          const typed = writing === index || (!setting && !named.includes(row.left))
          const set = (changed: Partial<Comparing>, declare?: string[]) => change(rows.map((r, i) => (i === index ? { ...r, ...changed } : r)), declare)
          const choose = (id: string) => {
            setWriting(id === TYPED ? index : null)
            if (id === TYPED) return
            const next = settings.find((s) => s.id === id)
            if (!next) { set({ left: id }); return }
            const numbers = optionNumbers(next, parameters, language)
            if (isSwitch(next)) set({ left: id, sign: 'on', right: '' }, [id])
            else if (numbers.length > 0) set({ left: id, sign: '==', right: numbers[0].number }, [id])
            else set({ left: id, sign: NUMBER_SIGNS.includes(row.sign) ? row.sign : '>=', right: row.right && options.length === 0 ? row.right : String(next.default ?? 0) }, [id])
          }
          return (
            <li key={index} className="space-y-1">
              {index > 0 && <span className="block text-xs text-muted-foreground">{t('graph.condition_and')}</span>}
              <div className="flex items-center gap-1">
                <select className={wordFieldClass} aria-label={t('graph.condition_what', { n })} value={typed ? TYPED : row.left} onChange={(e) => choose(e.target.value)}>
                  <optgroup label={t('graph.formula_settings')}>
                    {settings.map((s) => <option key={s.id} value={s.id}>{settingLabel(s, language)}</option>)}
                  </optgroup>
                  {named.length > 0 && (
                    <optgroup label={t('graph.derived_values')}>
                      {named.map((id) => <option key={id} value={id}>{PIECE.test(id) ? say.formula(id) : id}</option>)}
                    </optgroup>
                  )}
                  <option value={TYPED}>{t('graph.mode_expr')}</option>
                </select>
                <button type="button" className={ICON_BUTTON} disabled={rows.length === 1} onClick={() => { setWriting(null); change(rows.filter((_, i) => i !== index)) }}
                  aria-label={t('graph.condition_remove', { n })} title={t('graph.condition_remove', { n })}>
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              </div>
              {typed && <NumberOrFormulaInput label={t('graph.condition_formula', { n })} value={row.left} onText={(left) => set({ left })} />}
              <div className="flex items-center gap-1">
                <select className={`${wordFieldClass} ${SWITCH_SIGNS.includes(row.sign) ? '' : '!w-[55%] shrink-0'}`} aria-label={t('graph.condition_sign', { n })} value={row.sign}
                  onChange={(e) => set({ sign: e.target.value, ...(SWITCH_SIGNS.includes(e.target.value) ? { right: '' } : {}) })}>
                  {signs.map((sign) => <option key={sign} value={sign}>{t(SIGN_WORDS[sign])}</option>)}
                </select>
                {!SWITCH_SIGNS.includes(row.sign) && (options.some((o) => Number(o.number) === Number(row.right))
                  ? (
                    <select className={wordFieldClass} aria-label={t('graph.condition_value', { n })} value={String(Number(row.right))} onChange={(e) => set({ right: e.target.value })}>
                      {options.map((o) => <option key={o.number} value={o.number}>{o.label}</option>)}
                    </select>
                  )
                  : <NumberOrFormulaInput label={t('graph.condition_value', { n })} value={row.right} onText={(right) => set({ right })} />)}
              </div>
            </li>
          )
        })}
      </ul>
      {check.value !== undefined && <p className="text-xs text-muted-foreground">{t('graph.condition_now', { answer: answer(check.value) })}</p>}
      <div className="flex flex-wrap gap-x-4">
        <button type="button" className={TEXT_BUTTON} onClick={() => {
          const more = startingCondition(settings)
          change([...rows, ...(readComparisons(more.expr) ?? [])], more.declare)
        }}>{t('graph.condition_add')}</button>
        <button type="button" className={TEXT_BUTTON} onClick={() => setAsFormula(true)}>{t('graph.condition_as_formula')}</button>
      </div>
    </div>
  )
}
