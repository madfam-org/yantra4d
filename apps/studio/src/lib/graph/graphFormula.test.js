import { describe, expect, it } from 'vitest'
import table from '../../test/fixtures/graph-formulas.json'
import { evaluateSafeFormula } from '../safeFormula'
import {
  FORMULA_FUNCTIONS,
  evaluateFormula,
  namesIn,
  parseFormula,
  readComparisons,
  readFormula,
  readSteps,
  sayFormula,
  writeComparisons,
  writeSteps,
} from './graphFormula'

const NON_FINITE = { nan: NaN, inf: Infinity, '-inf': -Infinity }

function outcome(source) {
  try {
    return evaluateFormula(source, table.scope)
  } catch (error) {
    if (error.name !== 'FormulaError') throw error
    return 'error'
  }
}

const codeOf = (source, scope = {}) => {
  try {
    evaluateFormula(source, scope)
    return null
  } catch (error) {
    return error.code
  }
}

describe('graph formulas against the Python engine', () => {
  it.each(table.formulas)('%s', (source, expected) => {
    const got = outcome(source)
    if (typeof expected === 'number') {
      expect(typeof got).toBe('number')
      // The two languages may differ in the last bit of a transcendental function, never more.
      expect(Math.abs(got - expected)).toBeLessThanOrEqual(Math.abs(expected) * 1e-15)
    } else {
      expect(got).toBe(NON_FINITE[expected] ?? expected)
    }
  })

  it('covers every function the engine has', () => {
    const called = new Set(table.formulas.filter(([, value]) => value !== 'error')
      .flatMap(([source]) => [...source.matchAll(/([a-z0-9]+)\s*\(/g)].map((match) => match[1])))
    expect(Object.keys(FORMULA_FUNCTIONS).filter((name) => !called.has(name))).toEqual([])
  })
})

describe('the manifest constraint dialect', () => {
  it.each(Object.keys(FORMULA_FUNCTIONS))('still refuses %s(…)', (name) => {
    const values = Array.from({ length: FORMULA_FUNCTIONS[name][0] }, () => '1').join(', ')
    expect(() => evaluateSafeFormula(`${name}(${values})`, {})).toThrow()
  })
})

describe('why a formula is refused', () => {
  it.each([
    ['9'.repeat(257), 'too_long'], ['1 @ 2', 'token'], ['!'.repeat(129) + '1', 'too_many'], ['1 2', 'trailing'],
    ['1 ? 2', 'otherwise'], ['foo(1)', 'function'], ['sin(1, 2)', 'takes_one'], ['pow(1)', 'takes_two'], ['min(1)', 'takes_range'], ['(1', 'parenthesis'],
    ['1 +', 'value'], ['-'.repeat(76) + '1', 'too_deep'], ['size', 'missing'], ['1 / 0', 'zero'],
  ])('says why for %.24s', (source, code) => {
    expect(codeOf(source)).toBe(code)
  })
})

describe('names', () => {
  it('does not take a function for a setting, and does take a setting called like one', () => {
    expect([...namesIn(parseFormula('max(size, min (wall, 2)) + min'))]).toEqual(['size', 'wall', 'min'])
  })
})

describe('a value that grows by a step', () => {
  it.each([
    ['i * 10', { first: '0', step: '10' }],
    ['10 * i', { first: '0', step: '10' }],
    ['i', { first: '0', step: '1' }],
    ['5 + i * pitch', { first: '5', step: 'pitch' }],
    ['(gap + 1) * i + (start - 2)', { first: 'start - 2', step: 'gap + 1' }],
  ])('reads %s', (source, steps) => {
    expect(readSteps(source)).toEqual(steps)
    const written = writeSteps(steps)
    for (const i of [0, 1, 7]) {
      const scope = { i, pitch: 3, gap: 1.5, start: 9 }
      expect(evaluateFormula(written, scope)).toBe(evaluateFormula(source, scope))
    }
  })

  it.each(['i * i', '5 - i * 2', 'size', 'i > 2 ? 1 : 0', '5 + i / 2', '1 +'])('leaves %s as a formula', (source) => {
    expect(readSteps(source)).toBeNull()
  })
})

describe('a condition as rows', () => {
  it('reads comparisons that must all hold, and writes them back', () => {
    const rows = [{ left: 'size', sign: '>=', right: 'wall * 2' }, { left: 'hole', sign: '!=', right: '0' }]
    expect(readComparisons('(size >= wall * 2) && hole !== 0')).toEqual(rows)
    expect(readComparisons(writeComparisons(rows))).toEqual(rows)
  })

  it('keeps a side that holds a choice together', () => {
    expect(writeComparisons([{ left: 'a > 1 ? 2 : 3', sign: '<', right: 'b' }])).toBe('(a > 1 ? 2 : 3) < b')
  })

  it('reads a name that has to be on or off', () => {
    const rows = [{ left: 'lid', sign: 'on', right: '' }, { left: 'open', sign: 'off', right: '' }]
    expect(readComparisons('lid && !(open)')).toEqual(rows)
    expect(writeComparisons(rows)).toBe('lid && !open')
  })

  it.each(['size + 1', 'a > 1 || b > 1', '!(a > 1)', '1 < a < 3', 'a >'])('leaves %s as a formula', (source) => {
    expect(readComparisons(source)).toBeNull()
  })
})

describe('a formula in words', () => {
  const words = {
    nameOf: (name) => ({ size: 'Size', wall: 'Wall' })[name] ?? name,
    number: (value) => String(value),
    and: 'and',
    or: 'or',
    not: (of) => `not ${of}`,
    choose: (when, yes, no) => `${yes} if ${when}, otherwise ${no}`,
  }

  it.each([
    ['size >= 19.2 && wall < 4', 'Size ≥ 19.2 and Wall < 4'],
    ['(size * (2)) - (-4)', '(Size × 2) − −4'],
    ['max(size, wall) != 3', 'max(Size, Wall) ≠ 3'],
    ['size > 3 ? wall : 2', 'Wall if Size > 3, otherwise 2'],
  ])('%s', (source, said) => {
    expect(sayFormula(readFormula(source), words)).toBe(said)
  })

  it('says an option by its name', () => {
    const optionOf = (name, value) => (name === 'size' && value === 2 ? 'Large' : null)
    expect(sayFormula(readFormula('size == 2 && wall == 2'), { ...words, optionOf })).toBe('Size = Large and Wall = 2')
  })
})
