import React from 'react'
import publicSheet from '../../assets/installation-previews/sheet.glb?url&no-inline'
import { act, cleanup, renderHook } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { Box3, BufferAttribute, BufferGeometry, Scene, Mesh, BoxGeometry, MeshStandardMaterial, Texture } from 'three'

const { loadAsync, parseAsync, bearerHeaderForSameOrigin, setMeshoptDecoder, meshoptDecoder } = vi.hoisted(() => ({
  loadAsync: vi.fn(), parseAsync: vi.fn(), bearerHeaderForSameOrigin: vi.fn(), setMeshoptDecoder: vi.fn(),
  meshoptDecoder: { supported: true, ready: Promise.resolve() },
}))
vi.mock('three/examples/jsm/loaders/GLTFLoader', () => ({
  GLTFLoader: class { loadAsync = loadAsync; parseAsync = parseAsync; setRequestHeader = vi.fn(); setMeshoptDecoder = setMeshoptDecoder },
}))
vi.mock('three/examples/jsm/libs/meshopt_decoder.module.js', () => ({ MeshoptDecoder: meshoptDecoder }))
vi.mock('../../lib/januaSso', () => ({ bearerHeaderForSameOrigin }))
// The crease worker is the real routine on this thread here: the global Worker is a mock.
const creaseGate = vi.hoisted(() => ({ hold: null }))
vi.mock('../../lib/creaseNormalsWorker', async () => {
  const { computeCreaseNormals } = await vi.importActual('../../lib/creaseNormals')
  return {
    computeCreaseNormalsOffThread: async (positions, angle) => {
      if (creaseGate.hold) await creaseGate.hold
      return computeCreaseNormals(positions, angle)
    },
  }
})

let useWorkerLoader, workers
class MockWorker extends EventTarget {
  sent = []
  constructor() { super(); workers.push(this) }
  postMessage(message) { this.sent.push(message) }
  terminate = vi.fn()
  complete(index, size = 1) {
    this.dispatchEvent(new MessageEvent('message', { data: {
      id: this.sent[index].id, success: true,
      geometryData: { positions: new Float32Array([0, 0, 0, size, 0, 0, 0, size, 0]) },
    } }))
  }
}
function scene() {
  const value = new Scene()
  value.add(new Mesh(new BoxGeometry(), new MeshStandardMaterial()))
  return { scene: value }
}

