import type { Inspection } from './inspection'
import { playingMap } from './playing'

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
  const map = playingMap(data)
  if (!map || !position || single('instrument') !== slug) return result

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
  if (map.fit) add('fit',0,100)
  const clean = slug === 'electric-guitar' && single('signal') === 'clean'
  const technique = clean ? '' : single('technique')
  const fixed = position.spans.length && map.actuator === 'pluck'
    ? technique === 'tasto' ? '52' : technique === 'nail' ? '88' : ''
    : ''
  const hardness = integer('hardness',0,100)
  const natural = fixed && technique === 'nail' ? 0.89 : map.hardness
  if (family !== 'electronic' && hardness && Number(hardness)/100 !== natural) result.set('hardness',hardness)
  if (!position.controls.shake && (position.spans.length || family === 'beam' || family === 'percussion')) {
    if (fixed) result.set('contact',fixed)
    else add('contact',2,98)
  }
  if (fixed || (family === 'bowed' && technique === 'pizzicato') ||
      (technique === 'short' && map.sustain) ||
      (technique === 'mute' && (!map.sustain || map.declaresMute))) {
    result.set('technique',technique)
  }
  const stroke = single('stroke')
  if (map.course && (stroke === 'forward' || stroke === 'reverse')) result.set('stroke',stroke)
  const shift = single('shift')
  if (/^-?(?:0|[1-9][0-9]{0,3})(?:\.[0-9]{1,6})?$/.test(shift) && Math.abs(Number(shift)) <= 1200) {
    result.set('shift',shift)
  }
  if (['jet','lip','flue','single-reed','double-reed','breath','bellows'].includes(map.actuator)) add('air',10,2000,10)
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
