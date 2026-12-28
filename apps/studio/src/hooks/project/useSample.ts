import { createContext, useContext } from 'react'
import type { Dimensions } from '../../lib/sampleDimensions'

export const SampleContext = createContext<Dimensions | null>(null)

export function useSample() {
  return useContext(SampleContext)
}
