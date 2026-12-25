import { describe, expect, it } from 'vitest'
import { connectionRefusal } from './graphDocument'
import verdicts from '../../test/fixtures/graph-verdicts.json'
import { validateGraph } from './graphValidation'

const graph = (nodes, more = {}) => ({ version: '1.1.0', units: 'mm', nodes, outputs: { part: nodes[nodes.length - 1].id }, ...more })
const messages = (doc) => validateGraph(doc).map((issue) => issue.message)
const outline = (id, params = {}) => ({ id, type: 'profile_circle', params })

/** One node of every new kind, wired the way each is meant to be. */
const EVERYTHING = graph([
  outline('low', { r: 8 }), outline('high', { r: 4 }), outline('top', { r: 2 }),
  { id: 'two', type: 'profile_stack', inputs: { lower: 'low', upper: 'high' }, params: { height: 10 } },
  { id: 'three', type: 'profile_stack', inputs: { lower: 'two', upper: 'top' }, params: { height: 20 } },
  { id: 'body', type: 'loft', inputs: { profile: 'three' }, params: { ruled: { expr: 'size > 3' } } },
  { id: 'wire', type: 'profile_ellipse', params: { rx: 1, ry: 0.5, x: 5 } },
  { id: 'thread', type: 'sweep_helix', inputs: { profile: 'wire' }, params: { pitch: 2, height: 10, radius: 5, left_handed: true } },
  { id: 'both', type: 'union', inputs: { a: 'body', b: 'thread' } },
  { id: 'tip', type: 'cone', params: { r1: 3, r2: 0, h: { expr: 'max(size, 2)' } } },
  { id: 'row', type: 'repeat', inputs: { shape: 'tip' }, params: { count: 4, x: { expr: 'size * i' }, angle: { expr: 'i * 90' } } },
  { id: 'slot', type: 'profile_slot', params: { length: 20, width: 5 } },
  { id: 'slanted', type: 'extrude_taper', inputs: { profile: 'slot' }, params: { height: 4, taper: 10 } },
  { id: 'path', type: 'profile_path', params: { segments: [{ to: [10, 0] }, { via: [5, { expr: 'size' }], to: [0, 0] }] } },
  { id: 'plate', type: 'extrude', inputs: { profile: 'path' }, params: { height: 2 } },
  { id: 'soft', type: 'fillet', inputs: { shape: 'plate' }, params: { radius: 0.5, edges: '%LINE', faces: '>Z', if_possible: true } },
  { id: 'all_1', type: 'union', inputs: { a: 'both', b: 'row' } },
  { id: 'all_2', type: 'union', inputs: { a: 'all_1', b: 'slanted' } },
  { id: 'all_3', type: 'union', inputs: { a: 'all_2', b: 'soft' } },
  { id: 'ring', type: 'torus' },
  { id: 'all_4', type: 'union', inputs: { a: 'all_3', b: 'ring' } },
  { id: 'limit', type: 'require', inputs: { shape: 'all_4' }, params: { when: { expr: 'size >= 2' } } },
], { parameters: { size: { default: 5 } } })

const without = (change) => {
  const doc = structuredClone(EVERYTHING)
  change((id) => doc.nodes.find((n) => n.id === id), doc)
  return doc
}