beforeEach(async () => {
  vi.resetModules()
  vi.useFakeTimers()
  workers = []
  vi.stubGlobal('Worker', MockWorker)
  loadAsync.mockReset()
  parseAsync.mockReset()
  setMeshoptDecoder.mockReset()
  bearerHeaderForSameOrigin.mockReset().mockReturnValue(null)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  ;({ useWorkerLoader } = await import('./useWorkerLoader'))
})
afterEach(() => {
  cleanup()
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('useWorkerLoader lifecycle', () => {
  it('returns no geometry or scene for an absent GLB URL', () => {
    const { result } = renderHook(() => useWorkerLoader(undefined, true))
    expect(result.current).toEqual({ geometry: null, scene: null })
    expect(loadAsync).not.toHaveBeenCalled()
  })

  it('settles synchronous worker dispatch failures and permits a new worker', async () => {
    vi.spyOn(MockWorker.prototype, 'postMessage').mockImplementationOnce(() => { throw new Error('dispatch failed') })
    const first = renderHook(() => useWorkerLoader('dispatch.stl'))
    await act(async () => {})
    expect(workers[0].terminate).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
    first.unmount()
    const next = renderHook(() => useWorkerLoader('dispatch.stl'))
    await act(async () => workers[1].complete(0))
    expect(next.result.current.geometry).not.toBeNull()
  })

  it('keeps a shared STL request alive when the initiating consumer unmounts', async () => {
    const first = renderHook(() => useWorkerLoader('shared.stl'))
    const second = renderHook(() => useWorkerLoader('shared.stl'))
    first.unmount()
    expect(workers[0].sent).toHaveLength(1)
    await act(async () => workers[0].complete(0))
    expect(second.result.current.geometry?.getAttribute('position').count).toBe(3)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('settles the shared request across StrictMode effect cleanup/replay', async () => {
    const { result } = renderHook(() => useWorkerLoader('strict.stl'), {
      wrapper: ({ children }) => React.createElement(React.StrictMode, null, children),
    })
    await act(async () => workers[0].complete(0))
    expect(result.current.geometry).not.toBeNull()
    expect(workers[0].sent).toHaveLength(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not show previous STL geometry while a new URL loads or after clearing', async () => {
    const { result, rerender } = renderHook(({ url }) => useWorkerLoader(url), { initialProps: { url: 'old.stl' } })
    await act(async () => workers[0].complete(0))
    expect(result.current.geometry).not.toBeNull()
    rerender({ url: 'new.stl' })
    expect(result.current.geometry).toBeNull()
    await act(async () => workers[0].complete(1, 2))
    expect(result.current.geometry.boundingBox.max.x).toBe(2)
    rerender({ url: null })
    expect(result.current.geometry).toBeNull()
  })

  it('ignores a late shared STL result after the consumer changes URL', async () => {
    const owner = renderHook(() => useWorkerLoader('slow.stl'))
    const { result, rerender } = renderHook(({ url }) => useWorkerLoader(url), { initialProps: { url: 'slow.stl' } })
    rerender({ url: 'fast.stl' })
    await act(async () => workers[0].complete(1, 2))
    await act(async () => workers[0].complete(0, 1))
    expect(result.current.geometry.boundingBox.max.x).toBe(2)
    expect(owner.result.current.geometry.boundingBox.max.x).toBe(1)
  })

  it('ignores late GLB results and hides stale scenes when switching formats', async () => {
    let resolveOld, resolveNew
    loadAsync.mockReturnValueOnce(new Promise(r => { resolveOld = r })).mockReturnValueOnce(new Promise(r => { resolveNew = r }))
    const { result, rerender } = renderHook(({ url, glb }) => useWorkerLoader(url, glb), { initialProps: { url: 'old.glb', glb: true } })
    rerender({ url: 'new.glb', glb: true })
    const newer = scene()
    await act(async () => resolveNew(newer))
    await act(async () => resolveOld(scene()))
    expect(result.current.scene).toBe(newer.scene)
    rerender({ url: 'pending.stl', glb: false })
    expect(result.current).toEqual({ geometry: null, scene: null })
  })

  it('releases failed worker requests so remount can retry', async () => {
    const first = renderHook(() => useWorkerLoader('failed.stl'))
    await act(async () => workers[0].dispatchEvent(new ErrorEvent('error', { message: 'crash' })))
    first.unmount()
    const second = renderHook(() => useWorkerLoader('failed.stl'))
    expect(workers).toHaveLength(2)
    await act(async () => workers[1].complete(0))
    expect(second.result.current.geometry).not.toBeNull()
  })

  it('clears all pending tasks when a timed-out singleton is discarded', async () => {
    renderHook(() => useWorkerLoader('timeout-one.stl'))
    await act(async () => vi.advanceTimersByTimeAsync(1000))
    renderHook(() => useWorkerLoader('timeout-two.stl'))
    await act(async () => vi.advanceTimersByTimeAsync(119000))
    expect(workers[0].terminate).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
    renderHook(() => useWorkerLoader('timeout-two.stl'))
    expect(workers).toHaveLength(2)
  })
})


describe('consumer-owned viewer resources', () => {
  it('does not reuse cached payloads between different bearer identities', async () => {
    bearerHeaderForSameOrigin.mockReturnValue('Bearer synthetic-first')
    const first = renderHook(() => useWorkerLoader('/private.stl'))
    await act(async () => workers[0].complete(0))
    first.unmount()
    bearerHeaderForSameOrigin.mockReturnValue('Bearer synthetic-second')
    const second = renderHook(() => useWorkerLoader('/private.stl'))
    expect(workers[0].sent).toHaveLength(2)
    expect(workers[0].sent[1].authHeader).toBe('Bearer synthetic-second')
    expect(second.result.current.geometry).toBeNull()
    await act(async () => workers[0].complete(1, 2))
    expect(second.result.current.geometry.boundingBox.max.x).toBe(2)
  })

  it('evicts old payloads and releases displayed geometries over repeated model changes', async () => {
    const view = renderHook(({ url }) => useWorkerLoader(url), { initialProps: { url: 'model-0.stl' } })
    const released = []
    for (let i = 0; i < 64; i++) {
      if (i) view.rerender({ url: `model-${i}.stl` })
      await act(async () => workers[0].complete(i))
      released.push(vi.spyOn(view.result.current.geometry, 'dispose'))
    }
    view.rerender({ url: null })
    expect(released.every(release => release.mock.calls.length === 1)).toBe(true)
    expect(view.result.current.geometry).toBeNull()
    view.rerender({ url: 'model-0.stl' })
    expect(workers[0].sent).toHaveLength(65)
    await act(async () => workers[0].complete(64))
  })

  it('shares parsing without sharing mutable consumer geometry', async () => {
    const first = renderHook(() => useWorkerLoader('owned.stl'))
    const second = renderHook(() => useWorkerLoader('owned.stl'))
    await act(async () => workers[0].complete(0))
    expect(workers[0].sent).toHaveLength(1)
    expect(first.result.current.geometry).not.toBe(second.result.current.geometry)
    first.result.current.geometry.attributes.position.array[0] = 42
    expect(second.result.current.geometry.attributes.position.array[0]).toBe(0)
    const releaseFirst = vi.spyOn(first.result.current.geometry, 'dispose')
    const releaseSecond = vi.spyOn(second.result.current.geometry, 'dispose')
    first.unmount()
    expect(releaseFirst).toHaveBeenCalledTimes(1)
    expect(releaseSecond).not.toHaveBeenCalled()
    second.unmount()
    expect(releaseSecond).toHaveBeenCalledTimes(1)
  })

  it('disposes the previous STL on URL replacement and does not resurface it on A/B/A', async () => {
    const view = renderHook(({ url }) => useWorkerLoader(url), { initialProps: { url: 'a.stl' } })
    await act(async () => workers[0].complete(0))
    const original = view.result.current.geometry
    const release = vi.spyOn(original, 'dispose')
    view.rerender({ url: 'b.stl' })
    expect(release).toHaveBeenCalledTimes(1)
    view.rerender({ url: 'a.stl' })
    expect(view.result.current.geometry).toBeNull()
    await act(async () => {})
    expect(view.result.current.geometry).not.toBe(original)
    expect(view.result.current.geometry).not.toBeNull()
  })

  it('disposes a loaded GLB, analysis geometry, shared material and texture once', async () => {
    const data = scene()
    const mesh = data.scene.children[0]
    const bitmap = { close: vi.fn() }
    const texture = new Texture(bitmap)
    mesh.material.map = texture
    data.scene.add(new Mesh(mesh.geometry, mesh.material))
    const geometryDispose = vi.spyOn(mesh.geometry, 'dispose')
    const materialDispose = vi.spyOn(mesh.material, 'dispose')
    const textureDispose = vi.spyOn(texture, 'dispose')
    loadAsync.mockResolvedValue(data)
    const view = renderHook(() => useWorkerLoader('owned.glb', true))
    await act(async () => {})
    const mergedDispose = vi.spyOn(view.result.current.geometry, 'dispose')
    view.unmount()
    expect(geometryDispose).toHaveBeenCalledTimes(1)
    expect(materialDispose).toHaveBeenCalledTimes(1)
    expect(textureDispose).toHaveBeenCalledTimes(1)
    expect(bitmap.close).toHaveBeenCalledTimes(1)
    expect(mergedDispose).toHaveBeenCalledTimes(1)
  })

  it('disposes a late GLB without publishing it after unmount', async () => {
    let complete
    loadAsync.mockReturnValue(new Promise(resolve => { complete = resolve }))
    const view = renderHook(() => useWorkerLoader('late.glb', true))
    const data = scene()
    const release = vi.spyOn(data.scene.children[0].geometry, 'dispose')
    view.unmount()
    await act(async () => complete(data))
    expect(release).toHaveBeenCalledTimes(1)
  })
})

describe('prerendered previews (meshopt, silent failure)', () => {
  it('loads a public installation illustration without looking up or sending session data', async () => {
    const bytes = new ArrayBuffer(4)
    const data = scene()
    parseAsync.mockResolvedValue(data)
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => bytes })))
    const { result } = renderHook(() => useWorkerLoader(publicSheet, true, { meshopt: true }))
    await act(async () => {})
    expect(bearerHeaderForSameOrigin).not.toHaveBeenCalled()
    expect(fetch).toHaveBeenCalledWith(publicSheet, {
      credentials: 'omit', mode: 'same-origin', redirect: 'error', referrerPolicy: 'no-referrer',
    })
    expect(parseAsync).toHaveBeenCalledWith(bytes, '')
    expect(loadAsync).not.toHaveBeenCalled()
    expect(result.current.scene).toBe(data.scene)
  })

  it('reports a failed illustration fetch without staging a model or trying the protected loader', async () => {
    const onError = vi.fn()
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404 })))
    const { result } = renderHook(() => useWorkerLoader(publicSheet, true, { meshopt: true, onError }))
    await act(async () => {})
    expect(onError).toHaveBeenCalledTimes(1)
    expect(result.current.scene).toBeNull()
    expect(loadAsync).not.toHaveBeenCalled()
    expect(parseAsync).not.toHaveBeenCalled()
    expect(bearerHeaderForSameOrigin).not.toHaveBeenCalled()
  })

  it('wires the meshopt decoder on the loader before loading', async () => {
    const data = scene()
    loadAsync.mockImplementation(async () => {
      expect(setMeshoptDecoder).toHaveBeenCalledWith(meshoptDecoder)
      return data
    })
    const { result } = renderHook(() => useWorkerLoader('https://yantra4d.com/models/gridfinity.lod1.glb', true, { meshopt: true }))
    await act(async () => {})
    expect(loadAsync).toHaveBeenCalledWith('https://yantra4d.com/models/gridfinity.lod1.glb')
    expect(result.current.scene).toBe(data.scene)
  })

  it('leaves server GLBs without the decoder', async () => {
    loadAsync.mockResolvedValue(scene())
    renderHook(() => useWorkerLoader('render.glb', true))
    await act(async () => {})
    expect(setMeshoptDecoder).not.toHaveBeenCalled()
  })

  it('reports a failed load to onError instead of console.error', async () => {
    const failure = new Error('HTTP 404')
    loadAsync.mockRejectedValue(failure)
    const onError = vi.fn()
    renderHook(() => useWorkerLoader('https://yantra4d.com/models/x.lod0.glb', true, { meshopt: true, onError }))
    await act(async () => {})
    expect(onError).toHaveBeenCalledWith(failure)
    expect(console.error).not.toHaveBeenCalled()
  })
})

