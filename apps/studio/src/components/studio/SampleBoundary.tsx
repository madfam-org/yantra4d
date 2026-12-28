import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useManifest } from '../../contexts/project/ManifestProvider'
import { useLanguage } from '../../contexts/system/LanguageProvider'
import { SampleContext, useSample } from '../../hooks/project/useSample'
import { readSample } from '../../lib/sampleDimensions'
import SplashScreen from '../feedback/SplashScreen'

function OpenProject() {
  const { t } = useLanguage()
  const { projectSlug } = useManifest()
  const path = /^[a-z0-9][a-z0-9_-]*$/.test(projectSlug) ? '/project/' + projectSlug : '/projects'
  return (
    <Link data-testid="sample-return" to={path}
      className="inline-flex min-h-11 min-w-16 max-w-24 shrink-0 items-center justify-center rounded-sm text-center font-medium underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 sm:max-w-none">
      {t('sample.open_project')}
    </Link>
  )
}

/** Resolve the URL before the project hooks mount. An invalid or loading
 * example must never briefly start the visitor's normal autosave or render. */
export function SampleBoundary({ children }: { children: ReactNode }) {
  const { pathname, search } = useLocation()
  const { manifest, ready, loading, manifestError } = useManifest()
  const { t } = useLanguage()
  if (!new URLSearchParams(search).has('sample')) return children
  if (loading) return <SplashScreen />
  const point = ready && !manifestError ? readSample(manifest, pathname, search) : null
  if (!point) {
    return (
      <main data-testid="sample-invalid" className="mx-auto flex min-h-dvh max-w-lg flex-col items-start justify-center gap-3 px-6 text-foreground">
        <h1 className="text-xl font-semibold">{t('sample.invalid')}</h1>
        <p className="text-sm text-muted-foreground">{t('sample.unavailable')}</p>
        <OpenProject />
      </main>
    )
  }
  // Back, Forward and query-only navigation start a fresh editor. The normal
  // project and all temporary examples have separate undo stacks and timers.
  return <SampleContext.Provider key={pathname + search} value={point}>{children}</SampleContext.Provider>
}

export function SampleNotice() {
  const { t } = useLanguage()
  const sample = useSample()
  const { projectSlug } = useManifest()
  if (!sample) return null
  const instructions = projectSlug === 'outlet-plate' ? t('sample.plate_instructions')
    : projectSlug === 'shelf-bracket' ? t('sample.bracket_instructions') : t('sample.instructions')
  return (
    <aside data-testid="sample-notice"
      className="flex shrink-0 items-center justify-between gap-3 border-b bg-muted px-3 py-1 text-xs leading-snug text-foreground sm:px-5 sm:text-sm">
      <p>
        <strong className="block font-semibold sm:mr-2 sm:inline">{t('sample.title')}</strong>
        {instructions}
      </p>
      <OpenProject />
    </aside>
  )
}
