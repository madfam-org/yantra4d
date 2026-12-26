import { describe, it, expect, vi } from 'vitest'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { computeVolumeMm3, computeBoundingBox, computeCentroid, estimatePrint, getMaterialProfiles, buildMaterialLookup, profileForTargetMaterial, fetchMaterialPricing } from './printEstimator'

describe('printEstimator', () => {
  it('does not cache an abandoned response even if parsing finishes after a fresh request', async () => {
    const quote = currency => ({
      pricing: { currency, p10_per_kg: 100, p50_per_kg: 200, p90_per_kg: 300 },
      source: 'forgesight',
    })
    let finish
    const parsing = new Promise(resolve => { finish = resolve })
    const read = vi.fn(() => parsing)
    const fetch = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({ ok: true, json: read })
      .mockResolvedValueOnce({ ok: true, json: async () => quote('USD') })
      .mockRejectedValue(new Error('Unexpected request'))
    try {
      const controller = new AbortController()
      const stale = fetchMaterialPricing('fixture', undefined, controller.signal)
      await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1))
      controller.abort()
      const current = await fetchMaterialPricing('fixture')
      expect(current.currency).toBe('USD')
      finish(quote('MXN'))
      expect(await stale).toBeNull()
      expect(await fetchMaterialPricing('fixture')).toEqual(current)
      expect(fetch).toHaveBeenCalledTimes(2)
    } finally {
      fetch.mockRestore()
    }
  })

  describe('computeVolumeMm3', () => {
    it('returns 0 for null geometry', () => {
      expect(computeVolumeMm3(null)).toBe(0)
    })

    it('returns 0 for geometry without position attribute', () => {
      expect(computeVolumeMm3({ attributes: {} })).toBe(0)
    })

    it('computes volume of a simple tetrahedron', () => {
      // A tetrahedron with vertices at:
      // (0,0,0), (1,0,0), (0,1,0), (0,0,1)
      // Volume = 1/6
      const positions = new Float32Array([
        // Face 1: (0,0,0), (1,0,0), (0,1,0)
        0, 0, 0, 1, 0, 0, 0, 1, 0,
        // Face 2: (0,0,0), (1,0,0), (0,0,1)
        0, 0, 0, 1, 0, 0, 0, 0, 1,
        // Face 3: (0,0,0), (0,1,0), (0,0,1)
        0, 0, 0, 0, 1, 0, 0, 0, 1,
        // Face 4: (1,0,0), (0,1,0), (0,0,1)
        1, 0, 0, 0, 1, 0, 0, 0, 1,
      ])

      const geometry = {
        attributes: {
          position: {
            count: 12,
            getX: (i) => positions[i * 3],
            getY: (i) => positions[i * 3 + 1],
            getZ: (i) => positions[i * 3 + 2],
          }
        },
        index: null,
      }

      const volume = computeVolumeMm3(geometry)
      // Volume of unit tetrahedron = 1/6 ≈ 0.1667
      expect(volume).toBeCloseTo(1 / 6, 2)
    })

    it('computes volume with indexed geometry', () => {
      const positions = new Float32Array([
        0, 0, 0,  // 0
        10, 0, 0, // 1
        0, 10, 0, // 2
        0, 0, 10, // 3
      ])
      const indices = new Uint16Array([
        0, 1, 2,
        0, 1, 3,
        0, 2, 3,
        1, 2, 3,
      ])

      const geometry = {
        attributes: {
          position: {
            count: 4,
            getX: (i) => positions[i * 3],
            getY: (i) => positions[i * 3 + 1],
            getZ: (i) => positions[i * 3 + 2],
          }
        },
        index: {
          count: 12,
          getX: (i) => indices[i],
        },
      }

      const volume = computeVolumeMm3(geometry)
      // Volume of tetrahedron with edge 10 = 10^3/6 ≈ 166.67
      expect(volume).toBeCloseTo(1000 / 6, 0)
    })
  })

  describe('computeBoundingBox', () => {
    it('returns zeros for null geometry', () => {
      expect(computeBoundingBox(null)).toEqual({ width: 0, depth: 0, height: 0 })
    })

    it('computes bounding box dimensions', () => {
      const geometry = {
        computeBoundingBox: function () {
          this.boundingBox = {
            min: { x: -5, y: -10, z: 0 },
            max: { x: 15, y: 10, z: 30 },
          }
        },
        boundingBox: null,
      }

      const bbox = computeBoundingBox(geometry)
      expect(bbox.width).toBe(20)   // x range
      expect(bbox.depth).toBe(20)   // y range
      expect(bbox.height).toBe(30)  // z range (Z-up)
    })
  })

  describe('computeCentroid', () => {
    it('returns zero vector for null geometry', () => {
      expect(computeCentroid(null)).toEqual({ x: 0, y: 0, z: 0 })
    })

    it('computes centroid of a simple tetrahedron', () => {
      // Tetrahedron vertices: (0,0,0), (1,0,0), (0,1,0), (0,0,1)
      // Centroid is average of vertices: (0.25, 0.25, 0.25)
      const positions = new Float32Array([
        // Face 1: (0,0,0), (1,0,0), (0,1,0)
        0, 0, 0, 1, 0, 0, 0, 1, 0,
        // Face 2: (0,0,0), (1,0,0), (0,0,1)
        0, 0, 0, 1, 0, 0, 0, 0, 1,
        // Face 3: (0,0,0), (0,1,0), (0,0,1)
        0, 0, 0, 0, 1, 0, 0, 0, 1,
        // Face 4: (1,0,0), (0,1,0), (0,0,1)
        1, 0, 0, 0, 1, 0, 0, 0, 1,
      ])

      const geometry = {
        attributes: {
          position: {
            count: 12,
            getX: (i) => positions[i * 3],
            getY: (i) => positions[i * 3 + 1],
            getZ: (i) => positions[i * 3 + 2],
          }
        },
        index: null,
      }

      const centroid = computeCentroid(geometry)
      expect(centroid.x).toBeCloseTo(0.25, 2)
      expect(centroid.y).toBeCloseTo(0.25, 2)
      expect(centroid.z).toBeCloseTo(0.25, 2)
    })

    it('computes centroid of a cube', () => {
      // Cube centered at (10, 10, 10) with side 2
      // Vertices: (9,9,9) to (11,11,11)
      // Centroid should be (10, 10, 10)
      // Represented as 2 triangles per face (12 triangles)
      // Simplification: just check that if we offset the previous tetrahedron, the centroid offsets too.

      const positions = new Float32Array([
        // Face 1: P0, P2, P1 (points down/out in Z)
        10, 10, 10, 10, 11, 10, 11, 10, 10,
        // Face 2: P0, P1, P3 (points out in Y)
        10, 10, 10, 11, 10, 10, 10, 10, 11,
        // Face 3: P0, P3, P2 (points out in X)
        10, 10, 10, 10, 10, 11, 10, 11, 10,
        // Face 4: P1, P2, P3 (points out)
        11, 10, 10, 10, 11, 10, 10, 10, 11,
      ])

      const geometry = {
        attributes: {
          position: {
            count: 12,
            getX: (i) => positions[i * 3],
            getY: (i) => positions[i * 3 + 1],
            getZ: (i) => positions[i * 3 + 2],
          }
        },
        index: null,
      }

      const centroid = computeCentroid(geometry)
      expect(centroid.x).toBeCloseTo(10.25, 2)
      expect(centroid.y).toBeCloseTo(10.25, 2)
      expect(centroid.z).toBeCloseTo(10.25, 2)
    })
  })

  describe('estimatePrint', () => {
    const volumeMm3 = 10000 // 10 cm³
    const bbox = { width: 30, depth: 30, height: 20 }

    it('returns time, filament, and material for PLA', () => {
      const result = estimatePrint(volumeMm3, bbox, 'pla')
      expect(result.material).toBe('PLA')
      expect(result.time).toHaveProperty('hours')
      expect(result.time).toHaveProperty('minutes')
      expect(result.filament).toHaveProperty('grams')
      expect(result.filament).toHaveProperty('meters')
      expect(result.filament).toHaveProperty('cost')
    })

    it('calculates positive filament weight', () => {
      const result = estimatePrint(volumeMm3, bbox, 'pla')
      expect(result.filament.grams).toBeGreaterThan(0)
      expect(result.filament.meters).toBeGreaterThan(0)
      expect(result.filament.cost).toBeGreaterThan(0)
    })

    it('PLA is denser than ABS', () => {
      const pla = estimatePrint(volumeMm3, bbox, 'pla')
      const abs = estimatePrint(volumeMm3, bbox, 'abs')
      expect(pla.filament.grams).toBeGreaterThan(abs.filament.grams)
    })

    it('higher infill increases weight', () => {
      const low = estimatePrint(volumeMm3, bbox, 'pla', { infill: 0.10 })
      const high = estimatePrint(volumeMm3, bbox, 'pla', { infill: 0.50 })
      expect(high.filament.grams).toBeGreaterThan(low.filament.grams)
    })

    it('falls back to PLA for unknown material', () => {
      const result = estimatePrint(volumeMm3, bbox, 'unknown_material')
      expect(result.material).toBe('PLA')
    })

    it('respects speed override', () => {
      const slow = estimatePrint(volumeMm3, bbox, 'pla', { speed: 20 })
      const fast = estimatePrint(volumeMm3, bbox, 'pla', { speed: 100 })
      const slowTotal = slow.time.hours * 60 + slow.time.minutes
      const fastTotal = fast.time.hours * 60 + fast.time.minutes
      expect(slowTotal).toBeGreaterThan(fastTotal)
    })

    it('uses custom material from lookup when provided', () => {
      const customLookup = {
        custom_resin: {
          name: 'Custom Resin',
          density: 1.2,
          speed: 30,
          layerHeight: 0.1,
          costPerKg: 50,
          nozzleDiameter: 0.4,
        },
      }
      const result = estimatePrint(volumeMm3, bbox, 'custom_resin', {}, customLookup)
      expect(result.material).toBe('Custom Resin')
      expect(result.filament.grams).toBeGreaterThan(0)
    })
  })

  describe('getMaterialProfiles', () => {
    it('returns array of material profiles', () => {
      const profiles = getMaterialProfiles()
      expect(profiles.length).toBeGreaterThanOrEqual(4)
      expect(profiles.find(p => p.id === 'pla')).toBeTruthy()
      expect(profiles.find(p => p.id === 'petg')).toBeTruthy()
      expect(profiles.find(p => p.id === 'abs')).toBeTruthy()
      expect(profiles.find(p => p.id === 'tpu')).toBeTruthy()
    })

    it('each profile has id and name', () => {
      const profiles = getMaterialProfiles()
      for (const p of profiles) {
        expect(p.id).toBeTruthy()
        expect(p.name).toBeTruthy()
      }
    })

    it('returns only built-in profiles when manifestMaterials is empty', () => {
      const profiles = getMaterialProfiles([])
      expect(profiles.length).toBeGreaterThanOrEqual(4)
      expect(profiles.find(p => p.id === 'pla')).toBeTruthy()
    })

    it('merges custom manifest materials with built-in profiles', () => {
      const custom = [{ id: 'nylon', name: 'Nylon PA12' }]
      const profiles = getMaterialProfiles(custom)
      expect(profiles.find(p => p.id === 'nylon')).toBeTruthy()
      expect(profiles.find(p => p.id === 'nylon').name).toBe('Nylon PA12')
      // Built-in profiles should still be present
      expect(profiles.find(p => p.id === 'pla')).toBeTruthy()
    })

    it('custom materials override built-in profiles with same id', () => {
      const custom = [{ id: 'pla', name: 'Custom PLA+' }]
      const profiles = getMaterialProfiles(custom)
      const plaEntries = profiles.filter(p => p.id === 'pla')
      expect(plaEntries).toHaveLength(1)
      expect(plaEntries[0].name).toBe('Custom PLA+')
    })
  })

  describe('buildMaterialLookup', () => {
    it('reads a material spelled as the manifest guide shows it', () => {
      // docs/reference/manifest.md: `label` and `density_g_cm3`, no `name` or `density`.
      const materials = [{ id: 'petg', label: { en: 'PETG' }, density_g_cm3: 1.27, cost_per_kg: 25 }]
      const estimate = estimatePrint(40000, { width: 40, depth: 40, height: 30 }, 'petg', {}, buildMaterialLookup(materials))
      expect(estimate.material).toBe('PETG')
      expect(estimate.filament.grams).toBeGreaterThan(0)
      expect(estimate.filament.cost).toBeGreaterThan(0)
      expect(getMaterialProfiles(materials).find(m => m.id === 'petg').name).toBe('PETG')
    })

    it('returns built-in profiles when manifestMaterials is null', () => {
      const lookup = buildMaterialLookup(null)
      expect(lookup.pla).toBeDefined()
      expect(lookup.pla.name).toBe('PLA')
      expect(lookup.abs).toBeDefined()
    })

    it('merges manifest materials into lookup', () => {
      const manifestMaterials = [
        {
          id: 'nylon',
          name: 'Nylon PA12',
          density: 1.01,
          cost_per_kg: 60,
          print_speed_factor: 0.8,
        },
      ]
      const lookup = buildMaterialLookup(manifestMaterials)
      expect(lookup.nylon).toBeDefined()
      expect(lookup.nylon.name).toBe('Nylon PA12')
      expect(lookup.nylon.density).toBe(1.01)
      expect(lookup.nylon.costPerKg).toBe(60)
      expect(lookup.nylon.speed).toBe(40) // 50 * 0.8
      // Built-in profiles should still be present
      expect(lookup.pla).toBeDefined()
    })

    it('uses default speed factor when not provided', () => {
      const manifestMaterials = [
        { id: 'resin', name: 'Resin', density: 1.1, cost_per_kg: 45 },
      ]
      const lookup = buildMaterialLookup(manifestMaterials)
      expect(lookup.resin.speed).toBe(50) // 50 * 1 (default factor)
    })
  })

  describe('profileForTargetMaterial', () => {
    // A new folder in materials/ has to be placed here, on purpose.
    const EXPECTED = {
      'bambu-abs-gf': 'abs',
      'bambu-tpu-95a': 'tpu',
      'elegoo-abs-like-resin': null, // a resin, whatever its name says
      'formlabs-clear-v4': null,
      'formlabs-tough-2000': null,
      'markforged-onyx': null,
      'polymaker-polylite-petg': 'petg',
      'polymaker-polylite-pla': 'pla',
      'polymaker-polyterra-pla': 'pla',
      'sinterit-pa12-smooth': null,
    }

    it('places every material the repository ships', () => {
      const materials = join(import.meta.dirname, '../../../../materials')
      const slugs = readdirSync(materials).filter((name) => existsSync(join(materials, name, 'material.json'))).sort()
      expect(Object.fromEntries(slugs.map((slug) => [slug, profileForTargetMaterial(slug)]))).toEqual(EXPECTED)
    })

    it('names profiles the estimate has', () => {
      const profiles = buildMaterialLookup(null)
      for (const id of Object.values(EXPECTED)) if (id) expect(profiles).toHaveProperty(id)
    })
  })
})
