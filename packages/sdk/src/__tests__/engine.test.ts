import { readFileSync } from 'node:fs'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { YantraEngine } from '../engine'
import { evaluateFormula } from '../formula'
import type { YantraCartridge, YantraManifest } from '../types'

function createTestCartridge(overrides: Partial<YantraManifest> = {}): YantraCartridge {
  return {
    manifest: {
      project: { name: 'Test', slug: 'test-project', version: '1.0.0' },
      parameters: [
        { id: 'width', type: 'slider', default: 10, min: 1, max: 100 },
        { id: 'height', type: 'slider', default: 20, min: 5, max: 50 },
        { id: 'quality', type: 'select', default: 'medium' },
      ],
      parts: [{ id: 'body', render_mode: 0 }],
      modes: [{ id: 'Standard', scad_file: 'main.scad', parts: ['body'] }],
      ...overrides,
    },
  }
}

describe('YantraEngine', () => {
  let engine: YantraEngine

  beforeEach(() => {
    engine = new YantraEngine({ apiBase: 'http://localhost:5000' })
    vi.restoreAllMocks()
  })

  describe('getDefaultParams', () => {
    it('extracts defaults from all parameters', () => {
      const cartridge = createTestCartridge()
      const params = engine.getDefaultParams(cartridge)
      expect(params).toEqual({ width: 10, height: 20, quality: 'medium' })
    })

    it('returns empty object for cartridge with no parameters', () => {
      const cartridge = createTestCartridge({ parameters: [] })
      expect(engine.getDefaultParams(cartridge)).toEqual({})
    })
  })

  describe('evaluateConstraints', () => {
    it('returns empty violations for valid params', () => {
      const cartridge = createTestCartridge()
      const violations = engine.evaluateConstraints(cartridge, { width: 50, height: 25 })
      expect(violations).toEqual({})
    })

    it('reports min violations', () => {
      const cartridge = createTestCartridge()
      const violations = engine.evaluateConstraints(cartridge, { width: 0, height: 25 })
      expect(violations.width).toContain('Value must be >= 1')
    })

    it('reports max violations', () => {
      const cartridge = createTestCartridge()
      const violations = engine.evaluateConstraints(cartridge, { width: 200, height: 25 })
      expect(violations.width).toContain('Value must be <= 100')
    })

    it('reports multiple violations on same parameter', () => {
      const cartridge = createTestCartridge()
      // height < min (5)
      const violations = engine.evaluateConstraints(cartridge, { width: 50, height: 0 })
      expect(violations.height).toHaveLength(1)
      expect(violations.height[0]).toContain('>= 5')
    })

    it('skips constraint checks for parameters without min/max', () => {
      const cartridge = createTestCartridge()
      const violations = engine.evaluateConstraints(cartridge, { width: 50, height: 25, quality: 'high' })
      expect(violations.quality).toBeUndefined()
    })

    describe('constraint expressions', () => {
      it('evaluates cross-param constraint', () => {
        const cartridge = createTestCartridge({
          constraints: [
            { rule: 'width > height', message: { en: 'Width must exceed height' }, affects: ['width', 'height'] }
          ]
        })
        const violations = engine.evaluateConstraints(cartridge, { width: 5, height: 25 })
        expect(violations.width).toContain('Width must exceed height')
        expect(violations.height).toContain('Width must exceed height')
      })

      it('passes when constraint is satisfied', () => {
        const cartridge = createTestCartridge({
          constraints: [
            { rule: 'width > height', message: { en: 'Width must exceed height' }, affects: ['width'] }
          ]
        })
        const violations = engine.evaluateConstraints(cartridge, { width: 50, height: 25 })
        expect(violations.width).toBeUndefined()
      })

      it('skips invalid expressions gracefully', () => {
        const cartridge = createTestCartridge({
          constraints: [
            { rule: 'console.log("hacked")', affects: ['width'] }
          ]
        })
        const violations = engine.evaluateConstraints(cartridge, { width: 50, height: 25 })
        expect(violations.width).toBeUndefined()
      })

      it('handles empty constraints array', () => {
        const cartridge = createTestCartridge({ constraints: [] })
        const violations = engine.evaluateConstraints(cartridge, { width: 50, height: 25 })
        expect(violations).toEqual({})
      })

      it('auto-detects affected params from rule when affects is missing', () => {
        const cartridge = createTestCartridge({
          constraints: [
            { rule: 'width >= height', message: { en: 'Width too small' } }
          ]
        })
        const violations = engine.evaluateConstraints(cartridge, { width: 3, height: 25 })
        expect(violations.width).toContain('Width too small')
        expect(violations.height).toContain('Width too small')
      })

      it('uses rule as message when no message provided', () => {
        const cartridge = createTestCartridge({
          constraints: [
            { rule: 'width > 0', affects: ['width'] }
          ]
        })
        const violations = engine.evaluateConstraints(cartridge, { width: -1, height: 25 })
        expect(violations.width).toContain('width > 0')
      })

      it('supports sin() math function in constraints', () => {
        const cartridge = createTestCartridge({
          constraints: [
            { rule: 'sin(width) > 0', message: { en: 'sin must be positive' }, affects: ['width'] }
          ]
        })
        // sin(10 radians) ≈ -0.544, so this should fail
        const violations = engine.evaluateConstraints(cartridge, { width: 10, height: 25 })
        expect(violations.width).toContain('sin must be positive')

        // sin(1 radian) ≈ 0.841, so this should pass
        const passing = engine.evaluateConstraints(cartridge, { width: 1, height: 25 })
        expect(passing.width).toBeUndefined()
      })

      it('supports PI constant in constraints', () => {
        const cartridge = createTestCartridge({
          constraints: [
            { rule: 'width > PI', message: { en: 'Width must exceed PI' }, affects: ['width'] }
          ]
        })
        const violations = engine.evaluateConstraints(cartridge, { width: 3, height: 25 })
        expect(violations.width).toContain('Width must exceed PI')

        const passing = engine.evaluateConstraints(cartridge, { width: 4, height: 25 })
        expect(passing.width).toBeUndefined()
      })

      it('supports min() function with multiple args', () => {
        const cartridge = createTestCartridge({
          constraints: [
            { rule: 'min(width, height) > 5', message: { en: 'Min dim too small' }, affects: ['width', 'height'] }
          ]
        })
        const violations = engine.evaluateConstraints(cartridge, { width: 50, height: 3 })
        expect(violations.height).toContain('Min dim too small')

        const passing = engine.evaluateConstraints(cartridge, { width: 50, height: 10 })
        expect(passing.width).toBeUndefined()
      })

      it('checks a rule whose parameter name also appears inside a function name', () => {
        const cartridge = createTestCartridge({
          parameters: [{ id: 'a', type: 'slider', default: 1 }],
          constraints: [
            { rule: 'max(a, 3) <= 4', message: { en: 'a is too large' }, affects: ['a'] }
          ]
        })
        expect(engine.evaluateConstraints(cartridge, { a: 5 }).a).toEqual(['a is too large'])
        expect(engine.evaluateConstraints(cartridge, { a: 2 })).toEqual({})
      })

      it('does not blame a parameter whose name is only part of the one in the rule', () => {
        const cartridge = createTestCartridge({
          parameters: [
            { id: 'wall', type: 'slider', default: 2 },
            { id: 'wall_count', type: 'slider', default: 3 },
          ],
          constraints: [
            { rule: 'wall_count < 5', message: { en: 'Too many walls' } }
          ]
        })
        expect(engine.evaluateConstraints(cartridge, { wall: 2, wall_count: 6 })).toEqual({
          wall_count: ['Too many walls'],
        })
      })

      it('still rejects unsafe expressions like require()', () => {
        const cartridge = createTestCartridge({
          constraints: [
            { rule: 'require("fs")', affects: ['width'] }
          ]
        })
        // Should be skipped (caught by try/catch), not evaluated
        const violations = engine.evaluateConstraints(cartridge, { width: 50, height: 25 })
        expect(violations.width).toBeUndefined()
      })
    })

    describe('constraints as published manifests write them', () => {
      const tooWide = {
        expression: 'width <= height * 2',
        severity: 'error',
        message: { en: 'Too wide', es: 'Demasiado ancho' },
      } as const

      it('reads `expression`, on the parameters it names', () => {
        const cartridge = createTestCartridge({ constraints: [tooWide] })
        expect(engine.evaluateConstraints(cartridge, { width: 41, height: 20 })).toEqual({
          width: ['Too wide'],
          height: ['Too wide'],
        })
        expect(engine.evaluateConstraints(cartridge, { width: 40, height: 20 })).toEqual({})
      })

      it('prefers `expression` when an older `rule` is there too', () => {
        const cartridge = createTestCartridge({ constraints: [{ ...tooWide, rule: 'width > 1000' }] })
        expect(engine.evaluateConstraints(cartridge, { width: 40, height: 20 })).toEqual({})
      })

      it('reports on `applies_to`, and ignores an empty one', () => {
        const params = { width: 41, height: 20 }
        const listed = createTestCartridge({ constraints: [{ ...tooWide, applies_to: ['height'] }] })
        expect(Object.keys(engine.evaluateConstraints(listed, params))).toEqual(['height'])
        const empty = createTestCartridge({ constraints: [{ ...tooWide, applies_to: [] }] })
        expect(Object.keys(engine.evaluateConstraints(empty, params))).toEqual(['width', 'height'])
      })

      it('accepts a message that is plain text', () => {
        const cartridge = createTestCartridge({ constraints: [{ ...tooWide, message: 'Too wide' }] })
        expect(engine.evaluateConstraints(cartridge, { width: 41, height: 20 }).width).toEqual(['Too wide'])
      })

      it('checks a rule about a parameter that was not passed, using its default', () => {
        const cartridge = createTestCartridge({ constraints: [tooWide] })
        // height defaults to 20
        expect(engine.evaluateConstraints(cartridge, { width: 41 }).width).toEqual(['Too wide'])
        expect(engine.evaluateConstraints(cartridge, { width: 41, height: undefined }).width).toEqual(['Too wide'])
        expect(engine.evaluateConstraints(cartridge, { width: 40 })).toEqual({})
      })

      it('checks a subtraction whose value is negative', () => {
        const cartridge = createTestCartridge({
          parameters: [{ id: 'gap', type: 'slider' }, { id: 'offset', type: 'slider' }],
          constraints: [{ expression: 'gap-offset <= 4', message: { en: 'Too far' } }],
        })
        // Written into the text, this was `2--3`, which does not parse, so the rule was skipped.
        expect(engine.evaluateConstraints(cartridge, { gap: 2, offset: -3 }).gap).toEqual(['Too far'])
      })

      it('reports warnings too, unless only errors are asked for', () => {
        const cartridge = createTestCartridge({
          constraints: [
            tooWide,
            { expression: 'width < 30', severity: 'warning', message: { en: 'May sag' } },
            { expression: 'width < 35', message: { en: 'No severity' } },
          ],
        })
        const params = { width: 60, height: 20 }
        expect(engine.evaluateConstraints(cartridge, params).width).toEqual(['Too wide', 'May sag', 'No severity'])
        expect(engine.evaluateConstraints(cartridge, params, { errorsOnly: true }).width).toEqual(['Too wide'])
        expect(engine.evaluateConstraints(cartridge, { width: 101 }, { errorsOnly: true }).width)
          .toEqual(['Value must be <= 100', 'Too wide'])
      })

      // The manifest the Studio ships with, generated from the published design. A constraint
      // the SDK cannot read is skipped without a message, so check each one is really read.
      it('reads every constraint of a published design', () => {
        const file = new URL('../../../../apps/studio/src/config/fallback-manifest.json', import.meta.url)
        const cartridge: YantraCartridge = { manifest: JSON.parse(readFileSync(file, 'utf8')) }
        const constraints = cartridge.manifest.constraints || []
        expect(constraints.length).toBeGreaterThan(0)
        const defaults = engine.getDefaultParams(cartridge)
        for (const constraint of constraints) {
          const formula = constraint.expression ?? constraint.rule ?? ''
          // Make a rule the default values break: this one or its opposite. It has to be reported.
          const holds = evaluateFormula(formula, defaults)
          const broken = { ...constraint, expression: holds ? `!(${formula})` : formula }
          const violations = engine.evaluateConstraints(
            { manifest: { ...cartridge.manifest, constraints: [broken] } }, defaults
          )
          expect(Object.values(violations).flat(), formula).toContain((constraint.message as Record<string, string>).en)
        }
      })
    })
  })

  describe('render', () => {
    it('sends POST request with correct payload', async () => {
      globalThis.fetch = vi.fn().mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ url: '/renders/abc123.glb', logs: 'done' }),
      })

      const cartridge = createTestCartridge()
      const result = await engine.render(cartridge, {
        mode: 'Standard',
        params: { width: 42 },
        parts: ['body'],
      })

      expect(globalThis.fetch).toHaveBeenCalledWith(
        'http://localhost:5000/api/projects/test-project/render',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            mode: 'Standard',
            params: { width: 42 },
            parts: ['body'],
            colors: {},
          }),
        })
      )

      expect(result.url).toBe('http://localhost:5000/renders/abc123.glb')
      expect(result.logs).toBe('done')
    })

    it('throws on render failure', async () => {
      globalThis.fetch = vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
        json: () => Promise.resolve({ error: 'OpenSCAD timeout' }),
      })

      const cartridge = createTestCartridge()
      await expect(
        engine.render(cartridge, { mode: 'Standard' })
      ).rejects.toThrow('Render failed (500): OpenSCAD timeout')
    })

    it('handles json parse failure in error response', async () => {
      globalThis.fetch = vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 502,
        statusText: 'Bad Gateway',
        json: () => Promise.reject(new Error('not json')),
      })

      const cartridge = createTestCartridge()
      await expect(
        engine.render(cartridge, { mode: 'Standard' })
      ).rejects.toThrow('Render failed (502): Bad Gateway')
    })
  })
})
