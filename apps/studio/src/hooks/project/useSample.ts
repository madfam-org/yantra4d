import { createContext, useContext } from 'react'
import type { SampleValues } from '../../lib/sampleDimensions'

export const SampleContext = createContext<SampleValues | null>(null)

export function useSample() {
  return useContext(SampleContext)
}
