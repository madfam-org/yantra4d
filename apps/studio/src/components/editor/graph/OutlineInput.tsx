import { useState } from 'react'
import type { ReactNode } from 'react'
import { Plus, X } from 'lucide-react'
import { useLanguage } from '../../../contexts/system/LanguageProvider'
import { LIMITS, LONG_PIECES, isExpressionValue } from '../../../lib/graph/graphDocument'
import type { ParamValue } from '../../../lib/graph/graphDocument'
import type { ExpressionCheck } from '../../../lib/graph/graphExpressions'
import { bowBetween, piecesFrom, pointAfter, startOf } from '../../../lib/graph/graphOutline'
import type { Point } from '../../../lib/graph/graphOutline'
import OutlineDrawing from './OutlineDrawing'
import { ICON_BUTTON, NumberOrFormulaInput, TEXT_BUTTON, fieldClass, numberOrFormula, textOfNumber } from './paramInputs'
import type { NumberOrFormula } from './paramInputs'

type Pair = [NumberOrFormula, NumberOrFormula]
interface StoredPiece { to: Pair; via?: Pair; through?: Pair[]; centre?: Pair; radii?: Pair }
type Bend = 'line' | 'arc' | 'curve' | 'ellipse'

interface OutlineInputProps {
  nodeId: string
  name: string
  /** `points` joins its points with straight lines; `path` has a line or a bend to each; `open_path` has two ends. */
  kind: 'points' | 'path' | 'open_path'
  value: unknown
  checkExpression: (expr: string) => ExpressionCheck
  /** The number a problem is about, such as `[2, 'via', 0]`. */
  wrongAt?: Array<string | number>
  onLiteral: (value: ParamValue) => void
}

const asPair = (value: unknown): Pair => (Array.isArray(value) ? [value[0] as NumberOrFormula, value[1] as NumberOrFormula] : [0, 0])

function asPiece(value: unknown): StoredPiece {
  if (typeof value !== 'object' || value === null) return { to: [0, 0] }
  const { to, via, through, centre, radii } = value as Record<string, unknown>
  return {
    ...(via === undefined ? {} : { via: asPair(via) }),
    ...(Array.isArray(through) ? { through: through.map(asPair) } : {}),
    ...(centre === undefined ? {} : { centre: asPair(centre), radii: asPair(radii) }),
    to: asPair(to),
  }
}

const bendOf = (piece: StoredPiece): Bend => (piece.via ? 'arc' : piece.through ? 'curve' : piece.centre ? 'ellipse' : 'line')

/** How far apart two numbers are, as a number or as a formula when one of them is. */
const between = (a: NumberOrFormula, b: NumberOrFormula): NumberOrFormula =>
  (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) : { expr: `abs((${textOfNumber(a)}) - (${textOfNumber(b)}))` })

/** A quarter of an ellipse from one point to another, or half of one when they are level. */
function ellipseBetween(from: Pair, to: Pair, [ax, ay]: Point, [bx, by]: Point): Pick<StoredPiece, 'centre' | 'radii'> {
  if (ax === bx || ay === by) {
    const reach = Math.max(Math.abs(bx - ax), Math.abs(by - ay)) / 2 || 1
    return { centre: [(ax + bx) / 2, (ay + by) / 2], radii: ay === by ? [reach, reach / 2] : [reach / 2, reach] }
  }
  // Of the two corners the quarter could be round, the one it goes round anticlockwise.
  const rising = (bx - ax) * (by - ay) > 0
  return { centre: rising ? [from[0], to[1]] : [to[0], from[1]], radii: [between(from[0], to[0]), between(from[1], to[1])] }
}

/**
 * An outline as a drawing with a row for each of its points. Every number may
 * be a formula, and the drawing shows what it comes to with the standard
 * settings. The row being edited is marked in the drawing.
 */
