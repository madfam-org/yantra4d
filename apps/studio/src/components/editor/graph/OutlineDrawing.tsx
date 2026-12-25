import { outlineBox, outlineData, pieceData, startOf } from '../../../lib/graph/graphOutline'
import type { Piece, Point } from '../../../lib/graph/graphOutline'

const near = ([ax, ay]: Point, [bx, by]: Point) => Math.hypot(ax - bx, ay - by) < 1e-9

/** The outline seen from above, with its points numbered as in the rows. */
export default function OutlineDrawing({ pieces, label, current = null, onPick }: {
  pieces: Piece[]
  label: string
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
        <g key={index} onClick={onPick && (() => onPick(index))} className={onPick && 'cursor-pointer'}>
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
