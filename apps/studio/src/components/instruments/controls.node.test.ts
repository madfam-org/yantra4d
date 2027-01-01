// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { controlGuide, selectedStop } from './controls'
import { readPlayables } from './contacts'
import { decode } from './geometry'
import { models, target, unpack, url, type Pack } from './inspection'
import { displaySelection } from './playing'

function load(slug: string) {
  const model = models.find(m => m.slug === slug)!
  return unpack(model,Uint8Array.from(readFileSync('public'+url(model))).buffer)
}

function guideFor(pack: Pack, port: number, query = '') {
  return displaySelection(pack,target(pack.inspection,port),new URLSearchParams(query)).guide
}

describe('Wind controls in the archived twins', () => {
  it('resolves all hole masks against the associated pads and both vessel faces', async () => {
    const totals = { positions:0, closed:0, open:0, partial:0 }
    for (const slug of ['bagpipe','bassoon','clarinet','flute','oboe','ocarina','recorder','saxophone']) {
      const pack = await load(slug)
      const controls = pack.playables.filter(x => x.role === 'tone_hole')
      // Neither ZIP order nor names of resonators determine the fingering.
      const reversed = { ...pack, playables:pack.playables.slice().reverse() }
      for (const [port,p] of pack.inspection.positions.entries()) {
        const guide = guideFor(reversed,port)
        if (guide?.kind !== 'holes') throw new Error(slug+' '+port)
        totals.positions++
        expect(guide.stops).toHaveLength(controls.length)
        for (const stop of guide.stops) {
          const { control, state, number } = stop
          if (state === 'pressed' || state === 'released') throw new Error('Unexpected button')
          totals[state]++
          if (slug === 'ocarina') {
            expect(control.component).toBe(number <= 8 ? 'top' : 'back')
            expect(control.id).toBe('hole_'+(number <= 8 ? number : number-8))
            expect(state === 'open').toBe(Boolean(p.controls.holes & 2**(number-1)))
          } else {
            expect(p.related.includes(control.node)).toBe(state !== 'open')
            expect(control.component.endsWith('_'+String(number).padStart(2,'0'))).toBe(true)
          }
          const chosen = { ...target(pack.inspection,port), guide, part:control.node, finger:number }
          expect(selectedStop(chosen)?.control).toBe(control)
        }
      }
    }
    expect(totals).toEqual({ positions:245, closed:2286, open:1629, partial:56 })
  },30000)

  it('preserves a small vent opening and does not alias conductance to area', async () => {
    const clarinet = await load('clarinet')
    const fingering = guideFor(clarinet,36)
    expect(fingering?.kind === 'holes' && fingering.stops[1]).toMatchObject({
      state:'partial', area:0.00180639771, control:{ component:'hole_02', node:'pad_02' },
    })
    const vessel = await load('ocarina')
    const guide = guideFor(vessel,0)
    const view = { ...target(vessel.inspection,0), part:'top', guide }
    expect(selectedStop(view)).toBeUndefined()
    expect(selectedStop({ ...view, finger:9 })).toBeUndefined()
    Object.assign(vessel.inspection.positions[0].controls,{ shade_hole:1, shade:0.5 })
    expect(guideFor(vessel,0)).toBeUndefined()
    const invalidControls: Record<string,number>[] = [{ holes:2**19 }, { holes:0.25 }, { opening:1.2 }, { vent:20 }]
    for (const invalid of invalidControls) {
      const saved = clarinet.inspection.positions[36].controls
      clarinet.inspection.positions[36].controls = { ...saved, ...invalid }
      expect(guideFor(clarinet,36)).toBeUndefined()
      clarinet.inspection.positions[36].controls = saved
    }
  })

  it('matches the real valve numbers, travel and added lengths for straight and folded returns', async () => {
    const totals = { positions:0, pressed:0, released:0 }
    for (const slug of ['trumpet','horn','euphonium','tuba']) {
      const pack = await load(slug)
      const model = await decode(pack)
      for (const [port,p] of pack.inspection.positions.entries()) {
        const guide = guideFor(pack,port)
        if (guide?.kind !== 'valves') throw new Error(slug+' '+port)
        totals.positions++
        let length = 0
        for (const button of guide.stops) {
          if (!('path' in button)) throw new Error('Missing path')
          const { control, state, mm } = button
          totals[state]++
          const pressed = p.related.includes(control.node)
          expect(control.node).toBe('touch_'+button.number)
          expect(pressed).toBe(state === 'pressed')
          const part = pack.parts.get(control.node)!
          if (pressed) length += button.path
          expect(mm).toBe(pressed ? part.parameters.travel : 0)
          const mesh = model.meshes.get(control.node)!
          const predicted = new Vector3(0,0,Number(part.parameters.rise)-mm).applyMatrix4(mesh.matrix)
          expect(predicted.distanceTo(new Vector3(...button.end))).toBeLessThan(0.001)
        }
        expect(guide.extra).toBeCloseTo(length,6)
      }
      const guide = guideFor(pack,0)
      if (guide?.kind !== 'valves' || !('path' in guide.stops[0])) throw new Error(slug)
      if (slug === 'trumpet') expect(guide.stops[0].path).toBeCloseTo(2*(15+50.6010314)+Math.PI*15.5,6)
      if (slug === 'tuba') {
        expect(guide.stops[0].path).toBeCloseTo(2*(24.7+61.763+140.0719015)+Math.PI*(33.152+2*25.9),6)
      }
      pack.inspection.positions[0].controls.valves = 1 << guide.stops.length
      expect(guideFor(pack,0)).toBeUndefined()
    }
    expect(totals).toEqual({ positions:144, pressed:224, released:278 })
  },30000)

  it('uses one-way slide travel and respects the mechanical limit', async () => {
    const pack = await load('trombone')
    for (const [port,p] of pack.inspection.positions.entries()) {
      const guide = guideFor(pack,port)
      if (guide?.kind !== 'slide') throw new Error('No slide dimension')
      expect(guide.end).toEqual([-48,0,140.88+p.controls.slide_mm])
      expect(guide.limit).toEqual([-48,0,140.88+623])
    }
    expect(guideFor(pack,6)).toMatchObject({ mm:0 })
    pack.inspection.positions[0].controls.slide_mm = 623.1
    expect(guideFor(pack,0)).toBeUndefined()
    const raw = { id:'slide', role:'slide', component:'slide', node:'slide',
      contact:{ origin:[-48,0,140.88], normal:[0,0,-1] } }
    for (const [direction,depth] of [[[0,0,2],623],[[0,NaN,1],623],[[0,0,1],-1]]) {
      expect(() => readPlayables([{ ...raw, movement:{ mode:'travel',direction,depth } }],pack.parts)).toThrow()
    }
  })

  it('uses pitch-rod surface distances and frames the complete range at every position', async () => {
    const pack = await load('theremin')
    for (const [port,p] of pack.inspection.positions.entries()) {
      const guide = guideFor(pack,port,'to=0&sweep=1000')
      if (guide?.kind !== 'field') throw new Error('No field')
      expect(guide.end).toEqual([222.5+p.controls.distance_mm,90.5,392.36])
      expect(guide.limit).toEqual([222.5+401.182059,90.5,392.36])
      if (port) expect(guide.sweep?.end).toEqual(guide.limit)
      else expect(guide.sweep).toBeUndefined()
    }
    expect(guideFor(pack,33,'to=45&sweep=1000')).toMatchObject({ mm:137.8787, sweep:{ mm:70.765708, ms:1000 } })
    for (const query of ['to=33&sweep=1000','to=61&sweep=1200','to=5','sweep=100','to=4&sweep=99']) {
      expect(guideFor(pack,33,query)).not.toHaveProperty('sweep')
    }
    const qanun = await load('qanun')
    expect(controlGuide(qanun,0,new URLSearchParams())).toBeUndefined()
  })
})
