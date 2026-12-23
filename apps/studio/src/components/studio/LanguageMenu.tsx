import { useEffect, useRef, useState } from 'react'
import { Check, Globe } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SUPPORTED_LANGUAGES } from '../../config/languages'
import { useLanguage } from '../../contexts/system/LanguageProvider'

/**
 * The language switcher, one for every Studio header. A disclosure: the trigger
 * says whether the list is open, the list holds plain buttons, and Escape or a
 * choice hands focus back to the trigger.
 */
export default function LanguageMenu() {
  const { language, setLanguage, t } = useLanguage()
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)

  const closeAndRestoreFocus = () => {
    setOpen(false)
    wrapRef.current?.querySelector('button')?.focus()
  }

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeAndRestoreFocus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <div className="relative" ref={wrapRef}>
      <Button
        variant="ghost"
        size="icon"
        className="min-h-[44px] min-w-[44px]"
        onClick={() => setOpen(prev => !prev)}
        title={t('sr.toggle_lang')}
        aria-expanded={open}
      >
        <Globe className="h-5 w-5" aria-hidden="true" />
        <span className="sr-only">{t('sr.toggle_lang')}</span>
      </Button>
      {open && (
        <div className="absolute top-full right-0 mt-1 bg-popover text-popover-foreground border border-border rounded-md shadow-md py-1 z-50 min-w-[140px] max-w-[calc(100vw-2rem)]">
          {SUPPORTED_LANGUAGES.map(lang => (
            <button
              key={lang.id}
              type="button"
              lang={lang.id}
              aria-current={language === lang.id ? 'true' : undefined}
              className={`flex w-full items-center justify-between gap-3 px-3 py-2.5 min-h-[44px] text-left text-sm hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${language === lang.id ? 'font-semibold' : ''}`}
              onClick={() => { setLanguage(lang.id); closeAndRestoreFocus() }}
            >
              {lang.label}
              {language === lang.id && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
