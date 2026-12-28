import { Group, Mesh } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js'
import { asset, variant, type Figure, type Part } from './layout'

// Go back from the factory's metre Y-up frame to millimetre Z-up. Read
// the untouched print meshes, independent of orbit, cutaway and paint.
export async function printLayout(figure: Figure, part: Part, gap: number, painted = false) {
  const loader = new GLTFLoader()
  const prefix = 'rings-' + figure.diameter
  const pair = part === 'rings' ? null : (await loader.loadAsync(asset(figure, 'glb'))).scene
  const group = new Group()
  try {
    for (const name of ['base', 'cap']) {
      if ((part === 'base' || part === 'cap') && name !== part) continue
      const path = part === 'rings' ? prefix + '-' + (name === 'base' ? gap : 'cap') + '.glb'
        : name === 'base' && gap !== 30 ? figure.id + '-' + gap + '.glb' : null
      const scene = path ? (await loader.loadAsync(variant(path))).scene : pair
      const body = scene?.getObjectByName(name)
      if (!(body instanceof Mesh)) throw new Error('Missing native body')
      group.add(body)
    }
    if (painted) {
      if (part === 'rings') throw new Error('Keep fit coupons plain')
      const { paintedPlate } = await import('./paintedPlate')
      // Wait for the export before releasing the meshes in finally.
      return await paintedPlate(group, figure)
    }
    group.scale.setScalar(1000)
    group.rotateX(Math.PI / 2)
    group.updateMatrixWorld(true)
    const output = new STLExporter().parse(group, { binary: true })
    return new Blob([new Uint8Array(output.buffer, output.byteOffset, output.byteLength).slice()], { type: 'model/stl' })
  } finally {
    const dispose = (object: unknown) => {
      if (object instanceof Mesh) {
        object.geometry.dispose()
        object.material.dispose()
      }
    }
    group.traverse(dispose)
    pair?.traverse(dispose)
  }
}

export async function downloadPlate(figure: Figure, part: Part, gap: number, painted = false) {
  const file = await printLayout(figure, part, gap, painted)
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = [figure.id, part, 'gap-' + gap].join('-') + (painted ? '-paint.3mf' : '.stl')
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
