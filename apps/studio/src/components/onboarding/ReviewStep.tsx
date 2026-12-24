import { AlertTriangle, ChevronLeft, ChevronRight } from "lucide-react"
import { Button } from "@/components/ui/button"

interface AnalysisFileData {
  variables: unknown[]
  modules: unknown[]
  includes: unknown[]
  render_modes: string[]
}

/** What `POST /api/projects/analyze` found, by file name. */
export interface ProjectAnalysis {
  files: Record<string, AnalysisFileData>
}

interface ReviewStepProps {
  analysis: ProjectAnalysis
  warnings: string[]
  onBack: () => void
  onNext: () => void
  t: (key: string) => string
}

export default function ReviewStep({ analysis, warnings, onBack, onNext, t }: ReviewStepProps) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-lg font-semibold">{t("onboard.review_title")}</h1>

      {warnings.length > 0 && (
        <div className="bg-warning/10 border border-warning/30 rounded-md p-3">
          <div className="flex items-center gap-1 text-sm font-medium text-warning mb-1">
            <AlertTriangle className="h-4 w-4" /> {t("onboard.warnings")}
          </div>
          <ul className="list-disc list-inside text-sm text-muted-foreground">
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {Object.entries(analysis.files).map(([fname, data]) => (
        <div key={fname} className="border border-border rounded-md p-3">
          <div className="font-mono text-sm font-semibold mb-2">{fname}</div>
          <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
            <div>{t("onboard.variables")}: {data.variables.length}</div>
            <div>{t("onboard.modules")}: {data.modules.length}</div>
            <div>{t("onboard.includes")}: {data.includes.length}</div>
            <div>{t("onboard.render_modes")}: {data.render_modes.length > 0 ? data.render_modes.join(", ") : t("onboard.none")}</div>
          </div>
        </div>
      ))}

      <div className="flex gap-2">
        <Button variant="outline" onClick={onBack}>
          <ChevronLeft className="h-4 w-4 mr-1" /> {t("onboard.back")}
        </Button>
        <Button onClick={onNext}>
          {t("onboard.edit_manifest")} <ChevronRight className="h-4 w-4 ml-1" />
        </Button>
      </div>
    </div>
  )
}
