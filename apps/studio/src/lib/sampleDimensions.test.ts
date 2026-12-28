import { describe, expect, it } from 'vitest'
import { readSample, samplePath } from './sampleDimensions'

const slug = 'rectangular-sheet-stock'
const manifest = {
  project: { slug },
  modes: [{ id: 'blank' }],
  parameters: [
    { id: 'width', type: 'slider', min: 50, max: 1525, step: 0.1 },
    { id: 'length', type: 'slider', min: 50, max: 3050, step: 0.1 },
    { id: 'thickness', type: 'slider', min: 0.5, max: 50, step: 0.025 },
  ],
}
const panel = { width: 609.6, length: 304.8, thickness: 15.875 }
const raw = (payload: unknown) => '?sample=' + btoa(JSON.stringify(payload)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
const search = raw({ v: 1, slug, params: panel })
const open = (query: string, path = '/project/' + slug) => readSample(manifest, path, query)

describe('temporary dimension links', () => {
  it('leaves ordinary addresses and old shares alone', () => {
    expect(open('')).toBeUndefined()
    expect(open('?p=original')).toBeUndefined()
  })

  it('requires every slider, including values equal to the default', () => {
    for (const params of [panel, { width: 1219.2, length: 2438.4, thickness: 12.7 }]) {
      const path = samplePath(manifest, params)
      expect(path).toBe('/project/' + slug + raw({ v: 1, slug, params }))
      expect(open(new URL(path!, 'https://example.test').search)).toEqual(params)
    }
  })

  it.each([
    { width: 609.6 },
    { ...panel, source: 'outside' },
    { ...panel, width: '609.6' },
    { ...panel, length: null },
    { ...panel, thickness: 15.874 },
    { ...panel, width: 30 },
    { ...panel, length: 3070 },
    { ...panel, ['__proto__']: 0 },
  ])('rejects invalid input or an unrepresentable edited selection %j', params => {
    expect(open(raw({ v: 1, slug, params }))).toBeNull()
    expect(samplePath(manifest, params)).toBeNull()
  })

  it('keeps unrelated projects, forks, new modes and changed dimension names out of the sample editor', () => {
    for (const name of ['my-sheet', 'rectangular-sheet-stock-copy', 'paint-roller']) {
      const fork = { ...manifest, project: { slug: name } }
      const payload = raw({ v: 1, slug: name, params: panel })
      expect(samplePath(fork, panel)).toBeNull()
      expect(readSample(fork, '/project/' + name, payload)).toBeNull()
    }
    expect(open(search)).toEqual(panel)
    expect(samplePath({ ...manifest, modes: [{ id: 'cut' }] }, panel)).toBeNull()
    const altered = {
      ...manifest,
      parameters: manifest.parameters.map(p => p.id === 'width' ? { ...p, id: 'other' } : p),
    }
    const changed = { other: panel.width, length: panel.length, thickness: panel.thickness }
    expect(readSample(altered, '/project/' + slug, raw({ v: 1, slug, params: changed }))).toBeNull()
    expect(samplePath(altered, changed)).toBeNull()
  })

  it('rejects a mismatched path, version or cartridge without falling back to a draft', () => {
    expect(open(search, '/project/other')).toBeNull()
    expect(open(search, '/project/' + slug + '/blank')).toBeNull()
    expect(open(raw({ v: 1, slug: 'other', params: panel }))).toBeNull()
    expect(open(raw({ v: 2, slug, params: panel }))).toBeNull()
    expect(open(raw({ v: 1, slug, params: panel, x: 1 }))).toBeNull()
    for (const spec of [
      { ...manifest, modes: [] },
      { ...manifest, modes: [{ id: 'one' }, { id: 'two' }] },
      { ...manifest, parameters: [{ ...manifest.parameters[0], step: 0 }, ...manifest.parameters.slice(1)] },
      { ...manifest, parameters: manifest.parameters.map(p => ({ ...p, type: 'text' })) },
    ]) expect(readSample(spec, '/project/' + slug, search)).toBeNull()
  })

  it.each(['?sample', '?sample=!', '?sample=W10', raw(null), '?sample=' + 'a'.repeat(3000),
    search + '&p=x', search + '&embed=true', search + '&' + search.slice(1),
  ])('fails closed on malformed or conflicting input %s', query => {
    expect(open(query)).toBeNull()
  })
})
