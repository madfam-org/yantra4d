import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { arrangement, asset, figures, framing, variant, type Choice, type Figure } from './layout'
import { paintMap, project } from './paint'

async function loadPair(figure: Figure) {
  const { scene } = await new GLTFLoader().loadAsync(asset(figure, 'glb'))
  const base = scene.getObjectByName('base'), cap = scene.getObjectByName('cap')
  if (!(base instanceof THREE.Mesh && cap instanceof THREE.Mesh)) throw new Error('Incomplete pair')
  const map = await paintMap(figure)
  const material = new THREE.MeshStandardMaterial({ map, roughness: 0.72 })
  const group = new THREE.Group()
  for (const part of [base, cap]) {
    project(part, figure.diameter, part === cap)
    part.material.dispose()
    part.material = material
    part.scale.setScalar(1000) // registered glTF metres to the Studio millimetre scale
    part.castShadow = true
    part.receiveShadow = true
    group.add(part)
  }
  const nominal = { base: base.geometry, cap: cap.geometry }
  const geometries = new Map<string, Promise<THREE.BufferGeometry>>()
  function load(file: string, part: 'base' | 'cap', rings: boolean) {
    if (!geometries.has(file)) {
      geometries.set(file, new GLTFLoader().loadAsync(variant(file)).then(({ scene: body }) => {
        const mesh = body.getObjectByName(part)
        if (!(mesh instanceof THREE.Mesh)) throw new Error('Missing fit body')
        mesh.material.dispose()
        if (rings) mesh.geometry.computeVertexNormals()
        else project(mesh, figure.diameter, false)
        return mesh.geometry
      }))
    }
    return geometries.get(file)!
  }
  return {
    base, cap, group, material, map,
    async geometry({ gap, part, view }: Choice) {
      if (view === 'plate' && part === 'rings') {
        const prefix = 'rings-' + figure.diameter
        return Promise.all([load(prefix + '-' + gap + '.glb', 'base', true), load(prefix + '-cap.glb', 'cap', true)])
      }
      const lower = gap === 30 ? nominal.base : await load(figure.id + '-' + gap + '.glb', 'base', false)
      return [lower, nominal.cap]
    },
    dispose() {
      nominal.base.dispose()
      nominal.cap.dispose()
      geometries.forEach(p => { void p.then(g => g.dispose(), () => {}) })
      material.dispose()
      map.dispose()
    },
  }
}

export type Viewer = ReturnType<typeof createViewer>