describe('the unit a GLB is written in', () => {
  // A 10 x 20 x 30 mm box as each writer stores it, 5 mm off the origin under its own node.
  const box = (generator, unit) => {
    const mesh = new Mesh(new BoxGeometry(10 * unit, 20 * unit, 30 * unit), new MeshStandardMaterial())
    mesh.position.set(5 * unit, 0, 0)
    const value = new Scene()
    value.add(mesh)
    return { scene: value, asset: { version: '2.0', generator } }
  }
  const load = async (data, options) => {
    loadAsync.mockResolvedValueOnce(data)
    const { result } = renderHook(() => useWorkerLoader('render.glb', true, options))
    await act(async () => {})
    return result.current
  }
  const extent = bounds => [...bounds.min.toArray(), ...bounds.max.toArray()].map(v => Math.round(v * 1e3) / 1e3)
  const MM = [0, -10, -15, 10, 10, 15]

  it('turns the CAD kernel\'s metres into millimetres, scene and analysis geometry alike', async () => {
    const { scene: shown, geometry } = await load(box('Open CASCADE Technology 8.0 [dev.opencascade.org]', 0.001))
    geometry.computeBoundingBox()
    expect(extent(geometry.boundingBox)).toEqual(MM)
    expect(extent(new Box3().setFromObject(shown))).toEqual(MM)
  })

  it.each([
    ['the API made from an STL', 'https://github.com/mikedh/trimesh', {}],
    ['of a prerendered preview', 'glTF-Transform v4.2.1', { meshopt: true }],
    ['that names no writer', undefined, {}],
  ])('leaves a GLB %s in the millimetres it came in', async (_, generator, options) => {
    const { scene: shown, geometry } = await load(box(generator, 1), options)
    geometry.computeBoundingBox()
    expect(extent(geometry.boundingBox)).toEqual(MM)
    expect(extent(new Box3().setFromObject(shown))).toEqual(MM)
  })
})

