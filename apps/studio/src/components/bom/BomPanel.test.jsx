import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import BomPanel from './BomPanel'

// Mock useLanguage
vi.mock('../../contexts/system/LanguageProvider', () => ({
  useLanguage: () => ({
    language: 'en',
    t: (key) => {
      const translations = {
        'bom.title': 'Bill of Materials',
        'bom.item': 'Item',
        'bom.qty': 'Qty',
      }
      return translations[key] || key
    },
  }),
}))

// Mock useManifest
const mockManifest = {
  bom: {
    hardware: [
      {
        id: 'magnets_6x2',
        label: { es: 'Imanes N52 6×2mm', en: 'N52 6×2mm Magnets' },
        quantity_formula: '(enable_magnets ? 4 : 0) + (bp_enable_magnets ? 4 * width_units * depth_units : 0)',
        unit: 'pcs',
      },
      {
        id: 'screws_m3x6',
        label: { es: 'Tornillos M3×6', en: 'M3×6 Screws' },
        quantity_formula: '(enable_screws ? 4 : 0) + (bp_enable_screws ? 4 : 0)',
        unit: 'pcs',
      },
    ],
  },
}

vi.mock('../../contexts/project/ManifestProvider', () => ({
  useManifest: () => ({
    manifest: mockManifest,
    getLabel: (obj, key, lang) => {
      const val = obj[key]
      if (typeof val === 'string') return val
      return val?.[lang] || val?.en || ''
    },
  }),
}))

