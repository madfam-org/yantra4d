/**
 * A flat outline as it is drawn while it is being edited: straight lines and
 * arcs through a third point, closed back to its start.
 */
export type Point = [number, number]
/** `via` is the point an arc passes through; without it the piece is a line. */
export interface Piece { to: Point; via?: Point }

/** The middle and size of the circle through three points, or null when they are in one line. */
export function circleThrough([ax, ay]: Point, [bx, by]: Point, [cx, cy]: Point): { x: number; y: number; r: number } | null {
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by))
  if (Math.abs(d) < 1e-9) return null
  const [a, b, c] = [ax * ax + ay * ay, bx * bx + by * by, cx * cx + cy * cy]
  const x = (a * (by - cy) + b * (cy - ay) + c * (ay - by)) / d
  const y = (a * (cx - bx) + b * (ax - cx) + c * (bx - ax)) / d
  return { x, y, r: Math.hypot(ax - x, ay - y) }
}

/** Which way round three points go: positive for anticlockwise with Y pointing up. */
const turn = ([ax, ay]: Point, [bx, by]: Point, [cx, cy]: Point) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)

const at = ([x, y]: Point) => `${x} ${-y}`

/** One piece as SVG path data (Y pointing down there), from where the piece before it ended. */
export function pieceData(from: Point, { via, to }: Piece): string {
  const circle = via && circleThrough(from, via, to)
  if (!via || !circle) return `L ${at(to)}`
  const anticlockwise = turn(from, via, to) > 0
  // More than half a turn when the middle of the circle is on the same side of the chord as the arc.
  const large = Math.sign(turn(from, to, via)) === Math.sign(turn(from, to, [circle.x, circle.y]))
  return `A ${circle.r} ${circle.r} 0 ${large ? 1 : 0} ${anticlockwise ? 0 : 1} ${at(to)}`
}

/** Where each piece starts: a path begins where its last piece ends. */
export const startOf = (pieces: Piece[], index: number): Point => pieces[(index + pieces.length - 1) % pieces.length].to

/** The whole outline as SVG path data. */
export function outlineData(pieces: Piece[]): string {
  if (pieces.length === 0) return ''
  return `M ${at(startOf(pieces, 0))} ${pieces.map((piece, i) => pieceData(startOf(pieces, i), piece)).join(' ')} Z`
}

/** The box around an outline, arcs included. */
export function outlineBox(pieces: Piece[]): { x: number; y: number; width: number; height: number } {
  const xs: number[] = []
  const ys: number[] = []
  const reach = (x: number, y: number) => { xs.push(x); ys.push(y) }
  pieces.forEach((piece, i) => {
    reach(...piece.to)
    if (!piece.via) return
    reach(...piece.via)
    const from = startOf(pieces, i)
    const circle = circleThrough(from, piece.via, piece.to)
    if (!circle) return
    // The four extremes of the circle that the arc passes over: those on its side of the chord.
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const extreme: Point = [circle.x + dx * circle.r, circle.y + dy * circle.r]
      if (turn(from, piece.to, extreme) * turn(from, piece.to, piece.via) > 0) reach(...extreme)
    }
  })
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
}

const round = (value: number) => Number(value.toFixed(2)) || 0

/** Where a new point goes after `index`: halfway to the next one. */
export function pointAfter(points: Point[], index: number): Point {
  const [a, b] = [points[index], points[(index + 1) % points.length]]
  return [round((a[0] + b[0]) / 2), round((a[1] + b[1]) / 2)]
}

/** A point for an arc to pass through when a line becomes one: a gentle bow to the right of the way it goes. */
export function bowBetween(from: Point, to: Point): Point {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]]
  return [round((from[0] + to[0]) / 2 + dy / 4), round((from[1] + to[1]) / 2 - dx / 4)]
}

/** The pieces of a `points` or `path` value whose formulas are worked out, or null while a number is missing. */
export function piecesFrom(value: unknown): Piece[] | null {
  if (!Array.isArray(value) || value.length < 2) return null
  const point = (pair: unknown): Point | null =>
    (Array.isArray(pair) && pair.length === 2 && pair.every((n) => typeof n === 'number' && Number.isFinite(n)) ? [pair[0], pair[1]] : null)
  const pieces: Piece[] = []
  for (const entry of value) {
    const { to: end, via: bend } = Array.isArray(entry) ? { to: entry, via: undefined } : (entry ?? {}) as { to?: unknown; via?: unknown }
    const to = point(end)
    const via = bend === undefined ? undefined : point(bend)
    if (!to || via === null) return null
    pieces.push(via ? { to, via } : { to })
  }
  return pieces
}
