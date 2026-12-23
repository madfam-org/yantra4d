import { getStoredAccessToken } from '@/lib/januaSso'

/**
 * The admin's own Janua client. The id is pinned in janua.admin-client.yaml and
 * passed in by deploy.yml; there is no fallback id, because the one this file
 * used to carry was unknown to Janua and nobody could tell.
 */
export const SSO_CONFIG = {
    baseURL: import.meta.env.VITE_JANUA_BASE_URL || 'https://auth.madfam.io',
    clientId: import.meta.env.VITE_JANUA_CLIENT_ID || '',
    redirectUri: import.meta.env.VITE_JANUA_REDIRECT_URI || `${window.location.origin}/auth/callback`,
}

/** The Authorization header for this app's API calls, or nothing when signed out. */
export function authHeaders() {
    const token = getStoredAccessToken()
    return token ? { Authorization: `Bearer ${token}` } : {}
}
