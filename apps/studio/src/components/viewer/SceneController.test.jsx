import React, { createRef } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render } from '@testing-library/react'
import { useThree } from '@react-three/fiber'
import { Box3, BoxGeometry, Group, Mesh, OrthographicCamera, PerspectiveCamera, Scene, Vector3 } from 'three'
import { PART_GROUP } from '../../lib/partsOnScreen'

// Capture useFrame callback
let frameCallback = null

// Simple Vector3 mock — needs to be available before vi.mock hoisting
const makeVec = (x = 0, y = 0, z = 0) => ({
  x, y, z,
  lerpVectors: vi.fn().mockReturnThis(),
  copy: vi.fn().mockReturnThis(),
  set: vi.fn().mockReturnThis(),
  clone: vi.fn(function() { return makeVec(this.x, this.y, this.z) }),
  toArray: vi.fn(function() { return [this.x, this.y, this.z] }),
})

const mockCamera = {
  position: { ...makeVec(), set: vi.fn(), clone: vi.fn(() => makeVec()), lerpVectors: vi.fn(), toArray: vi.fn(() => [10, 20, 30]) },
  up: { set: vi.fn() },
  lookAt: vi.fn(),
  updateProjectionMatrix: vi.fn(),
}
const mockTarget = { ...makeVec(), set: vi.fn(), copy: vi.fn(), clone: vi.fn(() => makeVec()), toArray: vi.fn(() => [0, 0, 0]) }
const mockControls = { target: mockTarget, update: vi.fn() }
const mockGl = { render: vi.fn(), domElement: { toDataURL: vi.fn(() => 'data:image/png;base64,mock') } }
const mockScene = new Scene()
const mockInvalidate = vi.fn()
const mockThree = () => ({
  gl: mockGl,
  camera: mockCamera,
  scene: mockScene,
  size: { width: 800, height: 600 },
  controls: mockControls,
  invalidate: mockInvalidate,
})

vi.mock('@react-three/fiber', () => ({
  useThree: vi.fn(),
  useFrame: vi.fn((cb) => { frameCallback = cb }),
}))

import SceneController from './SceneController'

beforeEach(() => {
  vi.clearAllMocks()
  useThree.mockImplementation(mockThree)
  frameCallback = null
})

