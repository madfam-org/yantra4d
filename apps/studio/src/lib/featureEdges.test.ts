import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { featureEdges } from './featureEdges'

const edgesOf = (g: THREE.BufferGeometry, deg: number) =>
  featureEdges(g.getAttribute('position').array as Float32Array, g.index ? Uint32Array.from(g.index.array) : null, deg)
const threeEdgesOf = (g: THREE.BufferGeometry, deg: number) =>
  new THREE.EdgesGeometry(g, deg).getAttribute('position').array as Float32Array

/** The segments, whichever way round and in whatever order they come. */
const segments = (edges: Float32Array) => {
  const all: string[] = []
  for (let i = 0; i < edges.length; i += 6) {
    const end = (k: number) => Array.from(edges.slice(k, k + 3), (v) => (Math.round(v * 1e3) / 1e3 + 0).toString()).join(' ')
    all.push([end(i), end(i + 3)].sort().join(' to '))
  }
  return all.sort()
}
const boxAt = (x: number, y: number, z: number) => new THREE.BoxGeometry(10, 10, 10).toNonIndexed().translate(x, y, z)

describe('featureEdges', () => {
  it.each([
    ['box', new THREE.BoxGeometry(10, 20, 30)],
    ['cylinder', new THREE.CylinderGeometry(5, 5, 10, 24)],
    ['12-sided cylinder', new THREE.CylinderGeometry(5, 5, 10, 12)],
    ['open tube', new THREE.CylinderGeometry(5, 5, 10, 24, 1, true)],
    ['torus', new THREE.TorusGeometry(10, 3, 8, 24)],
    ['plane', new THREE.PlaneGeometry(10, 10, 3, 3)],
  ])('outlines a single surface as EdgesGeometry does: %s', (_name, geometry) => {
    for (const deg of [1, 20, 35]) {
      expect(segments(edgesOf(geometry, deg))).toEqual(segments(threeEdgesOf(geometry, deg)))
      expect(segments(edgesOf(geometry.toNonIndexed(), deg))).toEqual(segments(edgesOf(geometry, deg)))
    }
  })

  it('does not outline the triangles of a face that two pieces share', () => {
    const stacked = mergeGeometries([boxAt(0, 0, 0), boxAt(0, 0, 10)])
    // 12 edges each, less the 4 around the shared face, which are the same edges.
    expect(segments(edgesOf(stacked, 35))).toHaveLength(20)
    expect(segments(threeEdgesOf(stacked, 35)).length).toBeGreaterThan(20)
  })

  it('keeps the seam between two pieces that lie flush', () => {
    const seam = segments(edgesOf(mergeGeometries([boxAt(0, 0, 0), boxAt(10, 0, 0)]), 35)).filter((s) => /^5 \S+ \S+ to 5 /.test(s))
    expect(seam).toHaveLength(4)
  })

  it('outlines a piece that is there twice as it does one', () => {
    expect(segments(edgesOf(mergeGeometries([boxAt(0, 0, 0), boxAt(0, 0, 0)]), 35))).toEqual(segments(edgesOf(boxAt(0, 0, 0), 35)))
  })

  it('has nothing to outline in an empty mesh', () => {
    expect(featureEdges(new Float32Array(0), null, 35)).toHaveLength(0)
  })
})
