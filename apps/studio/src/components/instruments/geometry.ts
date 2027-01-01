import { Box3, Color, Material, Mesh, MeshStandardMaterial, Vector3, Vector4, type BufferGeometry } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { applyLook, lookProgramKey, lookSurface, lookUniforms } from '@/lib/lookShaders'
import type { Pack } from './inspection'
import { checkExtent } from './framing'
import { shadeSeams } from './seamNormals'

export type Assembly = Awaited<ReturnType<typeof decode>>

export async function decode(pack: Pack) {
  const { scene, parser } = await new GLTFLoader().parseAsync(pack.model, '')
  const root = scene.children[0]
  const meshes = new Map<string, Mesh>()
  const bounds = new Map<string, Box3>()
  const materials = new Set<Material>()
  const geometries = new Set<BufferGeometry>()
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
    if (!geometries.has(geometry)) {
      shadeSeams(geometry)
      geometries.add(geometry)
    }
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

function broadFace([x,y,z]: number[]) {
  return Math.max(x*y,y*z,x*z)
}

/** Reuse the Studio's grain and weave in local millimetres. */
export function finishes(host: HTMLElement, pack: Pack, model: Assembly) {
  const style = getComputedStyle(host)
  const ground = token(style,'--plate')
  // The plate remains light in both themes.
  const selected = token(style,'--instrument-selection')
  const linked = token(style,'--chart-2')
  const section = token(style,'--instrument-section')
  const area = broadFace(pack.inspection.instrument.mm)
  const finishes = new Map<string, { material: MeshStandardMaterial; tint: Color; edge?: Vector4 }>()
  for (const [id,mesh] of model.meshes) {
    const { finish, color, grain, accidental, satin } = pack.surfaces.get(id)!
    const tint = color ? new Color(color) : ground.clone().multiplyScalar(0.76)
    if (accidental) tint.multiplyScalar(0.015)
    const metal = finish === 'metal'
    const material = new MeshStandardMaterial({
      color: tint, roughness: metal && !satin ? 0.24 : 0.48, metalness: metal ? 0.74 : 0,
    })
    if (finish === 'wood' || finish === 'fabric') {
      const uniforms = lookUniforms(mesh.geometry,grain)
      material.roughness = finish === 'wood' ? 0.39 : lookSurface(finish).roughness
      material.onBeforeCompile = shader => applyLook(shader,finish,uniforms)
      material.customProgramCacheKey = () => lookProgramKey(finish)
    }
    // A cymbal or a bell can be almost the whole picture. On large pieces
    // keep the original finish visible and concentrate the colour at the rim.
    let edge: Vector4 | undefined
    if (broadFace(pack.parts.get(id)!.mm) > area*0.015) {
      const cue = new Vector4(0,0,0,0)
      edge = cue
      const look = material.onBeforeCompile
      const key = material.customProgramCacheKey()
      material.onBeforeCompile = (shader,renderer) => {
        look.call(material,shader,renderer)
        shader.uniforms.uCue = { value:cue }
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec4 uCue;')
          .replace('#include <opaque_fragment>', `
            float rim = 1.0 - smoothstep(0.10, 0.48, abs(normal.z));
            outgoingLight = mix(outgoingLight, uCue.rgb, uCue.a * (0.055 + 0.9 * rim));
            #include <opaque_fragment>`)
      }
      material.customProgramCacheKey = () => key+'-selection'
    }
    finishes.set(id,{material,tint,edge})
    mesh.material = material
  }

  function highlight(chosen: string | null, group: Set<string>) {
    for (const [id,{material,tint,edge}] of finishes) {
      const accent = !chosen ? null : id === chosen ? selected : group.has(id) ? linked : null
      if (edge) {
        if (accent) edge.set(accent.r,accent.g,accent.b,1)
        else edge.w = 0
        continue
      }
      material.color.copy(accent ?? tint)
      material.emissive.copy(accent ?? tint)
      material.emissiveIntensity = accent ? 0.24 : 0
    }
  }

  return { highlight, selected, ground, section, dispose: () => {
    for (const {material} of finishes.values()) material.dispose()
  } }
}
