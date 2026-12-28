import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { arrangement, asset, figures, framing, variant, type Choice, type Figure } from './layout'
import { paintMap, project } from './paint'
import { sectionEdge } from './section'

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
  const cuts = [sectionEdge(base), sectionEdge(cap)]
  const nominal = { base: base.geometry, cap: cap.geometry }
  const geometries = new Map<string, Promise<THREE.BufferGeometry>>()
  function load(file: string, part: 'base' | 'cap', rings: boolean) {
    if (!geometries.has(file)) {
      geometries.set(file, new GLTFLoader().loadAsync(variant(file)).then(({ scene: body }) => {
        const mesh = body.getObjectByName(part)
        if (!(mesh instanceof THREE.Mesh)) throw new Error('Missing fit body')
        mesh.material.dispose()
        if (rings) {
          const geometry = mesh.geometry
          if (geometry.index) {
            mesh.geometry = geometry.toNonIndexed()
            geometry.dispose()
          }
          if (!mesh.geometry.hasAttribute('normal')) mesh.geometry.computeVertexNormals()
        } else project(mesh, figure.diameter, false)
        return mesh.geometry
      }))
    }
    return geometries.get(file)!
  }
  return {
    base, cap, group, material, map, cuts,
    async geometry({ gap, part, view }: Choice) {
      if (view === 'plate' && part === 'rings') {
        const prefix = 'rings-' + figure.diameter
        return Promise.all([load(prefix + '-' + gap + '.glb', 'base', true), load(prefix + '-cap.glb', 'cap', true)])
      }
      const lower = gap === 30 ? nominal.base : await load(figure.id + '-' + gap + '.glb', 'base', false)
      return [lower, nominal.cap]
    },
    dispose() {
      cuts.forEach(edge => edge.dispose())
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
  renderer.shadowMap.type = THREE.PCFShadowMap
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
  key.shadow.normalBias = 0.14
  key.shadow.radius = 2.5
  const fill = new THREE.DirectionalLight(0xf2f5ff, 0.78)
  fill.position.set(220, 110, -70)
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), new THREE.ShadowMaterial({ opacity: 0.13 }))
  floor.rotateX(-Math.PI / 2)
  floor.position.y = -0.05
  floor.receiveShadow = true
  scene.add(new THREE.HemisphereLight(0xfffcf5, 0xe8e4df, 1.53), key, key.target, fill, floor)
  const section = [new THREE.Plane(new THREE.Vector3(0, 0, -1), 0)]
  const pairs: Awaited<ReturnType<typeof loadPair>>[] = []
  let pending: Choice | undefined
  let state: Choice | undefined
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
    const { width, height, middle, pitch } = framing(state)
    // Use the full shadow map for every scale, from a single 32 mm base
    // to the complete family. Centre it on the assembly, not the bed.
    const radius = 0.55 * Math.max(width, height)
    key.target.position.y = middle
    key.position.y = middle + 330
    Object.assign(key.shadow.camera, {
      left: -radius, right: radius, top: radius, bottom: -radius,
      near: 440 - radius, far: 440 + radius,
    })
    key.shadow.camera.updateProjectionMatrix()
    controls.target.set(0, middle, 0)
    camera.position.set(0, middle + 650 * Math.sin(pitch), 650 * Math.cos(pitch))
    camera.zoom = 1
    controls.update()
    resize()
  }
  async function apply(next: Choice) {
    pending = next
    if (pairs.length !== figures.length) return
    const poses = arrangement(next)
    const bodies = await Promise.all(pairs.map((pair, i) => poses[i].visible ? pair.geometry(next) : null))
    if (disposed || pending !== next) return
    // A second clearance change can supersede the first load of a different
    // view. Compare with the scene actually on screen, never a pending load.
    const changed = !state || state.view !== next.view || state.selected !== next.selected || state.part !== next.part
    state = next
    pairs.forEach(({ base, cap, group, material, map, cuts }, i) => {
      const pose = poses[i]
      group.visible = pose.visible
      const pair = bodies[i]
      if (!pair) return
      base.geometry = pair[0]
      cap.geometry = pair[1]
      base.visible = next.view !== 'plate' || next.part !== 'cap'
      cap.visible = next.view !== 'plate' || next.part !== 'base'
      group.position.set(pose.x, pose.y, 0)
      base.position.x = pose.baseX
      cap.position.set(pose.capX, pose.capY, 0)
      cap.rotation.x = pose.capTurn
      material.map = next.painted && next.view !== 'plate' ? map : null
      material.color.set(material.map ? 0xffffff : 0xe5ddcc)
      material.clippingPlanes = pose.cut ? section : null
      material.clipShadows = pose.cut
      cuts.forEach(edge => edge.show(pose.cut))
      material.needsUpdate = true
    })
    if (changed) reset()
    else draw()
    ready()
  }
  const set = (next: Choice) => { void apply(next).catch(() => { if (!disposed && pending === next) fail() }) }
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  controls.addEventListener('change', draw)
  const ray = new THREE.Raycaster()
  let down: THREE.Vector2 | undefined
  const defaultSpeed = controls.rotateSpeed
  canvas.addEventListener('pointerdown', e => {
    // Match Studio's primary mouse drag. The addon controller exposes
    // rotateSpeed instead of three-stdlib's reverseOrbit flag.
    const mouse = e.pointerType === 'mouse' && e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey
    controls.rotateSpeed = mouse ? -defaultSpeed : defaultSpeed
    down = new THREE.Vector2(e.clientX, e.clientY)
  }, true)
  const cancelPick = () => { controls.rotateSpeed = defaultSpeed; down = undefined }
  canvas.addEventListener('pointercancel', cancelPick)
  canvas.addEventListener('lostpointercapture', cancelPick)
  canvas.addEventListener('pointerup', e => {
    const origin = down
    cancelPick()
    if (state?.view !== 'family' || !origin || origin.distanceTo(new THREE.Vector2(e.clientX, e.clientY)) > 5) return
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
    if (pending) set(pending)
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
