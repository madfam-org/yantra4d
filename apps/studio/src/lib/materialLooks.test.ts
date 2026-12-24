import { describe, it, expect } from 'vitest'
import { defaultLooks, isMaterialLook, parseSavedLooks, partGrain } from './materialLooks'

describe('defaultLooks', () => {
  it('shows the real-world material the manifest names', () => {
    expect(defaultLooks([{ id: 'frame_assembly', look: 'wood' }, { id: 'glazing', look: 'clear' }]))
      .toEqual({ frame_assembly: 'wood', glazing: 'clear' })
  })

  it('shows printed plastic wherever nobody has chosen', () => {
    expect(defaultLooks([{ id: 'plate' }, { id: 'constructor' }])).toEqual({ plate: 'print', constructor: 'print' })
    expect(defaultLooks(null)).toEqual({})
  })

  it.each(['lava', 'toString', '', 3, null])('shows printed plastic for a look it does not know (%j)', (look) => {
    expect(defaultLooks([{ id: 'plate', look }])).toEqual({ plate: 'print' })
  })

  it('reads the older glass flag as the clear look, unless the part names a look', () => {
    expect(defaultLooks([{ id: 'slides', glass: true }, { id: 'rack', glass: 'yes' }, { id: 'jar', glass: true, look: 'metal' }]))
      .toEqual({ slides: 'clear', rack: 'print', jar: 'metal' })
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

it('turns the grain only for a part that says it is a frame', () => {
  const parts = [{ id: 'frame_assembly', look: 'wood', look_grain: 'frame' }, { id: 'back_panel', look: 'wood' }, { id: 'odd', look_grain: 'spiral' }]
  expect(partGrain(parts, 'frame_assembly')).toBe('frame')
  expect(partGrain(parts, 'back_panel')).toBe('longest')
  expect(partGrain(parts, 'odd')).toBe('longest')
  expect(partGrain(undefined, 'frame_assembly')).toBe('longest')
})
