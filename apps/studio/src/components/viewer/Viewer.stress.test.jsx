import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'
import { BufferAttribute, BufferGeometry, Color, Mesh, MeshStandardMaterial, Scene } from 'three'

// What the stress map does to the stage: it replaces a part's own surface with
// the painted one, and hiding it gives the part back as it was loaded.

const loaded = vi.hoisted(() => ({ current: { geometry: null, scene: null } }))
const painted = vi.hoisted(() => vi.fn())
vi.mock('../../hooks/render/useWorkerLoader', () => ({ useWorkerLoader: () => loaded.current }))
vi.mock('./StressMesh', () => ({ default: props => { painted(props); return <div data-testid="stress-mesh" /> } }))
vi.mock('../../contexts/system/ThemeProvider', () => ({ useTheme: () => ({ theme: 'light' }) }))
vi.mock('../../contexts/system/LanguageProvider', () => ({ useLanguage: () => ({ language: 'en', t: k => k }) }))
vi.mock('../../contexts/project/ManifestProvider', () => {
  const context = {
    getCameraViews: () => [{ id: 'iso', position: [50, 50, 50] }],
    getViewerConfig: () => ({ default_color: '#e5e7eb' }),
    getLabel: v => v.id,
    getMode: () => null,
    manifest: {},
  }
  return { useManifest: () => context }
})
vi.mock('@react-three/fiber', () => ({ Canvas: ({ children }) => <div>{children}</div> }))
vi.mock('@react-three/drei', () => ({
  OrbitControls: () => null, OrthographicCamera: () => null, Grid: () => null, Edges: () => null,
  Bounds: ({ children }) => <>{children}</>, GizmoHelper: () => null, GizmoViewport: () => null, Html: () => null,
}))
vi.mock('./ViewerPerformance', () => ({
  default: () => null, KeepRendering: () => null, InvalidateOnCommit: () => null, CompileGate: ({ children }) => <>{children}</>,
}))
vi.mock('./AsyncEdges', () => ({ default: () => null }))
vi.mock('./PartMaterial', () => ({ default: ({ look }) => <div data-testid="part-look">{look}</div> }))
vi.mock('./SceneController', () => ({ default: React.forwardRef(() => null) }))
vi.mock('./SceneEnvironment', () => ({ default: () => null }))
vi.mock('./NumberedAxes', () => ({ default: () => null }))
vi.mock('./AnimatedGrid', () => ({ default: () => null }))

import Viewer from './Viewer'

const POINTS = [[0, 0, 0], [10, 0, 0], [0, 10, 0]]
const map = points => ({ min: 1, max: 3, parts: { body: { points, stresses: [1, 2, 3] } } })

function load() {
  const geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(POINTS.flat()), 3))
  const scene = new Scene()
  const mesh = new Mesh(geometry.clone(), new MeshStandardMaterial())
  scene.add(mesh)
  loaded.current = { geometry, scene }
  return { geometry, mesh }
}

const stage = (stressData, looks) => (
  <Viewer
    parts={[{ type: 'body', url: '/static/demo_preview_1_body.glb' }]}
    colors={{ body: '#ff0000' }} mode="box" params={{}} animating={false} setAnimating={() => {}}
    loading={false} progress={0} wireframe={false} boundingBox={false} assemblyActive={false}
    stressData={stressData} looks={looks}
  />
)

describe('Viewer stress map', () => {
  it('draws the part from the painted mesh, and as it was loaded once the map is hidden', () => {
    const { geometry, mesh } = load()
    const view = render(stage(map(POINTS)))
    expect(view.getByTestId('stress-mesh')).toBeInTheDocument()
    expect(view.container.querySelector('primitive')).toBeNull()
    const { colours } = painted.mock.calls.at(-1)[0]
    expect(colours.count).toBe(3)

    view.rerender(stage(null))
    expect(view.queryByTestId('stress-mesh')).toBeNull()
    expect(view.container.querySelector('primitive')).not.toBeNull()
    // Nothing was written on the part itself: its own colour and geometry are as before.
    expect(geometry.getAttribute('color')).toBeUndefined()
    expect(mesh.material.vertexColors).toBe(false)
    expect(mesh.material.color.equals(new Color('#ff0000'))).toBe(true)
  })

  it('gives a plain GLB part the surface of an STL one, not the bare metal glTF assumes', () => {
    const { geometry, mesh } = load()
    Object.assign(mesh.material, { metalness: 1, roughness: 1 }) // GLTFLoader's material when the file has none
    render(stage(null, { body: 'plain' }))
    expect(mesh.material).toMatchObject({ metalness: 0.1, roughness: 0.5 })

    loaded.current = { geometry, scene: null } // the same part from an STL
    const { container } = render(stage(null, { body: 'plain' }))
    const stl = container.querySelector('meshstandardmaterial')
    expect([stl.getAttribute('metalness'), stl.getAttribute('roughness')]).toEqual(['0.1', '0.5'])
  })

  it('takes the place of the part\'s look, which is back once the map is hidden', () => {
    load()
    const view = render(stage(null, { body: 'wood' }))
    expect(view.getByTestId('part-look')).toHaveTextContent('wood')

    view.rerender(stage(map(POINTS), { body: 'wood' }))
    expect(view.getByTestId('stress-mesh')).toBeInTheDocument()
    expect(view.queryByTestId('part-look')).toBeNull()

    view.rerender(stage(null, { body: 'wood' }))
    expect(view.queryByTestId('stress-mesh')).toBeNull()
    expect(view.getByTestId('part-look')).toHaveTextContent('wood')
  })

  it('leaves the part as it is when the values are of another shape', () => {
    load()
    const view = render(stage(map([[0, 0, 0], [10, 0, 0], [0, 11, 0]])))
    expect(view.queryByTestId('stress-mesh')).toBeNull()
    expect(view.container.querySelector('primitive')).not.toBeNull()
  })
})
