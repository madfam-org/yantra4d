import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import { useLanguage } from '../../../contexts/system/LanguageProvider'
import { LIMITS, isExpressionValue } from '../../../lib/graph/graphDocument'
import type { ParamValue } from '../../../lib/graph/graphDocument'
import type { ExpressionCheck } from '../../../lib/graph/graphExpressions'
import { bowBetween, outlineBox, outlineData, pieceData, pointAfter, startOf } from '../../../lib/graph/graphOutline'
import type { Piece, Point } from '../../../lib/graph/graphOutline'
import { ICON_BUTTON, NumberOrFormulaInput, TEXT_BUTTON, fieldClass, numberOrFormula, textOfNumber } from './paramInputs'
import type { NumberOrFormula } from './paramInputs'

type Pair = [NumberOrFormula, NumberOrFormula]
interface StoredPiece { to: Pair; via?: Pair }

interface OutlineInputProps {
  nodeId: string
  name: string
  /** `points` joins its points with straight lines; `path` has a line or an arc to each. */
  kind: 'points' | 'path'
  value: unknown
  checkExpression: (expr: string) => ExpressionCheck
  /** The number a problem is about, such as `[2, 'via', 0]`. */
  wrongAt?: Array<string | number>
  onLiteral: (value: ParamValue) => void
}

const asPair = (value: unknown): Pair => (Array.isArray(value) ? [value[0] as NumberOrFormula, value[1] as NumberOrFormula] : [0, 0])
const isPiece = (value: unknown): value is { to?: unknown; via?: unknown } => typeof value === 'object' && value !== null
const near = ([ax, ay]: Point, [bx, by]: Point) => Math.hypot(ax - bx, ay - by) < 1e-9

/**
 * An outline as a drawing with a row for each of its points. Every number may
 * be a formula, and the drawing shows what it comes to with the standard
 * settings. The row being edited is marked in the drawing.
 */
export default function OutlineInput({ nodeId, name, kind, value, checkExpression, wrongAt, onLiteral }: OutlineInputProps) {
  const { t } = useLanguage()
  const [current, setCurrent] = useState<number | null>(null)
  const list = Array.isArray(value) ? value : []
  const pieces: StoredPiece[] = kind === 'points'
    ? list.map((point) => ({ to: asPair(point) }))
    : list.map((piece) => (isPiece(piece) ? { to: asPair(piece.to), ...(piece.via === undefined ? {} : { via: asPair(piece.via) }) } : { to: [0, 0] }))
  const fewest = kind === 'points' ? 3 : 2
  const most = LIMITS.max_polyline_points

  const commit = (next: StoredPiece[]) =>
    onLiteral((kind === 'points' ? next.map((p) => p.to) : next.map((p) => (p.via ? { via: p.via, to: p.to } : { to: p.to }))) as unknown as ParamValue)
  const change = (index: number, piece: StoredPiece) => commit(pieces.map((p, i) => (i === index ? piece : p)))

  const numberOf = (value: NumberOrFormula) => Number(isExpressionValue(value) ? checkExpression(value.expr).value : value)
  const pointOf = ([x, y]: Pair): Point => [numberOf(x), numberOf(y)]
  const drawn: Piece[] = pieces.map((p) => ({ to: pointOf(p.to), ...(p.via ? { via: pointOf(p.via) } : {}) }))
  const known = drawn.every((p) => [...p.to, ...(p.via ?? [])].every(Number.isFinite))

  const insertAfter = (index: number) => {
    const to = known ? pointAfter(drawn.map((p) => p.to), index) : [0, 0] as Point
    commit([...pieces.slice(0, index + 1), { to }, ...pieces.slice(index + 1)])
    setCurrent(index + 1)
  }
  const setBend = (index: number, arc: boolean) => {
    const { to } = pieces[index]
    if (!arc) { change(index, { to }); return }
    change(index, { to, via: known ? bowBetween(startOf(drawn, index), drawn[index].to) : [0, 0] })
  }

  const pair = (index: number, part: 'to' | 'via') => {
    const numbers = pieces[index][part] as Pair
    return [0, 1].map((axis) => {
      const at = kind === 'points' ? [index, axis] : [index, part, axis]
      return (
        <NumberOrFormulaInput
          key={axis}
          label={t(kind === 'points' ? 'graph.point_coordinate' : part === 'via' ? 'graph.piece_through' : 'graph.piece_to', { n: index + 1, axis: axis === 0 ? 'X' : 'Y' })}
          value={textOfNumber(numbers[axis])}
          wrong={wrongAt !== undefined && wrongAt.join() === at.join()}
          onFocus={() => setCurrent(index)}
          onText={(text) => {
            const parsed = numberOrFormula(text)
            if (parsed === null) return
            const next = (axis === 0 ? [parsed, numbers[1]] : [numbers[0], parsed]) as Pair
            change(index, { ...pieces[index], [part]: next })
          }}
        />
      )
    })
  }

  return (
    <div className="space-y-1.5" data-testid={`graph-points-${nodeId}-${name}`}>
      {known && pieces.length > 1
        ? <OutlineDrawing pieces={drawn} current={current} onPick={setCurrent} label={t('graph.outline_drawing')} />
        : <p className="text-xs text-muted-foreground">{t('graph.outline_no_drawing')}</p>}
      <p className="text-xs text-muted-foreground">{t(kind === 'points' ? 'graph.points_hint' : 'graph.pieces_hint')}</p>
      <div className={`grid items-center gap-1 text-xs text-muted-foreground ${kind === 'points' ? 'grid-cols-[1.25rem_1fr_1fr_auto]' : 'grid-cols-[1.25rem_4.75rem_1fr_1fr_auto]'}`} aria-hidden="true">
        <span /> {kind === 'path' && <span />}<span className="px-2">X</span><span className="px-2">Y</span><span className="w-[88px] md:w-16" />
      </div>
      <ol className="space-y-1">
        {pieces.map((piece, index) => (
          <li key={index} className={`rounded-md ${current === index ? 'bg-muted' : ''}`} data-current={current === index ? 'true' : 'false'}>
            <div className="flex items-center gap-1">
              <span className="w-5 shrink-0 text-right font-mono text-muted-foreground">{index + 1}</span>
              {kind === 'path' && (
                <select className={`${fieldClass} !w-[4.75rem] shrink-0 !px-1 !font-sans`} aria-label={t('graph.piece_kind', { n: index + 1 })}
                  value={piece.via ? 'arc' : 'line'} onFocus={() => setCurrent(index)} onChange={(e) => setBend(index, e.target.value === 'arc')}>
                  <option value="line">{t('graph.piece_line')}</option>
                  <option value="arc">{t('graph.piece_arc')}</option>
                </select>
              )}
              {pair(index, 'to')}
              <button type="button" className={ICON_BUTTON} disabled={pieces.length >= most} onClick={() => insertAfter(index)}
                aria-label={t(kind === 'points' ? 'graph.point_insert' : 'graph.piece_insert', { n: index + 1 })} title={t(kind === 'points' ? 'graph.point_insert' : 'graph.piece_insert', { n: index + 1 })}>
                <Plus className="size-3.5" aria-hidden="true" />
              </button>
              <button type="button" className={ICON_BUTTON} disabled={pieces.length <= fewest}
                onClick={() => { commit(pieces.filter((_, i) => i !== index)); setCurrent(null) }}
                aria-label={t(kind === 'points' ? 'graph.point_remove' : 'graph.piece_remove', { n: index + 1 })} title={t(kind === 'points' ? 'graph.point_remove' : 'graph.piece_remove', { n: index + 1 })}>
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </div>
            {piece.via && (
              <div className="mt-1 flex items-center gap-1 pb-1">
                <span className="w-[6.25rem] shrink-0 pr-1 text-right text-muted-foreground">{t('graph.piece_via')}</span>
                {pair(index, 'via')}
                <span className="w-[92px] shrink-0 md:w-[68px]" aria-hidden="true" />
              </div>
            )}
          </li>
        ))}
      </ol>
      <button type="button" className={TEXT_BUTTON} disabled={pieces.length >= most || pieces.length === 0} onClick={() => insertAfter(pieces.length - 1)}>
        {t(kind === 'points' ? 'graph.point_add' : 'graph.piece_add')}
      </button>
    </div>
  )
}