export default function OutlineInput({ nodeId, name, kind, value, checkExpression, wrongAt, onLiteral }: OutlineInputProps) {
  const { t } = useLanguage()
  const [current, setCurrent] = useState<number | null>(null)
  const open = kind === 'open_path'
  const joined = kind === 'points'
  const list = Array.isArray(value) ? value : []
  const pieces = list.map((entry) => (joined ? { to: asPair(entry) } : asPiece(entry)))
  const fewest = joined ? 3 : 2
  const most = LIMITS.max_polyline_points

  const commit = (next: StoredPiece[]) => {
    // Where a path starts there is nothing yet to bend.
    const whole = open && next.length > 0 ? [{ to: next[0].to }, ...next.slice(1)] : next
    onLiteral((joined ? whole.map((p) => p.to) : whole) as unknown as ParamValue)
  }
  const change = (index: number, piece: StoredPiece) => commit(pieces.map((p, i) => (i === index ? piece : p)))

  const numberOf = (value: NumberOrFormula) => Number(isExpressionValue(value) ? checkExpression(value.expr).value : value)
  const pointOf = ([x, y]: Pair): Point => [numberOf(x), numberOf(y)]
  const drawn = piecesFrom(pieces.map((p) => ({
    to: pointOf(p.to), via: p.via && pointOf(p.via), through: p.through?.map(pointOf), centre: p.centre && pointOf(p.centre), radii: p.radii && pointOf(p.radii),
  })))

  const insertAfter = (index: number) => {
    const to = drawn ? pointAfter(drawn.map((p) => p.to), index, open) : [0, 0] as Point
    commit([...pieces.slice(0, index + 1), { to }, ...pieces.slice(index + 1)])
    setCurrent(index + 1)
  }
  const setBend = (index: number, bend: Bend) => {
    const { to, via, through } = pieces[index]
    const from = pieces[(index + pieces.length - 1) % pieces.length].to
    const middle: Pair = via ?? through?.[Math.floor(through.length / 2)] ?? (drawn ? bowBetween(startOf(drawn, index), drawn[index].to) : [0, 0])
    switch (bend) {
      case 'line': return change(index, { to })
      case 'arc': return change(index, { via: middle, to })
      case 'curve': return change(index, { through: [middle], to })
      case 'ellipse': return change(index, { ...ellipseBetween(from, to, drawn ? startOf(drawn, index) : [0, 0], drawn ? drawn[index].to : [1, 1]), to })
    }
  }

  const says = (at: Array<string | number>, index: number, axis: 'X' | 'Y') => {
    if (joined) return t('graph.point_coordinate', { n: index + 1, axis })
    switch (at[1]) {
      case 'via': return t('graph.piece_through', { n: index + 1, axis })
      case 'through': return t('graph.piece_curve', { n: index + 1, point: Number(at[2]) + 1, axis })
      case 'centre': return t('graph.piece_centre', { n: index + 1, axis })
      case 'radii': return t('graph.piece_radius', { n: index + 1, axis })
      default: return t('graph.piece_to', { n: index + 1, axis })
    }
  }
  /** The two numbers at a place inside a piece, each a number or a formula. */
  const pair = (index: number, place: Array<string | number>, numbers: Pair, onPair: (next: Pair) => void) => [0, 1].map((axis) => {
    const at = [index, ...place, axis]
    return (
      <NumberOrFormulaInput
        key={axis}
        label={says(at, index, axis === 0 ? 'X' : 'Y')}
        value={textOfNumber(numbers[axis])}
        wrong={wrongAt !== undefined && wrongAt.join() === at.join()}
        onFocus={() => setCurrent(index)}
        onText={(text) => {
          const parsed = numberOrFormula(text)
          if (parsed !== null) onPair(axis === 0 ? [parsed, numbers[1]] : [numbers[0], parsed])
        }}
      />
    )
  })
  /** A second line of a piece: what it passes through, or the ellipse it follows. */
  const line = (words: string, inputs: ReactNode, buttons?: ReactNode) => (
    <div className="mt-1 flex items-center gap-1">
      <span className="w-[6.25rem] shrink-0 pr-1 text-right text-muted-foreground">{words}</span>
      {inputs}
      {buttons ?? <span className="w-[92px] shrink-0 md:w-[68px]" aria-hidden="true" />}
    </div>
  )

  return (
    <div className="space-y-1.5" data-testid={`graph-points-${nodeId}-${name}`}>
      {drawn
        ? <OutlineDrawing pieces={drawn} open={open} current={current} onPick={setCurrent} label={t(open ? 'graph.path_drawing' : 'graph.outline_drawing')} />
        : <p className="text-xs text-muted-foreground">{t('graph.outline_no_drawing')}</p>}
      <p className="text-xs text-muted-foreground">{t(joined ? 'graph.points_hint' : open ? 'graph.open_path_hint' : 'graph.pieces_hint')}</p>
      <div className={`grid items-center gap-1 text-xs text-muted-foreground ${joined ? 'grid-cols-[1.25rem_1fr_1fr_auto]' : 'grid-cols-[1.25rem_4.75rem_1fr_1fr_auto]'}`} aria-hidden="true">
        <span /> {!joined && <span />}<span className="px-2">X</span><span className="px-2">Y</span><span className="w-[88px] md:w-16" />
      </div>
      <ol className="space-y-1">
        {pieces.map((piece, index) => {
          const { via, through, centre, radii } = piece
          const [insert, remove] = joined ? ['graph.point_insert', 'graph.point_remove'] : ['graph.piece_insert', 'graph.piece_remove']
          return (
            <li key={index} className={`rounded-md ${current === index ? 'bg-muted' : ''} ${bendOf(piece) === 'line' ? '' : 'pb-1'}`} data-current={current === index ? 'true' : 'false'}>
              <div className="flex items-center gap-1">
                <span className="w-5 shrink-0 text-right font-mono text-muted-foreground">{index + 1}</span>
                {open && index === 0 && <span className="w-[4.75rem] shrink-0 px-1.5">{t('graph.piece_start')}</span>}
                {!joined && !(open && index === 0) && (
                  <select className={`${fieldClass} !w-[4.75rem] shrink-0 !px-1 !font-sans`} aria-label={t('graph.piece_kind', { n: index + 1 })}
                    value={bendOf(piece)} onFocus={() => setCurrent(index)} onChange={(e) => setBend(index, e.target.value as Bend)}>
                    <option value="line">{t('graph.piece_line')}</option>
                    <option value="arc">{t('graph.piece_arc')}</option>
                    {(LONG_PIECES || through) && <option value="curve">{t('graph.piece_smooth')}</option>}
                    {(LONG_PIECES || centre) && <option value="ellipse">{t('graph.piece_ellipse')}</option>}
                  </select>
                )}
                {pair(index, joined ? [] : ['to'], piece.to, (to) => change(index, { ...piece, to }))}
                <button type="button" className={ICON_BUTTON} disabled={pieces.length >= most} onClick={() => insertAfter(index)}
                  aria-label={t(insert, { n: index + 1 })} title={t(insert, { n: index + 1 })}>
                  <Plus className="size-3.5" aria-hidden="true" />
                </button>
                <button type="button" className={ICON_BUTTON} disabled={pieces.length <= fewest}
                  onClick={() => { commit(pieces.filter((_, i) => i !== index)); setCurrent(null) }}
                  aria-label={t(remove, { n: index + 1 })} title={t(remove, { n: index + 1 })}>
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              </div>
              {via && line(t('graph.piece_via'), pair(index, ['via'], via, (next) => change(index, { ...piece, via: next })))}
              {through?.map((point, n) => {
                const curve = (next: Pair[]) => change(index, { ...piece, through: next })
                const spot = { n: index + 1, point: n + 1 }
                return (
                  <div key={n}>
                    {line(n === 0 ? t('graph.piece_via') : t('graph.piece_and'),
                      pair(index, ['through', n], point, (next) => curve(through.map((p, i) => (i === n ? next : p)))),
                      <>
                        <button type="button" className={ICON_BUTTON} disabled={through.length >= most} aria-label={t('graph.curve_insert', spot)} title={t('graph.curve_insert', spot)}
                          onClick={() => {
                            const next = drawn ? pointAfter([...(drawn[index].through ?? []), drawn[index].to], n) : [0, 0] as Point
                            curve([...through.slice(0, n + 1), next, ...through.slice(n + 1)])
                          }}>
                          <Plus className="size-3.5" aria-hidden="true" />
                        </button>
                        <button type="button" className={ICON_BUTTON} disabled={through.length <= 1} aria-label={t('graph.curve_remove', spot)} title={t('graph.curve_remove', spot)}
                          onClick={() => curve(through.filter((_, i) => i !== n))}>
                          <X className="size-3.5" aria-hidden="true" />
                        </button>
                      </>)}
                  </div>
                )
              })}
              {centre && line(t('graph.piece_about'), pair(index, ['centre'], centre, (next) => change(index, { ...piece, centre: next })))}
              {radii && line(t('graph.piece_radii'), pair(index, ['radii'], radii, (next) => change(index, { ...piece, radii: next })))}
            </li>
          )
        })}
      </ol>
      <button type="button" className={TEXT_BUTTON} disabled={pieces.length >= most || pieces.length === 0} onClick={() => insertAfter(pieces.length - 1)}>
        {t(joined ? 'graph.point_add' : 'graph.piece_add')}
      </button>
    </div>
  )
}
