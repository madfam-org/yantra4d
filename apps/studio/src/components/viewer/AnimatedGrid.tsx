import React, { useRef, useState, useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { Edges } from '@react-three/drei'
import { fetchAssemblyGeometries, isAbortError } from '../../services/domain/assemblyFetcher'
import { useManifest } from '../../contexts/project/ManifestProvider'
import { RENDER_CREASE_ANGLE_DEG } from '../../lib/creaseNormals'
import { PART_GROUP, turningReach } from '../../lib/partsOnScreen'
import type { MaterialLook } from '../../lib/materialLooks'
import PartMaterial from './PartMaterial'

interface AssemblyGeometry {
  type: string
  geometry: THREE.BufferGeometry
}

function getCombinedBox(geometries: AssemblyGeometry[]): THREE.Box3 {
  const box = new THREE.Box3()
  for (const { geometry } of geometries) {
    geometry.computeBoundingBox()
    box.union(geometry.boundingBox!)
  }
  return box
}

const ROTATION_SPEED = Math.PI / 2 // π/2 rad/s → 1 full 90° turn per second
const PAUSE_DURATION = 0.3 // seconds between rotations

interface AnimState {
  currentAngle: number
  targetAngle: number
}

interface AnimatedGridProps {
  params: Record<string, unknown>
  colors: Record<string, string>
  looks?: Record<string, MaterialLook>
  wireframe: boolean
  onReady?: () => void
  onError?: (message: string) => void
  /**
   * Fired from the unmount cleanup when the geometry fetch had not settled yet.
   * Exactly one of onReady / onError / onCancelled fires per mount, so a parent
   * waiting on "preparing" always learns the outcome. A parameter change that
   * restarts the fetch is not a cancellation: the new fetch settles instead.
   */
  onCancelled?: () => void
}

function AnimatedGrid({ params, colors, looks, wireframe, onReady, onError, onCancelled }: AnimatedGridProps) {
  const { getViewerConfig, manifest, projectSlug } = useManifest()
  const rows = params.rows as number
  const cols = params.cols as number
  const size = params.size as number
  const rotationClearance = params.rotation_clearance as number
  const tubingH = (params.tubing_H as number) ?? 0
  // Grid pitch formula: pitch = size * sqrt(2) + rotation_clearance
  const gridPitch = size * Math.SQRT2 + rotationClearance
  const defaultColor = (getViewerConfig().default_color as string) || '#e5e7eb'

  const [geometries, setGeometries] = useState<AssemblyGeometry[] | null>(null)
  const [geoBox, setGeoBox] = useState<THREE.Box3 | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Per-cube animation state: { currentAngle, targetAngle }
  const cubeCount = (rows as number) * (cols as number)
  const animState = useRef<AnimState[] | null>(null)
  const pauseTimer = useRef<number>(0)

  // Initialize/reset animation state when grid size changes
  useEffect(() => {
    const count = rows * cols
    animState.current = Array.from({ length: count }, () => ({
      currentAngle: 0,
      targetAngle: 0,
    }))
    pauseTimer.current = 0
  }, [rows, cols])

  // Derive geometry-affecting parameter keys from manifest (exclude checkboxes)
  const geometryKeys = useMemo(
    () => manifest.parameters.filter(p => p.type !== 'checkbox').map(p => p.id),
    [manifest.parameters]
  )

  // Stable hash of geometry-affecting params for dependency tracking
  const geoHash = useMemo(
    () => JSON.stringify(geometryKeys.map(k => params[k])),
    [geometryKeys, params]
  )

  // Mount tracker. Declared BEFORE the fetch effect so that on unmount its
  // cleanup runs first and the fetch cleanup below can tell "unmounted" from
  // "re-running because the parameters changed".
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  // Fetch assembly geometries on mount / param change.
  // The in-flight request is aborted on cleanup (unmount or parameter change)
  // so nothing keeps running for a grid nobody will see, and the outcome is
  // always reported: ready, error, or — if the component went away first —
  // cancelled. Without that last branch an unmount mid-fetch left the parent
  // waiting on "preparing" for a callback that could never come.
  useEffect(() => {
    const controller = new AbortController()
    let settled = false
    setError(null) // eslint-disable-line react-hooks/set-state-in-effect
    setGeometries(null)
    setGeoBox(null)
    fetchAssemblyGeometries(params, geometryKeys, projectSlug, { signal: controller.signal })
      .then(geos => {
        if (controller.signal.aborted) return
        settled = true
        setGeometries(geos)
        setGeoBox(getCombinedBox(geos))
        onReady?.()
      })
      .catch(err => {
        if (controller.signal.aborted || isAbortError(err)) return
        settled = true
        setError(err.message)
        onError?.(err.message)
      })
    return () => {
      controller.abort()
      if (!settled && !mountedRef.current) onCancelled?.()
    }
  }, [geoHash]) // eslint-disable-line react-hooks/exhaustive-deps

  // Group refs created synchronously so they're available on first render
  const groupRefs = useMemo(
    () => Array.from({ length: cubeCount }, () => React.createRef<THREE.Group>()),
    [cubeCount]
  )

  // Every cell owns its geometry. Color/wireframe rerenders reuse those
  // allocations; replacing the assembly or unmounting releases them. Cached
  // source geometry belongs to the fetcher and must never be disposed here.
  const cellGeometries = useMemo(
    () => Array.from({ length: cubeCount }, () =>
      geometries?.map(({ type, geometry }) => ({ type, geometry: geometry.clone() })) ?? []),
    [cubeCount, geometries]
  )
  useEffect(() => () => {
    for (const cell of cellGeometries) {
      for (const { geometry } of cell) geometry.dispose()
    }
  }, [cellGeometries])

  // Cache reduced motion preference (avoids per-frame matchMedia calls)
  const prefersReducedMotion = useRef(
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )

  // Animation loop — skipped entirely when user prefers reduced motion
  useFrame((_, delta) => {
    if (!animState.current || !geometries || prefersReducedMotion.current) return

    const state = animState.current
    const animatingIdx = state.findIndex(s => Math.abs(s.currentAngle - s.targetAngle) > 0.001)

    if (animatingIdx >= 0) {
      // Lerp toward target
      const s = state[animatingIdx]
      const diff = s.targetAngle - s.currentAngle
      const step = Math.sign(diff) * Math.min(Math.abs(diff), ROTATION_SPEED * delta)
      s.currentAngle += step

      // Snap when close
      if (Math.abs(s.targetAngle - s.currentAngle) < 0.01) {
        s.currentAngle = s.targetAngle
      }

      // Apply rotation
      const ref = groupRefs[animatingIdx]
      if (ref?.current) {
        ref.current.rotation.z = s.currentAngle
      }
    } else {
      // No cube animating — wait, then pick a random one
      pauseTimer.current += delta
      if (pauseTimer.current >= PAUSE_DURATION) {
        pauseTimer.current = 0
        const idx = Math.floor(Math.random() * cubeCount)
        state[idx].targetAngle += Math.PI / 2
      }
    }
  })

  // One object while the assembly stays the same, so a re-render sets nothing on the cells.
  const cellData = useMemo(() => (geoBox ? { reach: turningReach(geoBox) } : undefined), [geoBox])

  if (error || !geometries || !geoBox) return null

  const { x: cx, y: cy, z: cz } = geoBox.getCenter(new THREE.Vector3())

  // Build grid of cubes
  const cubes = []
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c
      const yPos = c * gridPitch    // columns spread along Y
      const zPos = r * (size + tubingH) + tubingH  // rows stack along Z with tubing spacers
      cubes.push(
        <group key={idx} name={PART_GROUP} userData={cellData} position={[cx, yPos + cy, zPos + cz]}>
          <group ref={groupRefs[idx]}>
          <group position={[-cx, -cy, -cz]}>
            {cellGeometries[idx].map(({ type, geometry }) => (
              <mesh key={type} geometry={geometry}>
                {wireframe ? (
                  <meshStandardMaterial
                    color={colors[type] || defaultColor}
                    roughness={0.5}
                    metalness={0.1}
                    transparent
                    opacity={0.08}
                  />
                ) : (
                  <PartMaterial look={looks?.[type] ?? 'plain'} geometry={geometry} color={colors[type] || defaultColor} />
                )}
                {/* The STL worker shades at this angle; outlining at the same one keeps lines off smooth faces. */}
                <Edges threshold={RENDER_CREASE_ANGLE_DEG} color="#374151" />
              </mesh>
            ))}
          </group>
          </group>
        </group>
      )
    }
  }

  return <group>{cubes}</group>
}

export default AnimatedGrid
