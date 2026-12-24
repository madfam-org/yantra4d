import { useMemo } from 'react'
import type { BufferGeometry, WebGLProgramParametersWithUniforms } from 'three'
import { PLAIN_SURFACE, type LookGrain, type MaterialLook } from '../../lib/materialLooks'
import { applyLook, lookProgramKey, lookSurface, lookUniforms } from '../../lib/lookShaders'

interface PartMaterialProps {
  look: MaterialLook
  grain?: LookGrain
  geometry: BufferGeometry
  color: string
  /** The mesh carries its own colours, and they replace `color`. */
  vertexColors?: boolean
  emissive?: string
  emissiveIntensity?: number
}

/** The surface of a solid part: its colour, wearing a look (lib/materialLooks.ts). */
export default function PartMaterial({ look, ...props }: PartMaterialProps) {
  return look === 'plain' ? <PlainMaterial {...props} /> : <TexturedMaterial key={look} look={look} {...props} />
}

type SurfaceProps = Omit<PartMaterialProps, 'look'>

function PlainMaterial({ color, emissive, emissiveIntensity }: SurfaceProps) {
  return <meshStandardMaterial {...PLAIN_SURFACE} color={color} emissive={emissive} emissiveIntensity={emissiveIntensity} />
}

function TexturedMaterial({ look, grain, geometry, color, vertexColors = false, emissive = '#000000', emissiveIntensity = 0 }: SurfaceProps & { look: Exclude<MaterialLook, 'plain'> }) {
  const { roughness, metalness } = lookSurface(look)
  const clear = look === 'clear'
  const hooks = useMemo(() => {
    const uniforms = lookUniforms(geometry, grain)
    return {
      onBeforeCompile: (shader: WebGLProgramParametersWithUniforms) => applyLook(shader, look, uniforms),
      customProgramCacheKey: () => lookProgramKey(look),
    }
  }, [geometry, grain, look])
  return (
    <meshStandardMaterial
      {...hooks}
      color={vertexColors ? '#ffffff' : color}
      vertexColors={vertexColors}
      roughness={roughness}
      metalness={metalness}
      emissive={emissive}
      emissiveIntensity={emissiveIntensity}
      transparent={clear}
      depthWrite={!clear}
    />
  )
}
