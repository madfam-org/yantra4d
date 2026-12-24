import { describe, it, expect } from 'vitest'
import { hardwareRows } from './hardwareRows'

describe('hardwareRows', () => {
  it('reads the current format and drops parts that are not needed', () => {
    const manifest = {
      bom: {
        hardware: [
          { id: 'magnets', label: { en: 'Magnets' }, quantity_formula: 'enable_magnets ? 4 : 0' },
          { id: 'screws', label: { en: 'Screws' }, quantity_formula: 'width * 2', unit: 'pcs' },
        ],
      },
    }
    expect(hardwareRows(manifest, { enable_magnets: false, width: 3 })).toEqual([
      { id: 'screws', label: { en: 'Screws' }, quantity_formula: 'width * 2', unit: 'pcs', quantity: 6 },
    ])
  })

  it('reads the older list with formulas', () => {
    const manifest = {
      bom: [
        { item: { en: 'M3 hinge screws', es: 'Tornillos M3' }, quantity_formula: 'numberOfHinges' },
        { item: 'CA glue', quantity_formula: '1' },
      ],
    }
    expect(hardwareRows(manifest, { numberOfHinges: 2 })).toMatchObject([
      { id: 'item_1', label: { en: 'M3 hinge screws', es: 'Tornillos M3' }, quantity: 2 },
      { id: 'item_2', label: 'CA glue', quantity: 1 },
    ])
  })

  it('reads the older list with fixed quantities', () => {
    expect(hardwareRows({ bom: [{ item: 'M3 insert', qty: 6 }] }, {})).toMatchObject([{ label: 'M3 insert', quantity: 6 }])
  })

  it('returns nothing without a bill of materials', () => {
    for (const manifest of [undefined, null, {}, { bom: {} }, { bom: [] }]) expect(hardwareRows(manifest, {})).toEqual([])
  })
})
