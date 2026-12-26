import { useLanguage } from '../../../contexts/system/LanguageProvider'
import type { ExpressionCheck, ManifestParameterLike } from '../../../lib/graph/graphExpressions'
import FormulaInput from './FormulaInput'

interface GridInputProps {
  nodeId: string
  name: string
  title: string
  value: string
  /** How many points one ring has (`i`) and how many rings there are (`j`), with the standard settings. */
  counts: Record<string, number>
  settings: ManifestParameterLike[]
  checkExpression: (expr: string, also?: Record<string, number>) => ExpressionCheck
  /** One point's value in words. */
  say: (value: unknown) => string
  onExpression: (expr: string, declare?: string[]) => void
  onDeclare: (id: string) => void
}

/**
 * A value for each point of a skin of rings, as a formula of `i` round a ring
 * and `j` from ring to ring, with what a few of the points get.
 */
export default function GridInput({ nodeId, name, title, value, counts, settings, checkExpression, say, onExpression, onDeclare }: GridInputProps) {
  const { t } = useLanguage()
  const [around, rings] = [counts.i ?? 1, counts.j ?? 1]
  const shown = [[0, 0], [1, 0], [around - 1, 0], [0, 1], [0, rings - 1]]
  return (
    <div className="space-y-1.5" data-testid={`graph-grid-${nodeId}-${name}`}>
      <p className="text-pretty text-xs text-muted-foreground">{t('graph.grid_ij')}</p>
      <FormulaInput nodeId={nodeId} name={name} title={title} value={value} settings={settings} extra={['i', 'j']}
        checkExpression={(expr) => checkExpression(expr, { i: 0, j: 0 })}
        result={(first) => t('graph.grid_result', { value: say(Number(first)) })}
        onExpression={onExpression} onDeclare={onDeclare} />
      <table className="w-full text-xs">
        <caption className="pb-0.5 text-left text-muted-foreground">{t('graph.grid_points', { count: around, rings })}</caption>
        <tbody>
          {shown.map(([i, j], index) => {
            const { value: result } = checkExpression(value, { i, j })
            return (
              <tr key={index} className={index === 2 || index === 4 ? 'border-t border-dashed border-border' : ''}>
                <th scope="row" className="py-0.5 text-left font-normal">
                  {t('graph.grid_point', { ring: j + 1, n: i + 1 })}
                  <span className="ml-1.5 whitespace-nowrap font-mono text-muted-foreground">i = {i}, j = {j}</span>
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
