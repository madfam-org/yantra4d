import {
  AlwaysStencilFunc, BackSide, Box3, Color, DecrementWrapStencilOp, DoubleSide, FrontSide,
  IncrementWrapStencilOp, Matrix4, Mesh, MeshBasicMaterial, NotEqualStencilFunc, Plane,
  PlaneGeometry, Vector3, type Material, type Scene,
} from 'three'
import type { Assembly } from './geometry'
import { axes } from './inspection'

export type Axis = (typeof axes)[number]
export type Cut = { axis: Axis; min: number; max: number; value: number; reverse: boolean }

/** Report the plane in the assembly's own Z-up millimetres. The export's
 * root is a rigid axis swap. Positive coordinates need not start at zero. */
export function initialCut(bounds: Box3, root: Matrix4, eye: Vector3, along?: Axis): Cut {
  const inverse = root.clone().invert()
  const local = bounds.clone().applyMatrix4(inverse)
  const view = eye.clone().transformDirection(inverse)
  const axis = along ?? axes.reduce((a,b) => Math.abs(view[a]) >= Math.abs(view[b]) ? a : b)
  const min = Math.ceil(local.min[axis]*1000)/1000
  const max = Math.floor(local.max[axis]*1000)/1000
  return { axis, min, max, value: Math.round((min+max)*500)/1000, reverse: view[axis] < 0 }
}

export function cutPlane(cut: Cut, root: Matrix4) {
  const sign = cut.reverse ? 1 : -1
  const normal = new Vector3()
  normal[cut.axis] = sign
  return new Plane(normal,-sign*cut.value).applyMatrix4(root)
}

/** Cut across the active circle. A camera-facing cut through the assembly
 * centre can otherwise remove the entire plate of a suspended gong. */
export function radialCut(bounds: Box3, root: Matrix4, eye: Vector3, local: Matrix4, z: number) {
  const aim = eye.clone().transformDirection(root.clone().invert())
  const normal = new Vector3(0,0,1).transformDirection(local)
  // Keep at least half the diameter projected on the chosen assembly axis.
  const candidates = axes.filter(k => normal[k]**2 <= 0.75)
  const axis = candidates.reduce((a,b) => Math.abs(aim[a]) >= Math.abs(aim[b]) ? a : b)
  const cut = initialCut(bounds,root,eye,axis)
  const center = new Vector3(0,0,z).applyMatrix4(local)
  cut.value = Math.max(cut.min,Math.min(cut.max,Math.round(center[axis]*1000)/1000))
  return cut
}

function mask(plane: Plane, back: boolean) {
  const op = back ? IncrementWrapStencilOp : DecrementWrapStencilOp
  return new MeshBasicMaterial({
    side: back ? BackSide : FrontSide, clippingPlanes: [plane],
    colorWrite: false, depthWrite: false, depthTest: false,
    stencilWrite: true, stencilFunc: AlwaysStencilFunc,
    stencilFail: op, stencilZFail: op, stencilZPass: op,
  })
}

/** Count the two windings of each cut mesh before drawing any colour.
 * A cap covers only pixels inside solid walls, leaving bores and cavities
 * open. The extra passes share geometry and run only while sectioning. */
export function createSection(scene: Scene, model: Assembly, markers: Material[], stencil: boolean) {
  const plane = new Plane()
  const masks = [mask(plane,true), mask(plane,false)]
  const passes: Mesh[] = []
  const radius = model.extent.getSize(new Vector3()).length()
  const cap = new Mesh(new PlaneGeometry(radius*2,radius*2),new MeshBasicMaterial({
    side: DoubleSide, stencilWrite: true, stencilFunc: NotEqualStencilFunc,
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
  }))
  cap.renderOrder = -1
  cap.visible = false
  scene.add(cap)
  let active: Cut | null = null

  function set(cut: Cut | null, color: Color, refresh = false) {
    const changed = !!cut !== !!active
    active = cut
    if (cut) {
      plane.copy(cutPlane(cut,model.root.matrixWorld))
      if (stencil && !passes.length) {
        for (const mesh of model.meshes.values()) {
          for (const material of masks) {
            const pass = new Mesh(mesh.geometry,material)
            pass.renderOrder = -2
            mesh.add(pass)
            passes.push(pass)
          }
        }
      }
      cap.material.color.copy(color)
      plane.projectPoint(model.extent.getCenter(new Vector3()),cap.position)
      cap.quaternion.setFromUnitVectors(new Vector3(0,0,1),plane.normal)
    }
    cap.visible = !!cut && stencil
    if (!changed && !refresh) return
    for (const pass of passes) pass.visible = !!cut
    const planes = cut ? [plane] : null
    for (const mesh of model.meshes.values()) {
      const material = mesh.material as Material
      material.clippingPlanes = planes
      material.clipShadows = !!cut
      // Pick the first wall beyond the cut, including an exposed back face.
      const side = cut ? DoubleSide : FrontSide
      if (side !== material.side) {
        material.side = side
        material.needsUpdate = true
      }
    }
    for (const material of markers) material.clippingPlanes = planes
  }

  return {
    set,
    refresh: (color: Color) => set(active,color,true),
    visible: (point: Vector3) => !active || plane.distanceToPoint(point) >= 0,
    dispose() {
      for (const pass of passes) pass.removeFromParent()
      for (const material of masks) material.dispose()
      cap.removeFromParent()
      cap.geometry.dispose()
      cap.material.dispose()
    },
  }
}
