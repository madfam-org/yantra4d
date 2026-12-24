import { describe, it, expect } from 'vitest'
import { defaultLooks, isMaterialLook, parseSavedLooks, partGrain } from './materialLooks'

describe('defaultLooks', () => {
  it('shows the real-world material where somebody chose one, for the parts the manifest has', () => {
    const parts = [{ id: 'frame_assembly' }, { id: 'glazing' }]
    expect(defaultLooks('framing-hyperobject', parts)).toEqual({ frame_assembly: 'wood', glazing: 'clear' })
  })

  it('shows printed plastic wherever nobody has chosen', () => {
    expect(defaultLooks('some-other-cartridge', [{ id: 'frame_assembly' }, { id: 'constructor' }]))
      .toEqual({ frame_assembly: 'print', constructor: 'print' })
    expect(defaultLooks('framing-hyperobject', [{ id: 'new_part' }])).toEqual({ new_part: 'print' })
    expect(defaultLooks(null, null)).toEqual({})
  })

  it('reads the manifest\'s glass flag as the clear look', () => {
    expect(defaultLooks('custom-msh', [{ id: 'slides', glass: true }, { id: 'rack', glass: 'yes' }])).toEqual({ slides: 'clear', rack: 'print' })
  })
})

describe('parseSavedLooks', () => {
  it('keeps the looks this build knows', () => {
    expect(parseSavedLooks({ a: 'wood', b: 'lava', c: 3, d: 'plain' })).toEqual({ a: 'wood', d: 'plain' })
  })

  it.each([null, undefined, 'wood', ['wood'], 4])('reads %j as no choice', (value) => {
    expect(parseSavedLooks(value)).toEqual({})
  })
})

it('knows its own looks', () => {
  expect(isMaterialLook('metal')).toBe(true)
  expect(isMaterialLook('toString')).toBe(false)
})

it('turns the grain only for the picture frame', () => {
  expect(partGrain('framing-hyperobject', 'frame_assembly')).toBe('frame')
  expect(partGrain('framing-hyperobject', 'back_panel')).toBe('longest')
  expect(partGrain(undefined, 'frame_assembly')).toBe('longest')
})
