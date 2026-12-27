import React from 'react'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import { useThree } from '@react-three/fiber'
import { OrthographicCamera, PerspectiveCamera, Scene } from 'three'
import { OrbitControls } from 'three-stdlib'
import SceneController from './SceneController'

vi.mock('@react-three/fiber', () => ({ useThree: vi.fn(), useFrame: vi.fn() }))

// jsdom does not supply PointerEvent or pointer capture.
if (!globalThis.PointerEvent) {
  vi.stubGlobal('PointerEvent', class extends MouseEvent {
    constructor(type, { pointerId, pointerType, ...init }) {
      super(type, init)
      this.pointerId = pointerId
      this.pointerType = pointerType
    }
  })
}

afterAll(() => vi.unstubAllGlobals())
const dispose = []
afterEach(() => {
  while (dispose.length) dispose.pop()()
})

// Use the implementation wrapped by Drei, including its document-level drag handling.
function rig({ studio = true, ortho = false, damping = false } = {}) {
  const canvas = document.createElement('canvas')
  Object.defineProperties(canvas, { clientHeight: { value: 500 }, clientWidth: { value: 800 } })
  canvas.releasePointerCapture = vi.fn()
  document.body.appendChild(canvas)
  const camera = ortho
    ? new OrthographicCamera(-80, 80, 50, -50, 0.1, 2000)
    : new PerspectiveCamera(45, 1.6, 0.1, 2000)
  camera.up.set(0, 0, 1)
  camera.position.set(70, -110, 80)
  const controls = new OrbitControls(camera, canvas)
  controls.target.set(10, 6, 4)
  controls.rotateSpeed = 0.75
  controls.enableDamping = damping
  controls.update()
  controls.saveState()
  dispose.push(() => { controls.dispose(); canvas.remove() })

  let view
  if (studio) {
    useThree.mockReturnValue({ camera, controls, gl: { domElement: canvas }, scene: new Scene(), size: { width: 800, height: 500 }, invalidate: vi.fn() })
    view = render(<SceneController />)
    dispose.push(view.unmount)
  }
  function pointer(type, dx = 0, dy = 0, init = {}, surface = canvas) {
    surface.dispatchEvent(new PointerEvent(type, {
      bubbles: true, pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1,
      clientX: 300 + dx, clientY: 200 + dy, ...init,
    }))
  }
  const angles = () => [controls.getAzimuthalAngle(), controls.getPolarAngle()]
  const state = () => [camera.position.toArray(), controls.target.toArray(), camera.zoom]
  function drag(dx, dy, start = {}, move = start) {
    const before = angles()
    pointer('pointerdown', 0, 0, start)
    pointer('pointermove', dx, dy, move)
    pointer('pointerup', dx, dy, { ...move, buttons: 0 })
    return angles().map((angle, i) => angle - before[i])
  }
  return { controls, state, angles, pointer, drag, view, canvas }
}

describe('Studio orbit input', () => {
  it.each([
    { ortho: false, damping: true }, { ortho: true, damping: true },
    { ortho: false, damping: false }, { ortho: true, damping: false },
  ])('reverses both mouse angles at native gain with %o', options => {
    const native = rig({ ...options, studio: false })
    const studio = rig(options)
    const original = native.drag(25, -17)
    const actual = studio.drag(25, -17)
    for (const i of [0, 1]) {
      expect(Math.abs(original[i])).toBeGreaterThan(0.001)
      expect(actual[i]).toBeCloseTo(-original[i], 8)
    }
    expect(studio.controls.target.toArray()).toEqual([10, 6, 4])
    expect(studio.controls.reverseOrbit).toBe(false)
    expect(studio.controls.rotateSpeed).toBe(0.75)
  })

  it.each([
    { pointerType: 'touch' }, { pointerType: 'pen' }, { button: 1, buttons: 4 },
    { button: 2, buttons: 2 }, { button: 2, buttons: 2, ctrlKey: true },
    { shiftKey: true }, { ctrlKey: true }, { metaKey: true },
  ])('preserves native movement for %o', input => {
    const native = rig({ studio: false })
    const studio = rig()
    const before = native.state()
    native.drag(35, 18, input)
    studio.drag(35, 18, input)
    expect(native.state()).not.toEqual(before)
    expect(studio.state()).toEqual(native.state())
  })

  it('keeps the gesture selected on press through modifier changes', () => {
    const native = rig({ studio: false })
    const studio = rig()
    native.drag(20, 13, { shiftKey: true }, { shiftKey: false })
    studio.drag(20, 13, { shiftKey: true }, { shiftKey: false })
    expect(studio.state()).toEqual(native.state())
    const [az, polar] = studio.drag(20, 13, {}, { shiftKey: true })
    expect(az).toBeGreaterThan(0)
    expect(polar).toBeGreaterThan(0)
  })

  it.each(['pointercancel', 'lostpointercapture'])('ends the drag on %s without leaking to a pen', type => {
    const studio = rig()
    studio.pointer('pointerdown')
    studio.pointer('pointermove', 30, 5)
    studio.pointer(type, 30, 5)
    const stopped = studio.state()
    studio.pointer('pointermove', 60, 10, { buttons: 0 })
    expect(studio.state()).toEqual(stopped)
    expect(studio.controls.reverseOrbit).toBe(false)
    expect(studio.controls.rotateSpeed).toBe(0.75)
    expect(studio.drag(20, 10, { pointerType: 'pen', pointerId: 9 })[0]).toBeLessThan(0)
    expect(studio.drag(20, 10)[0]).toBeGreaterThan(0)
  })

  it('ends an uncaptured drag cancelled outside the original surface', () => {
    const studio = rig()
    studio.pointer('pointerdown')
    studio.pointer('pointermove', 26, 13)
    studio.pointer('pointercancel', 26, 13, {}, document)
    const stopped = studio.state()
    studio.pointer('pointermove', 39, 16, { buttons: 0 })
    expect(studio.state()).toEqual(stopped)
    expect(studio.controls.reverseOrbit).toBe(false)
  })

  it('keeps wheel zoom during a drag and releases the old controls on teardown', () => {
    const { view, controls, canvas, pointer, angles } = rig()
    pointer('pointerdown')
    const distance = controls.getDistance()
    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -100 }))
    expect(controls.getDistance()).toBeLessThan(distance)
    const [az] = angles()
    pointer('pointermove', 15, 0)
    expect(angles()[0]).toBeGreaterThan(az)
    view.unmount()
    expect(controls.reverseOrbit).toBe(false)
    pointer('pointerup')
    pointer('pointerdown')
    expect(controls.reverseOrbit).toBe(false)
    pointer('pointerup')
  })
})
