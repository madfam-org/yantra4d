import { describe, it, expect } from 'vitest'
import * as Doc from './graphDocument'
import * as Validation from './graphValidation'
import { english } from './graphWords'

const G = { ...Doc, ...Validation }

/** A small valid graph: a plate with a bore, chamfered. */
function makeDoc() {
  return {
    version: '1.0.0',
    units: 'mm',
    nodes: [
      { id: 'base', type: 'box', params: { w: 60, d: 40, h: 8 } },
      { id: 'bore', type: 'cylinder', params: { r: 3, h: 40 } },
      { id: 'body', type: 'cut', inputs: { a: 'base', b: 'bore' } },
      { id: 'soft', type: 'chamfer', inputs: { shape: 'body' }, params: { edges: '|Z', distance: 1 } },
    ],
    outputs: { part: 'soft' },
  }
}

describe('node catalog', () => {
  it('carries the whole server vocabulary', () => {
    const names = G.nodeTypeNames()
    expect(names).toContain('box')
    expect(names).toContain('extrude')
    expect(names).toContain('pattern_polar')
    expect(names.length).toBeGreaterThanOrEqual(19)
  })

  it('splits producers by output type', () => {
    expect(G.nodeTypesByOutput('profile')).toEqual([
      'profile_circle',
      'profile_ellipse',
      'profile_gear',
      'profile_path',
      'profile_polygon',
      'profile_polyline',
      'profile_rect',
      'profile_series',
      'profile_slot',
      'profile_stack',
    ])
    expect(G.nodeTypesByOutput('solid')).toContain('box')
    expect(G.nodeTypesByOutput('solid')).not.toContain('profile_rect')
  })

  it('exposes the server limits rather than hardcoding them', () => {
    expect(G.LIMITS.max_pattern_count).toBe(200)
    expect(G.LIMITS.max_nodes).toBe(500)
  })

  it('marks structural params as not bindable', () => {
    expect(G.NODE_TYPES.profile_rect.params.plane.bindable).toBe(false)
    expect(G.NODE_TYPES.profile_rect.params.w.bindable).toBe(true)
    expect(G.NODE_TYPES.pattern_linear.params.count.bindable).toBe(true)
  })

  it('supplies defaults straight from the server', () => {
    expect(G.defaultParams('box')).toEqual({ w: 10, d: 10, h: 10 })
    expect(G.defaultParams('nope')).toEqual({})
  })
})

