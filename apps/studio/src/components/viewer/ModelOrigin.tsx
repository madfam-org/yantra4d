import { useRef, type ReactNode } from 'react'
import { useFrame } from '@react-three/fiber'
import type { Box3, Group } from 'three'
import { lowCorner } from '../../lib/partsOnScreen'

/** Ahead of the other frame callbacks: the floor grid reads where it stands in one of them. */
const BEFORE_THE_REST = -1

interface ModelOriginProps {
  /** The box of the whole model, in its own coordinates; null when only what is on screen counts. */
  bounds: Box3 | null
  /** What shows the user where zero is: the axes and the floor. */
  children: ReactNode
}

/**
 * Zero stands at the model's low corner, so all of it is at positive x, y and z, whatever its
 * parameters. Zero moves rather than the model, which keeps the coordinates it is downloaded
 * in: the ones that saved cameras, clipping, measurements and analysis results are written in.
 */
export default function ModelOrigin({ bounds, children }: ModelOriginProps) {
  const ref = useRef<Group>(null)
  useFrame(({ scene }) => {
    const origin = ref.current
    const corner = lowCorner(scene, bounds)
    if (!origin || !corner || origin.position.equals(corner)) return
    origin.position.copy(corner)
    origin.updateMatrixWorld()
  }, BEFORE_THE_REST)

  return <group ref={ref}>{children}</group>
}
