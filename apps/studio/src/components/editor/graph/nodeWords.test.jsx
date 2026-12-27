import { describe, it, expect, beforeEach } from 'vitest'
import { renderHook } from '@testing-library/react'
import catalog from '../../../config/graph-node-catalog.json'
import { LanguageProvider } from '../../../contexts/system/LanguageProvider'
import en from '../../../locales/en.json'
import es from '../../../locales/es.json'
import fr from '../../../locales/fr.json'
import pt from '../../../locales/pt.json'
import de from '../../../locales/de.json'
import zh from '../../../locales/zh.json'
import { settingLabel, useNodeWords } from './nodeWords'

const LOCALES = { en, es, fr, pt, de, zh }

/** The guard that keeps raw code names off the canvas when the engine gains a node type. */
describe('every node of the catalog has words in every language', () => {
  for (const [language, locale] of Object.entries(LOCALES)) {
    it(language, () => {
      const missing = []
      for (const [type, spec] of Object.entries(catalog.nodes)) {
        for (const key of [`graph.type.${type}`, `graph.does.${type}`]) if (!locale[key]) missing.push(key)
        for (const socket of Object.keys(spec.inputs)) {
          if (!locale[`graph.socket.${type}.${socket}`] && !locale[`graph.socket.${socket}`]) missing.push(`graph.socket.${type}.${socket}`)
        }
        for (const param of Object.keys(spec.params)) if (!locale[`graph.param.${param}`]) missing.push(`graph.param.${param}`)
      }
      expect(missing).toEqual([])
    })
  }
})

function wordsIn(language, unit) {
  localStorage.setItem('yantra4d-lang', language)
  return renderHook(() => useNodeWords(unit), { wrapper: LanguageProvider }).result.current
}
const stored = (node, param) => node.params?.[param] ?? catalog.nodes[node.type].params[param].default

describe('useNodeWords', () => {
  beforeEach(() => localStorage.clear())

  it('says what a node measures, in the unit the visitor reads', () => {
    const box = { id: 'b', type: 'box', params: { w: 60, d: 20.456, h: 12 } }
    expect(wordsIn('en', 'mm').summary(box, stored)).toBe('60 × 20.46 × 12 mm')
    expect(wordsIn('en', 'in').summary({ ...box, params: { w: 25.4, d: 50.8, h: 12.7 } }, stored)).toBe('1 × 2 × 0.5 in')
    expect(wordsIn('en').summary({ id: 'c', type: 'cylinder', params: { r: 2.5, h: 14 } }, stored)).toBe('⌀ 5 mm · 14 mm')
  })

  it('leaves out the directions a node does not move in', () => {
    const words = wordsIn('en')
    expect(words.summary({ id: 'm', type: 'translate', params: { x: 0, y: -4, z: 2 } }, stored)).toBe('Y −4 Z 2 mm')
    expect(words.summary({ id: 'm', type: 'translate', params: { x: 0, y: 0, z: 0 } }, stored)).toBe('stays in place')
    expect(words.summary({ id: 'p', type: 'pattern_linear', params: { count: 6, dx: 32, dy: 0, dz: 0 } }, stored)).toBe('6 × every 32 mm')
  })

  it('says nothing about a value it cannot work out', () => {
    expect(wordsIn('en').summary({ id: 'b', type: 'box' }, () => undefined)).toBe('')
  })

  it('puts selectors and conditions in words, and shows one it has no words for as written', () => {
    const words = wordsIn('en')
    expect(words.value('fillet', 'edges', '|Z')).toBe('upright edges')
    expect(words.value('fillet', 'edges', '|X')).toBe('edges along X')
    expect(words.value('select', 'when', true)).toBe('yes')
  })

  it('speaks the visitor’s language', () => {
    const words = wordsIn('es')
    expect(words.typeName('cut')).toBe('Recortar')
    expect(words.socketName('cut', 'b')).toBe('Quitar')
  })

  it('reads a type it does not know as words instead of failing', () => {
    const words = wordsIn('en')
    expect(words.typeName('loft_between')).toBe('loft between')
    expect(words.does('loft_between')).toBeNull()
    expect(words.summary({ id: 'l', type: 'loft_between' }, () => 1)).toBe('')
  })

  it('labels a setting from the manifest, falling back to its id', () => {
    expect(settingLabel({ id: 'r', label: { en: 'Radius', es: 'Radio' } }, 'es')).toBe('Radio')
    expect(settingLabel({ id: 'r', label: 'Radius' }, 'es')).toBe('Radius')
    expect(settingLabel({ id: 'r' }, 'es')).toBe('r')
  })
})