describe('validateGraph', () => {
  it('accepts a good document', () => {
    expect(G.validateGraph(makeDoc())).toEqual([])
  })

  it.each([null, 'text', 42, []])('rejects non-object document %s', (bad) => {
    expect(G.validateGraph(bad)[0].message).toMatch(/JSON object/)
  })

  it.each(['2.0.0', '0.9', 'one', undefined])('rejects version %s', (version) => {
    const issues = G.validateGraph({ ...makeDoc(), version })
    expect(issues.some((i) => /version/.test(i.message))).toBe(true)
  })

  it('rejects non-millimetre units', () => {
    const issues = G.validateGraph({ ...makeDoc(), units: 'in' })
    expect(issues.some((i) => /millimetre/.test(i.message))).toBe(true)
  })

  it('requires at least one node', () => {
    expect(G.validateGraph({ ...makeDoc(), nodes: [] })[0].message).toMatch(/at least one node/)
    expect(G.validateGraph({ ...makeDoc(), nodes: 'x' })[0].message).toBeTruthy()
  })

  it('flags too many nodes', () => {
    const nodes = Array.from({ length: 501 }, (_, i) => ({ id: `n${i}`, type: 'box' }))
    const issues = G.validateGraph({ ...makeDoc(), nodes, outputs: { part: 'n0' } })
    expect(issues.some((i) => /Too many nodes/.test(i.message))).toBe(true)
  })

  it.each(['1bad', 'a-b', '', null])('rejects node id %s', (id) => {
    const doc = makeDoc()
    doc.nodes.push({ id, type: 'box' })
    expect(G.validateGraph(doc).some((i) => /must start with a letter/.test(i.message))).toBe(true)
  })

  it('rejects duplicate ids', () => {
    const doc = makeDoc()
    doc.nodes.push({ id: 'base', type: 'sphere' })
    expect(G.validateGraph(doc).some((i) => /Two nodes have the id/.test(i.message))).toBe(true)
  })

  it('rejects unknown node types and unknown params', () => {
    const doc = makeDoc()
    doc.nodes.push({ id: 'weird', type: 'unknown_solid_type' })
    doc.nodes[0].params.radius = 5
    const issues = G.validateGraph(doc)
    expect(issues.some((i) => /node type/.test(i.message))).toBe(true)
    expect(issues.some((i) => /has no setting “radius”/.test(i.message))).toBe(true)
  })

  it('reports missing and unexpected inputs', () => {
    const doc = makeDoc()
    doc.nodes[2].inputs = { a: 'base', c: 'bore' }
    const issues = G.validateGraph(doc)
    expect(issues.some((i) => /“Take away” is not connected/.test(i.message))).toBe(true)
    expect(issues.some((i) => /has no input “c”/.test(i.message))).toBe(true)
  })

  it('rejects a self-referencing input', () => {
    const doc = makeDoc()
    doc.nodes[3].inputs.shape = 'soft'
    expect(G.validateGraph(doc).some((i) => /connected to the node itself/.test(i.message))).toBe(true)
  })

  it('rejects a dangling reference', () => {
    const doc = makeDoc()
    doc.nodes[3].inputs.shape = 'ghost'
    expect(G.validateGraph(doc).some((i) => /ghost, which does not exist/.test(i.message))).toBe(true)
  })

  it('rejects a profile where a solid belongs, and vice versa', () => {
    const solidIntoExtrude = {
      version: '1.0.0',
      nodes: [
        { id: 'b', type: 'box' },
        { id: 'e', type: 'extrude', inputs: { profile: 'b' } },
      ],
      outputs: { part: 'e' },
    }
    expect(
      G.validateGraph(solidIntoExtrude).some((i) => /needs a flat outline.*gives a solid/.test(i.message)),
    ).toBe(true)

    const profileIntoCut = {
      version: '1.0.0',
      nodes: [
        { id: 'p', type: 'profile_rect' },
        { id: 'b', type: 'box' },
        { id: 'c', type: 'cut', inputs: { a: 'b', b: 'p' } },
      ],
      outputs: { part: 'c' },
    }
    expect(
      G.validateGraph(profileIntoCut).some((i) => /needs a solid.*gives a flat outline/.test(i.message)),
    ).toBe(true)
  })

  it('reports a cycle with the nodes involved', () => {
    const doc = {
      version: '1.0.0',
      nodes: [
        { id: 'a', type: 'translate', inputs: { shape: 'b' } },
        { id: 'b', type: 'translate', inputs: { shape: 'a' } },
      ],
      outputs: { part: 'a' },
    }
    const issue = G.validateGraph(doc).find((i) => /loop/.test(i.message))
    expect(issue.message).toMatch(/a/)
    expect(issue.message).toMatch(/b/)
  })

  it('requires outputs, and requires them to be solids', () => {
    expect(G.validateGraph({ ...makeDoc(), outputs: {} }).some((i) => /at least one finished part/.test(i.message))).toBe(true)
    expect(G.validateGraph({ ...makeDoc(), outputs: null }).some((i) => /at least one finished part/.test(i.message))).toBe(true)

    const doc = makeDoc()
    doc.nodes.push({ id: 'sketch', type: 'profile_rect' })
    doc.outputs.flat = 'sketch'
    expect(G.validateGraph(doc).some((i) => /Extrude it into a solid/.test(i.message))).toBe(true)

    doc.outputs.flat = 'missing'
    expect(G.validateGraph(doc).some((i) => /missing, which does not exist/.test(i.message))).toBe(true)
  })

  it('flags too many outputs', () => {
    const doc = makeDoc()
    for (let i = 0; i < 51; i += 1) doc.outputs[`p${i}`] = 'soft'
    expect(G.validateGraph(doc).some((i) => /Too many finished parts/.test(i.message))).toBe(true)
  })
})

