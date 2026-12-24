import { useEffect, useMemo } from 'react'
import { BufferAttribute, BufferGeometry } from 'three'

interface StressMeshProps {
  geometry: BufferGeometry
  /** One colour per vertex of `geometry` (lib/stressMap.ts). */
  colours: BufferAttribute
  wireframe: boolean
}

/**
 * StressMesh — a part drawn in the stress map's colours.
 *
 * It draws a geometry of its own over the same arrays, so the part's geometry and
 * the loaded scene keep the colours they came with when the map is hidden.
 */
export default function StressMesh({ geometry, colours, wireframe }: StressMeshProps) {
  const painted = useMemo(() => {
    const copy = new BufferGeometry()
    for (const name of ['position', 'normal']) {
      const source = geometry.getAttribute(name)
      if (source) copy.setAttribute(name, new BufferAttribute(source.array, source.itemSize))
    }
    if (geometry.index) copy.setIndex(new BufferAttribute(geometry.index.array, 1))
    copy.setAttribute('color', colours)
    return copy
  }, [geometry, colours])
  useEffect(() => () => painted.dispose(), [painted])

  return (
    <mesh geometry={painted}>
      <meshStandardMaterial
        key={String(wireframe)}
        vertexColors
        roughness={0.5}
        metalness={0.1}
        transparent={wireframe}
        opacity={wireframe ? 0.2 : 1}
      />
    </mesh>
  )
}
