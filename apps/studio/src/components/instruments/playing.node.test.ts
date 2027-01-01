// @vitest-environment node
import { readFileSync } from 'node:fs'
import { DoubleSide, Raycaster, Vector3, type Mesh } from 'three'
import { describe, expect, it } from 'vitest'
import { decode } from './geometry'
import { drive } from './handoff'
import { models, target, unpack, url, type Pack } from './inspection'
import { crossings, displaySelection, mark, playingMap, strikes } from './playing'
import data from './playing.json'
import { cutPlane, radialCut } from './section'

async function load(slug: string) {
  const row = models.find(m => m.slug === slug)!
  return unpack(row,Uint8Array.from(readFileSync('public'+url(row))).buffer)
}

function settings(pack: Pack, port: number, query: string) {
  return drive(pack.inspection,new URLSearchParams('instrument='+pack.inspection.instrument.slug+'&'+query),port)
}

function hits(mesh: Mesh, point: Vector3, through = false) {
  if (Array.isArray(mesh.material)) throw new Error('Unexpected group')
  mesh.material.side = DoubleSide
  // Shoot obliquely outward from the shell mid-plane to count crossings.
  // For a bar or membrane shoot down onto the actual top face.
  const dir = through ? new Vector3(0.823,-0.123,0.65) : new Vector3(0,0,-1)
  const start = point.clone().applyMatrix4(mesh.matrixWorld)
  dir.transformDirection(mesh.matrixWorld)
  if (!through) start.addScaledVector(dir,-2)
  return new Raycaster(start,dir).intersectObject(mesh,false)
}