describe('graph traversal', () => {
  it('orders nodes after their dependencies', () => {
    const order = G.topologicalOrder(makeDoc().nodes)
    expect(order.indexOf('base')).toBeLessThan(order.indexOf('body'))
    expect(order.indexOf('bore')).toBeLessThan(order.indexOf('body'))
    expect(order.indexOf('body')).toBeLessThan(order.indexOf('soft'))
  })

  it('returns null for a cyclic graph', () => {
    const nodes = [
      { id: 'a', type: 'translate', inputs: { shape: 'b' } },
      { id: 'b', type: 'translate', inputs: { shape: 'a' } },
    ]
    expect(G.topologicalOrder(nodes)).toBeNull()
  })

  it('finds every distinct cycle once', () => {
    const nodes = [
      { id: 'a', type: 'translate', inputs: { shape: 'b' } },
      { id: 'b', type: 'translate', inputs: { shape: 'a' } },
      { id: 'c', type: 'translate', inputs: { shape: 'd' } },
      { id: 'd', type: 'translate', inputs: { shape: 'c' } },
      { id: 'lone', type: 'box' },
    ]
    expect(G.findCycles(nodes)).toHaveLength(2)
  })

  it('survives a deep chain without blowing the stack', () => {
    const nodes = [{ id: 'n0', type: 'box' }]
    for (let i = 1; i < 400; i += 1) {
      nodes.push({ id: `n${i}`, type: 'translate', inputs: { shape: `n${i - 1}` } })
    }
    expect(G.findCycles(nodes)).toEqual([])
    expect(G.topologicalOrder(nodes)).toHaveLength(400)
  })

  it('assigns depth 0 to sources and one past the deepest input otherwise', () => {
    const depth = G.dependencyDepth(makeDoc().nodes)
    expect(depth.get('base')).toBe(0)
    expect(depth.get('bore')).toBe(0)
    expect(depth.get('body')).toBe(1)
    expect(depth.get('soft')).toBe(2)
  })

  it('has no depth for a cyclic graph', () => {
    const nodes = [
      { id: 'a', type: 'translate', inputs: { shape: 'b' } },
      { id: 'b', type: 'translate', inputs: { shape: 'a' } },
    ]
    expect(G.dependencyDepth(nodes)).toBeNull()
  })

  it('ignores inputs pointing outside the graph when computing depth', () => {
    const nodes = [{ id: 'a', type: 'translate', inputs: { shape: 'ghost' } }]
    expect(G.dependencyDepth(nodes).get('a')).toBe(0)
  })

  it('collects downstream nodes', () => {
    const down = G.downstreamOf(makeDoc().nodes, 'base')
    expect([...down].sort()).toEqual(['base', 'body', 'soft'])
    expect(G.downstreamOf(makeDoc().nodes, 'soft')).toEqual(new Set(['soft']))
  })

  it('generates unused node ids', () => {
    const nodes = [{ id: 'box_1', type: 'box' }]
    expect(G.uniqueNodeId(nodes, 'box')).toBe('box_2')
    expect(G.uniqueNodeId([], 'profile_rect')).toBe('profile_rect_1')
  })
})

