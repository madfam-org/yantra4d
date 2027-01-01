import { Vector3, type BufferGeometry } from 'three'
import { RENDER_CREASE_ANGLE_DEG } from '@/lib/creaseNormals'

const minimumDot = Math.cos(RENDER_CREASE_ANGLE_DEG*Math.PI/180)

/** The indexed CAD export already contains normals inside each face. Two
 * adjoining faces on a loft (e.g. the violin arch) can still have a shallow
 * step in the lighting. Blend just those duplicate corners in the viewer,
 * without expanding the index or welding nearby walls of a thin shell. */
export function shadeSeams(geometry: BufferGeometry) {
  const points = geometry.getAttribute('position')
  const normals = geometry.getAttribute('normal')
  if (!normals || 'isInterleavedBufferAttribute' in points || !(points.array instanceof Float32Array)) return
  // Like Studio's creaseNormals, hash the Float32 triples without allocating
  // a string per vertex. The index buffer and source positions stay intact.
  const xyz = points.array
  const bits = new Int32Array(xyz.buffer,xyz.byteOffset,xyz.length)
  const head = new Int32Array(2**Math.ceil(Math.log2(points.count || 1))).fill(-1)
  const next = new Int32Array(points.count)
  const blends = new Map<number,Vector3>()
  const a = new Vector3(), b = new Vector3()
  function vote(index: number, own: Vector3, other: Vector3) {
    const sum = blends.get(index) ?? own.clone()
    blends.set(index,sum.add(other))
  }
  for (let i = 0; i < points.count; i++) {
    const p = 3*i, x = xyz[p], y = xyz[p+1], z = xyz[p+2]
    const hash = Math.imul(x === 0 ? 0 : bits[p],0x9e3779b1) ^
      Math.imul(y === 0 ? 0 : bits[p+1],0x85ebca6b) ^
      Math.imul(z === 0 ? 0 : bits[p+2],0xc2b2ae35)
    const key = (hash ^ (hash >>> 15)) & (head.length-1)
    next[i] = head[key]
    head[key] = i
    if (next[i] < 0) continue
    a.fromBufferAttribute(normals,i)
    for (let j = next[i]; j >= 0; j = next[j]) {
      const q = 3*j
      if (x !== xyz[q] || y !== xyz[q+1] || z !== xyz[q+2]) continue
      b.fromBufferAttribute(normals,j)
      if (a.dot(b) >= minimumDot) {
        vote(i,a,b)
        vote(j,b,a)
      }
    }
  }
  // Defer writes so the result is independent of face traversal order.
  for (const [index,sum] of blends) {
    sum.normalize()
    normals.setXYZ(index,sum.x,sum.y,sum.z)
  }
}