describe('Acoustic coordinates on the archived meshes', () => {
  it('binds every rule to this catalogue and rejects a mixed revision', async () => {
    expect(Object.keys(data.items).sort()).toEqual(models.map(m => m.slug).sort())
    for (const model of models) expect(data.items[model.slug as keyof typeof data.items].sound).toBe(model.sound)
    const { inspection } = await load('bell')
    expect(playingMap(inspection)?.surfaces?.casting).toBeDefined()
    expect(playingMap({ ...inspection, sounds:'changed' })).toBeUndefined()
    expect(playingMap({ ...inspection, instrument:{ ...inspection.instrument, sound:'changed' } })).toBeUndefined()
  })

  it.each(models.filter(m => ['beam','percussion'].includes(m.family)))(
    'places every strike on its own component in $slug', async row => {
      const pack = await load(row.slug)
      const model = await decode(pack)
      for (const [port,position] of pack.inspection.positions.entries()) {
        const surface = playingMap(pack.inspection)?.surfaces?.[position.resonators[0]]
        const points = surface && 'profile' in surface ? Array.from({ length:97 },(_,i) => i+2) : [2,50,98]
        for (const contact of points) {
          const impacts = strikes(pack,position,settings(pack,port,'contact='+contact+'&effort=68'))
          const members = position.resonators.filter(id => id !== 'snares' && !id.startsWith('jingles_'))
          expect(impacts.map(s => s.part)).toEqual(members)
          for (const strike of impacts) {
            const mesh = model.meshes.get(strike.part)!
            const box = mesh.geometry.boundingBox!
            const path = mark(strike,box)!
            if (path.kind === 'line') {
              const a = new Vector3(...path.from), b = new Vector3(...path.to)
              expect(a.y-box.min.y).toBeCloseTo(strike.mm,3)
              expect(a.distanceTo(b)).toBeCloseTo(pack.parts.get(strike.part)!.mm[0],3)
              for (const fraction of [0.01,0.5,0.99]) {
                expect(hits(mesh,a.clone().lerp(b,fraction))[0].distance).toBeCloseTo(2,4)
              }
            } else if (path.kind === 'point') {
              expect(hits(mesh,new Vector3(...path.at))[0].distance).toBeCloseTo(2,4)
            } else {
              // Walk around the shell while checking each whole-percent
              // station. A membrane has only the three sampled radii.
              for (const angle of strike.kind === 'shell' ? [contact*2.4] : [0.11,1.66,3.2,4.87]) {
                const p = new Vector3(Math.cos(angle)*path.radius,Math.sin(angle)*path.radius,path.z)
                if (strike.kind === 'shell') {
                  // A point inside the metal crosses its closed boundary an odd number of times.
                  expect(hits(mesh,p,true).length%2,strike.part+' '+contact+'%').toBe(1)
                } else expect(hits(mesh,p)[0].distance).toBeCloseTo(2,4)
              }
            }
          }
        }
      }
      for (const mesh of model.meshes.values()) mesh.geometry.dispose()
    },60000,
  )

  it('separates the key from the transverse strike and ignores unsupported settings', async () => {
    const pack = await load('celesta')
    const selected = target(pack.inspection,13)
    const display = displaySelection(pack,selected,settings(pack,13,'contact=25'))
    expect(display.part).toBe('key_066')
    expect(display.strikes?.[0]).toMatchObject({ kind:'bar', part:'bar_066', mm:69.3725585 })
    expect(displaySelection(pack,selected,settings(pack,13,'contact=25&contact=25'))).toBe(selected)
  })

  it('uses the two active membrane radii and the bass angle, independent of the load or rim datum', async () => {
    const pack = await load('tabla')
    const model = await decode(pack)
    for (const port of [4,5,6]) {
      const [treble,bass] = strikes(pack,pack.inspection.positions[port],settings(pack,port,'contact=50'))
      expect(treble).toMatchObject({ part:'dayan_skin', kind:'film', mm:35, angle:undefined })
      expect(bass).toMatchObject({ part:'bayan_skin', kind:'film', mm:54.75 })
      const path = mark(bass,model.meshes.get(bass.part)!.geometry.boundingBox!)
      expect(path?.kind).toBe('point')
      if (path?.kind === 'point') {
        expect(path.at[0]).toBeCloseTo(port === 6 ? 54.75 : 0,5)
        expect(path.at[1]).toBeCloseTo(port === 6 ? 0 : 54.75,5)
      }
    }
    for (const mesh of model.meshes.values()) mesh.geometry.dispose()
  })

  it('follows the cymbal eye and the curved gong rather than treating arc length as a radius', async () => {
    const cymbal = await load('cymbal')
    const [eye] = strikes(cymbal,cymbal.inspection.positions[0],settings(cymbal,0,'contact=2'))
    expect(eye).toMatchObject({ kind:'shell', radius:9.937568, z:-0.955 })
    const gong = await load('gong')
    const [rim] = strikes(gong,gong.inspection.positions[1],settings(gong,1,'contact=98'))
    expect(rim.mm).toBeCloseTo(295.551,3)
    if (rim.kind !== 'shell') throw new Error('Missing meridian')
    expect(rim.radius).toBeLessThan(254)
    const { root, extent, meshes } = await decode(gong)
    const plate = meshes.get('plate')!
    const cut = radialCut(extent,root.matrixWorld,new Vector3(-0.32,0.38,1),plate.matrix,rim.z)
    expect(cut.axis).toBe('z')
    const center = new Vector3(0,0,rim.z).applyMatrix4(plate.matrixWorld)
    expect(cutPlane(cut,root.matrixWorld).distanceToPoint(center)).toBeCloseTo(0,3)
    for (const mesh of meshes.values()) mesh.geometry.dispose()
  })

  it('limits a bell strike by its grip and reports a range when effort is ambiguous', async () => {
    const pack = await load('bell')
    function hit(port: number, query: string) {
      return strikes(pack,pack.inspection.positions[port],settings(pack,port,query))[0]
    }
    expect(hit(0,'contact=2&effort=62')).toMatchObject({ kind:'shell', limited:true })
    expect(hit(0,'contact=2&effort=62').mm).toBeCloseTo(14.37,7)
    expect(hit(1,'contact=2&effort=62').mm).toBeCloseTo(14.8075,7)
    expect(hit(1,'contact=2&effort=1&hardness=0').mm).toBeCloseTo(15.98,7)
    expect(hit(0,'contact=2&effort=100&hardness=100').mm).toBeCloseTo(12.48,7)
    expect(hit(0,'contact=50')).toMatchObject({ kind:'shell', limited:false })
    const bounded = hit(0,'contact=2')
    expect(bounded).toMatchObject({ kind:'range', mm:hit(0,'contact=2&effort=100').mm,
      max:hit(0,'contact=2&effort=1').mm })
  })

  it('uses each stopped span and the actual graph order at 1 m/s', async () => {
    const pack = await load('mandolin')
    const position = pack.inspection.positions[7]
    const selected = target(pack.inspection,7)
    const display = displaySelection(pack,selected,settings(pack,7,'stroke=reverse'))
    expect(display.contact).toBe(79.5)
    const back = crossings(position,display.contact,'reverse')
    expect(back.map(c => c.part)).toEqual(['string_02','string_01'])
    expect(back[1].ms).toBeCloseTo(3.015171,8)
    expect(crossings(position,67,'forward')[1].ms).toBeCloseTo(2.963446,8)
    expect(crossings(position,67,null)).toEqual([])
    const other = await load('qanun')
    const triple = crossings(other.inspection.positions[0],67,'reverse')
    expect(triple.map(c => c.part)).toEqual(['string_03','string_02','string_01'])
    expect(triple[2].ms).toBeCloseTo(7.24,8)
  })
})
