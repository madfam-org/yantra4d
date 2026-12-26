import { describe, expect, it } from 'vitest'
import library from '../../test/fixtures/graph-library-nodes.json'

import catalog from '../../config/graph-node-catalog.json'
import en from '../../locales/en.json'
import { isIdle, kindChoices, kindReads, paramNames, NODE_TYPES } from './graphDocument'
import { textParameters } from './graphBindings'
import { validateGraph } from './graphValidation'

// The engine only finds these when it builds the model with these settings.
const atRender = /graph\.formula\.(zero|missing)|graph\.wrong\.(face_corner|off_ellipse|not_finite|flat_arc)/
const known = (key) => Object.hasOwn(en, key)

describe('solid nodes in the shipped graph library', () => {
  it('checks the engine cases against the actual node and parameter definitions', () => {
    expect(catalog.nodes).toMatchObject(library.nodes)
    expect(catalog.param_kinds).toMatchObject(library.param_kinds)
  })

  it.each(library.verdicts.map(([doc, accepted], n) => {
    const me = doc.nodes.find((node) => node.id === 'me')
    return [`${n} ${me.type} ${JSON.stringify(me.params ?? {})}`.slice(0, 120), doc, accepted]
  }))('says what the engine says: %s', (_name, doc, accepted) => {
    const issues = validateGraph(doc).filter((issue) => !atRender.test(JSON.stringify(issue.said)))
    expect({ accepted: issues.length === 0, issues: accepted ? issues.map((i) => i.message) : [] }).toEqual({ accepted, issues: [] })
  })

  it('has words for every node, setting, choice and problem', () => {
    const missing = []
    for (const type of Object.keys(library.nodes)) {
      const spec = NODE_TYPES[type]
      if (!known(`graph.type.${type}`)) missing.push(`graph.type.${type}`)
      if (!known(`graph.does.${type}`)) missing.push(`graph.does.${type}`)
      for (const name of paramNames(spec)) {
        if (!known(`graph.param.${type}.${name}`) && !known(`graph.param.${name}`)) missing.push(`${type}.${name}`)
        const { kind } = spec.params[name]
        for (const choice of kindChoices(kind) ?? []) {
          // Letters for planes and names of fonts are the same in every language.
          if (!['plane', 'axis', 'font'].includes(kind) && !known(`graph.choice.${kind}.${choice}`)) missing.push(`${kind}: ${choice}`)
        }
      }
    }
    for (const [doc] of library.verdicts) {
      for (const { said } of validateGraph(doc)) if (said && !known(said.key)) missing.push(said.key)
    }
    expect([...new Set(missing)]).toEqual([])
  })

  it('says before the model is built what cannot be built', () => {
    const says = (params, type) => validateGraph({
      version: '1.0.0',
      nodes: [{ id: 'flat', type: 'profile_rect' }, { id: 'me', type, params, ...(type === 'sweep_path' && { inputs: { profile: 'flat' } }) }],
      outputs: { p: 'me' },
    }).filter((issue) => issue.nodeId === 'me').map((issue) => issue.message)
    const faces = [[0, 2, 1], [0, 1, 3], [1, 2, 3], [2, 0, 3]]
    expect(says({ points: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], faces }, 'polyhedron')).toEqual(['Faces: face 2 names corner 4, which is not there'])
    const quarter = (to) => ({ path: [{ to: [10, 0] }, { centre: [0, 0], radii: [10, 5], to }] })
    expect(says(quarter([0, 5]), 'sweep_path')).toEqual([])
    expect(says(quarter([0, 6]), 'sweep_path')).toEqual(['Path: piece 2 starts or ends off its ellipse. Move its end, or change the centre or the radii.'])
  })

  it('reads from the catalogue what a value may count', () => {
    expect(kindReads('grid')).toEqual(['i', 'j'])
    expect(kindReads('series')).toEqual(['i'])
    expect(kindReads('float')).toEqual([])
  })

  it('keeps a setting out of sight while the choice beside it does not use it', () => {
    const rounded = (pick) => ['rank', 'point', 'corner'].filter((name) => !isIdle({ id: 'f', type: 'fillet', params: pick ? { pick } : {} }, name))
    expect(rounded()).toEqual([])
    expect(rounded('by_radius')).toEqual(['rank'])
    expect(rounded('nearest')).toEqual(['point'])
    expect(rounded('inside')).toEqual(['point', 'corner'])
  })

  it('offers a written setting only to a text', () => {
    const settings = [{ id: 'label', type: 'text', default: 'Hi' }, { id: 'size', type: 'slider', default: 4 }]
    expect(textParameters(settings).map((p) => p.id)).toEqual(['label'])
  })
})