describe('edits', () => {
  it('adds a node with server defaults and leaves the original untouched', () => {
    const doc = makeDoc()
    const next = G.addNode(doc, 'sphere')
    expect(doc.nodes).toHaveLength(4)
    expect(next.nodes).toHaveLength(5)
    expect(next.nodes[4]).toMatchObject({ type: 'sphere', params: { r: 5 } })
    expect(next.nodes[4].inputs).toBeUndefined()
  })

  it('gives a node with sockets an inputs map', () => {
    expect(G.addNode(makeDoc(), 'union').nodes.at(-1).inputs).toEqual({})
  })

  it('connects a loft to a stack of profiles, as accepted by the editor API', () => {
    let doc = { ...G.emptyGraph(), version: '1.1.0' }
    doc = G.setNodeParam(G.addNode(doc, 'profile_circle', 'wide'), 'wide', 'r', 6)
    doc = G.setNodeParam(G.addNode(doc, 'profile_circle', 'narrow'), 'narrow', 'r', 3)
    doc = G.addNode(doc, 'profile_stack', 'sections')
    doc = G.connect(doc, 'sections', 'lower', 'wide')
    doc = G.connect(doc, 'sections', 'upper', 'narrow')
    doc = G.addNode(doc, 'loft', 'body')
    doc = G.connect(doc, 'body', 'profile', 'sections')
    doc = G.setOutput(doc, 'part', 'body')
    expect(doc.nodes.at(-1)).toMatchObject({ type: 'loft', inputs: { profile: 'sections' } })
    expect(G.validateGraph(doc)).toEqual([])
  })

  it('refuses an unknown type', () => {
    expect(() => G.addNode(makeDoc(), 'unknown_solid_type')).toThrow(/Unknown node type/)
  })

  it('removes a node and every reference to it', () => {
    const next = G.removeNode(makeDoc(), 'bore')
    expect(next.nodes.find((n) => n.id === 'bore')).toBeUndefined()
    expect(next.nodes.find((n) => n.id === 'body').inputs).toEqual({ a: 'base' })
  })

  it('drops outputs pointing at a removed node', () => {
    expect(G.removeNode(makeDoc(), 'soft').outputs).toEqual({})
  })

  it('leaves untouched nodes identical when removing', () => {
    const doc = makeDoc()
    const next = G.removeNode(doc, 'soft')
    expect(next.nodes[0]).toBe(doc.nodes[0])
  })

  it('sets a param', () => {
    const next = G.setNodeParam(makeDoc(), 'base', 'w', 99)
    expect(next.nodes[0].params.w).toBe(99)
    expect(next.nodes[0].params.d).toBe(40)
  })

  it('sets a param on a node that had none', () => {
    const doc = { ...makeDoc(), nodes: [{ id: 'b', type: 'box' }], outputs: { p: 'b' } }
    expect(G.setNodeParam(doc, 'b', 'w', 5).nodes[0].params).toEqual({ w: 5 })
  })

  it('connects a valid pair', () => {
    const doc = G.disconnect(makeDoc(), 'soft', 'shape')
    const next = G.connect(doc, 'soft', 'shape', 'base')
    expect(next.nodes.find((n) => n.id === 'soft').inputs.shape).toBe('base')
  })

  it('refuses a connection that would loop', () => {
    expect(() => G.connect(makeDoc(), 'base', 'shape', 'soft')).toThrow(/no_socket/)
    const doc = {
      version: '1.0.0',
      nodes: [
        { id: 'a', type: 'box' },
        { id: 'b', type: 'translate', inputs: { shape: 'a' } },
        { id: 'c', type: 'translate', inputs: { shape: 'b' } },
      ],
      outputs: { part: 'c' },
    }
    expect(() => G.connect(doc, 'b', 'shape', 'c')).toThrow(/loop/)
  })

  it('refuses a socket type mismatch', () => {
    const doc = {
      version: '1.0.0',
      nodes: [
        { id: 'b', type: 'box' },
        { id: 'e', type: 'extrude', inputs: {} },
      ],
      outputs: { part: 'e' },
    }
    expect(() => G.connect(doc, 'e', 'profile', 'b')).toThrow(/kind/)
  })

  it('refuses unknown nodes and sockets', () => {
    expect(() => G.connect(makeDoc(), 'ghost', 'shape', 'base')).toThrow(/no_node/)
    expect(() => G.connect(makeDoc(), 'soft', 'nope', 'base')).toThrow(/no_socket/)
    expect(() => G.connect(makeDoc(), 'soft', 'shape', 'ghost')).toThrow(/no_node/)
  })

  it('disconnects a socket, and ignores nodes without inputs', () => {
    const next = G.disconnect(makeDoc(), 'soft', 'shape')
    expect(next.nodes.find((n) => n.id === 'soft').inputs).toEqual({})
    expect(G.disconnect(makeDoc(), 'base', 'shape').nodes[0]).toEqual(makeDoc().nodes[0])
  })

  it('sets an output', () => {
    expect(G.setOutput(makeDoc(), 'extra', 'body').outputs).toEqual({ part: 'soft', extra: 'body' })
  })
})

describe('serialization', () => {
  it('round-trips', () => {
    const doc = makeDoc()
    expect(G.parseGraph(G.serializeGraph(doc))).toEqual(doc)
  })

  it('ends the file with a newline', () => {
    expect(G.serializeGraph(makeDoc()).endsWith('\n')).toBe(true)
  })

  it('explains malformed JSON', () => {
    expect(() => G.parseGraph('{nope')).toThrow(/not valid JSON/)
  })

  it('lists every problem, not just the first', () => {
    const doc = makeDoc()
    doc.version = '3.0'
    doc.nodes[3].inputs.shape = 'ghost'
    let message = ''
    try {
      G.parseGraph(JSON.stringify(doc))
    } catch (err) {
      message = err.message
    }
    expect(message).toMatch(/2 problems/)
    expect(message).toMatch(/version/)
    expect(message).toMatch(/ghost/)
  })

  it('uses the singular for one problem', () => {
    expect(() => G.parseGraph(JSON.stringify({ ...makeDoc(), version: '3.0' }))).toThrow(/1 problem:/)
  })

  it('starts an empty graph that is editable into a valid one', () => {
    const empty = G.emptyGraph()
    expect(G.validateGraph(empty).some((i) => /at least one node/.test(i.message))).toBe(true)
    const built = G.setOutput(G.addNode(empty, 'box', 'plate'), 'part', 'plate')
    expect(G.validateGraph(built)).toEqual([])
  })
})

