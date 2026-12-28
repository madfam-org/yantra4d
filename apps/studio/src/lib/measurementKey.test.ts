import { describe, it, expect } from 'vitest'
import { measurementKeyFor } from './measurementKey'

describe('measurementKeyFor', () => {
    const a = { type: 'left', url: '/a.stl' }
    const b = { type: 'right', url: '/b.stl' }
    const rendered = { parts: [a, b] }

    it('ignores part order, inactive comparison data and hidden preview changes', () => {
        expect(measurementKeyFor({
            parts: [{ ...b }, { ...a }], headParts: [b], prerenderedPreviewUrl: '/outdated.glb',
        })).toBe(measurementKeyFor(rendered))
    })

    it('distinguishes a comparison and a change of its reference', () => {
        const compare = { ...rendered, headDiffMode: true, headParts: [a] }
        expect(measurementKeyFor(compare)).not.toBe(measurementKeyFor(rendered))
        expect(measurementKeyFor({ ...compare, headParts: [b] })).not.toBe(measurementKeyFor(compare))
    })

    it('follows the displayed sweep frame even when the base render changes', () => {
        const sweepFrames = [
            { parts: [{ part: 'body', url: '/v1' }] }, { parts: [{ part: 'body', url: '/v2' }] },
        ]
        const first = measurementKeyFor({ sweepFrames })
        expect(measurementKeyFor({ ...rendered, sweepFrames, sweepFrameIndex: 0 })).toBe(first)
        expect(measurementKeyFor({ sweepFrames, sweepFrameIndex: 1 })).not.toBe(first)
        expect(measurementKeyFor({ ...rendered, sweepFrames: [] })).toBe(measurementKeyFor(rendered))
    })
})
