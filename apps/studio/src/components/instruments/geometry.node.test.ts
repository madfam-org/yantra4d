// @vitest-environment node
import { readFileSync } from 'node:fs'
import { resolve as filename } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Box3, Matrix4, Vector3 } from 'three'
import { contact, drivePoint, readPlayables } from './contacts'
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

  it('rejects missing, duplicated, unknown or non-finite playable contacts', async () => {
    const row = models.find(m => m.slug === 'piano')!
    const { parts } = await unpack(row,bytes(row))
    const key = { node:'key_069', component:'key_069', role:'key', id:'key',
      contact:{ origin:[58.9286,-129.86,32], normal:[0,0,1] } }
    for (const bad of [
      [], [key,key], [{...key,node:'unlisted'}], [{...key,component:'unlisted'}],
      [{...key,contact:{...key.contact,origin:[0,NaN,1]}}],
      [{...key,contact:{...key.contact,normal:[0,0,0]}}],
    ]) {
      expect(() => readPlayables(bad,parts)).toThrow()
    }
  })

  it.each([
    ['piano',48,'key_069',[58.9286,-129.86,32]],
    ['harp',3,'pedal_e',[1808.25,-285.52,0]],
    ['flute',0,'pad_01',[-4.5598,10.7423,270.6467]],
    ['trumpet',0,'touch_3',[-67.649,54.3993,279.4462]],
    ['harmonica',0,'comb',[-45,-15.5,0]],
    ['harmonica',19,'comb',[45,-15.5,0]],
    ['gong',0,'plate',[0,-68,628]],
    ['gong',1,'plate',[254,-16.74,628]],
    ['classical-guitar',62,'fret_2',null],
    ['tambourine',1,'frame',null],
    ['ocarina',0,'top',null],
    ['piano',48,'key_068',null],
  ] as const)('resolves the assembly datum on %s at port %i for %s', async (slug,port,part,expected) => {
    const row = models.find(m => m.slug === slug)!
    const pack = await unpack(row,bytes(row))
    const glb = await decode(pack)
    const selection = { ...target(pack.inspection,port), part }
    expect(contact(pack,selection,glb)).toEqual(expected)
    if (expected) {
      expect(pack.parts.get(part)!.center).not.toEqual(expected)
      const changed = pack.playables.map(t => ({...t, origin: [1e6,1e6,1e6] as [number,number,number]}))
      expect(contact({...pack,playables:changed},selection,glb)).toBeNull()
    }
    for (const mesh of glb.meshes.values()) mesh.geometry.dispose()
  },60000)

  it('retains the guitar fourth string, second fret and measured end points', async () => {
    const row = models.find(m => m.slug === 'classical-guitar')!
    const pack = await unpack(row,bytes(row))
    const position = pack.inspection.positions[62]
    expect(target(pack.inspection,62).part).toBe('fret_2')
    expect(position.spans[0].id).toBe('string_4')
    expect(position.spans[0].mm).toBeCloseTo(579.1175,3)
    const [x,y,z] = drivePoint(position.spans[0],25)
    expect(x).toBeCloseTo(215.686975,6)
    expect(y).toBeCloseTo(-4.7977375,6)
    expect(z).toBeCloseTo(8.97825,6)
    for (const invalid of [1,99,2.5,NaN,Infinity]) {
      expect(() => drivePoint(position.spans[0],invalid)).toThrow(RangeError)
    }
    expect(pack.warnings.join(' ')).toContain('420')
    expect((await pack.bill.text()).split('\r\n')).toHaveLength(row.components+2)
  })

  it('excites every speaking wire of the piano course at its own coordinate', async () => {
    const row = models.find(m => m.slug === 'piano')!
    const pack = await unpack(row,bytes(row))
    const points = pack.inspection.positions[48].spans.map(span => drivePoint(span,10))
    expect(points.map(p => p[0])).toEqual([62.44714,58.66714,54.88714])
    expect(points.every(p => Math.abs(p[1] - 183.711261) < 1e-6)).toBe(true)
  })

  it.each(models)('decodes all registered parts and extents in $slug', async row => {
    const pack = await unpack(row,bytes(row))
    const glb = await decode(pack)
    expect(glb.meshes.size).toBe(row.components)
    expect(pack.surfaces.size).toBe(row.components)
    for (const portrait of [false,true]) {
      const { eye,up } = pose(glb.extent,portrait,true,row)
      expect(eye.length()).toBeCloseTo(1)
      expect(Math.abs(eye.dot(up))).toBeLessThan(0.99)
      if (row.family === 'beam' || ['drum-kit','timpani','tabla','pipe-organ'].includes(row.slug)) {
        expect(up.y).toBe(1)
        expect(eye.y).toBeGreaterThan(0)
      }
    }
    let triangles = 0
    for (const [id,mesh] of glb.meshes) {
      expect(pack.surfaces.has(id)).toBe(true)
      const count = mesh.geometry.index!.count/3
      expect(count).toBe(pack.parts.get(id)!.triangles)
      triangles += count
      mesh.geometry.dispose()
    }
    expect(triangles).toBe(row.triangles)
    for (const [port,p] of pack.inspection.positions.entries()) {
      expect(p.related.every(id => glb.bounds.has(id))).toBe(true)
      const origin = contact(pack,target(pack.inspection,port),glb)
      // The shake is a distributed movement of the tambourine frame.
      // Every other gesture has a distinct control or a traced wire.
      if (p.controls.shake) expect(origin).toBeNull()
      else if (!p.spans.length || ['key','pedal','slide'].some(role =>
        pack.playables.some(t => t.node === p.primary && t.role === role))) {
        expect(origin).not.toBeNull()
      } else expect(origin).toBeNull()
      for (const span of p.spans) {
        const [a,b] = span.ends.map(v => new Vector3(...v))
        expect(a.distanceTo(b)).toBeCloseTo(span.mm,4)
        for (const percent of [2,98]) {
          const point = new Vector3(...drivePoint(span,percent))
          expect(point.distanceTo(a)).toBeCloseTo(span.mm * percent / 100,5)
          expect(point.distanceTo(b)).toBeCloseTo(span.mm * (100-percent) / 100,5)
        }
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
