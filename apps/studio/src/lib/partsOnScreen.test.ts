import { describe, it, expect } from 'vitest'
import { BoxGeometry, Group, Mesh, Scene } from 'three'
import { PART_GROUP, boxOfPartsOnScreen } from './partsOnScreen'

/** A part of the given size, drawn from its corner at the origin. */
function part(...size: [number, number, number]) {
  const group = new Group()
  group.name = PART_GROUP
  group.add(new Mesh(new BoxGeometry(...size).translate(size[0] / 2, size[1] / 2, size[2] / 2)))
  return group
}
const rounded = (scene: Scene) => {
  const box = boxOfPartsOnScreen(scene)
  return box && [box.min, box.max].map((corner) => corner.toArray().map((n) => Math.round(n * 1e6) / 1e6 + 0))
}

describe('boxOfPartsOnScreen', () => {
  it('is null with no part on screen, whatever else is there', () => {
    const scene = new Scene()
    scene.add(new Mesh(new BoxGeometry(5000, 5000, 1)))
    expect(boxOfPartsOnScreen(scene)).toBeNull()
  })

  it('covers every part where it stands: moved apart and swung open', () => {
    const scene = new Scene()
    const exploded = new Group()
    exploded.position.set(100, 0, 0)
    exploded.add(part(10, 20, 30))
    const lid = new Group()
    lid.rotation.x = Math.PI / 2
    lid.add(part(10, 20, 30))
    scene.add(exploded, lid)
    expect(rounded(scene)).toEqual([[0, -30, 0], [110, 20, 30]])
  })

  it('leaves out parts that are hidden, or inside something hidden', () => {
    const scene = new Scene()
    const compiling = part(400, 400, 400)
    compiling.visible = false
    const paused = new Group()
    paused.visible = false
    paused.add(part(300, 300, 300))
    scene.add(part(10, 20, 30), compiling, paused)
    expect(rounded(scene)).toEqual([[0, 0, 0], [10, 20, 30]])
  })
})
