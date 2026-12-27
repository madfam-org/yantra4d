import { describe, expect, it } from 'vitest'
import { facetSampler } from './facetPaint'

describe('A1 surface assignments', () => {
  it('uses ground and three further slots, never an extra filament', () => {
    const read = facetSampler(4, 1, new Uint8Array([0, 1, 2, 3]), 2)
    for (const [x, code] of ['0', '8', '0C', '1C'].entries()) {
      expect(read([x, 0], [x + 0.2, 0], [x, 0.5])).toBe(code)
    }
    expect(() => facetSampler(1, 1, new Uint8Array([4]), 1)).toThrow()
  })

  it('records the three corners and the middle without changing the mesh', () => {
    const map = new Uint8Array(36)
    for (let y = 0; y < 6; ++y) {
      for (let x = 0; x < 6; ++x) map[y * 6 + x] = x >= 3 ? 1 : y >= 3 ? 2 : x + y >= 3 ? 3 : 0
    }
    const read = facetSampler(6, 6, map, 4)
    expect(read([0, 0], [6, 0], [0, 6])).toBe('080C1C3')
  })
})
