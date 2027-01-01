// @vitest-environment node
import { readFileSync } from 'node:fs'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { models, url, type Inspection } from './inspection'
import { drive } from './handoff'

async function listener(slug: string) {
  const model = models.find(m => m.slug === slug)!
  const zip = await JSZip.loadAsync(readFileSync('public'+url(model)))
  const data: Inspection = JSON.parse(await zip.file('inspection.json')!.async('string'))
  return (query: string, port = model.start) => drive(data,new URLSearchParams('instrument='+slug+'&'+query),port).toString()
}

describe('Playing controls across services', () => {
  it('keeps explicit zeroes and valid boundary values, without supplying defaults', async () => {
    const guitar = await listener('classical-guitar')
    expect(guitar('')).toBe('')
    expect(guitar('effort=1&fit=0&contact=2&shift=-1200.000000')).toBe('effort=1&fit=0&contact=2&shift=-1200.000000')
    expect(guitar('effort=100&fit=100&contact=98&shift=1200')).toBe('effort=100&fit=100&contact=98&shift=1200')
    expect(guitar('shift=0.000001&tracking=1')).toBe('shift=0.000001')
    for (const value of ['tasto','nail','pizzicato','short','mute']) {
      expect(guitar('technique='+value)).toBe('technique='+value)
    }
  })

  it('drops repeated, noncanonical, unsupported and out-of-range settings independently', async () => {
    const guitar = await listener('classical-guitar')
    for (const bad of [
      'effort=0&fit=01&contact=1&shift=1200.000001&technique=other',
      'effort=101&fit=101&contact=99&shift=-1201',
      'effort=+12&fit=12.5&contact=05&shift=01.0',
      'effort=3e1&fit=10&fit=10&contact=8&contact=8&shift=%2B2',
      'shift=.5','shift=0.0000001','shift=5.','shift=-2&shift=3','technique=nail&technique=tasto',
      'signal=clean&register=main&to=10&sweep=200&air=40&mix=0&stroke=forward',
    ]) expect(guitar(bad)).toBe('')
    expect(guitar('fit=0&effort=12&effort=13&contact=90')).toBe('fit=0&contact=90')
    expect(guitar('instrument=classical-guitar&effort=8')).toBe('')
    expect(guitar('instrument=piano&effort=8')).toBe('')
  })

  it.each(['mandolin','lute','oud','qanun','baglama','charango'])('keeps stroke direction on %s', async slug => {
    const play = await listener(slug)
    expect(play('stroke=forward',0)).toBe('stroke=forward')
    expect(play('stroke=reverse',1)).toBe('stroke=reverse')
    expect(play('stroke=reverse&stroke=reverse')).toBe('')
    expect(play('stroke=down')).toBe('')
  })

  it('admits only supported controls on the actual destination', async () => {
    const electric = await listener('electric-guitar')
    expect(electric('signal=clean&contact=25&technique=nail')).toBe('contact=25&signal=clean')
    expect(electric('signal=none&signal=clean')).toBe('')
    const organ = await listener('reed-organ')
    expect(organ('register=main&air=2000&contact=24&technique=nail&fit=0')).toBe('air=2000&register=main')
    expect(organ('register=all&air=10')).toBe('air=10')
    for (const air of [0,9,25,2010]) expect(organ('air='+air)).toBe('')
    const synth = await listener('synthesizer')
    expect(synth('mix=0&fit=0&contact=22')).toBe('mix=0')
    expect(synth('mix=100')).toBe('mix=100')
    const frame = await listener('tambourine')
    expect(frame('contact=32&technique=short',0)).toBe('contact=32&technique=short')
    expect(frame('contact=32&technique=short',1)).toBe('')
    const beam = await listener('celesta')
    expect(beam('fit=24&contact=35')).toBe('contact=35')
  })

  it('forwards an entire theremin sweep only with a unique start and distinct endpoint', async () => {
    const theremin = await listener('theremin')
    expect(theremin('port=0&to=60&sweep=100',0)).toBe('to=60&sweep=100')
    expect(theremin('port=60&to=0&sweep=2400',58)).toBe('to=0&sweep=2400')
    expect(theremin('port=0&to=60&sweep=100',60)).toBe('')
    for (const bad of [
      'port=0&to=0&sweep=100','port=0&to=61&sweep=100','port=0&to=10&sweep=99',
      'port=0&to=10&sweep=2401','port=0&to=10','port=0&sweep=100','to=10&sweep=100',
      'port=0&port=0&to=10&sweep=100','port=0&to=10&to=11&sweep=100','port=0&to=10&sweep=100&sweep=200',
    ]) expect(theremin(bad,0)).toBe('')
  })
})