describe('the nodes the converted commons need', () => {
  it('accepts every one of them', () => {
    expect(messages(EVERYTHING)).toEqual([])
  })

  it('a loft needs a stack, and a stack goes nowhere else', () => {
    expect(messages(without((at) => { at('body').inputs.profile = 'low'; at('two').inputs.lower = 'three' }))).toEqual(
      expect.arrayContaining([expect.stringMatching(/low is a single outline/)]),
    )
    expect(messages(without((at) => { at('plate').inputs.profile = 'three'; at('body').inputs.profile = 'path' }))).toEqual(
      expect.arrayContaining([expect.stringMatching(/three is several outlines/)]),
    )
    expect(connectionRefusal(EVERYTHING, 'two', 'upper', 'three')).toEqual({ reason: 'loop' })
    expect(connectionRefusal(EVERYTHING, 'three', 'upper', 'two')).toEqual({ reason: 'stack_only' })
    expect(connectionRefusal(EVERYTHING, 'body', 'profile', 'slot')).toEqual({ reason: 'stack_needed' })
    expect(connectionRefusal(EVERYTHING, 'three', 'lower', 'two')).toBeNull()
  })

  it('names the number of a path that is wrong, and points at it', () => {
    const doc = without((at) => { at('path').params.segments[1].via[1] = { expr: 'depth' } })
    expect(validateGraph(doc)).toEqual([
      expect.objectContaining({
        message: 'Pieces, piece 2 passes through Y: the formula reads depth, which this graph does not declare',
        nodeId: 'path', param: 'segments', at: [1, 'via', 1],
      }),
    ])
  })

  it('refuses an arc whose three points are in one line', () => {
    expect(messages(without((at) => { at('path').params.segments[1].via = [5, 0]; at('tip').params.h = { expr: 'size' } }))).toEqual([
      expect.stringMatching(/piece 2 is an arc, but its three points are in one line/),
    ])
  })

  it('a rule may read i, and nothing else may', () => {
    expect(messages(without((at) => { at('tip').params.h = { expr: 'size + i' } }))).toEqual([
      'Height: the formula reads i, which this graph does not declare',
    ])
  })

  it('tries a rule for every copy, and says which copy fails', () => {
    expect(messages(without((at) => { at('row').params.y = { expr: 'sqrt(2 - i)' } }))).toEqual([
      'Move in Y: copy 4: the formula does not give a number here',
    ])
    expect(messages(without((at) => { at('row').params.y = { expr: '1 / (i - 4)' } }))).toEqual([])
  })

  it('does not take one formula for a whole path', () => {
    expect(messages(without((at) => { at('path').params.segments = { expr: 'size' } }))).toEqual([
      expect.stringMatching(/does not take one formula for the whole list/),
    ])
  })
})

describe('what these settings do not build', () => {
  const choice = (when) => graph([
    { id: 'plain', type: 'box' },
    { id: 'drill', type: 'cylinder', params: { r: { expr: '10 / hole' } } },
    { id: 'drilled', type: 'cut', inputs: { a: 'plain', b: 'drill' } },
    { id: 'pick', type: 'select', inputs: { if_true: 'drilled', if_false: 'plain' }, params: { when: { expr: when } } },
  ], { parameters: { hole: { default: 0 } } })

  it('may hold a formula that has no value, as in the engine', () => {
    expect(messages(choice('hole > 0'))).toEqual([])
    expect(messages(choice('hole >= 0'))).toEqual(['Radius: the formula divides by zero'])
  })

  it('must still be written correctly', () => {
    const doc = choice('hole > 0')
    doc.nodes[1].params.r = { expr: '10 /' }
    expect(messages(doc)).toEqual(['Radius: a value is missing'])
  })
})

describe('one problem is said once', () => {
  it('when many formulas read a value that has none', () => {
    const doc = graph([{ id: 'b', type: 'box', params: { w: { expr: 'wall' }, d: { expr: 'wall * 2' } } }], {
      parameters: { size: { default: 1 } },
      derived: [{ id: 'wall', expr: 'size / 0' }, { id: 'gap', expr: 'wall + 1' }],
    })
    doc.nodes[0].params.h = { expr: 'gap' }
    expect(messages(doc)).toEqual(['wall: the formula divides by zero'])
  })
})

describe('the engine and the Studio refuse the same graphs', () => {
  const put = (doc, path, value) => {
    const way = path.slice(0, -1)
    let at = doc
    for (const step of way) { at[step] ??= {}; at = at[step] }
    at[path[path.length - 1]] = value
  }
  // The engine only finds these when it builds the model with these settings.
  const atRender = /graph\.formula\.(zero|missing)|graph\.wrong\.(not_finite|flat_arc|turn)|graph\.issue\.revolve_reach/

  it('accepts the graph the changes are made to', () => {
    expect(messages(verdicts.base)).toEqual([])
  })

  it.each(verdicts.changes.map(([path, value, accepted]) => [`${path.join('.')} = ${JSON.stringify(value)}`, path, value, accepted]))('%s', (_name, path, value, accepted) => {
    const doc = structuredClone(verdicts.base)
    put(doc, path, structuredClone(value))
    const refusals = validateGraph(doc).filter((issue) => !atRender.test(JSON.stringify(issue.said)))
    expect({ accepted: refusals.length === 0, why: refusals.map((i) => i.message) }).toEqual({ accepted, why: accepted ? [] : expect.any(Array) })
  })
})
