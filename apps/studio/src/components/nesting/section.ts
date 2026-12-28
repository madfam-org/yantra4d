import { BufferGeometry, Float32BufferAttribute, LineBasicMaterial, LineSegments, Mesh } from 'three'

// The native print meshes are non-indexed after projection. Translation in
// XY and the cap's half-turn about X leave the cut plane at local z = 0.
export function sectionGeometry(body: BufferGeometry) {
  const p = body.getAttribute('position')
  const positions: number[] = []
  const zAt = (i: number) => Math.abs(p.getZ(i)) < 1e-9 ? 0 : p.getZ(i)
  for (let i = 0; i < p.count; i += 3) {
    const start = positions.length
    for (let j = 0; j < 3; j++) {
      const a = i + j, b = i + (j + 1) % 3
      const z = zAt(a), other = zAt(b)
      if (z === 0) {
        positions.push(p.getX(a), p.getY(a), 0)
      } else if (z * other < 0) {
        const t = z / (z - other)
        positions.push(p.getX(a) + t * (p.getX(b) - p.getX(a)), p.getY(a) + t * (p.getY(b) - p.getY(a)), 0)
      }
    }
    // Ignore point contacts and triangles lying entirely on the plane.
    if (positions.length !== start + 6) positions.length = start
  }
  return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(positions, 3))
}

export function sectionEdge(mesh: Mesh) {
  let source: BufferGeometry | undefined
  let edge: LineSegments | undefined
  const ink = new LineBasicMaterial({ color: 0x302c32, depthWrite: false })
  function clear() {
    edge?.removeFromParent()
    edge?.geometry.dispose()
    edge = undefined
    source = undefined
  }
  return {
    show(cut: boolean) {
      if (!cut) { clear(); return }
      if (source === mesh.geometry) return
      clear()
      source = mesh.geometry
      edge = new LineSegments(sectionGeometry(source), ink)
      mesh.add(edge)
    },
    dispose() { clear(); ink.dispose() },
  }
}
