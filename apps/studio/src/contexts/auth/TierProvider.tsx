import { createContext, useContext, useState, useEffect, useCallback } from 'react'
import { getApiBase } from '../../services/core/backendDetection'
import { useAuth, isAuthEnabled } from './AuthProvider'
import { apiFetch } from '../../services/core/apiClient'
import { TOP_TIER, tierAtLeast } from '../../lib/tiers'

interface TierConfig {
  [key: string]: unknown
}

interface UserInfo {
  tier?: string
  limits?: Record<string, unknown> | null
  [key: string]: unknown
}

/**
 * Whether `limits` can be acted on yet.
 *
 * - `pending`: this visitor's tier is not known yet. `limits` may already hold
 *   the guest entry from /api/tiers, which says nothing about a Pro visitor.
 * - `ready`: `limits` are this visitor's. Always the answer with auth disabled:
 *   the Studio holds nothing back then.
 * - `unavailable`: /api/me and /api/tiers were both asked and gave no limits.
 */
export type LimitsState = 'pending' | 'ready' | 'unavailable'

export interface TierContextValue {
  tier: string
  tierConfig: TierConfig | null
  limits: Record<string, unknown> | null
  limitsState: LimitsState
  allTiers: Record<string, TierConfig> | null
  loading: boolean
  canAccess: (requiredTier: string) => boolean
}

interface TierProviderProps {
  children: React.ReactNode
}

export const TierContext = createContext<TierContextValue | null>(null)

const FALLBACK: TierContextValue = {
  tier: isAuthEnabled ? 'guest' : TOP_TIER,
  tierConfig: null,
  limits: null,
  limitsState: isAuthEnabled ? 'unavailable' : 'ready',
  allTiers: null,
  loading: true,
  canAccess: () => !isAuthEnabled,
}

export function TierProvider({ children }: TierProviderProps) {
  const { isAuthenticated } = useAuth()
  const [allTiers, setAllTiers] = useState<Record<string, TierConfig> | null>(null)
  const [userInfo, setUserInfo] = useState<UserInfo | null>(null)
  const [loading, setLoading] = useState(true)
  const [tiersSettled, setTiersSettled] = useState(false)
  // The sign-in state /api/me last answered or failed for; null before the first.
  const [meSettledFor, setMeSettledFor] = useState<boolean | null>(null)

  // Fetch tier definitions once
  useEffect(() => {
    apiFetch(`${getApiBase()}/api/tiers`)
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (data) setAllTiers(data)
        setTiersSettled(true)
      })
      .catch(() => { setTiersSettled(true) })
  }, [])

  // Fetch current user tier whenever auth state changes
  useEffect(() => {
    let cancelled = false
    apiFetch(`${getApiBase()}/api/me`)
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (!cancelled) {
          if (data) setUserInfo(data)
          setMeSettledFor(isAuthenticated)
          setLoading(false)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setMeSettledFor(isAuthenticated)
          setLoading(false)
        }
      })
    return () => { cancelled = true }
  }, [isAuthenticated])

  const tier = userInfo?.tier || (isAuthEnabled ? 'guest' : TOP_TIER)
  const limits = userInfo?.limits || (allTiers ? allTiers[tier] : null) as Record<string, unknown> | null

  let limitsState: LimitsState = 'ready'
  if (isAuthEnabled) {
    if (meSettledFor !== isAuthenticated) limitsState = 'pending'
    else if (!limits) limitsState = tiersSettled ? 'unavailable' : 'pending'
  }

  // `tierAtLeast` normalises deprecated names on both sides, so a cached
  // /api/me still saying `madfam` grants exactly what `premium` grants.
  const canAccess = useCallback((requiredTier: string) => {
    if (!isAuthEnabled) return true
    return tierAtLeast(tier, requiredTier)
  }, [tier])

  const value: TierContextValue = {
    tier,
    tierConfig: (allTiers?.[tier] || null) as TierConfig | null,
    limits,
    limitsState,
    allTiers,
    loading,
    canAccess,
  }

  return (
    <TierContext.Provider value={value}>
      {children}
    </TierContext.Provider>
  )
}

export function useTier(): TierContextValue {
  return useContext(TierContext) || FALLBACK
}