describe('param values (the checks the server makes before it emits a literal)', () => {
  it('knows which params take expressions from the catalog alone', () => {
    expect(G.paramSpec('box', 'w')).toMatchObject({ kind: 'float' })
    expect(G.paramSpec('box', 'nope')).toBeUndefined()
    expect(G.isExpressible('box', 'w')).toBe(G.NODE_TYPES.box.params.w.expr === true)
    expect(G.isExpressible('ghost', 'w')).toBe(false)
  })

  it('recognises an expression value and nothing else', () => {
    expect(G.isExpressionValue({ expr: 'a + 1' })).toBe(true)
    expect(G.isExpressionValue({ expr: 3 })).toBe(false)
    expect(G.isExpressionValue({ expr: 'a', extra: 1 })).toBe(false)
    expect(G.isExpressionValue(['a'])).toBe(false)
    expect(G.isExpressionValue(null)).toBe(false)
    expect(G.isExpressionValue(4)).toBe(false)
  })

  it.each([
    ['float', 2.5, null],
    ['float', Number.NaN, /needs a number/],
    ['float', '2', /needs a number/],
    ['series', 2.5, null],
    ['series', [1, 2], /needs a number/],
    ['count', 3, null],
    ['count', 2.5, /whole/],
    ['count', 0, /between 1 and/],
    ['count', 201, /between 1 and/],
    ['selector', '|Z', null],
    ['selector', 4, /selector/],
    ['selector', 'x'.repeat(121), /120/],
    ['selector', '|Z and #X', null],
    ['selector', '|Z; import os', /selector/],
    ['axis', 'z', null],
    ['axis', 'w', /one of/],
    ['plane', 'XY', null],
    ['plane', 'AB', /one of/],
    ['points', [[0, 0], [10, 0], [0, { expr: 'h' }]], null],
    ['points', [[0, 0]], /3 to 256/],
    ['points', 'square', /3 to 256/],
    ['points', [[0, 0], [1, 0], [1]], /point 3 needs a number for X and one for Y/],
    ['points', [[0, 0], [1, 0], [1, 'y']], /point 3 needs a number/],
    ['path', [{ to: [10, 0] }, { via: [5, { expr: 'h' }], to: [0, 0] }], null],
    ['path', [{ to: [10, 0] }], /2 to 256 pieces/],
    ['path', [{ to: [10, 0] }, { via: [5, 5] }], /piece 2/],
    ['path', [{ to: [10, 0] }, { to: [0, 0], through: [5, 5] }], /piece 2/],
    ['path', [{ to: [10, 0] }, [0, 0]], /piece 2/],
    ['condition', true, null],
    ['condition', 1, /yes, no or a formula/],
    ['unknown_kind', { anything: 1 }, null],
  ])('%s %j', (kind, value, problem) => {
    const result = G.literalProblem(kind, value)
    if (problem === null) expect(result).toBeNull()
    else expect(english(result)).toMatch(problem)
  })

  it('reports a bad literal on the param it belongs to', () => {
    const doc = makeDoc()
    doc.nodes[0].params.w = 'wide'
    expect(G.validateGraph(doc)).toEqual([expect.objectContaining({ message: 'Width: needs a number', nodeId: 'base', param: 'w' })])
  })

  it('refuses an expression where the catalog does not allow one', () => {
    const doc = makeDoc()
    doc.nodes[3].params.edges = { expr: '1' }
    const issues = G.validateGraph(doc)
    expect(issues).toEqual([expect.objectContaining({ message: 'Edges: does not take a formula', nodeId: 'soft', param: 'edges' })])
  })

  it('reports an unknown param on that param', () => {
    const doc = makeDoc()
    doc.nodes[0].params.nope = 1
    expect(G.validateGraph(doc)[0]).toMatchObject({ nodeId: 'base', param: 'nope' })
  })

  it('reports socket problems on the socket', () => {
    const doc = makeDoc()
    delete doc.nodes[2].inputs.b
    doc.nodes[3].inputs.shape = 'ghost'
    const issues = G.validateGraph(doc)
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ nodeId: 'body', socket: 'b' }),
      expect.objectContaining({ nodeId: 'soft', socket: 'shape' }),
    ]))
  })

  it('requires version 1.1 once the graph declares parameters', () => {
    const doc = { ...makeDoc(), parameters: { od: { default: 30 } } }
    doc.nodes[0].params.w = { expr: 'od' }
    expect(G.validateGraph(doc).map((i) => i.message)).toContain(
      'A graph with declared parameters or derived values must be version 1.1.',
    )
    expect(G.validateGraph({ ...doc, version: '1.1.0' })).toEqual([])
  })

  it('surfaces a broken derived value', () => {
    const doc = { ...makeDoc(), version: '1.1.0', derived: [{ id: 'x', expr: 'ghost * 2' }] }
    doc.nodes[0].params.w = { expr: 'x' }
    expect(G.validateGraph(doc)).toContainEqual(expect.objectContaining({ derivedId: 'x', message: expect.stringMatching(/ghost/) }))
  })

  it('refuses a declared parameter or derived value nothing reads (G-DEADPARAM)', () => {
    const doc = {
      ...makeDoc(),
      version: '1.1.0',
      parameters: { od: { default: 30 }, spare: { default: 1 } },
      derived: [{ id: 'half', expr: 'od / 2' }, { id: 'unused', expr: 'od' }],
    }
    doc.nodes[0].params.w = { expr: 'half' }
    expect(G.validateGraph(doc)).toEqual([
      expect.objectContaining({ message: 'No formula reads spare. Use it or remove it.' }),
      expect.objectContaining({ message: 'No formula reads unused. Use it or remove it.', derivedId: 'unused' }),
    ])
  })

  it('counts a read inside a polyline coordinate', () => {
    const doc = {
      version: '1.1.0',
      parameters: { h: { default: 10 } },
      nodes: [
        { id: 'p', type: 'profile_polyline', params: { points: [[0, 0], [10, 0], [0, { expr: 'h' }]] } },
        { id: 's', type: 'extrude', inputs: { profile: 'p' } },
      ],
      outputs: { part: 's' },
    }
    expect(G.validateGraph(doc)).toEqual([])
  })
})

