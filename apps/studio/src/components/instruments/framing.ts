import { Box3, Matrix4, Vector3 } from 'three'
import type { Model } from './inspection'

// The native assemblies are Z-up. After the GLB root rotation, +Y is up
// and the player at the front of a keyboard looks towards -Z. Keep a
// stand on its feet, and look down at bars and drum heads from above.
function assemblyPose(model: Model, portrait: boolean) {
  const { slug, family } = model
  const up = new Vector3(0,1,0)
  if (family === 'beam' || ['tabla','drum-kit','cimbalom','timpani'].includes(slug)) {
    return { up, eye:new Vector3(-0.3,slug === 'celesta' ? 0.56 : 1,1).normalize() }
  }
  if (['bell','pipe-organ','theremin','gong','bagpipe','pan-flute'].includes(slug)) {
    return { up, eye:new Vector3(-0.32,0.38,1).normalize() }
  }
  // The bore path runs from mouthpiece to bell. For the larger folded
  // instruments that local direction is different from the playing pose.
  if (['tuba','euphonium','bassoon'].includes(slug)) {
    return { up:up.negate(), eye:new Vector3(-0.28,-0.24,1).normalize() }
  }
  if (slug === 'saxophone') {
    return { up:new Vector3(-1,0,0), eye:new Vector3(0.24,0.28,1).normalize() }
  }
  if (slug === 'horn') {
    return { up, eye:new Vector3(0.5,0.56,1).normalize() }
  }
  if (slug === 'jaw-harp' || slug === 'harmonica') {
    return { up:new Vector3(0,0,-1), eye:new Vector3(0.18,1,0.83).normalize() }
  }
  if (slug === 'harp' || slug === 'lyre' ||
      portrait && ['lute','bowed','electric'].includes(family)) {
    return { up:new Vector3(-1,0,0), eye:new Vector3(0.38,1,0.26).normalize() }
  }
}

// The pack has already applied its Z-up to Y-up rotation. Choose a view of the
// broadest face and keep the long dimension on the longer side of the plate.
export function pose(box: Box3, portrait: boolean, oblique: boolean, assembly?: Model) {
  const standing = assembly && oblique && assemblyPose(assembly,portrait)
  if (standing) return standing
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