describe('SceneController', () => {
  it('renders null (no visible DOM)', () => {
    const ref = createRef()
    const { container } = render(<SceneController ref={ref} cameraViews={[]} />)
    expect(container.innerHTML).toBe('')
  })

  it('exposes captureSnapshot via ref', () => {
    const ref = createRef()
    render(<SceneController ref={ref} cameraViews={[]} />)
    const result = ref.current.captureSnapshot()
    expect(mockGl.render).toHaveBeenCalledWith(mockScene, mockCamera)
    expect(result).toBe('data:image/png;base64,mock')
  })

  it.each([
    ['uses a view as written', 'top', [0, 0, 150]],
    ['stays put for an unknown view', 'nonexistent', [30, 40, 0]],
  ])('with no part loaded, setCameraView %s and looks at the origin', (_name, id, position) => {
    const camera = new PerspectiveCamera(45, 4 / 3, 0.1, 10000)
    camera.position.set(30, 40, 0)
    const controls = { target: new Vector3(5, 5, 5), update: vi.fn() }
    useThree.mockImplementation(() => ({ ...mockThree(), camera, controls }))
    const ref = createRef()
    render(<SceneController ref={ref} cameraViews={[{ id: 'top', position: [0, 0, 150] }]} />)
    ref.current.setCameraView(id)
    expect(camera.position.distanceTo(new Vector3(...position))).toBeLessThan(1e-9)
    const look = new Vector3(...position).normalize().negate()
    expect(camera.getWorldDirection(new Vector3()).distanceTo(look)).toBeLessThan(1e-3)
    expect(controls.target.toArray()).toEqual([0, 0, 0])
    expect(controls.update).toHaveBeenCalled()
  })

  it('getCameraState returns position and target', () => {
    const ref = createRef()
    render(<SceneController ref={ref} cameraViews={[]} />)
    const state = ref.current.getCameraState()
    expect(state.position).toEqual([10, 20, 30])
    expect(state.target).toEqual([0, 0, 0])
  })

  it('animateTo sets animation state processed by useFrame', () => {
    const ref = createRef()
    render(<SceneController ref={ref} cameraViews={[]} />)
    ref.current.animateTo([50, 50, 50], [0, 0, 0], 1.0)
    expect(frameCallback).toBeTruthy()
    // Process one frame
    frameCallback(null, 0.5)
    expect(mockCamera.updateProjectionMatrix).toHaveBeenCalled()
  })

  it('useFrame callback with no animation does nothing', () => {
    const ref = createRef()
    render(<SceneController ref={ref} cameraViews={[]} />)
    frameCallback(null, 0.016)
    expect(mockCamera.updateProjectionMatrix).not.toHaveBeenCalled()
  })

  it('animation completes when elapsed >= duration', () => {
    const ref = createRef()
    render(<SceneController ref={ref} cameraViews={[]} />)
    ref.current.animateTo([100, 0, 0], [0, 0, 0], 0.1)
    // Large delta to complete animation
    frameCallback(null, 1.0)
    expect(mockCamera.updateProjectionMatrix).toHaveBeenCalled()
    // After completion, another frame should be a no-op
    mockCamera.updateProjectionMatrix.mockClear()
    frameCallback(null, 0.016)
    expect(mockCamera.updateProjectionMatrix).not.toHaveBeenCalled()
  })

  it('animateTo without target defaults to origin', () => {
    const ref = createRef()
    render(<SceneController ref={ref} cameraViews={[]} />)
    // null target should default to [0,0,0]
    ref.current.animateTo([50, 50, 50], null, 0.5)
    frameCallback(null, 0.25)
    expect(mockCamera.updateProjectionMatrix).toHaveBeenCalled()
  })

  it('requests frames while a camera move runs and stops when it ends (demand rendering)', () => {
    useThree.mockImplementation(() => ({ ...mockThree(), camera: new PerspectiveCamera(), controls: null }))
    const ref = createRef()
    render(<SceneController ref={ref} cameraViews={[]} />)
    ref.current.animateTo([10, 0, 0], [0, 0, 0], 0.5)
    expect(mockInvalidate).toHaveBeenCalledTimes(1)
    frameCallback(null, 0.1)
    expect(mockInvalidate).toHaveBeenCalledTimes(2)
    frameCallback(null, 1.0)
    expect(mockInvalidate).toHaveBeenCalledTimes(2)
    ref.current.setCameraView('missing')
    expect(mockInvalidate).toHaveBeenCalledTimes(3)
  })
})

