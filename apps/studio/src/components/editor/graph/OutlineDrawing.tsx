import { curveData, outlineBox, outlineData, pieceData, startOf } from '../../../lib/graph/graphOutline'
import type { Piece, Point } from '../../../lib/graph/graphOutline'

const near = ([ax, ay]: Point, [bx, by]: Point) => Math.hypot(ax - bx, ay - by) < 1e-9

/** Beyond this the numbers of the points would cover the drawing. */
const NUMBERED = 24
/** Beyond this so would the points themselves. */
const DOTTED = 60

/** The outline seen from above, with its points numbered as in the rows. */
export default function OutlineDrawing({ pieces, label, open = false, smooth = false, current = null, onPick }: {
  pieces: Piece[]
  label: string
  /** A path with two ends; an outline closes. */
  open?: boolean
  /** One smooth curve through every point. */
  smooth?: boolean
  /** The piece being edited. */
  current?: number | null
  onPick?: (index: number) => void
}) {
  const box = outlineBox(pieces)
  const size = Math.max(box.width, box.height, 1e-6)
  // Drawn in its own millimetres, so every stroke and letter is given as a share of the drawing.
  const unit = size / 100
  const edge = 14 * unit
  const view = [box.x - edge, -(box.y + box.height) - edge, box.width + 2 * edge, box.height + 2 * edge]
  const from = current === null || !pieces[current] || (open && current === 0) ? null : startOf(pieces, current)
  const drawn = smooth ? `M ${pieces[0].to[0]} ${-pieces[0].to[1]} ${curveData(pieces.map((p) => p.to), true)} Z` : outlineData(pieces, open)
  return (
    <svg viewBox={view.join(' ')} className="h-36 w-full rounded-md border border-border bg-background" role="img" aria-label={label} data-testid="graph-outline-drawing">
      <g className="stroke-border" strokeWidth={1} vectorEffect="non-scaling-stroke">
        <line x1={view[0]} x2={view[0] + view[2]} y1={0} y2={0} vectorEffect="non-scaling-stroke" />
        <line y1={view[1]} y2={view[1] + view[3]} x1={0} x2={0} vectorEffect="non-scaling-stroke" />
      </g>
      <path d={drawn} className={`${open ? 'fill-none' : 'fill-muted'} stroke-foreground`} strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      {from && current !== null && (!near(from, pieces[current].to) || pieces[current].centre) && (
        <path d={`M ${from[0]} ${-from[1]} ${pieceData(from, pieces[current])}`}
          className="fill-none stroke-primary-readable" strokeWidth={3} vectorEffect="non-scaling-stroke" strokeLinecap="round" />
      )}
      {pieces.length <= DOTTED && pieces.map(({ to, via, through = [] }, index) => (
        <g key={index} onClick={onPick && (() => onPick(index))} className={onPick && 'cursor-pointer'}>
          {(via ? [via] : through).map((bend, n) => (
            <circle key={n} cx={bend[0]} cy={-bend[1]} r={1.8 * unit} className="fill-background stroke-foreground" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          ))}
          <circle cx={to[0]} cy={-to[1]} r={(current === index ? 3.2 : 2.2) * unit} className={current === index ? 'fill-primary-readable' : 'fill-foreground'} />
          {pieces.length <= NUMBERED && (
            <text x={to[0] + 4 * unit} y={-to[1] - 4 * unit} fontSize={10 * unit} className={current === index ? 'fill-primary-readable font-semibold' : 'fill-muted-foreground'}>{index + 1}</text>
          )}
        </g>
      ))}
    </svg>
  )
}
