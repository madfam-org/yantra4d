import { BufferGeometry, Float32BufferAttribute, Mesh } from 'three'
import { describe, expect, it, vi } from 'vitest'
import { sectionEdge, sectionGeometry } from './section'

function triangle(points: number[]) {
  return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(points, 3))
}

describe('native cut edges', () => {
  it('interpolates crossings, keeps coincident edges and drops isolated or coplanar hits', () => {
    const body = triangle([
      0, 0, -1, 2, 0, 1, 0, 4, 1,
      1, 1, 0, 1, 5, 0, 4, 2, -1,
      2, 1, 0, 2, 2, 1, 4, 2, 1,
      1, 1, 0, 2, 2, 0, 3, 1, 0,
    ])
    expect(Array.from(sectionGeometry(body).getAttribute('position').array))
      .toEqual([1, 0, 0, 0, 2, 0, 1, 1, 0, 1, 5, 0])
  })

  it('tracks clearance geometry changes and leaves no outline on the uncut mesh', () => {
    const mesh = new Mesh(triangle([0, 0, 0, 0, 4, 0, 4, 0, -1]))
    const section = sectionEdge(mesh)
    section.show(true)
    const old = mesh.children[0] as Mesh
    const dispose = vi.spyOn(old.geometry, 'dispose')
    section.show(true)
    expect(mesh.children).toEqual([old])
    mesh.geometry = triangle([1, 0, 0, 1, 4, 0, 4, 0, -1])
    section.show(true)
    expect(dispose).toHaveBeenCalledOnce()
    expect(mesh.children).toHaveLength(1)
    expect(mesh.children[0]).not.toBe(old)
    section.show(false)
    expect(mesh.children).toHaveLength(0)
    section.dispose()
  })
})
