import { describe, it, expect } from 'vitest'
import { assemblySteps, guideAppliesTo } from './assemblySteps'

describe('assemblySteps', () => {
  it('leaves steps in the current format alone', () => {
    const steps = [{ step: 1, label: { en: 'Place base' }, visible_parts: ['bottom'] }]
    expect(assemblySteps({ assembly_steps: steps })).toEqual(steps)
  })

  it('numbers older steps that are only their text', () => {
    expect(assemblySteps({ assembly_steps: [{ en: 'Print it', es: 'Imprime' }, 'Close it'] })).toEqual([
      { step: 1, label: { en: 'Print it', es: 'Imprime' } },
      { step: 2, label: { en: 'Close it' } },
    ])
  })

  it('has no steps without a manifest or a guide', () => {
    expect(assemblySteps(null)).toEqual([])
    expect(assemblySteps({})).toEqual([])
  })
})

describe('guideAppliesTo', () => {
  it('matches a mode by the parts its steps show', () => {
    const steps = [{ step: 1, visible_parts: ['bottom'] }]
    expect(guideAppliesTo(steps, ['bottom', 'top'])).toBe(true)
    expect(guideAppliesTo(steps, ['main'])).toBe(false)
  })

  it('applies to every mode when a step names no parts', () => {
    expect(guideAppliesTo([{ step: 1 }], ['main'])).toBe(true)
  })

  it('does not apply without steps', () => {
    expect(guideAppliesTo([], ['main'])).toBe(false)
  })
})
