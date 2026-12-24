import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, useRef } from 'react'
import { createRoot, extend, useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { PART_GROUP } from '../../lib/partsOnScreen'
import { fetchAssemblyGeometries } from '../../services/domain/assemblyFetcher'
import AnimatedGrid from './AnimatedGrid'
import ModelOrigin from './ModelOrigin'

vi.mock('../../services/domain/assemblyFetcher', () => ({ fetchAssemblyGeometries: vi.fn(), isAbortError: () => false }))
vi.mock('../../contexts/project/ManifestProvider', () => {
  const context = { getViewerConfig: () => ({}), manifest: { parameters: [] }, projectSlug: 'cubes' }
  return { useManifest: () => context }
})
vi.mock('@react-three/drei', () => ({ Edges: () => null }))
vi.mock('./PartMaterial', () => ({ default: () => null }))

extend(THREE)

/** A renderer that draws nothing, so that the real scene and its frames run without WebGL. */
const nullRenderer = (canvas) => ({
  domElement: canvas, shadowMap: {}, xr: { addEventListener: vi.fn(), removeEventListener: vi.fn() },
  setPixelRatio: vi.fn(), setSize: vi.fn(), render: vi.fn(), dispose: vi.fn(), forceContextLoss: vi.fn(),
})

const boxOf = (min, max) => new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max))

/** A part whose geometry runs from `min` to `max`, as its cartridge wrote it. */
function Part({ min, max, ...group }) {
  const size = max.map((value, axis) => value - min[axis])
  const middle = max.map((value, axis) => (value + min[axis]) / 2)
  const geometry = new THREE.BoxGeometry(...size).translate(...middle)
  return <group name={PART_GROUP} {...group}><mesh geometry={geometry} /></group>
}

describe('ModelOrigin', () => {
  let root
  let store

  beforeEach(async () => {
    root = createRoot(document.createElement('canvas'))
    await root.configure({ gl: ({ canvas }) => nullRenderer(canvas), frameloop: 'never', size: { width: 800, height: 600, top: 0, left: 0 } })
  })
  afterEach(async () => {
    await act(async () => root.unmount())
    vi.restoreAllMocks()
  })

  /** Draw `model` and answer where the axes put its low corner: what a user reads off them. */
  async function lowCornerOnTheAxes(model, bounds = null, seconds = 0) {
    await act(async () => {
      store = root.render(<><ModelOrigin bounds={bounds}><group name="axes" /></ModelOrigin>{model}</>)
    })
    const { scene, advance } = store.getState()
    act(() => advance(seconds))
    const box = new THREE.Box3()
    scene.traverseVisible((object) => { if (object.isMesh) box.expandByObject(object) })
    const low = scene.getObjectByName('axes').worldToLocal(box.min.clone())
    return low.toArray().map((value) => Math.round(value * 1e6) / 1e6 + 0)
  }

  it.each([
    ['centred on its origin', [-20, -10, -5], [20, 10, 5]],
    ['all on the negative side', [-300, -90, -40], [-200, -50, -10]],
    ['away from its origin', [50, 60, 70], [80, 90, 100]],
    ['already on the positive side', [0, 0, 0], [10, 20, 30]],
  ])('a part %s starts at zero', async (_name, min, max) => {
    expect(await lowCornerOnTheAxes(<Part min={min} max={max} />)).toEqual([0, 0, 0])
  })

  it('still starts at zero after a parameter makes it grow or shrink', async () => {
    for (const half of [20, 45, 5]) {
      const low = await lowCornerOnTheAxes(<Part min={[-half, -half, -2]} max={[half, half, 8]} />, boxOf([-half, -half, -2], [half, half, 8]))
      expect(low).toEqual([0, 0, 0])
    }
  })

  it('leaves the part where its cartridge put it', async () => {
    await lowCornerOnTheAxes(<Part min={[-20, -10, -5]} max={[20, 10, 5]} />)
    const part = store.getState().scene.getObjectByName(PART_GROUP)
    expect(new THREE.Box3().setFromObject(part).min.toArray()).toEqual([-20, -10, -5])
  })

  it('moves out with parts that are pulled apart or swung open past the box of the model', async () => {
    const bounds = boxOf([0, 0, 0], [10, 20, 30])
    const part = { min: [0, 0, 0], max: [10, 20, 30] }
    expect(await lowCornerOnTheAxes(<Part {...part} position={[-60, 0, -15]} />, bounds)).toEqual([0, 0, 0])
    expect(await lowCornerOnTheAxes(<Part {...part} rotation={[Math.PI / 2, 0, 0]} />, bounds)).toEqual([0, 0, 0])
  })

  it('holds still while part of the model is hidden or loading', async () => {
    const bounds = boxOf([-50, -50, 0], [50, 50, 10])
    expect(await lowCornerOnTheAxes(<Part min={[10, 10, 0]} max={[50, 50, 10]} />, bounds)).toEqual([60, 60, 0])
    expect(await lowCornerOnTheAxes(<Part min={[-50, -50, 0]} max={[50, 50, 10]} />, bounds)).toEqual([0, 0, 0])
  })

  it('stays where it was when nothing is on screen between two models', async () => {
    await lowCornerOnTheAxes(<Part min={[-20, -10, -5]} max={[20, 10, 5]} />)
    await lowCornerOnTheAxes(null)
    expect(store.getState().scene.getObjectByName('axes').getWorldPosition(new THREE.Vector3()).toArray()).toEqual([-20, -10, -5])
  })

  it('has moved before the floor asks where it stands, in the same frame', async () => {
    const seen = []
    const Floor = () => {
      const ref = useRef(null)
      useFrame(() => { seen.push(new THREE.Vector3().setFromMatrixPosition(ref.current.matrixWorld).toArray()) })
      return <group ref={ref} />
    }
    await act(async () => {
      store = root.render(<><ModelOrigin bounds={null}><Floor /></ModelOrigin><Part min={[-20, -10, -5]} max={[20, 10, 5]} /></>)
    })
    act(() => store.getState().advance(0))
    expect(seen).toEqual([[-20, -10, -5]])
  })

  it('does not move while the cubes of the animated grid turn, and none of them ever reaches below zero', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const cube = new THREE.BoxGeometry(20, 20, 20)
    fetchAssemblyGeometries.mockResolvedValue([{ type: 'cube', geometry: cube }])
    const model = <AnimatedGrid params={{ rows: 1, cols: 2, size: 20, rotation_clearance: 2 }} colors={{}} />
    await lowCornerOnTheAxes(model) // starts the fetch
    const origins = new Set()
    const turns = new Set()
    for (let frame = 1; frame < 30; frame++) {
      const low = await lowCornerOnTheAxes(model, null, frame / 10)
      expect(Math.min(...low)).toBeGreaterThanOrEqual(0)
      const { scene } = store.getState()
      origins.add(scene.getObjectByName('axes').getWorldPosition(new THREE.Vector3()).toArray().join())
      scene.traverse(({ rotation }) => { if (rotation.z % (Math.PI / 2) > 0.01) turns.add(rotation.z) })
    }
    expect(turns.size).toBeGreaterThan(3)
    expect(origins.size).toBe(1)
  })
})
