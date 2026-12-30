import {
  Box3, BufferGeometry, CylinderGeometry, DirectionalLight, Group, HemisphereLight, Mesh,
  MeshBasicMaterial, OrthographicCamera, PCFShadowMap, Raycaster, Scene, SphereGeometry, Vector2, Vector3,
  WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { pose, windowSize } from './framing'
import { decode, finishes } from './geometry'
import type { Pack, Selection, Vector } from './inspection'

export type Viewer = Awaited<ReturnType<typeof createViewer>>

export async function createViewer(
  host: HTMLElement,
  pack: Pack,
  pick: (id: string) => void,
  lost: () => void,
  signal: AbortSignal,
) {
  const model = await decode(pack)
  signal.throwIfAborted()
  const scene = new Scene()
  scene.add(model.scene)
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false })
  const canvas = renderer.domElement
  renderer.setPixelRatio(Math.min(2,window.devicePixelRatio || 1))
  host.appendChild(canvas)
  const camera = new OrthographicCamera(-1,1,1,-1,0.01,50000)
  function controls() {
    const ctrl = new OrbitControls(camera,canvas)
    ctrl.enableDamping = false
    ctrl.enablePan = true
    ctrl.minZoom = 0.4
    ctrl.maxZoom = 50
    return ctrl
  }
  let orbit = controls()
  // Keep a wide fill for bores and thin plates. The light follows the eye so
  // a view from underneath does not lose all of its visible structure.
  const key = new DirectionalLight(undefined,2.35)
  const fill = new DirectionalLight(undefined,0.95)
  fill.position.set(0.8,0.35,-0.47)
  camera.add(fill,fill.target)
  scene.add(camera,key,key.target,new HemisphereLight(undefined,undefined,1.1))
  const reach = model.extent.getSize(new Vector3()).length()
  const direction = new Vector3(-0.62,0.85,1).setLength(reach*1.3)
  model.extent.getCenter(key.target.position)
  // A single shadow pass reveals the depth of overlapping components.
  // Bound the extra pass for very dense assemblies on smaller devices.
  if (pack.inspection.instrument.triangles <= 350000) {
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = PCFShadowMap
    key.castShadow = true
    const half = 0.53*reach
    const size = Math.min(2048,renderer.capabilities.maxTextureSize)
    key.shadow.mapSize.set(size,size)
    const shadow = key.shadow.camera
    shadow.left = shadow.bottom = -half
    shadow.right = shadow.top = half
    shadow.near = reach*0.7
    shadow.far = reach*1.9
    shadow.updateProjectionMatrix()
    key.shadow.normalBias = 0.00025*reach
    key.shadow.bias = -0.00016
    for (const mesh of model.meshes.values()) mesh.castShadow = mesh.receiveShadow = true
  }

  let palette = finishes(host)
  const ink = new MeshBasicMaterial({ color: palette.selected, depthWrite: false, depthTest: false })
  const paper = new MeshBasicMaterial({ color: palette.ground, depthWrite: false, depthTest: false })
  const marks = new Group()
  scene.add(marks)
  const dot = new SphereGeometry(1,20,12)
  const rod = new CylinderGeometry(1,1,1,10)
  const markers: { mesh: Mesh; width: number; length?: number }[] = []
  const point = (v: Vector) => model.root.localToWorld(new Vector3(...v))
  function add(geometry: BufferGeometry, at: Vector3, width: number, layer: number, length?: number) {
    const mesh = new Mesh(geometry,layer%2 ? ink : paper)
    mesh.renderOrder = layer
    mesh.position.copy(at)
    markers.push({ mesh,width,length })
    marks.add(mesh)
    return mesh
  }
  function pin(at: Vector3, width = 6) {
    add(dot,at,width+2,4)
    add(dot,at,width,5)
  }

  let active: Selection | undefined
  let pending = 0
  let disposed = false
  const groupBox = new Box3()
  const ray = new Raycaster()
  const visible: Mesh[] = []
  const draw = () => {
    if (disposed || pending || !active) return
    pending = requestAnimationFrame(() => {
      pending = 0
      if (disposed || !host.clientHeight) return
      // The overlay stays legible at any magnification. Its centreline joins
      // the exact endpoints in the assembly. Thickness has no physical meaning.
      const unit = (camera.top-camera.bottom)/camera.zoom/host.clientHeight
      for (const { mesh,width,length } of markers) {
        const r = unit*width
        mesh.scale.set(r,length ?? r,r)
      }
      key.position.copy(direction).applyQuaternion(camera.quaternion).add(key.target.position)
      renderer.render(scene,camera)
    })
  }
  orbit.addEventListener('change',draw)
  const frameBox = new Box3()
  function size() {
    const width = host.clientWidth, height = host.clientHeight
    if (!active || !width || !height || frameBox.isEmpty()) return
    renderer.setSize(width,height,false)
    camera.updateMatrixWorld()
    const { w,h } = windowSize(frameBox,camera.matrixWorldInverse,width/height)
    camera.left = -w
    camera.right = w
    camera.top = h
    camera.bottom = -h
    camera.updateProjectionMatrix()
    draw()
  }
  function fit(oblique = true) {
    if (!active || groupBox.isEmpty()) return
    frameBox.copy(groupBox)
    const distance = reach
    const { eye,up } = pose(frameBox,host.clientWidth < host.clientHeight,oblique)
    const reorient = !camera.up.equals(up)
    const center = frameBox.getCenter(new Vector3())
    camera.up.copy(up)
    camera.position.copy(center).addScaledVector(eye,2*distance)
    camera.zoom = 1
    camera.far = distance*5
    // OrbitControls records the pole when constructed. On a reorientation
    // reset that pole as well as the camera to keep drag axes consistent.
    if (reorient) {
      orbit.dispose()
      orbit = controls()
      orbit.addEventListener('change',draw)
    }
    orbit.target.copy(center)
    camera.lookAt(orbit.target)
    orbit.update()
    size()
  }

  function set(selection: Selection) {
    const position = pack.inspection.positions[selection.port]
    const related = new Set(position.related)
    const reset = !active || selection.view !== active.view ||
      (selection.view === 'part' && selection.part !== active.part) ||
      (selection.view === 'related' && selection.port !== active.port)
    active = selection
    groupBox.makeEmpty()
    visible.length = 0
    for (const [id,mesh] of model.meshes) {
      mesh.visible = selection.view === 'whole' ||
        (selection.view === 'related' ? related.has(id) : selection.part === id)
      if (!mesh.visible) continue
      groupBox.union(model.bounds.get(id)!)
      mesh.material = palette.material(pack.parts.get(id)!,selection.part,related)
      visible.push(mesh)
    }
    markers.length = 0
    marks.clear()
    const spans = position.spans.filter(s => model.meshes.get(s.id)?.visible)
    if ((related.has(selection.part) || selection.view === 'related') && spans.length) {
      for (const span of spans) {
        const [a,b] = span.ends.map(point)
        const mid = a.clone().lerp(b,0.5)
        const axis = b.clone().sub(a).normalize()
        const width = span.id === selection.part || spans.length === 1 ? 1.85 : 1
        for (const layer of [2,3]) {
          const line = add(rod,mid,width+(layer===2 ? 1.1 : 0),layer,a.distanceTo(b))
          line.quaternion.setFromUnitVectors(new Vector3(0,1,0),axis)
        }
        pin(a,4)
        pin(b,4)
      }
    } else if (selection.view !== 'part' && model.meshes.get(selection.part)?.visible) {
      pin(point(pack.parts.get(selection.part)!.center))
    }
    if (reset) fit()
    else draw()
  }

  const resize = new ResizeObserver(size)
  resize.observe(host)
  const theme = new MutationObserver(() => {
    if (disposed) return
    palette.dispose()
    palette = finishes(host)
    ink.color.copy(palette.selected)
    paper.color.copy(palette.ground)
    if (active) set(active)
  })
  theme.observe(document.documentElement,{ attributes: true, attributeFilter: ['class','data-theme'] })

  let pointer: PointerEvent | null = null
  const down = (e: PointerEvent) => { pointer = e.isPrimary && e.button === 0 ? e : null }
  const up = (e: PointerEvent) => {
    const start = pointer
    pointer = null
    if (!start || e.pointerId !== start.pointerId ||
        Math.hypot(e.clientX-start.clientX,e.clientY-start.clientY) > 5) return
    const r = canvas.getBoundingClientRect()
    ray.setFromCamera(new Vector2((e.clientX-r.left)*2/r.width-1,1-(e.clientY-r.top)*2/r.height),camera)
    const hit = ray.intersectObjects(visible,false)[0]
    if (hit) pick(hit.object.name)
  }
  canvas.addEventListener('pointerdown',down)
  canvas.addEventListener('pointerup',up)
  canvas.addEventListener('webglcontextlost',lost)
  function zoom(factor: number) {
    camera.zoom = Math.max(orbit.minZoom,Math.min(orbit.maxZoom,camera.zoom*factor))
    camera.updateProjectionMatrix()
    draw()
  }
  function turn(x: number, y: number) {
    const delta = camera.position.clone().sub(orbit.target)
    const right = new Vector3(1,0,0).applyQuaternion(camera.quaternion)
    delta.applyAxisAngle(camera.up,x*Math.PI/12).applyAxisAngle(right,y*Math.PI/12)
    camera.position.copy(orbit.target).add(delta)
    orbit.update()
    draw()
  }

  function dispose() {
    if (disposed) return
    disposed = true
    cancelAnimationFrame(pending)
    resize.disconnect()
    theme.disconnect()
    canvas.removeEventListener('pointerup',up)
    canvas.removeEventListener('pointerdown',down)
    canvas.removeEventListener('webglcontextlost',lost)
    orbit.dispose()
    for (const g of new Set([...model.meshes.values()].map(m => m.geometry))) g.dispose()
    palette.dispose()
    for (const item of [ink,paper,dot,rod]) item.dispose()
    key.shadow.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
    canvas.remove()
  }
  signal.addEventListener('abort',dispose,{ once: true })
  return { set, zoom, turn, fit, dispose }
}
