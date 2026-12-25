import { describe, it, expect } from 'vitest'
import { clearPositions, connectionRefusal, freezePositions } from './graphDocument'

const DOC = {
  version: '1.0.0',
  nodes: [
    { id: 'outline', type: 'profile_circle' },
    { id: 'plate', type: 'extrude', inputs: { profile: 'outline' } },
    { id: 'other', type: 'extrude' },
    { id: 'moved', type: 'translate', inputs: { shape: 'plate' }, meta: { label: 'Moved' } },
  ],
  outputs: { part: 'moved' },
}

describe('stored places', () => {
  it('freezes every card where it is drawn, and forgets them again without a trace', () => {
    const frozen = freezePositions(DOC, new Map([['outline', { x: 1.4, y: 2 }], ['moved', { x: 5, y: 6 }]]))
    expect(frozen.nodes[0].meta).toEqual({ position: { x: 1, y: 2 } })
    expect(frozen.nodes[3].meta).toEqual({ label: 'Moved', position: { x: 5, y: 6 } })
    expect(clearPositions(frozen)).toEqual(DOC)
  })
})

describe('connectionRefusal', () => {
  it('is null for a connection that works', () => {
    expect(connectionRefusal(DOC, 'moved', 'shape', 'plate')).toBeNull()
  })

  it('tells the reasons apart', () => {
    expect(connectionRefusal(DOC, 'other', 'profile', 'ghost')).toEqual({ reason: 'no_node', id: 'ghost' })
    expect(connectionRefusal(DOC, 'moved', 'shape', 'outline')).toEqual({ reason: 'kind', socket: 'shape', needed: 'solid', given: 'profile' })
    expect(connectionRefusal({ ...DOC, nodes: [...DOC.nodes, { id: 'turn', type: 'rotate', inputs: { shape: 'moved' } }] }, 'moved', 'shape', 'turn')).toEqual({ reason: 'loop' })
    expect(connectionRefusal(DOC, 'other', 'profile', 'outline')).toEqual({ reason: 'outline_used', other: 'plate' })
  })
})
