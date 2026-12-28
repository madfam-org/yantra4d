import { useSyncExternalStore, useCallback, useMemo } from 'react'

export const MM_PER_INCH = 25.4
const MM3_PER_IN3 = MM_PER_INCH ** 3 // 16387.064

type UnitType = 'mm' | 'in'

interface UnitSystem {
  unit: UnitType
  setUnit: (newUnit: UnitType) => void
  convert: (mmValue: number) => number
  format: (mmValue: number, precision?: number) => string
  convertVolume: (mm3Value: number) => number
  formatVolume: (mm3Value: number, precision?: number) => string
  label: string
  toggle: () => void
}

const STORAGE_KEY = 'yantra4d-unit'
const listeners = new Set<() => void>()
let sessionUnit: UnitType | undefined

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function getUnit(): UnitType {
  if (sessionUnit) return sessionUnit
  try {
    return localStorage.getItem(STORAGE_KEY) === 'in' ? 'in' : 'mm'
  } catch {
    return 'mm'
  }
}

function setUnit(next: UnitType) {
  // The header, sidebar and viewer must agree even when storage is blocked.
  sessionUnit = next
  try {
    localStorage.setItem(STORAGE_KEY, next)
    if (localStorage.getItem(STORAGE_KEY) === next) sessionUnit = undefined
  } catch { /* keep the session choice */ }
  listeners.forEach(listener => listener())
}

function toggle() {
  setUnit(getUnit() === 'mm' ? 'in' : 'mm')
}

/** Display units only. Parameter values and geometry stay in millimetres. */
export function useUnitSystem(): UnitSystem {
  const unit = useSyncExternalStore(subscribe, getUnit, () => 'mm' as const)

  /** Convert mm value to current unit */
  const convert = useCallback((mmValue: number): number => {
    if (unit === 'in') return mmValue / MM_PER_INCH
    return mmValue
  }, [unit])

  /** Format mm value with unit suffix */
  const format = useCallback((mmValue: number, precision: number = 1): string => {
    const val = convert(mmValue)
    return `${val.toFixed(precision)}${unit === 'in' ? '"' : 'mm'}`
  }, [convert, unit])

  /** Convert mm3 value to current unit (in3 or mm3) */
  const convertVolume = useCallback((mm3Value: number): number => {
    if (unit === 'in') return mm3Value / MM3_PER_IN3
    return mm3Value
  }, [unit])

  /** Format mm3 value with unit3 suffix */
  const formatVolume = useCallback((mm3Value: number, precision: number = 0): string => {
    const val = convertVolume(mm3Value)
    return `${val.toFixed(precision)} ${unit === 'in' ? 'in³' : 'mm³'}`
  }, [convertVolume, unit])

  /** Unit label for display */
  const label = unit === 'in' ? 'in' : 'mm'

  return useMemo(() => ({
    unit,
    setUnit,
    convert,
    format,
    convertVolume,
    formatVolume,
    label,
    toggle,
  }), [unit, convert, format, convertVolume, formatVolume, label])
}