describe('editor edits', () => {
  it('reverts a param to the catalog default by removing it', () => {
    const doc = G.clearNodeParam(makeDoc(), 'base', 'w')
    expect(doc.nodes[0].params).toEqual({ d: 40, h: 8 })
    const same = makeDoc()
    expect(G.clearNodeParam(same, 'base', 'nope').nodes[0]).toBe(same.nodes[0])
  })

  it('stores a rounded position in meta and reads it back', () => {
    const doc = G.setNodePosition(makeDoc(), 'base', { x: 10.6, y: -3.2 })
    expect(doc.nodes[0].meta).toEqual({ position: { x: 11, y: -3 } })
    expect(G.nodePosition(doc.nodes[0])).toEqual({ x: 11, y: -3 })
    expect(G.nodePosition(makeDoc().nodes[0])).toBeNull()
  })

  it('keeps other meta when moving a node', () => {
    const doc = makeDoc()
    doc.nodes[0].meta = { note: 'keep me' }
    expect(G.setNodePosition(doc, 'base', { x: 1, y: 2 }).nodes[0].meta).toEqual({ note: 'keep me', position: { x: 1, y: 2 } })
  })

  it('removes an output part', () => {
    expect(G.removeOutput(makeDoc(), 'part').outputs).toEqual({})
  })

  it('answers whether a connection is allowed before it is made', () => {
    let doc = G.addNode(makeDoc(), 'profile_rect', 'sketch')
    doc = G.addNode(doc, 'extrude', 'slab')
    expect(G.connectionRefusal(doc, 'slab', 'profile', 'sketch')).toBeNull()
    expect(G.connectionRefusal(doc, 'body', 'a', 'sketch')).toMatchObject({ reason: 'kind', needed: 'solid' })
    expect(G.connectionRefusal(doc, 'base', 'shape', 'bore')).toMatchObject({ reason: 'no_socket' })
    expect(G.connectionRefusal(doc, 'ghost', 'a', 'bore')).toEqual({ reason: 'no_node', id: 'ghost' })
    expect(G.connectionRefusal(doc, 'body', 'a', 'ghost')).toEqual({ reason: 'no_node', id: 'ghost' })
    expect(G.connectionRefusal(doc, 'body', 'a', 'soft')).toEqual({ reason: 'loop' })
  })

  it('stores an expression value as given', () => {
    const doc = G.setNodeParam(makeDoc(), 'base', 'w', { expr: 'width / 2' })
    expect(doc.nodes[0].params.w).toEqual({ expr: 'width / 2' })
  })
})
