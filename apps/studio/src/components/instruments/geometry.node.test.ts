// @vitest-environment node
import { readFileSync } from 'node:fs'
import { resolve as filename } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Box3, Matrix4, Vector3 } from 'three'
import { checkExtent, pose, windowSize } from './framing'
import { decode } from './geometry'
import { link, models, resolve, target, unpack, url, vibes, type Model } from './inspection'

function bytes(row: Model) {
  const buf = readFileSync(filename('public'+url(row)))
  return Uint8Array.from(buf).buffer
}

describe('Pinned instrument archives', () => {
  it('resolves each playing position to the same model and index across services', () => {
    for (const model of models) {
      expect(resolve(model,null)).toBe(model.start)
      for (const bad of ['','-1','0.1','e',String(model.positions)]) {
        expect(resolve(model,bad)).toBe(model.start)
      }
      expect(resolve(model,'0')).toBe(0)
      const p = model.positions-1
      expect(link(model,p)).toBe(`/projects?instrument=${model.slug}&port=${p}`)
      expect(vibes(model,p)).toBe(`https://vibes-lab.madfam.io/?port=${p}#${model.slug}`)
    }
  })

  it('rejects mixed revisions or a changed archive', async () => {
    const row = models[0], data = bytes(row)
    await expect(unpack({...row,commit:'a'.repeat(40)},data)).rejects.toThrow()
    new Uint8Array(data)[0] ^= 1
    await expect(unpack(row,data)).rejects.toThrow()
  })

  it('retains the guitar fourth string, second fret and measured end points', async () => {
    const row = models.find(m => m.slug === 'classical-guitar')!
    const pack = await unpack(row,bytes(row))
    const position = pack.inspection.positions[62]
    expect(target(pack.inspection,62).part).toBe('fret_2')
    expect(position.spans[0].id).toBe('string_4')
    expect(position.spans[0].mm).toBeCloseTo(579.1175,3)
    expect(pack.warnings.join(' ')).toContain('420')
    expect((await pack.bill.text()).split('\r\n')).toHaveLength(row.components+2)
  })

  it.each(models)('decodes all registered parts and extents in $slug', async row => {
    const pack = await unpack(row,bytes(row))
    const glb = await decode(pack)
    expect(glb.meshes.size).toBe(row.components)
    let triangles = 0
    for (const [id,mesh] of glb.meshes) {
      const count = mesh.geometry.index!.count/3
      expect(count).toBe(pack.parts.get(id)!.triangles)
      triangles += count
      mesh.geometry.dispose()
    }
    expect(triangles).toBe(row.triangles)
    for (const p of pack.inspection.positions) {
      expect(p.related.every(id => glb.bounds.has(id))).toBe(true)
      for (const span of p.spans) {
        const [a,b] = span.ends.map(v => new Vector3(...v))
        expect(a.distanceTo(b)).toBeCloseTo(span.mm,4)
      }
    }
  },60000)

  it('preserves aspect and uses a perpendicular up vector in plan view', () => {
    const box = new Box3(new Vector3(-3,-1,-2),new Vector3(3,1,2))
    checkExtent(box,[6,4,2])
    expect(() => checkExtent(box,[6,2,4])).toThrow()
    for (const ratio of [1.6,0.7]) {
      const {eye,up} = pose(box,ratio<1,false)
      expect(Math.abs(eye.dot(up))).toBe(0)
      const {w,h} = windowSize(box,new Matrix4(),ratio)
      expect(w/h).toBeCloseTo(ratio)
      expect(w).toBeGreaterThanOrEqual(3)
      expect(h).toBeGreaterThanOrEqual(1)
    }
  })
})
