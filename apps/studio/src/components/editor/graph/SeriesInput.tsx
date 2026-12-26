import { useState } from 'react'
import { useLanguage } from '../../../contexts/system/LanguageProvider'
import type { ExpressionCheck, ManifestParameterLike } from '../../../lib/graph/graphExpressions'
import { readSteps, writeSteps } from '../../../lib/graph/graphFormula'
import type { Steps } from '../../../lib/graph/graphFormula'
import FormulaInput from './FormulaInput'
import { NumberOrFormulaInput } from './paramInputs'

export type SeriesMode = 'literal' | 'steps' | 'expr'

/** Whether a stored formula is one that starts somewhere and grows by a step. */
export const isStepped = (expr: string) => readSteps(expr) !== null

interface SeriesInputProps {
  nodeId: string
  name: string
  title: string
  unit: string
  mode: 'steps' | 'expr'
  value: string
  /** How many copies the node makes, or points it places, with the standard settings. */
  copies: number
  /** What `i` counts here. */
  of?: 'copy' | 'point'
  settings: ManifestParameterLike[]
  checkExpression: (expr: string, also?: Record<string, number>) => ExpressionCheck
  /** One copy's value in words. */
  say: (value: unknown) => string
  onExpression: (expr: string, declare?: string[]) => void
  onDeclare: (id: string) => void
}

/** How many copies are listed before the last one. */
const LISTED = 4

/**
 * A value that differs from copy to copy or from point to point, as a start and
 * a step or as a formula of `i`, and what each gets with the standard settings.
 */
export default function SeriesInput(props: SeriesInputProps) {
  const { nodeId, name, title, unit, mode, value, copies, of = 'copy', settings, checkExpression, say, onExpression, onDeclare } = props
  const { t } = useLanguage()
  const words = (key: string) => (of === 'point' ? `${key}_point` : key)
  const [steps, setSteps] = useState<Steps>(() => readSteps(value) ?? { first: '0', step: '10' })
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    const read = readSteps(value)
    if (read && writeSteps(steps) !== value) setSteps(read)
  }
  const change = (next: Steps) => {
    setSteps(next)
    if (next.first.trim() && next.step.trim()) onExpression(writeSteps(next))
  }

  const shown = copies > LISTED + 1 ? [...Array.from({ length: LISTED }, (_, i) => i), copies - 1] : Array.from({ length: copies }, (_, i) => i)
  const row = 'flex items-center gap-2'
  const label = 'w-[45%] shrink-0'

  return (
    <div className="space-y-1.5" data-testid={`graph-series-${nodeId}-${name}`}>
      {mode === 'steps' ? (
        <>
          <div className={row}>
            <span className={label} aria-hidden="true">{t(words('graph.series_first'))}</span>
            <NumberOrFormulaInput label={`${title}: ${t(words('graph.series_first'))}`} unit={unit} value={steps.first} onText={(first) => change({ ...steps, first })} />
          </div>
          <div className={row}>
            <span className={label} aria-hidden="true">{t(words('graph.series_step'))}</span>
            <NumberOrFormulaInput label={`${title}: ${t(words('graph.series_step'))}`} unit={unit} value={steps.step} onText={(step) => change({ ...steps, step })} />
          </div>
        </>
      ) : (
        <>
          <p className="text-pretty text-xs text-muted-foreground">{t(words('graph.series_i'))}</p>
          <FormulaInput nodeId={nodeId} name={name} title={title} value={value} settings={settings} extra={['i']}
            checkExpression={(expr) => checkExpression(expr, { i: 0 })}
            result={(first) => t(words('graph.series_result'), { value: say(Number(first)) })}
            onExpression={onExpression} onDeclare={onDeclare} />
        </>
      )}
      <table className="w-full text-xs" data-testid={`graph-series-copies-${nodeId}-${name}`}>
        <caption className="pb-0.5 text-left text-muted-foreground">{t(copies === 1 ? 'graph.series_copies_one' : words('graph.series_copies'), { count: copies })}</caption>
        <tbody>
          {shown.map((i, index) => {
            const { value: result } = checkExpression(value, { i })
            const gap = index > 0 && shown[index - 1] !== i - 1
            return (
              <tr key={i} className={gap ? 'border-t border-dashed border-border' : ''}>
                <th scope="row" className="py-0.5 text-left font-normal">
                  {t(words('graph.series_copy'), { n: i + 1 })}
                  {mode === 'expr' && <span className="ml-1.5 font-mono text-muted-foreground">i = {i}</span>}
                </th>
                <td className="py-0.5 text-right tabular-nums">{result === undefined ? '–' : say(Number(result))}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
