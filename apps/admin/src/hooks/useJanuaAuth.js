/**
 * useJanuaAuth — the admin's session, with a local dev bypass.
 *
 * When VITE_AUTH_ENABLED !== 'true' (the default for local dev),
 * returns a synthetic admin user without contacting Janua.
 *
 * In production sign-in is Janua's hosted login: the OIDC authorization-code +
 * PKCE flow the Studio uses (apps/studio/src/lib/januaSso.ts explains why the
 * SDK's own signIn / signInWithOAuth cannot do it). The SDK's provider still
 * refreshes an expired token on load and clears the session on sign-out.
 */
import { useAuth } from '@janua/react-sdk'
import {
    beginJanuaSignIn,
    completeJanuaSignIn,
    consumeReturnPath,
    getStoredIdentityEmail,
    hasStoredJanuaSession,
} from '@/lib/januaSso'
import { SSO_CONFIG } from '../lib/adminAuth'

export const AUTH_ENABLED = import.meta.env.VITE_AUTH_ENABLED === 'true'

const DEV_USER = {
    id: 'dev-local',
    email: 'dev@local',
    roles: ['admin'],
    name: 'Local Dev Admin',
}

/**
 * @returns {{ user, isAuthenticated, isLoading, error, signInWithJanua, signOut, handleOAuthCallback }}
 */
export function useJanuaAuth() {
    // Always call useAuth — when AUTH_ENABLED is false, JanuaProvider is not
    // in the tree so we gate the call to avoid the "must be inside JanuaProvider" error.
    // This is intentionally conditional on a build-time constant (not runtime state),
    // so the hook call order is deterministic per build.
    if (!AUTH_ENABLED) {
        return {
            user: DEV_USER,
            isAuthenticated: true,
            isLoading: false,
            error: null,
            signInWithJanua: async () => { },
            signOut: async () => { },
            handleOAuthCallback: async () => { },
        }
    }

    const auth = useAuth()
    // A live token for our API is the session. The SDK's own isAuthenticated
    // stays false after this flow: it needs Janua's /auth/me, which refuses a
    // token whose audience is yantra4d-api.
    const isAuthenticated = hasStoredJanuaSession()

    return {
        user: isAuthenticated ? { email: getStoredIdentityEmail() } : null,
        isAuthenticated,
        isLoading: auth.isLoading,
        error: auth.error,
        signInWithJanua: () => beginJanuaSignIn(SSO_CONFIG),
        // Both of these change stored tokens, which React does not observe, so
        // each ends in a full navigation that reads them again.
        signOut: async () => {
            await auth.signOut()
            window.location.replace('/')
        },
        handleOAuthCallback: async (code, state) => {
            await completeJanuaSignIn(SSO_CONFIG, code, state)
            window.location.replace(consumeReturnPath() ?? '/')
        },
    }
}
