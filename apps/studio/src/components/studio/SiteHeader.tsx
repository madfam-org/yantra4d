import { Link } from 'react-router-dom'
import { Monitor, Moon, Sun } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { usePlatform } from '../../contexts/system/PlatformProvider'
import AuthButton from '../auth/AuthButton'
import LanguageMenu from './LanguageMenu'

interface SiteHeaderProps {
  theme: string
  cycleTheme: () => void
  t: (key: string) => string
  /** The catalog: the name is the page's h1, and the account control is here. */
  catalog?: boolean
}

/**
 * The bar above every page that is not the editor: the catalog, /onboard and
 * the "project not found" page. The last two had no way back but the browser's.
 */
export default function SiteHeader({ theme, cycleTheme, t, catalog = false }: SiteHeaderProps) {
  const { platformName, platformLogo, loading } = usePlatform()
  const ThemeIcon = theme === 'light' ? Sun : theme === 'dark' ? Moon : Monitor

  return (
    <header className="h-12 border-b border-border bg-card flex items-center justify-between px-4 shrink-0">
      <div className="flex items-center gap-2">
        {!loading && (
          <>
            {platformLogo !== '/logo.png' && (
              <img src={platformLogo} alt="" className="h-6 w-auto" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }} />
            )}
            {catalog ? (
              <h1 className="text-lg font-bold tracking-tight">{platformName}</h1>
            ) : (
              <Link to="/projects" className="flex min-h-[44px] items-center rounded-md text-lg font-bold tracking-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {platformName}
              </Link>
            )}
          </>
        )}
      </div>
      <div className="flex items-center gap-2">
        {catalog && <AuthButton />}
        <LanguageMenu />
        <Button variant="ghost" size="icon" className="min-h-[44px] min-w-[44px]" onClick={cycleTheme} title={t(`theme.${theme}`)}>
          <ThemeIcon className="h-5 w-5" aria-hidden="true" />
          <span className="sr-only">{t(`theme.${theme}`)}</span>
        </Button>
      </div>
    </header>
  )
}
