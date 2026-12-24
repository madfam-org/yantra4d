import { describe, it, expect } from 'vitest'
import { evaluateFormula } from '../formula'
import { evaluateSafeFormula } from '../../../../apps/studio/src/lib/safeFormula'

const params = {
  a: 5, b: -3, zero: 0, half: 0.5, on: true, off: false, text: '4', word: 'pla', blank: '', floor: 2,
}

/** The value, or 'throws': both evaluators must also refuse the same formulas. */
function outcome(evaluate: (source: string, params: Record<string, unknown>) => unknown, source: string) {
  try {
    return evaluate(source, params)
  } catch {
    return 'throws'
  }
}

describe('evaluateFormula', () => {
  // The Studio's evaluator is the reference: a design must not be valid in one and not in the other.
  it.each([
    'a + b * 2', 'a-b', 'a - -b', '-a + 10', '+a', '(a + b) * 2', 'a / 2', 'a % 3', '10 - 4 - 3', '.5 * a', '2. + a',
    'a > b', 'a >= 5', 'a < 5', 'a <= 5', 'a == 5', 'a === 5', 'a != 5', 'a !== 5', 'text == 4', 'on == 1', 'on == on',
    'on && off', 'on || off', 'a && b', 'zero || off', '!on', '!!a', '!on || a > 3 && b < 0',
    'on ? a : b', 'off ? a : on ? b : zero', '(a > 0 ? a : b) >= 2 * b + 2', 'floor > 1.5', 'a > floor',
    'a / zero', 'a % zero', 'missing > 1', 'word > 1', 'blank > 1', 'a >', '(a', 'a)', 'a b', 'a ? b', 'a ? b :', '', ' ',
    'a = 5', 'a & b', 'a ** 2', '"x" == "x"', 'a.b', 'a[0]', '1e3', 'constructor', '__proto__', 'toString > 1',
    `${'1+'.repeat(60)}1`, `${'1+'.repeat(64)}1`, `a > 1${' '.repeat(300)}`,
  ])('agrees with the Studio on %j', (source) => {
    expect(outcome(evaluateFormula, source)).toEqual(outcome(evaluateSafeFormula, source))
  })

  it.each<[string, number | boolean]>([
    ['max(a, 3)', 5], ['min(a, b, 1)', -3], ['pow(a, 2) - 1', 24], ['abs(b)', 3], ['sqrt(a * a) == a', true],
    ['round(2.6) + ceil(2.1) + floor(2.9)', 8], ['cos(0) + sin(0) + tan(0)', 1], ['PI > 3 && E < 3', true],
    ['true || false', true],
  ])('evaluates the SDK\'s own %s', (source, expected) => {
    expect(evaluateFormula(source, params)).toBe(expected)
  })

  it('keeps a parameter apart from the function of the same name', () => {
    expect(evaluateFormula('floor + floor(half)', params)).toBe(2)
  })

  it.each(['require("fs")', 'constructor(1)', 'max()', 'max(1,', 'word(1)', 'a; b', 'a => 1'])('refuses %s', (source) => {
    expect(() => evaluateFormula(source, params)).toThrow()
  })
})
