import { describe, expect, it } from 'vitest'
import { arrangement, figures, pairPose, preset, type Choice } from './layout'

const set: Choice = { view: 'family', selected: 4, painted: true, lift: 20, gap: 30, part: 'both' }

describe('registered two-body preset poses', () => {
  it('keeps all five to scale and separate on the same plane', () => {
    expect(figures.map(f => f.diameter)).toEqual([32, 44, 56, 68, 80])
    const row = arrangement(set)
    row.forEach(({ x, y, visible }, i) => {
      expect(visible).toBe(true)
      expect(y).toBe(0)
      if (i) expect(x - row[i - 1].x).toBe((figures[i].diameter + figures[i - 1].diameter) / 2 + 12)
    })
  })
  it('seats each child on its parent floor, with the smallest untouched', () => {
    const section = arrangement({ ...set, view: 'section', selected: 3 })
    expect(section.map(p => p.visible)).toEqual([true, true, true, true, false])
    expect(section[0].cut).toBe(false)
    expect(section[0].y).toBeCloseTo(5.4)
    expect(section[3].y).toBe(0)
    expect(section[3].capY).toBe(102)
  })
  it('inverts print registration without distorting the mesh', () => {
    for (const f of figures) {
      const { id, diameter: d } = f
      const open = pairPose(d, false, 8)
      expect(open.capTurn).toBe(Math.PI)
      expect(open.baseX - open.capX).toBe(d + 4)
      expect(open.capY - 0.885 * d).toBeCloseTo(0.615 * d + 8)
      expect(pairPose(d, true, 8)).toEqual({ baseX: 0, capX: 0, capTurn: 0, capY: 0 })
      const link = new URL(preset(f, 35, false), 'https://example.test')
      expect(link.pathname).toBe('/project/nesting-vessel/pair/' + id)
      expect(JSON.parse(atob(link.searchParams.get('p')!))).toEqual({ diameter: d, clearance: 0.35, coupon: false })
    }
  })
})
