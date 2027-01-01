import type { Inspection } from './inspection'

// The 44 graphs with reference response IDs at the catalogue's sound revision.
// The sealed geometry archives contain the playing map, not the recordings.
const calibrated = new Set([
  'accordion','bagpipe','banjo','bass-guitar','bassoon','bell','cello','clarinet',
  'classical-guitar','cymbal','didgeridoo','double-bass','drum-kit','electric-guitar',
  'flute','glockenspiel','gong','harmonica','harp','harpsichord','horn','jaw-harp',
  'lyre','marimba','oboe','ocarina','piano','pipe-organ','qanun','recorder','saxophone',
  'sitar','tabla','tambourine','timpani','trombone','trumpet','tuba','ukulele',
  'vibraphone','viola','violin','xylophone','zither',
])

/** Rebuild an allowlisted query for this destination position. In particular
 * changing instrument, landing on a fallback or moving to the end of a sweep
 * cannot transfer unrelated settings to the player. */
export function drive(data: Inspection, params: URLSearchParams, port: number) {
  const { slug, family } = data.instrument
  const position = data.positions[port]
  const result = new URLSearchParams()
  function single(name: string) {
    const values = params.getAll(name)
    return values.length === 1 ? values[0] : ''
  }
  if (!position || single('instrument') !== slug) return result

  function integer(key: string, min: number, max: number, step = 1) {
    const value = single(key)
    const n = Number(value)
    return /^(?:0|[1-9][0-9]{0,3})$/.test(value) && n >= min && n <= max && n%step === 0 ? value : ''
  }
  function add(key: string, min: number, max: number, step?: number) {
    const value = integer(key,min,max,step)
    if (value) result.set(key,value)
  }

  add('effort',1,100)
  if (calibrated.has(slug)) add('fit',0,100)
  const clean = slug === 'electric-guitar' && single('signal') === 'clean'
  if (!position.controls.shake && (position.spans.length || family === 'beam' || family === 'percussion')) {
    add('contact',2,98)
    const technique = single('technique')
    if (!clean && ['tasto','nail','pizzicato','short','mute'].includes(technique)) {
      result.set('technique',technique)
    }
  }
  const stroke = single('stroke')
  if (['mandolin','lute','oud','qanun','baglama','charango'].includes(slug) &&
      (stroke === 'forward' || stroke === 'reverse')) result.set('stroke',stroke)
  const shift = single('shift')
  if (/^-?(?:0|[1-9][0-9]{0,3})(?:\.[0-9]{1,6})?$/.test(shift) && Math.abs(Number(shift)) <= 1200) {
    result.set('shift',shift)
  }
  if (['brass','free-reed','pipe','woodwind'].includes(family)) add('air',10,2000,10)
  if (clean) result.set('signal','clean')
  if (slug === 'reed-organ' && single('register') === 'main') result.set('register','main')
  if (slug === 'synthesizer') add('mix',0,100)
  if (slug === 'theremin') {
    const origin = integer('port',0,data.positions.length-1)
    const to = integer('to',0,data.positions.length-1)
    const sweep = integer('sweep',100,2400)
    if (origin && to && sweep && origin !== to && Number(to) !== port) {
      result.set('to',to)
      result.set('sweep',sweep)
    }
  }
  return result
}