/** The outline seen from above, with its points numbered as in the rows. */
function OutlineDrawing({ pieces, current, onPick, label }: { pieces: Piece[]; current: number | null; onPick: (index: number) => void; label: string }) {
  const box = outlineBox(pieces)
  const size = Math.max(box.width, box.height, 1e-6)
  // Drawn in its own millimetres, so every stroke and letter is given as a share of the drawing.
  const unit = size / 100
  const edge = 14 * unit
  const view = [box.x - edge, -(box.y + box.height) - edge, box.width + 2 * edge, box.height + 2 * edge]
  const numbered = pieces.length <= 24
  return (
    <svg viewBox={view.join(' ')} className="h-36 w-full rounded-md border border-border bg-background" role="img" aria-label={label} data-testid="graph-outline-drawing">
      <g className="stroke-border" strokeWidth={1} vectorEffect="non-scaling-stroke">
        <line x1={view[0]} x2={view[0] + view[2]} y1={0} y2={0} vectorEffect="non-scaling-stroke" />
        <line y1={view[1]} y2={view[1] + view[3]} x1={0} x2={0} vectorEffect="non-scaling-stroke" />
      </g>
      <path d={outlineData(pieces)} className="fill-muted stroke-foreground" strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      {current !== null && pieces[current] && !near(startOf(pieces, current), pieces[current].to) && (
        <path d={`M ${startOf(pieces, current)[0]} ${-startOf(pieces, current)[1]} ${pieceData(startOf(pieces, current), pieces[current])}`}
          className="fill-none stroke-primary-readable" strokeWidth={3} vectorEffect="non-scaling-stroke" strokeLinecap="round" />
      )}
      {pieces.map(({ to, via }, index) => (
        <g key={index} onClick={() => onPick(index)} className="cursor-pointer">
          {via && <circle cx={via[0]} cy={-via[1]} r={1.8 * unit} className="fill-background stroke-foreground" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
          <circle cx={to[0]} cy={-to[1]} r={(current === index ? 3.2 : 2.2) * unit} className={current === index ? 'fill-primary-readable' : 'fill-foreground'} />
          {numbered && (
            <text x={to[0] + 4 * unit} y={-to[1] - 4 * unit} fontSize={10 * unit} className={current === index ? 'fill-primary-readable font-semibold' : 'fill-muted-foreground'}>{index + 1}</text>
          )}
        </g>
      ))}
    </svg>
  )
}
