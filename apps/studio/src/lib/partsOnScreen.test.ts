import { describe, it, expect } from 'vitest'
import { Box3, BoxGeometry, Group, Mesh, Scene, Vector3 } from 'three'
import { PART_GROUP, boxOfPartsOnScreen, lowCorner, turningReach } from './partsOnScreen'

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

  it('leaves out a part that stands nowhere', () => {
    const scene = new Scene()
    const lost = part(10, 20, 30)
    lost.position.y = NaN
    scene.add(lost)
    expect(boxOfPartsOnScreen(scene)).toBeNull()
    scene.add(part(10, 20, 30))
    expect(rounded(scene)).toEqual([[0, 0, 0], [10, 20, 30]])
  })

  it('takes a part that turns by itself at its full reach, where it stands', () => {
    const scene = new Scene()
    const cell = part(6, 8, 10)
    cell.userData.reach = turningReach(new Box3(new Vector3(0, 0, 0), new Vector3(6, 8, 10)))
    cell.position.set(100, 0, 0)
    scene.add(cell)
    // Half of its 10 mm diagonal to every side, however it is turned just now.
    expect(rounded(scene)).toEqual([[95, -5, -5], [105, 5, 5]])
  })
})

describe('lowCorner', () => {
  const bounds = new Box3(new Vector3(-5, 0, 2), new Vector3(5, 5, 5))

  it('is the lowest of the parts on screen and of the whole model, axis by axis', () => {
    const scene = new Scene()
    scene.add(part(10, 20, 30))
    expect(lowCorner(scene)?.toArray()).toEqual([0, 0, 0])
    expect(lowCorner(scene, bounds)?.toArray()).toEqual([-5, 0, 0])
    expect(bounds.min.toArray()).toEqual([-5, 0, 2])
  })

  it('is that of the model while nothing shows yet, and null when there is no model either', () => {
    expect(lowCorner(new Scene(), bounds)?.toArray()).toEqual([-5, 0, 2])
    expect(lowCorner(new Scene())).toBeNull()
  })
})
