import { describe, expect, it } from 'vitest'
import { bowBetween, circleThrough, outlineBox, outlineData, pieceData, piecesFrom, pointAfter, startOf } from './graphOutline'

describe('an outline as a drawing', () => {
  it('finds the circle through three points, and none through three in one line', () => {
    const { x, y, r } = circleThrough([10, 0], [0, 10], [-10, 0])
    expect([x, y, r].map((v) => Math.round(v * 1e6) / 1e6 + 0)).toEqual([0, 0, 10])
    expect(circleThrough([0, 0], [5, 5], [10, 10])).toBeNull()
  })

  it('draws a line as a line, and an arc the short or the long way round, whichever passes the point', () => {
    expect(pieceData([0, 0], { to: [10, 5] })).toBe('L 10 -5')
    const quarter = Math.SQRT1_2 * 10
    // Anticlockwise from the right to the top: a quarter turn.
    expect(pieceData([10, 0], { via: [quarter, quarter], to: [0, 10] })).toMatch(/^A 10(\.0+\d*)? .* 0 0 0 0 -10$|^A 9\.9\d* .* 0 0 0 0 -10$/)
    // From the right to the top the other way: three quarters, clockwise.
    expect(pieceData([10, 0], { via: [-quarter, -quarter], to: [0, 10] })).toMatch(/ 0 1 1 0 -10$/)
    // Three points in one line cannot be an arc: still something to look at.
    expect(pieceData([0, 0], { via: [5, 0], to: [10, 0] })).toBe('L 10 0')
  })

  it('starts where the last piece ends, and closes', () => {
    const pieces = [{ to: [10, 0] }, { to: [10, 10] }, { to: [0, 0] }]
    expect(startOf(pieces, 0)).toEqual([0, 0])
    expect(outlineData(pieces)).toBe('M 0 0 L 10 0 L 10 -10 L 0 0 Z')
    expect(outlineData([])).toBe('')
  })

  it('keeps an arc inside its box, also where it reaches past its points', () => {
    // A half disc: from (10, 0) over the top to (-10, 0), and straight back.
    const box = outlineBox([{ to: [-10, 0], via: [Math.SQRT1_2 * 10, Math.SQRT1_2 * 10] }, { to: [10, 0] }])
    expect(box.x).toBeCloseTo(-10)
    expect(box.y).toBeCloseTo(0)
    expect(box.width).toBeCloseTo(20)
    expect(box.height).toBeCloseTo(10)
  })

  it('puts a new point halfway to the next, and a new arc on a gentle bow', () => {
    expect(pointAfter([[0, 0], [10, 0], [10, 7]], 1)).toEqual([10, 3.5])
    expect(pointAfter([[0, 0], [10, 0], [10, 7]], 2)).toEqual([5, 3.5])
    expect(bowBetween([0, 0], [20, 0])).toEqual([10, -5])
    expect(circleThrough([0, 0], bowBetween([0, 0], [20, 0]), [20, 0])).not.toBeNull()
  })

  it('reads points and pieces, and draws nothing while a number is missing', () => {
    expect(piecesFrom([[0, 0], [4, 0], [4, 3]])).toEqual([{ to: [0, 0] }, { to: [4, 0] }, { to: [4, 3] }])
    expect(piecesFrom([{ to: [0, 0] }, { via: [2, 1], to: [4, 0] }])).toEqual([{ to: [0, 0] }, { to: [4, 0], via: [2, 1] }])
    for (const odd of [undefined, 'x', [], [[0, 0]], [[0, 0], [undefined, 1]], [{ to: [0, 0] }, { to: [1, 1], via: [NaN, 0] }], [null, [1, 1]]]) expect(piecesFrom(odd)).toBeNull()
  })
})
