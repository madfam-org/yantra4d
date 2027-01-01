import {
  Box3, BufferGeometry, CylinderGeometry, DirectionalLight, EquirectangularReflectionMapping, Group, HemisphereLight, Matrix4, Mesh,
  MeshBasicMaterial, NeutralToneMapping, OrthographicCamera, PCFShadowMap, Raycaster, Scene, SphereGeometry, Vector2, Vector3,
  WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { Line2 } from 'three/examples/jsm/lines/Line2.js'
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js'
import { ENVIRONMENT_HDRI_PATH, environmentFile } from '@/lib/environmentPresets'
import { contact, wirePoint } from './contacts'
import { selectedStop } from './controls'
import { pose, windowSize } from './framing'
import { decode, finishes } from './geometry'
import type { Pack, Selection, Vector } from './inspection'
import { mark } from './playing'
import { createSection, initialCut, radialCut, type Axis, type Cut } from './section'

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
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, stencil: true, preserveDrawingBuffer: false })
  renderer.localClippingEnabled = true
  renderer.toneMapping = NeutralToneMapping
  renderer.toneMappingExposure = 0.9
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
  const key = new DirectionalLight(undefined,2.1)
  const fill = new DirectionalLight(undefined,0.75)
  fill.position.set(0.8,0.35,-0.47)
  camera.add(fill,fill.target)
  scene.add(camera,key,key.target,new HemisphereLight(undefined,undefined,0.8))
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

  let palette = finishes(host,pack,model)
  const ink = new MeshBasicMaterial({ color: palette.selected, depthWrite: false, depthTest: false, toneMapped: false })
  const paper = new MeshBasicMaterial({ color: palette.ground, depthWrite: false, depthTest: false, toneMapped: false })
  // Reuse the same loop and line materials across radii, components and
  // sections. Width is in CSS pixels, while the radius stays in local mm.
  const loop = new LineGeometry()
  const vertices: number[] = []
  for (let i=0; i<=192; i++) {
    const a = 2*Math.PI*i/192
    vertices.push(Math.cos(a),Math.sin(a),0)
  }
  loop.setPositions(vertices)
  const style = { depthWrite:false, depthTest:false, toneMapped:false }
  const under = new LineMaterial({ ...style, linewidth:5, color:palette.ground })
  const trace = new LineMaterial({ ...style, linewidth:2.5, color:palette.selected })
  const slice = createSection(scene,model,[ink,paper,under,trace],renderer.getContext().getContextAttributes()?.stencil === true)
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
  function playingPoint(at: Vector3) {
    add(dot,at,9,6)
    add(dot,at,7,7)
    add(dot,at,4,8)
  }
  function segment(a: Vector3, b: Vector3, width: number) {
    const mid = a.clone().lerp(b,0.5)
    const axis = b.clone().sub(a).normalize()
    for (const layer of [2,3]) {
      const line = add(rod,mid,width+(layer===2 ? 1.1 : 0),layer,a.distanceTo(b))
      line.quaternion.setFromUnitVectors(new Vector3(0,1,0),axis)
    }
  }

  let active: Selection | undefined
  let circle: { mesh: Mesh; z: number } | undefined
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
  // The same local studio reflections as the project editor. Keep the
  // direct lights usable while loading and when the HDR is unavailable.
  void new HDRLoader().loadAsync(ENVIRONMENT_HDRI_PATH+environmentFile('studio')).then(map => {
    if (disposed) return map.dispose()
    map.mapping = EquirectangularReflectionMapping
    scene.environmentIntensity = 0.16
    scene.environment = map
    draw()
  }, () => undefined)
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
    const assembly = active.view === 'whole' ? pack.inspection.instrument : undefined
    const { eye,up } = pose(frameBox,host.clientWidth < host.clientHeight,oblique,assembly)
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
      visible.push(mesh)
    }
    palette.highlight(marks.visible ? selection.part : null,related)
    markers.length = 0
    circle = undefined
    marks.clear()
    if (related.has(selection.part) || selection.view === 'related') {
      const spans = position.spans.filter(s => model.meshes.get(s.id)?.visible)
      for (const span of spans) {
        const [a,b] = span.ends.map(point)
        segment(a,b,span.id === selection.part || spans.length === 1 ? 1.85 : 1)
        pin(a,4)
        pin(b,4)
        if (selection.contact !== undefined) playingPoint(point(wirePoint(span,selection.contact/100)))
      }
      for (const strike of selection.strikes ?? []) {
        const mesh = model.meshes.get(strike.part)
        if (!mesh?.visible || !mesh.geometry.boundingBox) continue
        const path = mark(strike,mesh.geometry.boundingBox)
        const local = (v: Vector) => new Vector3(...v).applyMatrix4(mesh.matrixWorld)
        if (path?.kind === 'line') segment(local(path.from),local(path.to),1.85)
        if (path?.kind === 'point') playingPoint(local(path.at))
        if (path?.kind === 'circle') {
          if (!circle || strike.part === selection.part) circle = { mesh, z:path.z }
          const transform = new Matrix4().makeTranslation(0,0,path.z).scale(new Vector3(path.radius,path.radius,1))
          for (const material of [under,trace]) {
            const ring = new Line2(loop,material)
            ring.matrixAutoUpdate = false
            ring.matrix.multiplyMatrices(mesh.matrixWorld,transform)
            ring.renderOrder = material === under ? 2 : 3
            marks.add(ring)
          }
        }
      }
    }
    const { guide } = selection
    if (guide && 'start' in guide && model.meshes.get(guide.part)?.visible) {
      // The rod gap and slide travel can leave the assembly bounds. Fit
      // their full range once, so changing notes retains the camera pose.
      groupBox.expandByPoint(point(guide.limit))
      const a = point(guide.start)
      const b = point(guide.end)
      if (guide.kind === 'slide') pin(a,4)
      if (guide.mm > 0) segment(a,b,1.85)
      if (guide.sweep) {
        const destination = point(guide.sweep.end)
        if (guide.sweep.mm > guide.mm) segment(b,destination,1.85)
        pin(b)
        playingPoint(destination)
      } else playingPoint(b)
    }
    if (model.meshes.get(selection.part)?.visible) {
      const stop = selectedStop(selection)
      if (stop) {
        const a = point(stop.control.origin)
        if (stop.state === 'pressed') {
          const b = point(stop.end)
          groupBox.expandByPoint(b)
          segment(a,b,1.85)
          pin(a,4)
          playingPoint(b)
        } else if (stop.state === 'open' || stop.state === 'partial') playingPoint(a)
        else pin(a)
      } else if (!guide || !('start' in guide) || guide.part !== selection.part) {
        const control = contact(pack,selection,model)
        if (control) pin(point(control))
      }
    }
    if (reset) fit()
    else draw()
  }

  function highlight(show: boolean) {
    marks.visible = show
    if (active) {
      palette.highlight(show ? active.part : null,new Set(pack.inspection.positions[active.port].related))
      draw()
    }
  }
  function section(cut: Cut | null) {
    slice.set(cut,palette.section)
    draw()
  }
  function initialSection(axis?: Axis) {
    const eye = camera.position.clone().sub(orbit.target)
    if (!axis && circle) return radialCut(groupBox,model.root.matrixWorld,eye,circle.mesh.matrix,circle.z)
    const cut = initialCut(groupBox,model.root.matrixWorld,eye,axis)
    // A flared bell can move the box centre completely outside the main
    // bore. Start the longitudinal cut through the selected head instead.
    if (!axis && active?.view === 'whole' && active.part === 'head' && cut.axis !== 'z' &&
        ['brass','woodwind'].includes(pack.inspection.instrument.family)) {
      const center = pack.parts.get(active.part)!.center[cut.axis === 'x' ? 0 : 1]
      cut.value = Math.round(center*1000)/1000
    }
    return cut
  }

  const resize = new ResizeObserver(size)
  resize.observe(host)
  const theme = new MutationObserver(() => {
    if (disposed) return
    palette.dispose()
    palette = finishes(host,pack,model)
    slice.refresh(palette.section)
    ink.color.copy(palette.selected)
    paper.color.copy(palette.ground)
    trace.color.copy(palette.selected)
    under.color.copy(palette.ground)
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
    const hit = ray.intersectObjects(visible,false).find(result => slice.visible(result.point))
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
    slice.dispose()
    scene.environment?.dispose()
    for (const g of new Set([...model.meshes.values()].map(m => m.geometry))) g.dispose()
    palette.dispose()
    for (const item of [ink,paper,dot,rod,loop,trace,under]) item.dispose()
    key.shadow.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
    canvas.remove()
  }
  signal.addEventListener('abort',dispose,{ once: true })
  return { set, zoom, turn, fit, highlight, section, initialSection, dispose }
}
