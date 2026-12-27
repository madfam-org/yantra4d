import { forwardRef, useImperativeHandle, useLayoutEffect, useRef } from 'react'
import { useThree, useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { OrbitControls } from 'three-stdlib'
import { boxOfPartsOnScreen } from '../../lib/partsOnScreen'

interface CameraView {
  id: string
  position?: [number, number, number]
  [key: string]: unknown
}

interface CameraAnimation {
  startPos: THREE.Vector3
  endPos: THREE.Vector3
  startTarget: THREE.Vector3
  endTarget: THREE.Vector3
  elapsed: number
  duration: number
}

export interface SceneControllerHandle {
  captureSnapshot: () => string
  setCameraView: (viewId: string) => void
  /** With a `box`, the move ends showing all of it, from the side of `target` that `position` is on. */
  animateTo: (position: number[], target?: number[] | null, duration?: number, box?: THREE.Box3 | null) => void
  getCameraState: () => { position: number[]; target: number[] }
}

interface SceneControllerProps {
  cameraViews?: CameraView[]
  /** The box around the parts on screen; null until one has loaded. */
  bounds?: THREE.Box3 | null
  /** The point the current camera turns about, the same one OrbitControls is given. */
  target?: number[]
}

/** How much of the canvas's shorter side a framed part may take, clear of the controls around it. */
const FILL = 0.85
const ORIGIN = [0, 0, 0]
/** A manifest view with this id is a close-up on purpose, so it is used exactly as written. */
const CLOSE_UP_VIEW = 'detail'

const isOrthographic = (camera: THREE.Camera): camera is THREE.OrthographicCamera =>
  (camera as THREE.OrthographicCamera).isOrthographicCamera === true

/** Corner to corner: the sphere this wide holds the part whichever way it is turned. */
const diagonalOf = (box: THREE.Box3 | null | undefined) =>
  box && !box.isEmpty() ? box.getSize(new THREE.Vector3()).length() : 0

/** Lengthen `offset` to at least `distance`. */
const atLeast = (offset: THREE.Vector3, distance: number) =>
  offset.setLength(Math.max(offset.length(), distance))

/**
 * The closest the camera can stand to a part this wide: a perspective camera has to see the
 * whole part, an orthographic one not cut into it.
 */
function closest(camera: THREE.Camera, diagonal: number) {
  if (!(camera instanceof THREE.PerspectiveCamera)) return diagonal
  const halfAngle = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.min(camera.aspect, 1))
  return diagonal / FILL / 2 / Math.sin(halfAngle)
}

/** Stand the camera on the `offset` side of `target`, looking at it, and no closer than it can be. */
function standAt(camera: THREE.Camera, target: THREE.Vector3, offset: THREE.Vector3, diagonal: number) {
  camera.position.copy(target).add(atLeast(offset, closest(camera, diagonal)))
  camera.lookAt(target)
}

/**
 * Moving an orthographic camera away does not show more: only its zoom (px per mm) does.
 * Fit the part; with none loaded yet, show about what a perspective camera would from there.
 */
function fitZoom(camera: THREE.OrthographicCamera, target: THREE.Vector3, diagonal: number, shorterSide: number) {
  camera.zoom = shorterSide / (diagonal / FILL || camera.position.distanceTo(target) || 1)
}

