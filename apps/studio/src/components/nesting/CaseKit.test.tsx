import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { LanguageProvider } from '@/contexts/system/LanguageProvider'
import CaseKit from './CaseKit'
import catalog from './figures.json'

function fixture() {
  const plates = Array.from({ length: 19 }, (_, i) => {
    const name = ({ 0: 'trial-rigid', 1: 'trial-flex', 17: 'cue_es', 18: 'cue_en' } as Record<number, string>)[i] ?? 'ink'
    const part = ['T1', 'T3'][i] ?? 'EN1'
    return {
      id: String(i + 1).padStart(2, '0') + '-' + name,
      colors: i === 1 ? ['flex'] : i >= 17 ? ['ink', 'gold'] : ['ink'],
      material: i === 1 ? 'TPU' : 'PLA',
      items: [{ part, rotate: 0, x: 30, y: 32 }],
      reserve: i >= 17 ? [218, 218, 60] : undefined,
    }
  })
  return {
    pin: catalog.pin, schema: 'fold-case/1', units: 'mm', bed: 256, window: 240,
    zip_sha256: 'a'.repeat(64), plates,
    swatches: { ink: ['PLA', '#29282b'], flex: ['TPU', '#323036'], gold: ['PLA', '#c79a4e'] },
    parts: {
      T1: { width: 36, length: 28, thickness: 1.2, stock: 'ink' },
      T3: { width: 18, length: 22, thickness: 0.6, stock: 'flex' },
      EN1: { width: 16, length: 11, thickness: 0.6, stock: 'ink' },
    },
  }
}

function visit(data: ReturnType<typeof fixture>) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => data }))
  return render(<MemoryRouter>
    <LanguageProvider defaultLanguage="en" storageKey="kit-language"><CaseKit /></LanguageProvider>
  </MemoryRouter>)
}

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('A1 case', () => {
  it('keeps the rigid and flexible tests separate and indicates the optional lettering', async () => {
    visit(fixture())
    const select = await screen.findByRole('combobox')
    expect(screen.getAllByRole('option')).toHaveLength(19)
    expect(screen.getByRole('link', { name: /01 .* PLA .* 3MF/ }).getAttribute('href')).toContain('01-trial-rigid.3mf')
    fireEvent.change(select, { target: { value: '1' } })
    expect(screen.getByRole('link', { name: /02 .* TPU .* 3MF/ }).getAttribute('href')).toContain('02-trial-flex.3mf')
    expect(screen.getByText('18 × 22 × 0.6 mm')).toBeTruthy()
    fireEvent.change(select, { target: { value: '18' } })
    expect(screen.getByText(/Raised lettering/)).toBeTruthy()
    expect(screen.getByText('60 × 60')).toBeTruthy()
    expect(screen.getByText(/prime tower/)).toBeTruthy()
    expect(screen.getByRole('link', { name: /ZIP/ }).getAttribute('href')).toContain('A1-fold-flat.zip')
    expect(screen.queryByRole('link', { name: /3MF/ })).toBeNull()
  })

  it.each(['stale pin', 'fifth colour', 'wrong bed'])('withholds the download for a %s', async reason => {
    const kit = fixture()
    if (reason === 'stale pin') kit.pin = 'unrelated'
    if (reason === 'fifth colour') kit.plates[0].colors = ['ink', 'gold', 'ivory', 'extra', 'fifth']
    if (reason === 'wrong bed') kit.bed = 180
    visit(kit)
    await screen.findByText(/Files unavailable/)
    expect(screen.queryByRole('link', { name: /ZIP/ })).toBeNull()
  })
})
