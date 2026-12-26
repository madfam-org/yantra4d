/**
 * A flat outline as it is drawn while it is being edited: straight lines, arcs
 * through a third point, smooth curves and pieces of an ellipse, closed back to
 * its start. A path to sweep along is open: its first piece is only its start.
 */
export type Point = [number, number]
/** A line, an arc `via` a point, a curve `through` several, or an ellipse about `centre`, anticlockwise. */
export interface Piece { to: Point; via?: Point; through?: Point[]; centre?: Point; radii?: Point }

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

/**
 * A smooth curve through a list of points, as cubic pieces. Close to the
 * kernel's own curve, which bends a little differently between the points.
 */
export function curveData(points: Point[], closed = false): string {
  const at3 = (i: number): Point => (closed ? points[(i + points.length) % points.length] : points[Math.min(Math.max(i, 0), points.length - 1)])
  return Array.from({ length: closed ? points.length : points.length - 1 }, (_, i) => {
    const [before, a, b, after] = [at3(i - 1), at3(i), at3(i + 1), at3(i + 2)]
    const [out, into]: Point[] = [[a[0] + (b[0] - before[0]) / 6, a[1] + (b[1] - before[1]) / 6], [b[0] - (after[0] - a[0]) / 6, b[1] - (after[1] - a[1]) / 6]]
    return `C ${at(out)} ${at(into)} ${at(b)}`
  }).join(' ')
}

/** The angles round an ellipse's centre where a piece starts and ends, going anticlockwise. */
function sweepOf(from: Point, { to, centre = [0, 0], radii = [1, 1] }: Piece): [number, number] {
  const angle = ([x, y]: Point) => Math.atan2((y - centre[1]) / radii[1], (x - centre[0]) / radii[0])
  const [start, end] = [angle(from), angle(to)]
  return [start, end <= start ? end + 2 * Math.PI : end]
}

/** One piece as SVG path data (Y pointing down there), from where the piece before it ended. */
export function pieceData(from: Point, piece: Piece): string {
  const { via, to, through, centre, radii } = piece
  if (through) return curveData([from, ...through, to])
  if (centre && radii) {
    const [start, end] = sweepOf(from, piece)
    return `A ${Math.abs(radii[0])} ${Math.abs(radii[1])} 0 ${end - start > Math.PI ? 1 : 0} 0 ${at(to)}`
  }
  const circle = via && circleThrough(from, via, to)
  if (!via || !circle) return `L ${at(to)}`
  const anticlockwise = turn(from, via, to) > 0
  // More than half a turn when the middle of the circle is on the same side of the chord as the arc.
  const large = Math.sign(turn(from, to, via)) === Math.sign(turn(from, to, [circle.x, circle.y]))
  return `A ${circle.r} ${circle.r} 0 ${large ? 1 : 0} ${anticlockwise ? 0 : 1} ${at(to)}`
}

/** Where each piece starts: a path begins where its last piece ends. */
export const startOf = (pieces: Piece[], index: number): Point => pieces[(index + pieces.length - 1) % pieces.length].to

/** The whole outline as SVG path data; an open one runs from its first point to its last. */
export function outlineData(pieces: Piece[], open = false): string {
  if (pieces.length === 0) return ''
  if (open) return `M ${at(pieces[0].to)} ${pieces.slice(1).map((piece, i) => pieceData(pieces[i].to, piece)).join(' ')}`
  return `M ${at(startOf(pieces, 0))} ${pieces.map((piece, i) => pieceData(startOf(pieces, i), piece)).join(' ')} Z`
}

/** The box around an outline, arcs included. */
export function outlineBox(pieces: Piece[]): { x: number; y: number; width: number; height: number } {
  const xs: number[] = []
  const ys: number[] = []
  const reach = (x: number, y: number) => { xs.push(x); ys.push(y) }
  pieces.forEach((piece, i) => {
    reach(...piece.to)
    piece.through?.forEach((point) => reach(...point))
    if (piece.centre && piece.radii) {
      const [start, end] = sweepOf(startOf(pieces, i), piece)
      for (let step = 1; step < 24; step += 1) {
        const angle = start + ((end - start) * step) / 24
        reach(piece.centre[0] + piece.radii[0] * Math.cos(angle), piece.centre[1] + piece.radii[1] * Math.sin(angle))
      }
    }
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

/** Where a new point goes after `index`: halfway to the next one, or as far again past the end of an open path. */
export function pointAfter(points: Point[], index: number, open = false): Point {
  if (open && index === points.length - 1 && index > 0) {
    const [before, last] = [points[index - 1], points[index]]
    return [round(2 * last[0] - before[0]), round(2 * last[1] - before[1])]
  }
  const [a, b] = [points[index], points[(index + 1) % points.length]]
  return [round((a[0] + b[0]) / 2), round((a[1] + b[1]) / 2)]
}

/** A point for an arc to pass through when a line becomes one: a gentle bow to the right of the way it goes. */
export function bowBetween(from: Point, to: Point): Point {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]]
  return [round((from[0] + to[0]) / 2 + dy / 4), round((from[1] + to[1]) / 2 - dx / 4)]
}

/** The pieces of a `points`, `path` or `open_path` value whose formulas are worked out, or null while a number is missing. */
export function piecesFrom(value: unknown): Piece[] | null {
  if (!Array.isArray(value) || value.length < 2) return null
  let known = true
  const point = (pair: unknown): Point => {
    if (Array.isArray(pair) && pair.length === 2 && pair.every((n) => typeof n === 'number' && Number.isFinite(n))) return [pair[0], pair[1]]
    known = false
    return [0, 0]
  }
  const pieces = value.map((entry): Piece => {
    const { to, via, through, centre, radii } = (Array.isArray(entry) ? { to: entry } : entry ?? {}) as Record<string, unknown>
    return {
      to: point(to),
      ...(via === undefined ? {} : { via: point(via) }),
      ...(Array.isArray(through) ? { through: through.map(point) } : {}),
      ...(centre === undefined ? {} : { centre: point(centre), radii: point(radii) }),
    }
  })
  return known ? pieces : null
}

/** The outline a rule places point by point, from its lists of X and Y, or null while one is missing. */
export function piecesFromRule(x: unknown, y: unknown, count: number): Piece[] | null {
  const numbers = (value: unknown) => (Array.isArray(value) ? value : Array.from({ length: count }, () => value)) as unknown[]
  const [xs, ys] = [numbers(x), numbers(y)]
  if (xs.length !== ys.length) return null
  return piecesFrom(xs.map((value, i) => [value, ys[i]]))
}
