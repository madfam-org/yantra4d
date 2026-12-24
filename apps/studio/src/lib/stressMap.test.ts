import { describe, expect, it } from 'vitest'
import { BufferAttribute, BufferGeometry, Color, SRGBColorSpace } from 'three'
import { renderFileName, stressColours, stressMapFrom } from './stressMap'

const geometryOf = (points: number[][]) =>
  new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(points.flat()), 3))

/** The colour of vertex `i` as the CSS hex it shows as. */
const hex = (colours: BufferAttribute | null, i: number) =>
  new Color(colours!.getX(i), colours!.getY(i), colours!.getZ(i)).getHexString(SRGBColorSpace)

const A = [0, 0, 0], B = [10.1, 0, 0], C = [0, 7.3, 0], D = [0, 0, 1 / 3]

describe('stressColours', () => {
  it('colours every corner of an un-indexed mesh by the point it sits on', () => {
    // Four shared points on the server, twelve corners in the viewer.
    const corners = [A, B, C, A, D, B, B, D, C, C, D, A]
    const colours = stressColours(geometryOf(corners), { points: [D, C, B, A], stresses: [20, 15, 10, 0] }, 0, 20)
    expect(colours?.count).toBe(12)
    expect(corners.map((_, i) => hex(colours, i))).toEqual(
      corners.map(p => (p === A ? hex(colours, 0) : p === B ? hex(colours, 1) : p === C ? hex(colours, 2) : hex(colours, 4))),
    )
    expect(hex(colours, 0)).toBe('0000ff')
    expect(hex(colours, 4)).toBe('ff0000')
  })

  it('does not paint a mesh that is not the one the values were computed from', () => {
    const field = { points: [A, B, C], stresses: [1, 2, 3] }
    expect(stressColours(geometryOf([A, B, [0, 7.31, 0]]), field, 1, 3)).toBeNull()
    expect(stressColours(geometryOf([]), field, 1, 3)).toBeNull()
  })

  it('reads -0 and 0 as the same place', () => {
    expect(stressColours(geometryOf([[-0, 0, 0]]), { points: [[0, -0, 0]], stresses: [1] }, 0, 1)).not.toBeNull()
  })

  it('gives a point listed more than once the mean of its values', () => {
    const twice = stressColours(geometryOf([A]), { points: [A, A], stresses: [0, 10] }, 0, 10)
    const once = stressColours(geometryOf([A]), { points: [A], stresses: [5] }, 0, 10)
    expect(hex(twice, 0)).toBe(hex(once, 0))
  })

  it('draws a field with one value in the low colour, not NaN', () => {
    expect(hex(stressColours(geometryOf([A]), { points: [A], stresses: [4] }, 4, 4), 0)).toBe('0000ff')
  })
})

describe('renderFileName', () => {
  it.each([
    ['/static/demo_preview_ab_body.glb?t=17', 'demo_preview_ab_body.glb'],
    ['https://api.example.test/static/renders/demo_preview_ab_body.stl', 'renders/demo_preview_ab_body.stl'],
    ['blob:https://studio.example.test/static/1', null],
    ['/models/demo.glb', null],
    [undefined, null],
  ])('%s -> %s', (url, name) => expect(renderFileName(url)).toBe(name))
})

describe('stressMapFrom', () => {
  const files = new Map([['a.glb', 'body'], ['b.glb', 'lid']])
  const mesh = (mesh_file: string, min: number, max: number) => ({ mesh_file, simulation: { points: [A], stresses: [min], min, max } })

  it('puts every part on one scale', () => {
    expect(stressMapFrom({ meshes: [mesh('a.glb', 3, 5), mesh('b.glb', 1, 4)] }, files))
      .toMatchObject({ min: 1, max: 5, parts: { body: { stresses: [3] }, lid: { stresses: [1] } } })
  })

  it.each([
    ['a part is missing', { meshes: [mesh('a.glb', 3, 5)] }],
    ['a mesh is empty', { meshes: [mesh('a.glb', 3, 5), { mesh_file: 'b.glb', simulation: { points: [], stresses: [], min: 0, max: 0 } }] }],
    ['the answer has the older shape', { simulation: { points: [A], stresses: [1] } }],
    ['there is no answer', null],
  ])('is null when %s', (_name, body) => expect(stressMapFrom(body, files)).toBeNull())
})
