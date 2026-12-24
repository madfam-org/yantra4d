import { useState, useEffect, useCallback, useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useLanguage } from '../../contexts/system/LanguageProvider'
import { useManifest } from '../../contexts/project/ManifestProvider'
import { assemblySteps, type AssemblyGuideStep } from '../../lib/assemblySteps'

interface AssemblyViewProps {
  /** The step now shown, or null when the guide goes away. */
  onStepChange?: (step: AssemblyGuideStep | null) => void
}

export default function AssemblyView({ onStepChange }: AssemblyViewProps) {
  const { language, t } = useLanguage()
  const { manifest, getLabel } = useManifest()
  const steps = useMemo(() => assemblySteps(manifest), [manifest])
  const [currentStep, setCurrentStep] = useState(0)

  const step = steps[currentStep]

  const goTo = useCallback((idx: number) => {
    if (steps.length === 0) return
    const clamped = Math.max(0, Math.min(steps.length - 1, idx))
    setCurrentStep(clamped)
    const s = steps[clamped]
    onStepChange?.(s)
  }, [steps, onStepChange])

  // Clear assembly state when component unmounts or steps disappear.
  // Do NOT auto-activate step 1 on mount — that would hide non-visible
  // parts in the viewer before the user interacts with the guide.
  useEffect(() => {
    return () => {
      onStepChange?.(null)
    }
  }, [steps]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') goTo(currentStep + 1)
      else if (e.key === 'ArrowLeft') goTo(currentStep - 1)
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [currentStep, goTo])

  if (steps.length === 0) return null

  return (
    <div className="flex flex-col gap-3 border-t border-border pt-4">
      <h2 className="text-sm font-semibold">{t('assembly.title')}</h2>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="icon"
          className="min-h-[44px] min-w-[44px]"
          onClick={() => goTo(currentStep - 1)}
          disabled={currentStep === 0}
          aria-label={t('assembly.prev')}
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <div className="flex-1 text-center">
          <span className="text-xs text-muted-foreground">
            {t('assembly.step')} {currentStep + 1} / {steps.length}
          </span>
        </div>
        <Button
          variant="outline"
          size="icon"
          className="min-h-[44px] min-w-[44px]"
          onClick={() => goTo(currentStep + 1)}
          disabled={currentStep === steps.length - 1}
          aria-label={t('assembly.next')}
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
      {step && (
        <div className="bg-muted rounded-lg p-3 space-y-1">
          <p className="text-sm font-medium">{getLabel(step, 'label', language)}</p>
          {step.notes && (
            <p className="text-xs text-muted-foreground">{getLabel(step, 'notes', language)}</p>
          )}
        </div>
      )}
    </div>
  )
}