describe('BomPanel', () => {
  it('renders BOM table with hardware items', () => {
    const params = { enable_magnets: true, enable_screws: false, bp_enable_magnets: false, bp_enable_screws: false, width_units: 2, depth_units: 1 }
    render(<BomPanel params={params} />)

    expect(screen.getByText('Bill of Materials')).toBeInTheDocument()
    expect(screen.getByText('N52 6×2mm Magnets')).toBeInTheDocument()
    expect(screen.getByText('N52 6×2mm Magnets')).toBeInTheDocument()
    expect(screen.queryByText('M3×6 Screws')).not.toBeInTheDocument()
  })

  it('evaluates quantity_formula with current params', () => {
    const params = { enable_magnets: true, enable_screws: false, bp_enable_magnets: false, bp_enable_screws: false, width_units: 2, depth_units: 1 }
    render(<BomPanel params={params} />)

    // enable_magnets=true → 4, bp_enable_magnets=false → 0, total = 4
    expect(screen.getAllByText(/4/).length).toBeGreaterThan(0)
    // enable_screws=false → 0, bp_enable_screws=false → 0, total = 0
    expect(screen.queryByText('M3×6 Screws')).not.toBeInTheDocument()
  })

  it('computes baseplate magnet quantities correctly', () => {
    const params = { enable_magnets: false, enable_screws: false, bp_enable_magnets: true, bp_enable_screws: false, width_units: 3, depth_units: 2 }
    render(<BomPanel params={params} />)

    // bp_enable_magnets=true → 4 * 3 * 2 = 24
    expect(screen.getAllByText(/24/).length).toBeGreaterThan(0)
  })

  it('renders unit column', () => {
    const params = { enable_magnets: true, enable_screws: true, bp_enable_magnets: false, bp_enable_screws: false, width_units: 2, depth_units: 1 }
    render(<BomPanel params={params} />)

    const pcsCells = screen.getAllByText('pcs')
    expect(pcsCells.length).toBeGreaterThanOrEqual(2)
  })

  it('renders nothing when no BOM in manifest', () => {
    // Override manifest mock for this test
    const originalManifest = mockManifest.bom
    mockManifest.bom = undefined

    const { container } = render(<BomPanel params={{}} />)
    expect(container.firstChild).toBeNull()

    mockManifest.bom = originalManifest
  })

  it('renders nothing when hardware array is empty', () => {
    const originalHardware = mockManifest.bom.hardware
    mockManifest.bom.hardware = []

    const { container } = render(<BomPanel params={{}} />)
    expect(container.firstChild).toBeNull()

    mockManifest.bom.hardware = originalHardware
  })

  it('handles numeric quantity_formula', () => {
    const originalHardware = mockManifest.bom.hardware
    mockManifest.bom.hardware = [
      { id: 'felt', label: { en: 'Felt liner' }, quantity_formula: 1, unit: 'sheet' },
    ]

    render(<BomPanel params={{}} />)
    expect(screen.getByText('Felt liner')).toBeInTheDocument()
    expect(screen.getAllByText(/1/).length).toBeGreaterThan(0)
    expect(screen.getByText('sheet')).toBeInTheDocument()

    mockManifest.bom.hardware = originalHardware
  })

  it('shows the parts of an older list-format BOM', () => {
    const originalBom = mockManifest.bom
    mockManifest.bom = [
      { item: { en: 'M3 hinge screws', es: 'Tornillos M3' }, quantity_formula: 'numberOfHinges' },
      { item: { en: 'CA glue' }, quantity_formula: '1' },
    ]

    render(<BomPanel params={{ numberOfHinges: 7 }} />)
    expect(screen.getByText('M3 hinge screws')).toBeInTheDocument()
    expect(screen.getByText('7')).toBeInTheDocument()
    expect(screen.getByText('CA glue')).toBeInTheDocument()

    mockManifest.bom = originalBom
  })

  it('renders table headers', () => {
    const params = { enable_magnets: true, enable_screws: false, bp_enable_magnets: false, bp_enable_screws: false, width_units: 2, depth_units: 1 }
    render(<BomPanel params={params} />)

    expect(screen.getByText('Item')).toBeInTheDocument()
    expect(screen.getByText('Qty')).toBeInTheDocument()
  })

  describe('printed part quantities', () => {
    const savedModes = mockManifest.modes
    const savedParts = mockManifest.parts

    beforeEach(() => {
      mockManifest.modes = [
        {
          id: 'grid',
          label: { en: 'Grid' },
          parts: ['bottom', 'top', 'rods', 'stoppers', 'tubing'],
          part_quantities: {
            bottom: 'rows * cols',
            top: 'rows * cols',
            rods: 'cols',
            stoppers: '2',
            tubing: 'cols * (rows + 1)',
          },
        },
        {
          id: 'unit',
          label: { en: 'Unit' },
          parts: ['bottom', 'top'],
        },
      ]
      mockManifest.parts = [
        { id: 'bottom', label: { en: 'Bottom' } },
        { id: 'top', label: { en: 'Top' } },
        { id: 'rods', label: { en: 'Rods' } },
        { id: 'stoppers', label: { en: 'Stoppers' } },
        { id: 'tubing', label: { en: 'Tubing' } },
      ]
    })

    afterEach(() => {
      mockManifest.modes = savedModes
      mockManifest.parts = savedParts
    })

    it('shows evaluated quantities from part_quantities', () => {
      const params = { rows: 2, cols: 2 }
      render(<BomPanel params={params} mode="grid" />)

      const rows = screen.getAllByRole('row')
      // Header row + 5 printed part rows
      const cells = rows.slice(1).map(r => r.querySelector('td:last-child').textContent)
      expect(cells).toEqual(['4', '4', '2', '2', '6'])
    })

    it('defaults to qty 1 when no part_quantities', () => {
      const params = { rows: 2, cols: 2 }
      render(<BomPanel params={params} mode="unit" />)

      const rows = screen.getAllByRole('row')
      const cells = rows.slice(1).map(r => r.querySelector('td:last-child').textContent)
      expect(cells).toEqual(['1', '1'])
    })

    it('quantities update when params change', () => {
      const params = { rows: 2, cols: 2 }
      const { rerender } = render(<BomPanel params={params} mode="grid" />)

      let rows = screen.getAllByRole('row')
      let cells = rows.slice(1).map(r => r.querySelector('td:last-child').textContent)
      expect(cells).toEqual(['4', '4', '2', '2', '6'])

      rerender(<BomPanel params={{ rows: 3, cols: 3 }} mode="grid" />)

      rows = screen.getAllByRole('row')
      cells = rows.slice(1).map(r => r.querySelector('td:last-child').textContent)
      expect(cells).toEqual(['9', '9', '3', '2', '12'])
    })
  })
})
