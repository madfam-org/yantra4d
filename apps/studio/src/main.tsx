import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { initPostHog } from "./lib/analytics";
import { ThemeProvider } from "./contexts/system/ThemeProvider"
import { AuthProvider, SSO_CONFIG } from "./contexts/auth/AuthProvider"
import { ManifestProvider } from "./contexts/project/ManifestProvider"
import { SampleBoundary } from "./components/studio/SampleBoundary"
import { ProjectProvider } from "./contexts/project/ProjectProvider"
import { TierProvider } from "./contexts/auth/TierProvider"
import { UpgradePromptProvider } from "./contexts/auth/UpgradePromptProvider"
import ManifestAwareLanguageProvider from "./contexts/system/ManifestAwareLanguageProvider"
import { ErrorBoundary } from "./components/feedback/ErrorBoundary.jsx"
import { PlatformProvider } from "./contexts/system/PlatformProvider"
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { setTokenGetter } from './services/core/apiClient'
import { getStoredAccessToken, prepareStudioEntry } from './lib/januaSso'

// Pre-mount hash-to-path redirect: convert legacy hash URLs (e.g. /#/slug/preset/mode)
// to BrowserRouter-compatible paths before React mounts (no flash).
function redirectHashToPath() {
  const { hash, search } = window.location
  if (!hash || !hash.startsWith('#/')) return
  const segments = hash.slice(2).split('/').filter(Boolean)
  if (segments.length === 0) return
  let newPath
  if (segments[0] === 'projects') {
    newPath = '/projects'
  } else if (segments[0] === 'demo') {
    newPath = '/' + segments.join('/')
  } else {
    newPath = '/project/' + segments.join('/')
  }
  window.history.replaceState(null, '', newPath + search)
}

// Suppress harmless opentype.js font parser warnings from Three.js.
// These fire for advanced OpenType features (GPOS/GSUB) in system fonts
// and don't affect rendering — all text in the studio is HTML, not WebGL.
const _warn = console.warn;
console.warn = (...args: unknown[]) => {
  if (typeof args[0] === 'string' && /unsupported G[A-Z]{3} table/.test(args[0])) return;
  _warn.apply(console, args);
};

// Wire the auth token into the shared API client BEFORE React renders.
//
// The token getter is normally registered from a React effect
// (useThemeAndLanguage -> setTokenGetter). On a HARD load of a private project
// the first manifest request can fire before that effect runs, so it went out
// with no Authorization header; the backend answered 403 and the Studio showed
// the project as locked even for an authorized, signed-in user. (A client-side
// navigation never hit this: by then the getter was registered.) This
// synchronous, localStorage-backed getter is ready for request #1. The SDK's
// richer getter (which also refreshes on expiry) replaces it once the auth
// context mounts; both read the same stored token.
setTokenGetter(async () => getStoredAccessToken())

const studio = (signInFailed: boolean) => (
  <StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <ThemeProvider defaultTheme="system" storageKey="vite-ui-theme">
          <AuthProvider>
            <TierProvider>
              <ManifestProvider>
                <ManifestAwareLanguageProvider>
                  <PlatformProvider>
                    <UpgradePromptProvider>
                      <SampleBoundary>
                        <ProjectProvider>
                          <App signInFailed={signInFailed} />
                        </ProjectProvider>
                      </SampleBoundary>
                    </UpgradePromptProvider>
                  </PlatformProvider>
                </ManifestAwareLanguageProvider>
              </ManifestProvider>
            </TierProvider>
          </AuthProvider>
        </ThemeProvider>
      </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>
)

// Keep the existing HTML splash until the first usable view. Run outside
// StrictMode so a double mount cannot start or exchange a second time.
void prepareStudioEntry(SSO_CONFIG).then(entry => {
  if (entry === 'leaving') return
  // Let the root consume a callback before a legacy hash can change its path.
  redirectHashToPath()
  initPostHog()
  createRoot(document.getElementById('root')!).render(studio(entry === 'failed'))

  requestAnimationFrame(() => {
    const splash = document.getElementById('yantra4d-splash')
    if (splash) {
      splash.classList.add('yantra4d-splash--exiting')
      const remove = () => { if (splash.parentNode) splash.remove() }
      splash.addEventListener('animationend', remove, { once: true })
      setTimeout(remove, 500)
    }
  })
})
