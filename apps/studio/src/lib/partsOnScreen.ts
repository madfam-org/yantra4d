import * as THREE from 'three'

/** Name of every group that draws a part, to tell parts from the grid, the axes and other helpers. */
export const PART_GROUP = 'studio-part'

/**
 * The box around the parts on screen, where they are now: exploded, swung open or
 * swept, they reach past the box of their geometry. Null when no part is showing.
 */
export function boxOfPartsOnScreen(scene: THREE.Object3D): THREE.Box3 | null {
  // The canvas draws on demand, so a part may have moved since the last frame.
  scene.updateMatrixWorld()
  const box = new THREE.Box3()
  scene.traverseVisible((object) => {
    if (object.name === PART_GROUP) box.expandByObject(object)
  })
  return box.isEmpty() ? null : box
}