// Render on demand. No continuous animation loop between adjustments.
export function createViewer(host: HTMLElement, ready: () => void, fail: () => void, pick: (i: number) => void) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  const canvas = renderer.domElement
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.localClippingEnabled = true
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  host.appendChild(canvas)
  const scene = new THREE.Scene()
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 2000)
  const controls = new OrbitControls(camera, canvas)
  controls.enablePan = false
  controls.minZoom = 0.5
  controls.maxZoom = 5
  const key = new THREE.DirectionalLight(0xfff8e9, 2.05)
  key.position.set(-160, 330, 245)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  Object.assign(key.shadow.camera, { left: -230, right: 230, top: 225, bottom: -195, far: 780 })
  key.shadow.normalBias = 0.25
  key.shadow.radius = 3
  const fill = new THREE.DirectionalLight(0xf2f5ff, 0.78)
  fill.position.set(220, 110, -70)
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), new THREE.ShadowMaterial({ opacity: 0.13 }))
  floor.rotateX(-Math.PI / 2)
  floor.position.y = -0.05
  floor.receiveShadow = true
  scene.add(new THREE.HemisphereLight(0xfffcf5, 0xe8e4df, 1.53), key, fill, floor)
  const section = [new THREE.Plane(new THREE.Vector3(0, 0, -1), 0)]
  const pairs: Awaited<ReturnType<typeof loadPair>>[] = []
  let state: Choice
  let disposed = false
  let frame = 0
  const draw = () => {
    if (disposed || frame || pairs.length !== figures.length) return
    frame = requestAnimationFrame(() => {
      frame = 0
      if (!disposed) renderer.render(scene, camera)
    })
  }
  const resize = () => {
    if (!state || !host.clientWidth || !host.clientHeight) return
    renderer.setSize(host.clientWidth, host.clientHeight, false)
    const ratio = host.clientWidth / host.clientHeight
    const { width, height } = framing(state)
    const half = Math.max(height, width / ratio) / 2
    camera.left = -half * ratio
    camera.right = half * ratio
    camera.top = half
    camera.bottom = -half
    camera.updateProjectionMatrix()
    draw()
  }
  const reset = () => {
    if (!state) return
    const { middle, pitch } = framing(state)
    controls.target.set(0, middle, 0)
    camera.position.set(0, middle + 650 * Math.sin(pitch), 650 * Math.cos(pitch))
    camera.zoom = 1
    controls.update()
    resize()
  }
  async function apply(next: Choice) {
    const changed = !state || state.view !== next.view || state.selected !== next.selected || state.part !== next.part
    state = next
    if (pairs.length !== figures.length) {
      if (changed) reset()
      return
    }
    const poses = arrangement(next)
    const bodies = await Promise.all(pairs.map((pair, i) => poses[i].visible ? pair.geometry(next) : null))
    if (disposed || state !== next) return
    pairs.forEach(({ base, cap, group, material, map }, i) => {
      const pose = poses[i]
      group.visible = pose.visible
      const pair = bodies[i]
      if (!pair) return
      base.geometry = pair[0]
      cap.geometry = pair[1]
      base.visible = state.view !== 'plate' || state.part !== 'cap'
      cap.visible = state.view !== 'plate' || state.part !== 'base'
      group.position.set(pose.x, pose.y, 0)
      base.position.x = pose.baseX
      cap.position.set(pose.capX, pose.capY, 0)
      cap.rotation.x = pose.capTurn
      material.map = state.painted && state.view !== 'plate' ? map : null
      material.color.set(material.map ? 0xffffff : 0xe5ddcc)
      material.clippingPlanes = pose.cut ? section : null
      material.clipShadows = pose.cut
      material.needsUpdate = true
    })
    if (changed) reset()
    else draw()
    ready()
  }
  const set = (next: Choice) => { void apply(next).catch(() => { if (!disposed && state === next) fail() }) }
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  controls.addEventListener('change', draw)
  const ray = new THREE.Raycaster()
  let down: THREE.Vector2 | undefined
  canvas.addEventListener('pointerdown', e => { down = new THREE.Vector2(e.clientX, e.clientY) })
  canvas.addEventListener('pointerup', e => {
    if (state?.view !== 'family' || !down || down.distanceTo(new THREE.Vector2(e.clientX, e.clientY)) > 5) return
    const rect = canvas.getBoundingClientRect()
    ray.setFromCamera(new THREE.Vector2(2 * (e.clientX - rect.left) / rect.width - 1,
      1 - 2 * (e.clientY - rect.top) / rect.height), camera)
    const hit = ray.intersectObjects(pairs.map(p => p.group), true)[0]
    const i = hit ? pairs.findIndex(p => p.group === hit.object.parent) : -1
    if (i >= 0) pick(i)
  })
  canvas.addEventListener('webglcontextlost', fail)
  void (async () => {
    for (const figure of figures) {
      const pair = await loadPair(figure)
      if (disposed) { pair.dispose(); return }
      pairs.push(pair)
      scene.add(pair.group)
    }
    if (state) set(state)
  })().catch(() => { if (!disposed) fail() })
  return {
    set, reset,
    zoom(factor: number) {
      camera.zoom = THREE.MathUtils.clamp(camera.zoom * factor, controls.minZoom, controls.maxZoom)
      camera.updateProjectionMatrix()
      draw()
    },
    rotate() {
      camera.position.sub(controls.target).applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 6).add(controls.target)
      controls.update()
    },
    dispose() {
      disposed = true
      cancelAnimationFrame(frame)
      observer.disconnect()
      controls.dispose()
      canvas.removeEventListener('webglcontextlost', fail)
      pairs.forEach(p => p.dispose())
      floor.geometry.dispose()
      floor.material.dispose()
      key.shadow.dispose()
      renderer.dispose()
      canvas.remove()
    },
  }
}
