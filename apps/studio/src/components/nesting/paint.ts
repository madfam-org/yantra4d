import * as THREE from 'three'
import { asset, type Figure } from './layout'

// The projection is registered to the assembled front, not a wrap. Keep the
// back the ground colour, the lap and bore unpainted. The last two strips of
// the map hold these plain finishes so we don't have to split the native mesh.
export async function paintMap(figure: Figure) {
  const response = await fetch(asset(figure, 'svg'))
  if (!response.ok) throw new Error('Paint elevation unavailable')
  const svg = await response.text()
  const ground = new DOMParser().parseFromString(svg, 'image/svg+xml').querySelector('path')?.getAttribute('fill')
  if (!ground || !/^#[a-f0-9]{6}$/i.test(ground)) throw new Error('Invalid paint ground')
  const image = new Image()
  image.src = asset(figure, 'svg')
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = 768
  canvas.height = 900
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = ground
  ctx.fillRect(0, 0, 704, 900)
  ctx.drawImage(image, 0, 0, 600, 900)
  ctx.fillStyle = '#f3ecdc'
  ctx.fillRect(704, 0, 64, 900)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

// UV seams run between triangles. Preserve the native vertex coordinates and
// determine inward-facing surfaces in the original, open-side-up print frame.
export function project(mesh: THREE.Mesh, d: number, cap: boolean) {
  const source = mesh.geometry
  const geometry = source.index ? source.toNonIndexed() : source
  if (geometry !== source) source.dispose()
  mesh.geometry = geometry
  const position = geometry.getAttribute('position')
  if (!geometry.hasAttribute('normal')) geometry.computeVertexNormals()
  const uv = new THREE.BufferAttribute(new Float32Array(position.count * 2), 2)
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
  const sign = cap ? -1 : 1
  const offset = sign * (d / 2 + 2)
  for (let i = 0; i < position.count; i += 3) {
    a.fromBufferAttribute(position, i).multiplyScalar(1000)
    b.fromBufferAttribute(position, i + 1).multiplyScalar(1000)
    c.fromBufferAttribute(position, i + 2).multiplyScalar(1000)
    const x = (a.x + b.x + c.x) / 3 + offset
    const z = (a.z + b.z + c.z) / 3
    const tongue = !cap && (a.y + b.y + c.y) / 3 > 0.615 * d
    const normal = b.sub(a).cross(c.sub(a)).normalize()
    const bare = tongue || normal.x * x + normal.z * z < 0.01
    for (let j = i; j < i + 3; ++j) {
      const front = (0.5 + (position.getX(j) * 1000 + offset) / d) * 600
      const h = position.getY(j) * 1000 / (1.5 * d)
      uv.setXY(j, (bare ? 736 : sign * z < 0 ? 652 : front) / 768, cap ? 1 - h : h)
    }
  }
  geometry.setAttribute('uv', uv)
}
