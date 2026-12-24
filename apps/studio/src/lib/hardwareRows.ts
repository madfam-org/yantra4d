import { evaluateSafeFormula } from './safeFormula'
import type { LocalizedText } from './assemblySteps'

type Params = Record<string, unknown>

/** A bought part in a cartridge's bill of materials, with its quantity worked out. */
export interface HardwareRow extends Record<string, unknown> {
  id: string
  label?: LocalizedText
  quantity: number | string
}

export function evaluateQuantity(formula: string | number, params: Params): number | string {
  if (typeof formula === 'number') return formula
  try {
    const result = evaluateSafeFormula(formula, params)
    return typeof result === 'number' ? result : Number(result)
  } catch {
    return formula
  }
}

/**
 * The parts a build needs with the current parameters.
 *
 * The manifest schema allows `{ hardware: [...] }` and two older formats that
 * are a bare list, name the part `item` and give it no id.
 */
export function hardwareRows(manifest: unknown, params: Params): HardwareRow[] {
  const bom = (manifest as Record<string, unknown> | null | undefined)?.bom
  const items = Array.isArray(bom) ? bom : (bom as Record<string, unknown> | undefined)?.hardware
  return ((items ?? []) as Array<Record<string, unknown>>)
    .map((item, index) => ({
      ...item,
      id: (item.id as string) ?? `item_${index + 1}`,
      label: (item.label ?? item.item) as LocalizedText | undefined,
      quantity: evaluateQuantity((item.quantity_formula ?? item.qty ?? 1) as string | number, params),
    }))
    .filter(item => (item.quantity as number) > 0)
}
