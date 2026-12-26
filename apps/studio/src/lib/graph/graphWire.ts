/**
 * The line a wire follows: straight down when it can, otherwise down, across
 * and down again with rounded corners. A wire that would run behind other
 * cards (a shape used twice) is given `via`, the clear column to go through.
 */
export interface WireEnds {
  sourceX: number
  sourceY: number
  targetX: number
  targetY: number
  /** x of a gap between columns to travel down. */
  via?: number
}

const RADIUS = 8
/** How far above the card it enters a wire turns towards its socket. */
const APPROACH = 18

export function wirePoints({ sourceX, sourceY, targetX, targetY, via }: WireEnds): Array<[number, number]> {
  const enter = targetY - APPROACH
  if (via !== undefined) {
    const leave = sourceY + APPROACH
    return [[sourceX, sourceY], [sourceX, leave], [via, leave], [via, enter], [targetX, enter], [targetX, targetY]]
  }
  if (Math.abs(sourceX - targetX) < 1) return [[sourceX, sourceY], [targetX, targetY]]
  if (targetY - sourceY > APPROACH) return [[sourceX, sourceY], [sourceX, enter], [targetX, enter], [targetX, targetY]]
  // The author moved a card above what it is made from: leave downwards, come in from above.
  const leave = sourceY + APPROACH
  const middle = (sourceX + targetX) / 2
  return [[sourceX, sourceY], [sourceX, leave], [middle, leave], [middle, enter], [targetX, enter], [targetX, targetY]]
}

export function wirePath(ends: WireEnds): string {
  const points = wirePoints(ends)
  let d = `M ${points[0][0]} ${points[0][1]}`
  for (let i = 1; i < points.length - 1; i += 1) {
    const [px, py] = points[i - 1]
    const [x, y] = points[i]
    const [nx, ny] = points[i + 1]
    const before = Math.hypot(x - px, y - py)
    const after = Math.hypot(nx - x, ny - y)
    const r = Math.min(RADIUS, before / 2, after / 2)
    if (r === 0) continue
    d += ` L ${x + ((px - x) / before) * r} ${y + ((py - y) / before) * r}`
    d += ` Q ${x} ${y} ${x + ((nx - x) / after) * r} ${y + ((ny - y) / after) * r}`
  }
  const end = points[points.length - 1]
  return `${d} L ${end[0]} ${end[1]}`
}

export interface PlacedCard {
  id: string
  x: number
  y: number
  width: number
  height: number
}

/**
 * The clear column a wire should travel down when, straight down from its
 * source, it would pass behind another card: just right of the source's
 * column. Undefined when the way is clear.
 */
export function detour(source: PlacedCard, target: PlacedCard, wireX: number, cards: PlacedCard[], columnGap: number): number | undefined {
  const x = source.x + wireX
  const from = source.y + source.height
  const blocked = cards.some((c) =>
    c.id !== source.id && c.id !== target.id
    && x > c.x && x < c.x + c.width
    && c.y < target.y - 1 && c.y + c.height > from + 1)
  return blocked ? source.x + source.width + columnGap / 2 : undefined
}