const SceneController = forwardRef<SceneControllerHandle, SceneControllerProps>(({ cameraViews = [], bounds = null, target: orbitTarget = ORIGIN }, ref) => {
  const { gl, camera, scene, size, invalidate } = useThree()
  const animationRef = useRef<CameraAnimation | null>(null)
  const diagonal = diagonalOf(bounds)
  const shorterSide = Math.min(size.width, size.height)
  const framedRef = useRef({ camera, diagonal, shorterSide })
  const prefersReducedMotion = useRef(
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )

  const { controls } = useThree() as { controls: OrbitControls | null }
  const surface = controls?.domElement

  // OrbitControls shares its direction with touch and pen. Choose it at press,
  // just as the controls choose between orbit and modified-button pan.
  useLayoutEffect(() => {
    if (!controls || !surface) return
    const doc = surface.ownerDocument
    const original = controls.reverseOrbit
    let mouse: number | null = null
    const reset = () => {
      mouse = null
      controls.reverseOrbit = original
    }
    const press = (event: PointerEvent) => {
      reset()
      if (event.pointerType !== 'mouse' || event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey) return
      if (!controls.enabled || !controls.enableRotate) return
      mouse = event.pointerId
      controls.reverseOrbit = !original
    }
    const release = (event: PointerEvent) => {
      if (event.pointerId !== mouse) return
      reset()
      // three-stdlib listens for up on the document but cancel only on its
      // surface. Forward a missed cancellation to stop its document drag.
      if (event.type === 'pointerup') return
      if (event.type === 'pointercancel' && event.composedPath().includes(surface)) return
      surface.dispatchEvent(new PointerEvent('pointercancel', { pointerId: event.pointerId, pointerType: 'mouse' }))
    }
    surface.addEventListener('pointerdown', press, true)
    doc.addEventListener('pointerup', release, true)
    doc.addEventListener('pointercancel', release, true)
    doc.addEventListener('lostpointercapture', release, true)
    return () => {
      reset()
      surface.removeEventListener('pointerdown', press, true)
      doc.removeEventListener('pointerup', release, true)
      doc.removeEventListener('pointercancel', release, true)
      doc.removeEventListener('lostpointercapture', release, true)
    }
  }, [controls, surface])

  useFrame((_, delta) => {
    const anim = animationRef.current
    if (!anim) return

    anim.elapsed += delta
    // Skip interpolation when user prefers reduced motion
    const t = prefersReducedMotion.current
      ? 1
      : Math.min(anim.elapsed / anim.duration, 1)
    // Smooth ease-in-out
    const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2

    camera.position.lerpVectors(anim.startPos, anim.endPos, ease)

    if (controls?.target) {
      const target = new THREE.Vector3().lerpVectors(anim.startTarget, anim.endTarget, ease)
      controls.target.copy(target)
      controls.update()
    } else {
      const target = new THREE.Vector3().lerpVectors(anim.startTarget, anim.endTarget, ease)
      camera.lookAt(target)
    }

    camera.updateProjectionMatrix()

    if (t >= 1) {
      animationRef.current = null
    } else {
      // The canvas renders on demand: keep frames coming until the move ends.
      invalidate()
    }
  })

  // Keep the part framed through what `animateTo` does not see: a camera swap, and in
  // orthographic a part or a canvas that changed size.
  useLayoutEffect(() => {
    const last = framedRef.current
    // No parts between two renders is not a new size: keep the last one, and the user's zoom.
    framedRef.current = { camera, diagonal: diagonal || last.diagonal, shorterSide }
    const target = new THREE.Vector3(...orbitTarget)

    if (camera !== last.camera) {
      // Settle a move the swap interrupted, then look the same way through the new camera.
      const anim = animationRef.current
      if (anim) {
        last.camera.position.copy(anim.endPos)
        last.camera.lookAt(anim.endTarget)
        animationRef.current = null
      }
      const forward = last.camera.getWorldDirection(new THREE.Vector3())
      const depth = target.clone().sub(last.camera.position).dot(forward)
      // R3F resizes only the camera in use, so the perspective one may have missed a resize.
      if (!isOrthographic(camera)) camera.aspect = size.width / size.height
      standAt(camera, target, forward.multiplyScalar(-Math.max(depth, 1)), diagonal)
      if (isOrthographic(camera)) fitZoom(camera, target, diagonal, shorterSide)
    } else if (!isOrthographic(camera)) {
      return
    } else if (diagonal && diagonal !== last.diagonal) {
      fitZoom(camera, target, diagonal, shorterSide)
    } else if (shorterSide !== last.shorterSide) {
      camera.zoom *= shorterSide / last.shorterSide
    } else {
      return
    }
    camera.updateProjectionMatrix()
    invalidate()
  }, [camera, orbitTarget, diagonal, shorterSide, size, invalidate])

  useImperativeHandle(ref, () => ({
    captureSnapshot: () => {
      gl.render(scene, camera)
      return gl.domElement.toDataURL('image/png')
    },
    setCameraView: (viewId: string) => {
      const position = cameraViews.find(v => v.id === viewId)?.position
      const closeUp = viewId === CLOSE_UP_VIEW && !isOrthographic(camera)
      const box = closeUp ? null : boxOfPartsOnScreen(scene) ?? bounds
      const extent = diagonalOf(box)
      const centre = new THREE.Vector3(...(closeUp ? ORIGIN : orbitTarget))
      // A view is written as a position around the origin, at a distance that suits one size
      // of part. Keep the side it looks from, and stand where the part on screen fits.
      const offset = position ? new THREE.Vector3(...position) : camera.position.clone().sub(centre)
      if (box && extent) {
        box.getCenter(centre)
        offset.normalize()
      }
      // A move still running would carry the camera off the view just chosen.
      animationRef.current = null
      if (position) camera.up.set(0, 0, 1)
      standAt(camera, centre, offset, extent)
      if (isOrthographic(camera)) fitZoom(camera, centre, extent, shorterSide)
      if (controls?.target) {
        controls.target.copy(centre)
        controls.update()
      }
      camera.updateProjectionMatrix()
      invalidate()
    },
    animateTo: (position: number[], target?: number[] | null, duration: number = 0.5, box: THREE.Box3 | null = null) => {
      const currentTarget = controls?.target
        ? controls.target.clone()
        : new THREE.Vector3(0, 0, 0)
      const endPos = new THREE.Vector3(...position)
      const endTarget = new THREE.Vector3(...(target || ORIGIN))
      const extent = diagonalOf(box)
      if (box && extent) {
        const side = endPos.clone().sub(endTarget)
        box.getCenter(endTarget)
        endPos.copy(endTarget).add(side.setLength(closest(camera, extent)))
      }

      animationRef.current = {
        startPos: camera.position.clone(),
        endPos,
        startTarget: currentTarget,
        endTarget,
        elapsed: 0,
        duration,
      }
      invalidate()
    },
    getCameraState: () => ({
      position: camera.position.toArray(),
      target: controls?.target ? controls.target.toArray() : [0, 0, 0],
    }),
  }))
  return null
})

SceneController.displayName = "SceneController"

export default SceneController
