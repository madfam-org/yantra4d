import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'
import React from 'react'

// Mock dependencies
vi.mock('../../services/core/backendDetection', () => ({
  getApiBase: () => 'http://localhost:5000',
}))

vi.mock('../../services/core/apiClient', () => ({
  apiFetch: vi.fn(),
}))

const mockAuth = vi.hoisted(() => ({
  isAuthenticated: false,
  isAuthEnabled: false,
}))

vi.mock('./AuthProvider', () => ({
  useAuth: () => ({ isAuthenticated: mockAuth.isAuthenticated }),
  get isAuthEnabled() { return mockAuth.isAuthEnabled }
}))

describe('TierProvider tests', () => {
  let TierProvider, useTier

  beforeEach(async () => {
    vi.clearAllMocks()
    vi.resetModules() // Ensure fresh TierProvider with current mockAuth state
    const module = await import('./TierProvider')
    TierProvider = module.TierProvider
    useTier = module.useTier

    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({
        guest: { backend_renders_per_hour: 10 },
        essentials: { backend_renders_per_hour: 30 },
        pro: { backend_renders_per_hour: 150 },
        premium: { backend_renders_per_hour: 500 },
      }),
    })
  })

  const wrapper = ({ children }) => <TierProvider>{children}</TierProvider>

  describe('useTier with auth DISABLED', () => {
    beforeEach(() => {
      mockAuth.isAuthenticated = false
      mockAuth.isAuthEnabled = false
    })

    it('returns tier context with canAccess', async () => {
      const { apiFetch } = await import('../../services/core/apiClient')
      apiFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ tier: 'pro', limits: { backend_renders_per_hour: 150 } }),
      })

      const { result } = renderHook(() => useTier(), { wrapper })
      await waitFor(() => expect(result.current.loading).toBe(false))
      expect(typeof result.current.canAccess).toBe('function')
      expect(result.current.tier).toBe('pro')
    })

    it('canAccess returns true when auth disabled', async () => {
      const { apiFetch } = await import('../../services/core/apiClient')
      apiFetch.mockResolvedValue({ ok: true, json: () => Promise.resolve({ tier: 'guest' }) })

      const { result } = renderHook(() => useTier(), { wrapper })
      await waitFor(() => expect(result.current.loading).toBe(false))
      expect(result.current.canAccess('premium')).toBe(true)
    })
  })

  describe('useTier with auth ENABLED', () => {
    beforeEach(() => {
      mockAuth.isAuthenticated = true
      mockAuth.isAuthEnabled = true
    })

    it('canAccess respects tier hierarchy when auth is enabled', async () => {
      const { apiFetch } = await import('../../services/core/apiClient')
      apiFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ tier: 'essentials', limits: { backend_renders_per_hour: 30 } }),
      })

      const { result } = renderHook(() => useTier(), { wrapper })
      await waitFor(() => expect(result.current.loading).toBe(false))

      // essentials tier: can access guest + essentials, NOT pro/premium
      expect(result.current.canAccess('guest')).toBe(true)
      expect(result.current.canAccess('essentials')).toBe(true)
      expect(result.current.canAccess('pro')).toBe(false)
      expect(result.current.canAccess('premium')).toBe(false)
    })

    it('premium tier can access everything', async () => {
      const { apiFetch } = await import('../../services/core/apiClient')
      apiFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ tier: 'premium', limits: { backend_renders_per_hour: 500 } }),
      })

      const { result } = renderHook(() => useTier(), { wrapper })
      await waitFor(() => expect(result.current.loading).toBe(false))
      expect(result.current.canAccess('pro')).toBe(true)
      expect(result.current.canAccess('premium')).toBe(true)
    })

    it('a backend still reporting the deprecated top-tier name grants the same access', async () => {
      // A cached /api/me or an older self-hosted backend can still say `madfam`.
      // Gating that user out of paid features is the failure this pins.
      const { apiFetch } = await import('../../services/core/apiClient')
      apiFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ tier: 'madfam', limits: { backend_renders_per_hour: 500 } }),
      })

      const { result } = renderHook(() => useTier(), { wrapper })
      await waitFor(() => expect(result.current.loading).toBe(false))
      expect(result.current.canAccess('pro')).toBe(true)
      expect(result.current.canAccess('premium')).toBe(true)
    })

    it('falls back to guest if /api/me fails', async () => {
      const { apiFetch } = await import('../../services/core/apiClient')
      apiFetch.mockRejectedValue(new Error('network error'))

      const { result } = renderHook(() => useTier(), { wrapper })
      await waitFor(() => expect(result.current.loading).toBe(false))
      expect(result.current.tier).toBe('guest')
    })
  })

  describe('limitsState', () => {
    const GUEST = { backend_renders_per_hour: 10 }
    const answers = { me: undefined, tiers: undefined }

    /** `answers.me` / `answers.tiers`: a body, an Error, or undefined for "no answer yet". */
    async function open(auth, next) {
      Object.assign(mockAuth, auth)
      Object.assign(answers, { me: undefined, tiers: undefined }, next)
      const { apiFetch } = await import('../../services/core/apiClient')
      apiFetch.mockImplementation(async url => {
        const answer = url.endsWith('/api/me') ? answers.me : answers.tiers
        if (answer === undefined) return new Promise(() => {})
        if (answer instanceof Error) throw answer
        return { ok: true, json: async () => answer }
      })
      return renderHook(() => useTier(), { wrapper })
    }
    const signedOut = { isAuthEnabled: true, isAuthenticated: false }
    const down = new Error('network error')

    it.each([
      ['nothing has answered', {}, 'pending'],
      ['only /api/tiers has answered', { tiers: { guest: GUEST } }, 'pending'],
      ['/api/me failed and /api/tiers has not answered', { me: down }, 'pending'],
      ['/api/me answered with limits', { me: { tier: 'guest', limits: GUEST } }, 'ready'],
      ['/api/me failed and /api/tiers answered', { me: down, tiers: { guest: GUEST } }, 'ready'],
      ['both failed', { me: down, tiers: down }, 'unavailable'],
    ])('auth enabled, %s', async (_name, next, expected) => {
      const { result } = await open(signedOut, next)
      expect(result.current.limitsState).toBe('pending')
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
      expect(result.current.limitsState).toBe(expected)
    })

    it('auth disabled holds nothing back, whatever has answered', async () => {
      const { result } = await open({ isAuthEnabled: false, isAuthenticated: false }, {})
      expect(result.current.limits).toBeNull()
      expect(result.current.limitsState).toBe('ready')
    })
  })

  describe('useTier fallback', () => {
    it('returns fallback when used outside provider', () => {
      const { result } = renderHook(() => useTier())
      expect(result.current.tier).toBeDefined()
      expect(typeof result.current.canAccess).toBe('function')
    })
  })
})
