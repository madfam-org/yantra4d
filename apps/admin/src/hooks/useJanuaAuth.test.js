import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook } from '@testing-library/react'

// In test environment, VITE_AUTH_ENABLED is not set, so the dev bypass activates
vi.mock('@janua/react-sdk', () => ({
    useAuth: vi.fn(() => ({
        user: null,
        isLoading: false,
        signOut: vi.fn(),
    })),
}))

import { useJanuaAuth } from './useJanuaAuth'

describe('useJanuaAuth', () => {
    it('returns dev user when auth is not enabled', () => {
        const { result } = renderHook(() => useJanuaAuth())

        expect(result.current.isAuthenticated).toBe(true)
        expect(result.current.isLoading).toBe(false)
        expect(result.current.user).toEqual({
            id: 'dev-local',
            email: 'dev@local',
            roles: ['admin'],
            name: 'Local Dev Admin',
        })
    })

    it('dev user has admin role', () => {
        const { result } = renderHook(() => useJanuaAuth())
        expect(result.current.user.roles).toContain('admin')
    })

    it('exposes inert auth actions in the dev bypass', async () => {
        const { result } = renderHook(() => useJanuaAuth())
        // The bypass has to satisfy the same shape as the real hook, so every
        // action must exist and resolve rather than throw.
        await expect(result.current.signOut()).resolves.toBeUndefined()
        await expect(result.current.signInWithJanua()).resolves.toBeUndefined()
        await expect(result.current.handleOAuthCallback()).resolves.toBeUndefined()
        expect(result.current.error).toBeNull()
    })
})

/** An unsigned JWT: only its payload is read in the browser. */
function token(claims) {
    const part = (o) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    return `${part({ alg: 'RS256' })}.${part(claims)}.sig`
}
const inAnHour = () => Math.floor(Date.now() / 1000) + 3600

describe('useJanuaAuth with auth enabled', () => {
    const CLIENT_ID = 'jnc_admin_test_client'
    const CALLBACK = 'https://admin.yantra4d.com/auth/callback'
    const replace = vi.fn()
    const assign = vi.fn()
    let realLocation

    // AUTH_ENABLED and SSO_CONFIG are captured at module load from
    // import.meta.env, so the production path only exists in a fresh import.
    beforeEach(() => {
        vi.resetModules()
        vi.stubEnv('VITE_AUTH_ENABLED', 'true')
        vi.stubEnv('VITE_JANUA_BASE_URL', 'https://auth.madfam.io')
        vi.stubEnv('VITE_JANUA_CLIENT_ID', CLIENT_ID)
        vi.stubEnv('VITE_JANUA_REDIRECT_URI', CALLBACK)
        localStorage.clear()
        sessionStorage.clear()
        replace.mockReset()
        assign.mockReset()
        realLocation = window.location
        Object.defineProperty(window, 'location', {
            configurable: true,
            writable: true,
            value: { origin: 'https://admin.yantra4d.com', pathname: '/', search: '', hash: '', href: 'https://admin.yantra4d.com/', replace, assign },
        })
    })
    afterEach(() => {
        Object.defineProperty(window, 'location', { configurable: true, writable: true, value: realLocation })
        vi.unstubAllEnvs()
        vi.unstubAllGlobals()
        vi.resetModules()
        localStorage.clear()
        sessionStorage.clear()
    })

    async function hookWith(sdk = {}) {
        const state = { user: null, isAuthenticated: false, isLoading: false, error: null, signOut: vi.fn().mockResolvedValue(undefined), ...sdk }
        vi.doMock('@janua/react-sdk', () => ({ useAuth: () => state }))
        const { useJanuaAuth: hook } = await import('./useJanuaAuth')
        return { result: renderHook(() => hook()).result, sdk: state }
    }

    it('is signed out without a stored token', async () => {
        const { result } = await hookWith({ isLoading: true, error: 'boom' })
        expect(result.current.isAuthenticated).toBe(false)
        expect(result.current.user).toBeNull()
        expect(result.current.isLoading).toBe(true)
        expect(result.current.error).toBe('boom')
    })

    it('is signed in with a live token although the SDK knows no user', async () => {
        localStorage.setItem('janua_access_token', token({ email: 'admin@example.com', exp: inAnHour() }))
        const { result } = await hookWith()
        expect(result.current.isAuthenticated).toBe(true)
        expect(result.current.user.email).toBe('admin@example.com')
    })

    it('is signed out once the token has expired', async () => {
        localStorage.setItem('janua_access_token', token({ email: 'admin@example.com', exp: 1 }))
        const { result } = await hookWith()
        expect(result.current.isAuthenticated).toBe(false)
    })

    it('sends the button to Janua\'s hosted login with the admin\'s own client and callback', async () => {
        const { result } = await hookWith()
        await result.current.signInWithJanua()
        const target = new URL(assign.mock.calls[0]?.[0] ?? window.location.href)
        // GET /api/v1/auth/oauth/<provider>, where the old buttons went, is a 404.
        expect(target.origin + target.pathname).toBe('https://auth.madfam.io/api/v1/oauth/authorize')
        expect(target.searchParams.get('client_id')).toBe(CLIENT_ID)
        expect(target.searchParams.get('redirect_uri')).toBe(CALLBACK)
        expect(target.searchParams.get('response_type')).toBe('code')
        expect(target.searchParams.get('code_challenge_method')).toBe('S256')
        expect(target.searchParams.get('code_challenge')).toBeTruthy()
        expect(target.searchParams.get('state')).toBeTruthy()
    })

    it('exchanges the code, keeps the token where the API calls read it, and opens the app', async () => {
        const { result } = await hookWith()
        await result.current.signInWithJanua()
        const state = new URL(assign.mock.calls[0]?.[0] ?? window.location.href).searchParams.get('state')
        const access = token({ email: 'admin@example.com', exp: inAnHour() })
        const fetchMock = vi.fn().mockResolvedValue(new Response(
            JSON.stringify({ access_token: access, refresh_token: 'r', expires_in: 3600, token_type: 'bearer' }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
        ))
        vi.stubGlobal('fetch', fetchMock)

        await result.current.handleOAuthCallback('one-time-code', state)

        expect(fetchMock.mock.calls[0][0]).toBe('https://auth.madfam.io/api/v1/oauth/token')
        expect(replace).toHaveBeenCalledWith('/')
        const { authHeaders } = await import('../lib/adminAuth')
        expect(authHeaders()).toEqual({ Authorization: `Bearer ${access}` })
    })

    it('refuses a callback whose state it did not issue', async () => {
        const { result } = await hookWith()
        await result.current.signInWithJanua()
        await expect(result.current.handleOAuthCallback('code', 'someone-elses-state')).rejects.toThrow()
        expect(replace).not.toHaveBeenCalled()
        expect(localStorage.getItem('janua_access_token')).toBeNull()
    })

    it('reloads after signing out', async () => {
        const { result, sdk } = await hookWith()
        await result.current.signOut()
        expect(sdk.signOut).toHaveBeenCalled()
        expect(replace).toHaveBeenCalledWith('/')
    })
})
