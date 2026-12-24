import * as THREE from 'three'

/** Name of every group that draws a part, to tell parts from the grid, the axes and other helpers. */
export const PART_GROUP = 'studio-part'

/**
 * The box around the parts on screen, where they are now: exploded, swung open or
 * swept, they reach past the box of their geometry. Null when no part is showing.
 * A part that turns by itself says in `userData.reach` what it stays within.
 */
export function boxOfPartsOnScreen(scene: THREE.Object3D): THREE.Box3 | null {
  // The canvas draws on demand, so a part may have moved since the last frame.
  scene.updateMatrixWorld()
  const box = new THREE.Box3()
  scene.traverseVisible((object) => {
    if (object.name !== PART_GROUP) return
    const reach = object.userData.reach as THREE.Box3 | undefined
    const part = reach ? reach.clone().applyMatrix4(object.matrixWorld) : new THREE.Box3().expandByObject(object)
    // A part placed with a setting its project does not have stands nowhere, and one NaN would spoil the box.
    if (Number.isFinite(part.min.length()) && Number.isFinite(part.max.length())) box.union(part)
  })
  return box.isEmpty() ? null : box
}

/** What something the size of `box` stays within, around its middle, while it turns about the vertical there. */
export function turningReach({ min, max }: THREE.Box3): THREE.Box3 {
  const radius = Math.hypot(max.x - min.x, max.y - min.y) / 2
  const half = (max.z - min.z) / 2
  return new THREE.Box3(new THREE.Vector3(-radius, -radius, -half), new THREE.Vector3(radius, radius, half))
}

/**
 * The corner with the lowest x, y and z of the parts on screen and of `bounds`, the box of the
 * whole model: it keeps the corner still while parts load one by one or an assembly step hides some.
 */
export function lowCorner(scene: THREE.Object3D, bounds?: THREE.Box3 | null): THREE.Vector3 | null {
  const box = boxOfPartsOnScreen(scene) ?? new THREE.Box3()
  if (bounds) box.union(bounds)
  return box.isEmpty() ? null : box.min
}
