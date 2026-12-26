import { describe, it, expect } from 'vitest'
import { detour, wirePath, wirePoints } from './graphWire'

const card = (id, x, y) => ({ id, x, y, width: 200, height: 50 })

describe('wirePoints', () => {
  it('runs straight down between sockets in line', () => {
    expect(wirePoints({ sourceX: 10, sourceY: 0, targetX: 10, targetY: 40 })).toEqual([[10, 0], [10, 40]])
  })

  it('goes down, across just above its target, and in from the top', () => {
    const points = wirePoints({ sourceX: 10, sourceY: 0, targetX: 90, targetY: 100 })
    expect(points[0]).toEqual([10, 0])
    expect(points[points.length - 1]).toEqual([90, 100])
    for (let i = 1; i < points.length; i += 1) {
      expect(points[i][0] === points[i - 1][0] || points[i][1] === points[i - 1][1]).toBe(true)
    }
    expect(points[points.length - 2][0]).toBe(90)
  })

  it('enters from above even when the author moved the target higher than its source', () => {
    const points = wirePoints({ sourceX: 10, sourceY: 200, targetX: 300, targetY: 0 })
    expect(points[1][1]).toBeGreaterThan(200)
    expect(points[points.length - 2][1]).toBeLessThan(0)
  })

  it('draws one path from end to end', () => {
    expect(wirePath({ sourceX: 10, sourceY: 0, targetX: 90, targetY: 100, via: 230 })).toMatch(/^M 10 0 .*L 90 100$/)
  })
})

describe('detour', () => {
  const source = card('a', 0, 0)
  const target = card('c', 0, 300)
  it('is not needed when nothing stands between', () => {
    expect(detour(source, target, 20, [source, target, card('beside', 230, 100)], 28)).toBeUndefined()
  })

  it('goes round a card that stands between', () => {
    expect(detour(source, target, 20, [source, target, card('b', 0, 100)], 28)).toBe(214)
  })
})
