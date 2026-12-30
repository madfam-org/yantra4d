import { Box3, Color, Material, Mesh, MeshStandardMaterial, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { Pack, Part } from './inspection'
import { checkExtent } from './framing'

export type Assembly = Awaited<ReturnType<typeof decode>>

export async function decode(pack: Pack) {
  const { scene, parser } = await new GLTFLoader().parseAsync(pack.model, '')
  const root = scene.children[0]
  const meshes = new Map<string, Mesh>()
  const bounds = new Map<string, Box3>()
  const materials = new Set<Material>()
  const extent = new Box3()
  root.updateMatrixWorld(true)
  for (const node of root.children) {
    const index = parser.associations.get(node)?.nodes
    const id: string = index == null ? node.name : parser.json.nodes[index].name
    const part = pack.parts.get(id)
    if (!part || !(node instanceof Mesh) || meshes.has(id) || Array.isArray(node.material)) {
      throw new Error('Unregistered component')
    }
    const geometry = node.geometry
    if (!geometry.boundingBox) geometry.computeBoundingBox()
    const dims = geometry.boundingBox.getSize(new Vector3()).toArray()
    if (dims.some((value: number,i: number) => Math.abs(part.mm[i]-value) > 0.002)) {
      throw new Error('Component size mismatch')
    }
    // A precise box visits the original positions once per instance, including
    // reused meshes. Transforming a local box would overstate rotated extents.
    const box = new Box3().setFromObject(node,true)
    extent.union(box)
    node.name = id
    meshes.set(id,node)
    bounds.set(id,box)
    materials.add(node.material)
  }
  if (meshes.size !== pack.parts.size || !meshes.size) throw new Error('Incomplete assembly')
  checkExtent(extent,pack.inspection.instrument.mm)
  materials.forEach(material => material.dispose())
  return { scene, root, bounds, extent, meshes }
}

export function token(style: CSSStyleDeclaration, name: string) {
  const [h,s,l] = style.getPropertyValue(name).trim().split(/\s+/).map(parseFloat)
  return new Color().setHSL(h/360,s/100,l/100,'srgb')
}

export function finishes(host: HTMLElement) {
  const style = getComputedStyle(host)
  const ground = token(style,'--plate')
  const quiet = token(style,'--muted-foreground')
  // Both themes use the light plate. Keep the selection blue against it.
  const selected = token(style,'--instrument-selection')
  const related = token(style,'--chart-2')
  const neutral = ground.clone().lerp(quiet,0.25)
  const finish = (color: Color, metalness = 0.08) =>
    new MeshStandardMaterial({ color, roughness: 0.55, metalness })
  // These colours distinguish part functions. They do not specify materials.
  const palette = {
    standard: finish(ground.clone().multiplyScalar(0.8),0.36),
    body: finish(neutral.clone().multiplyScalar(0.74)),
    insert: finish(neutral.clone().multiplyScalar(0.43)),
    dark: finish(neutral.clone().multiplyScalar(0.085)),
    related: finish(related),
    selected: finish(selected),
  }
  const material = (part: Part, chosen: string, group: Set<string>) => {
    if (part.id === chosen) return palette.selected
    if (group.has(part.id)) return palette.related
    if (part.type === 'standard') return palette.standard
    if (/fingerboard|bridge|rosette|black|sharp|ebony|gasket|ring|button|pad|dial/.test(part.id)) return palette.dark
    if (/rib|rim|neck|rail|case|wall|support|body|back|frame|brace/.test(part.id)) return palette.insert
    return palette.body
  }
  return { material, selected, related, ground, dispose: () => Object.values(palette).forEach(m => m.dispose()) }
}
