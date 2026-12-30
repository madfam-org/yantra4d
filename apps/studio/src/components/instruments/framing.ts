import { Box3, Matrix4, Vector3 } from 'three'

// The pack has already applied its Z-up to Y-up rotation. Choose a view of the
// broadest face and keep the long dimension on the longer side of the plate.
export function pose(box: Box3, portrait: boolean, oblique: boolean) {
  const size = box.getSize(new Vector3())
  const axes = [new Vector3(1,0,0), new Vector3(0,1,0), new Vector3(0,0,1)]
  axes.sort((a,b) => b.dot(size)-a.dot(size))
  const across = axes[portrait ? 1 : 0]
  const up = axes[portrait ? 0 : 1]
  const eye = axes[2]
  if (new Vector3().crossVectors(across,up).dot(eye) < 0) {
    if (portrait) across.negate()
    else up.negate()
  }
  if (oblique) eye.addScaledVector(across,0.21).addScaledVector(up,-0.43).normalize()
  return { eye, up }
}

export function windowSize(box: Box3, inverse: Matrix4, ratio: number) {
  const size = box.clone().applyMatrix4(inverse).getSize(new Vector3())
  const half = Math.max(size.x / ratio, size.y, 0.01)*0.575
  return { w: half*ratio, h: half }
}

export function checkExtent(box: Box3, expected: number[]) {
  const { x, y, z } = box.getSize(new Vector3())
  // Mesh positions are Float32 mm. Preserve sub-micron rounding of the table.
  if ([x,z,y].some((size,i) => !Number.isFinite(size) || Math.abs(size-expected[i]) > 0.002)) {
    throw new Error('Assembly extents do not match the part table')
  }
}