// Real cameras: what matters is which corners of the part land inside the canvas.
describe('SceneController framing', () => {
  const DESKTOP = { width: 1079, height: 681 }
  const PHONE = { width: 390, height: 578 }
  const boxOf = (min, size) => new Box3(new Vector3(...min), new Vector3(...min).add(new Vector3(...size)))
  const TINY = boxOf([0, 0, 0], [12, 8, 4])
  const SMALL = boxOf([-42, -21, 0], [84, 42, 30])
  const MEDIUM = boxOf([0, 0, 0], [400, 300, 60])
  const LARGE = boxOf([0, 0, 0], [800, 600, 60])
  const FAR_OFF = boxOf([300, -900, 40], [120, 80, 60])
  const VIEWS = [
    { id: 'iso', position: [120, 120, 100] },
    { id: 'top', position: [0, 0, 200] },
    { id: 'front', position: [0, -200, 30] },
  ]
  /** Views the author wrote from inside a large part, or from well clear of a small one. */
  const AUTHORED = [...VIEWS, { id: 'back', position: [0, 900, 0] }]
  const PROJECTIONS = ['perspective', 'orthographic']
  const centreOf = (box) => box.getCenter(new Vector3())
  const lookOf = (camera) => camera.getWorldDirection(new Vector3())

  /** A viewer showing `box`, opened in perspective the way Viewer frames it. */
  function openViewer(box, size) {
    const perspective = new PerspectiveCamera(size === PHONE ? 60 : 45, size.width / size.height, 0.1, 10000)
    const orthographic = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10000)
    for (const camera of [perspective, orthographic]) camera.up.set(0, 0, 1)
    const extent = box.getSize(new Vector3())
    const offset = Math.max(extent.x, extent.y, extent.z) * 1.5
    perspective.position.copy(centreOf(box)).addScalar(offset)
    perspective.lookAt(centreOf(box))

    const state = { camera: perspective, size, scene: new Scene() }
    // The part of OrbitControls that shows: it turns the camera to its target.
    state.controls = { target: centreOf(box), update: () => state.camera.lookAt(state.controls.target) }
    const props = { bounds: box, cameraViews: AUTHORED }
    useThree.mockImplementation(() => ({ ...mockThree(), ...state }))
    const ref = createRef()
    const scene = () => <SceneController ref={ref} {...props} target={centreOf(props.bounds ?? box).toArray()} />
    const { rerender } = render(scene())
    return {
      perspective, orthographic, controls: state.controls, controller: () => ref.current,
      /** Draw a part the size of `part` in the scene, `moved` from where its geometry is. */
      draw(part, moved) {
        const group = new Group()
        group.name = PART_GROUP
        const mesh = new Mesh(new BoxGeometry(...part.getSize(new Vector3()).toArray()))
        mesh.position.copy(centreOf(part)).add(moved)
        group.add(mesh)
        state.scene.add(group)
      },
      update({ camera, size: nextSize, ...nextProps }) {
        if (camera) state.camera = camera
        if (nextSize) state.size = nextSize
        Object.assign(props, nextProps)
        rerender(scene())
      },
      /** Where each corner of `part` lands: within -1 and 1 on every axis is on screen. */
      corners(part = props.bounds) {
        const { camera, size: { width, height } } = state
        // drei keeps the orthographic frustum at one unit per pixel.
        if (camera === orthographic) Object.assign(camera, { left: -width / 2, right: width / 2, top: height / 2, bottom: -height / 2 })
        camera.updateProjectionMatrix()
        camera.updateMatrixWorld()
        return [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new Vector3(
          i & 1 ? part.max.x : part.min.x, i & 2 ? part.max.y : part.min.y, i & 4 ? part.max.z : part.min.z,
        ).project(camera))
      },
    }
  }
  const reach = (corners) => Math.max(...corners.flatMap(({ x, y, z }) => [x, y, z].map(Math.abs)))
  const reachOnScreen = (corners) => Math.max(...corners.flatMap(({ x, y }) => [Math.abs(x), Math.abs(y)]))
  function expectWholePart(corners) {
    expect(reach(corners)).toBeLessThan(1)
    expect(reachOnScreen(corners)).toBeGreaterThan(0.4) // and not a speck
  }

  const CASES = [['small', SMALL], ['medium', MEDIUM], ['large', LARGE]]
    .flatMap(([name, box]) => [[name, 'desktop', box, DESKTOP], [name, 'phone', box, PHONE]])

  it.each(CASES)('switching to orthographic shows a whole %s part on %s, from the same side', (_name, _screen, box, size) => {
    const viewer = openViewer(box, size)
    const look = lookOf(viewer.perspective)
    viewer.update({ camera: viewer.orthographic })
    expectWholePart(viewer.corners())
    expect(lookOf(viewer.orthographic).distanceTo(look)).toBeLessThan(1e-6)
    const centre = centreOf(box).project(viewer.orthographic)
    expect(Math.hypot(centre.x, centre.y)).toBeLessThan(1e-6)
  })

  it('shows the whole part even when the user had zoomed right into it', () => {
    const viewer = openViewer(LARGE, DESKTOP)
    viewer.perspective.position.lerp(centreOf(LARGE), 0.99)
    viewer.update({ camera: viewer.orthographic })
    expectWholePart(viewer.corners())
  })

  it('returns to the perspective view it left', () => {
    const viewer = openViewer(MEDIUM, DESKTOP)
    const position = viewer.perspective.position.clone()
    viewer.update({ camera: viewer.orthographic })
    viewer.update({ camera: viewer.perspective })
    expect(viewer.perspective.position.distanceTo(position)).toBeLessThan(1e-6)
  })

  it.each([['desktop', DESKTOP], ['phone', PHONE]])('returns to perspective from the side chosen in orthographic, on %s', (_screen, size) => {
    const viewer = openViewer(LARGE, DESKTOP)
    viewer.update({ camera: viewer.orthographic })
    viewer.controller().setCameraView('front')
    const look = lookOf(viewer.orthographic)
    viewer.update({ size }) // the camera out of use never hears about this
    viewer.update({ camera: viewer.perspective })
    expect(lookOf(viewer.perspective).distanceTo(look)).toBeLessThan(1e-6)
    expect(viewer.perspective.aspect).toBeCloseTo(size.width / size.height)
    expectWholePart(viewer.corners())
  })

  it.each(PROJECTIONS.flatMap((projection) => VIEWS.flatMap(({ id, position }) => [
    [id, 'a large part', projection, 'desktop', position, LARGE, DESKTOP],
    [id, 'a large part', projection, 'phone', position, LARGE, PHONE],
    [id, 'a tiny part', projection, 'desktop', position, TINY, DESKTOP],
    [id, 'a tiny part', projection, 'phone', position, TINY, PHONE],
    [id, 'a part away from the origin', projection, 'desktop', position, FAR_OFF, DESKTOP],
  ])))('the %s view shows the whole of %s in %s on %s', (id, _part, projection, _screen, position, box, size) => {
    const viewer = openViewer(box, size)
    viewer.update({ camera: viewer[projection] })
    viewer.controller().setCameraView(id)
    expectWholePart(viewer.corners())
    expect(lookOf(viewer[projection]).distanceTo(new Vector3(...position).normalize().negate())).toBeLessThan(1e-3)
    expect(viewer.controls.target.toArray()).toEqual(centreOf(box).toArray())
  })

  it('shows a part equally large in every view, however far off the view was written', () => {
    const viewer = openViewer(SMALL, DESKTOP)
    const distances = AUTHORED.map(({ id }) => {
      viewer.controller().setCameraView(id)
      expectWholePart(viewer.corners())
      return viewer.perspective.position.distanceTo(centreOf(SMALL))
    })
    for (const distance of distances) expect(distance).toBeCloseTo(distances[0])
  })

  it.each(PROJECTIONS)('a view shows parts where they are now, not only where their geometry is, in %s', (projection) => {
    const viewer = openViewer(SMALL, DESKTOP)
    viewer.update({ camera: viewer[projection] })
    const apart = new Vector3(400, 0, 0)
    viewer.draw(SMALL, new Vector3())
    viewer.draw(SMALL, apart)
    viewer.controller().setCameraView('iso')
    const onScreen = SMALL.clone().union(SMALL.clone().translate(apart))
    expectWholePart(viewer.corners(onScreen))
    expect(viewer.controls.target.distanceTo(centreOf(onScreen))).toBeLessThan(1e-6)
  })

  it('leaves a close-up as it was written in perspective, and shows the whole part in orthographic', () => {
    const viewer = openViewer(LARGE, DESKTOP)
    viewer.update({ cameraViews: [{ id: 'detail', position: [40, -60, 20] }] })
    viewer.controller().setCameraView('detail')
    expect(viewer.perspective.position.distanceTo(new Vector3(40, -60, 20))).toBeLessThan(1e-9)
    expect(viewer.controls.target.toArray()).toEqual([0, 0, 0])
    viewer.update({ camera: viewer.orthographic })
    viewer.controller().setCameraView('detail')
    expectWholePart(viewer.corners())
  })

  it('a view chosen during a move is not undone by the rest of the move', () => {
    const viewer = openViewer(MEDIUM, DESKTOP)
    viewer.controller().animateTo([450, 400, 420], [50, 0, 20], 0.5, MEDIUM)
    viewer.controller().setCameraView('front')
    const position = viewer.perspective.position.clone()
    frameCallback(null, 1)
    expect(viewer.perspective.position.equals(position)).toBe(true)
  })

  it.each([
    ['larger', LARGE],
    ['smaller', boxOf([0, 0, 0], [3, 2, 2])],
    ['wider, with the same centre and longest side', boxOf([-42, -42, 0], [84, 84, 30])],
  ])('a re-render that comes out %s is whole in orthographic', (_name, next) => {
    const viewer = openViewer(SMALL, PHONE)
    viewer.update({ camera: viewer.orthographic })
    // As Viewer does: move to the new part, then hand over its box.
    const centre = centreOf(next)
    viewer.controller().animateTo(centre.clone().addScalar(100).toArray(), centre.toArray(), 0.5, next)
    viewer.update({ bounds: next })
    frameCallback(null, 1)
    expectWholePart(viewer.corners())
  })

  it('a re-render of the same size keeps the zoom the user chose', () => {
    const viewer = openViewer(MEDIUM, DESKTOP)
    viewer.update({ camera: viewer.orthographic })
    viewer.orthographic.zoom *= 3
    const { zoom } = viewer.orthographic
    viewer.update({ bounds: null })
    viewer.update({ bounds: MEDIUM.clone() })
    expect(viewer.orthographic.zoom).toBe(zoom)
  })

  it('keeps the whole part when the canvas shrinks in orthographic', () => {
    const viewer = openViewer(MEDIUM, DESKTOP)
    viewer.update({ camera: viewer.orthographic })
    viewer.update({ size: PHONE })
    expectWholePart(viewer.corners())
  })

  it('ends an orthographic move centred on the box, not on the centre of mass', () => {
    const viewer = openViewer(MEDIUM, DESKTOP)
    viewer.update({ camera: viewer.orthographic })
    viewer.controller().animateTo([450, 400, 420], [50, 0, 20], 0.5, MEDIUM)
    frameCallback(null, 1)
    expect(viewer.controls.target.toArray()).toEqual(centreOf(MEDIUM).toArray())
    const side = viewer.orthographic.position.clone().sub(centreOf(MEDIUM)).normalize()
    expect(side.distanceTo(new Vector3(1, 1, 1).normalize())).toBeLessThan(1e-6)
  })

  it('a switch in the middle of a move starts from where the move was going', () => {
    const viewer = openViewer(MEDIUM, DESKTOP)
    viewer.controller().animateTo([200, -900, 30], [200, 150, 30], 0.5, MEDIUM)
    viewer.update({ camera: viewer.orthographic })
    expect(lookOf(viewer.orthographic).distanceTo(new Vector3(0, 1, 0))).toBeLessThan(1e-6)
    expectWholePart(viewer.corners())
    const position = viewer.orthographic.position.clone()
    frameCallback(null, 1)
    expect(viewer.orthographic.position.equals(position)).toBe(true)
  })

  it.each(PROJECTIONS.flatMap((projection) => CASES.map((c) => [projection, ...c])))(
    'a move to a box ends showing the whole of it in %s: a %s part on %s', (projection, _name, _screen, box, size) => {
      const viewer = openViewer(MEDIUM, size)
      viewer.update({ camera: viewer[projection] })
      const centre = centreOf(box)
      viewer.controller().animateTo(centre.clone().addScalar(1).toArray(), centre.toArray(), 0.5, box)
      viewer.update({ bounds: box })
      frameCallback(null, 1)
      expectWholePart(viewer.corners())
      expect(lookOf(viewer[projection]).distanceTo(new Vector3(-1, -1, -1).normalize())).toBeLessThan(1e-3)
    })

  it('leaves the perspective moves without a box as they were', () => {
    const viewer = openViewer(LARGE, DESKTOP)
    viewer.controller().animateTo([450, 400, 420], [50, 0, 20], 0.5)
    frameCallback(null, 1)
    expect(viewer.perspective.position.toArray()).toEqual([450, 400, 420])
    expect(viewer.controls.target.toArray()).toEqual([50, 0, 20])
  })
})
