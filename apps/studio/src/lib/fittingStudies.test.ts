import { describe, it, expect } from 'vitest'
import previews from '../assets/installation-previews/manifest.json'
import { readSample, samplePath } from './sampleDimensions'
import { installationPreview } from './installationPreview'

function query(payload: unknown) {
  return '?sample=' + btoa(JSON.stringify(payload)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

for (const study of [previews.samples.plate, previews.samples.pair]) {
  const { slug, preset, mode, params } = study
  const path = '/project/' + slug
  const packet = { v: 2, slug, preset }
  const search = query(packet)
  const inputs = Object.entries(params).map(([id, v]) => {
    if (typeof v === 'string') return { id, type: 'select', options: [{ value: v }] }
    if (typeof v === 'boolean') return { id, type: 'checkbox' }
    return { id, type: 'slider', min: 0, max: 500, step: 0.001 }
  })
  const option = { id: preset, mode, values: { ...params }, visible_in_modes: [mode] }
  const project = { slug }
  const manifest = {
    project, parameters: inputs, presets: [option],
    modes: [{ id: 'different' }, { id: mode, parts: [mode] }],
  }

  describe('temporary study ' + slug, () => {
    it('opens exactly one reviewed point with all its original types and no outside values', () => {
      expect(samplePath(manifest, params, mode)).toBe(path + search)
      const accepted = readSample(manifest, path, search)
      expect(accepted).toStrictEqual(params)
      expect(accepted).not.toBe(params)
      expect(accepted).not.toBe(option.values)
      expect(readSample(manifest, path, '')).toBeUndefined()
      expect(readSample(manifest, path, '?p=original')).toBeUndefined()
      expect(installationPreview(slug, previews.commonsPin, { mode, params })?.url).toContain(study.file)
      expect(installationPreview(slug, 'stale', { mode, params })).toBeNull()
      expect(installationPreview(slug, previews.commonsPin, { mode: 'different', params })).toBeNull()
    })

    it('refuses annotations, forged controls, other designs and alternate route parameters', () => {
      for (const q of [
        search + '&p=outside', search + '&sample=a', search + '&job=1', search + '&',
        query({ ...packet, params }), query({ v: 1, slug, params }), query({ ...packet, v: 3 }),
        query({ ...packet, preset: 'other' }), query({ ...packet, slug: 'other' }),
        query({ ...packet, mode }), query({ ...packet, revision: 3 }),
      ]) expect(readSample(manifest, path, q)).toBeNull()
      expect(readSample(manifest, path + '/' + mode, search)).toBeNull()
      expect(readSample({ ...manifest, project: { slug: 'copy' } }, '/project/copy', search)).toBeNull()
      expect(samplePath(manifest, params, 'different')).toBeNull()
      expect(samplePath(manifest, { ...params, comment: 'x' }, mode)).toBeNull()
    })

    it('does not confuse edited configurations with the study or show its illustration', () => {
      for (const [id, value] of Object.entries(params)) {
        const altered = { ...params, [id]: typeof value === 'number' ? value + 1 : typeof value === 'boolean' ? Number(value) : 'other' }
        const changed = { ...manifest, presets: [{ ...option, values: altered }] }
        expect(readSample(changed, path, search)).toBeNull()
        expect(samplePath(manifest, altered, mode)).toBeNull()
        expect(installationPreview(slug, previews.commonsPin, { mode, params: altered })).toBeNull()
      }
    })

    it('rejects stale, incomplete or ambiguous manifest records before mounting the editor', () => {
      for (const change of [
        { modes: [] }, { modes: [...manifest.modes, { id: mode }] },
        { modes: [{ id: mode, parts: ['unrelated'] }] }, { presets: [] },
        { presets: [option, option] }, { presets: [{ ...option, mode: 'different' }] },
        { presets: [{ ...option, visible_in_modes: ['different'] }] },
        { presets: [{ ...option, values: { ...params, extra: true } }] },
        { parameters: inputs.slice(1) }, { parameters: [...inputs.slice(1), inputs[1]] },
        { parameters: inputs.map(i => i.type === 'slider' ? { ...i, max: -1 } : i) },
        { parameters: inputs.map(i => i.type === 'checkbox' ? { ...i, type: 'slider' } : i) },
      ]) {
        expect(readSample({ ...manifest, ...change }, path, search)).toBeNull()
        expect(samplePath({ ...manifest, ...change }, params, mode)).toBeNull()
      }
    })
  })
}