describe('meshes that arrive without normals', () => {
  // Two triangles folded 25° along the Y axis, positions only, as a GLB without normals loads.
  const folded = () => {
    const a = (25 * Math.PI) / 180
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([
      0, 0, 0, 1, 0, 0, 0, 1, 0,
      0, 0, 0, 0, 1, 0, -Math.cos(a), 0, -Math.sin(a),
    ]), 3))
    const value = new Scene()
    value.add(new Mesh(geometry, new MeshStandardMaterial({ flatShading: true })))
    return { scene: value }
  }
  const sharesNormal = geometry => {
    const n = geometry.getAttribute('normal')
    return Math.abs(n.getX(0) - n.getX(3)) < 1e-6
  }

  it('shades a GLB at the render crease angle by default, scene and analysis geometry alike', async () => {
    loadAsync.mockResolvedValueOnce(folded())
    const { result } = renderHook(() => useWorkerLoader('render.glb', true))
    await act(async () => {})
    const shown = result.current.scene.children[0]
    expect(shown.material.flatShading).toBe(false)
    // 25° is an edge in a render: the two faces keep their own normals.
    expect(sharesNormal(shown.geometry)).toBe(false)
    expect(sharesNormal(result.current.geometry)).toBe(false)
  })

  it('uses the wider angle a prerendered preview asks for', async () => {
    loadAsync.mockResolvedValueOnce(folded())
    const { result } = renderHook(() => useWorkerLoader('preview.glb', true, { meshopt: true, creaseAngleDeg: 35 }))
    await act(async () => {})
    await act(async () => {})
    expect(sharesNormal(result.current.scene.children[0].geometry)).toBe(true)
    expect(sharesNormal(result.current.geometry)).toBe(true)
  })

  it('gives an STL crease-angle normals even when the worker sends none', async () => {
    const { result } = renderHook(() => useWorkerLoader('part.stl'))
    await act(async () => workers[0].complete(0))
    const normal = result.current.geometry.getAttribute('normal')
    expect(normal.count).toBe(3)
    expect(normal.getZ(0)).toBeCloseTo(1, 6)
  })

  it('disposes a GLB abandoned while its normals are being worked out, without publishing it', async () => {
    let release
    creaseGate.hold = new Promise(resolve => { release = resolve })
    const loaded = folded()
    const mesh = loaded.scene.children[0]
    const source = mesh.geometry
    const sourceDisposed = vi.spyOn(source, 'dispose')
    loadAsync.mockResolvedValueOnce(loaded)
    const { result, unmount } = renderHook(() => useWorkerLoader('abandoned.glb', true))
    await act(async () => {})
    unmount()
    release()
    creaseGate.hold = null
    await act(async () => {})
    await act(async () => {})
    expect(result.current.scene).toBeNull()
    expect(sourceDisposed).toHaveBeenCalledTimes(1)
    expect(mesh.geometry).not.toBe(source)
    // The copy that replaced it is released with the rest of the abandoned load.
    expect(mesh.geometry.attributes.position.array.length).toBeGreaterThan(0)
  })
})
