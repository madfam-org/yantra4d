import { createContext, useContext, useState, useEffect, useCallback, useMemo } from "react"
import { useLocation } from "react-router-dom"
import type { Location } from "react-router-dom"
import fallbackManifest from "../../config/fallback-manifest.json"
import { getApiBase } from "../../services/core/backendDetection"
import { apiFetch } from "../../services/core/apiClient"
import { useAuth } from "../auth/AuthProvider"
import { isParameterInMode } from "../../lib/parameterModes"

interface ManifestMode {
  id: string
  parts: string[]
  estimate?: {
    formula?: string
    formula_vars?: string[]
    base_units?: number
  }
  [key: string]: unknown
}

interface ManifestParameter {
  id: string
  type: string
  default: unknown
  group?: string
  visible_in_modes?: string[]
  label?: Record<string, string>
  min?: number
  max?: number
  preview_hint?: { type: string; axis?: string; affected_parts?: string[] }
  [key: string]: unknown
}

interface ManifestPart {
  id: string
  // Two conventions are in use across the commons for the same field: 419
  // cartridges write `color`, 66 write `default_color` and 6 write both
  // (measured 2026-09-04). Both are optional here because either may be the
  // one a given cartridge ships — see getDefaultColors.
  color?: string
  default_color?: string
  render_mode: number
  [key: string]: unknown
}

interface CameraView {
  id: string
  [key: string]: unknown
}

interface ParameterGroup {
  id: string
  label: string | Record<string, string>
  [key: string]: string | Record<string, string> | undefined
}

interface Preset {
  id: string
  values: Record<string, unknown>
  mode?: string
  visible_in_modes?: string[]
  [key: string]: unknown
}

export interface Manifest {
  project: { slug: string; name?: string | Record<string, string>; engine?: string; force_backend?: boolean; hard_reload?: boolean; [key: string]: unknown }
  modes: ManifestMode[]
  parameters: ManifestParameter[]
  parts: ManifestPart[]
  camera_views?: CameraView[]
  parameter_groups?: ParameterGroup[]
  viewer?: Record<string, unknown>
  /**
   * Render policy. `server_only: true` is the HARD "this cartridge cannot run
   * in a browser" flag — nothing (no override, no user preference) moves a
   * render off the server once it is set.
   *
   * It exists because `project.force_backend` was carrying two unrelated
   * meanings at once: 485 of the 495 cartridges set it, and among the OpenSCAD
   * ones it almost always meant "WASM cannot load our BOSL2 include or our
   * font" — a gap the wasm-bundle contract closes — rather than any real
   * property of the model. `force_backend` is therefore now a SOFT hint (see
   * renderPlacement.ts, rule 10) and this is the flag that actually pins.
   */
  render?: { server_only?: boolean }
  estimate_constants?: Record<string, unknown>
  // Constraints declare parameter interdependencies. Authored manifests use `expression`
  // (e.g. "grid_x * grid_y <= 24"); a legacy shape used `rule`. Both are optional so the
  // fallback manifest and the 555 authored constraints across the commons both type-check.
  constraints?: Array<{ expression?: string; rule?: string; message: string | Record<string, string>; severity: string; applies_to?: string[] }>
  grid_presets?: Record<string, unknown>
  presets?: Preset[]
  [key: string]: unknown
}

interface ProjectListItem {
  slug: string
  [key: string]: unknown
}

export interface Localizable {
  [key: string]: string | Record<string, string> | undefined
}

/**
 * Why the manifest could not be loaded.
 *
 * 'project_locked' is a private project: the backend answers 401/403 with
 * `error_code: "project_locked"`. That is neither a missing project nor an
 * unreachable server, and the user can often fix it by signing in — so it
 * needs its own kind rather than being folded into 'manifest_load_failed'.
 */
export type ManifestErrorKind =
  | 'project_not_found'
  | 'project_locked'
  | 'manifest_load_failed'
  | 'network_error'

/** Error body shape shared by the backend's 4xx JSON responses. */
interface ManifestErrorBody {
  error?: string
  error_code?: string
  auth_required?: boolean
}

export interface ManifestContextValue {
  manifest: Manifest
  renderRevision: string
  loading: boolean
  ready: boolean
  manifestError: ManifestErrorKind | null
  /**
   * Only meaningful for 'project_locked': true when the caller was anonymous,
   * so signing in with an authorized account can unlock the project; false when
   * the caller is already signed in and simply is not authorized.
   */
  manifestAuthRequired: boolean
  projects: ProjectListItem[]
  projectSlug: string
  switchProject: (slug: string) => void
  getMode: (modeId: string) => ManifestMode | undefined
  getParametersForMode: (modeId: string) => ManifestParameter[]
  getPartColors: (modeId: string) => ManifestPart[]
  getDefaultParams: () => Record<string, unknown>
  getDefaultColors: () => Record<string, string>
  getLabel: (obj: Localizable | Record<string, unknown> | null | undefined, key: string, lang: string) => string
  getCameraViews: () => CameraView[]
  getGroupLabel: (groupId: string, lang: string) => string
  getViewerConfig: () => Record<string, unknown>
  getEstimateConstants: () => Record<string, unknown>
  presets: Preset[]
}

interface ManifestProviderProps {
  children: React.ReactNode
}

const ManifestContext = createContext<ManifestContextValue | undefined>(undefined)

const PROJECTS_FETCH_TIMEOUT_MS = 10000

export function ManifestProvider({ children }: ManifestProviderProps) {
  const location = useLocation()
  // Auth-disabled builds fall back to the bypass context, where this is false.
  const { isAuthenticated } = useAuth()
  const signedIn = Boolean(isAuthenticated)
  const [manifest, setManifest] = useState<Manifest>(fallbackManifest as Manifest)
  const [renderRevision, setRenderRevision] = useState('')
  const [projects, setProjects] = useState<ProjectListItem[]>([])
  const [projectSlug, setProjectSlug] = useState<string | null>(() => _getProjectSlug(location))
  const routeSlug = _getProjectSlug(location)
  const [previousRouteSlug, setPreviousRouteSlug] = useState(routeSlug)
  const [settledRequest, setSettledRequest] = useState<{
    slug: string; signedIn: boolean
  } | null>(null)
  const loading = Boolean(projectSlug) && (
    settledRequest?.slug !== projectSlug || settledRequest?.signedIn !== signedIn
  )
  // Synchronize route identity before children render, without an effect that
  // briefly exposes the previous project's state after navigation.
  if (routeSlug !== previousRouteSlug) {
    setPreviousRouteSlug(routeSlug)
    setProjectSlug(routeSlug)
  }
  const [manifestError, setManifestError] = useState<ManifestErrorKind | null>(null)
  const [manifestAuthRequired, setManifestAuthRequired] = useState(false)
  // Discovery is optional for a direct project URL. A slow or unavailable
  // catalogue must not change the requested slug or delay its manifest.
  useEffect(() => {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), PROJECTS_FETCH_TIMEOUT_MS)
    let active = true
    apiFetch(`${getApiBase()}/api/projects`, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json()
      })
      .then((data) => {
        if (active) setProjects(data)
      })
      .catch((err) => {
        if (active) console.warn('Projects fetch failed, using fallback:', err)
      })
      .finally(() => clearTimeout(timeout))
    return () => {
      active = false
      clearTimeout(timeout)
      controller.abort()
    }
  }, [])

  // Fetch the requested manifest independently from catalogue discovery.
  useEffect(() => {
    if (!projectSlug) return

    const controller = new AbortController()
    const url = `${getApiBase()}/api/projects/${encodeURIComponent(projectSlug)}/manifest`

    apiFetch(url, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) {
          // The body carries `error_code` and `auth_required` for a private
          // project. It is read defensively: an error response is not
          // guaranteed to be JSON (a proxy or CDN may answer with HTML).
          const body = (await res.json().catch(() => null)) as ManifestErrorBody | null
          if (res.status === 404) {
            setManifestAuthRequired(false)
            setManifestError('project_not_found')
          } else if (res.status === 401 || res.status === 403 || body?.error_code === 'project_locked') {
            // When the body omits the flag, fall back to what the client knows:
            // an anonymous caller can still fix this by signing in.
            setManifestAuthRequired(typeof body?.auth_required === 'boolean' ? body.auth_required : !signedIn)
            setManifestError('project_locked')
          } else {
            setManifestAuthRequired(false)
            setManifestError('manifest_load_failed')
          }
          setSettledRequest({ slug: projectSlug, signedIn })
          return undefined
        }
        return { manifest: await res.json(), revision: res.headers?.get('X-Render-Revision') || '' }
      })
      .then((data) => {
        if (data) {
          setRenderRevision(data.revision)
          setManifestError(null)
          setManifestAuthRequired(false)
          setManifest(withPresetIds(data.manifest))
          setSettledRequest({ slug: projectSlug, signedIn })
        }
      })
      .catch((err) => {
        if (err.name === 'AbortError') return
        console.warn('Manifest fetch failed:', err)
        setManifestAuthRequired(false)
        setManifestError('network_error')
        setSettledRequest({ slug: projectSlug, signedIn })
      })

    return () => controller.abort()
    // `signedIn` is a dependency so that a successful sign-in re-fetches the
    // manifest: a project that answered 403 while anonymous may now be allowed.
  }, [projectSlug, signedIn])

  // ready = manifest has loaded and matches the requested project
  const ready = !loading && manifest.project?.slug === projectSlug

  const switchProject = useCallback((slug: string) => {
    setProjectSlug(slug)
  }, [])

  const getMode = useCallback((modeId: string) => manifest.modes.find((m) => m.id === modeId), [manifest])

  const getParametersForMode = useCallback((modeId: string) =>
    manifest.parameters.filter((p) => isParameterInMode(p, modeId)), [manifest])

  const getPartColors = useCallback((modeId: string) => {
    const mode = getMode(modeId)
    if (!mode) return []
    return mode.parts.map((pid) => manifest.parts.find((p) => p.id === pid)).filter((p): p is ManifestPart => Boolean(p))
  }, [manifest, getMode])

  const getDefaultParams = useCallback(() => {
    const result: Record<string, unknown> = {}
    for (const p of manifest.parameters) {
      result[p.id] = p.default
    }
    return result
  }, [manifest])

  const getDefaultColors = useCallback(() => {
    // Read BOTH spellings. Cartridges are split between `color` (419) and
    // `default_color` (66), and reading only `default_color` returned
    // undefined for the large majority — invisible until gridfinity's
    // OpenSCAD parts (the `default_color` ones) left on 2026-09-04 and the
    // fallback manifest was left with `color`-only parts, blanking every
    // part colour in offline/WASM mode. `default_color` wins where a
    // cartridge declares both, preserving what those six render today.
    const result: Record<string, string> = {}
    for (const p of manifest.parts) {
      const colour = p.default_color ?? p.color
      if (colour) result[p.id] = colour
    }
    return result
  }, [manifest])

  const getLabel = useCallback((obj: Localizable | Record<string, unknown> | null | undefined, key: string, lang: string) => {
    if (!obj || !obj[key]) return ""
    if (typeof obj[key] === "string") return obj[key] as string
    return (obj[key] as Record<string, string>)[lang] || (obj[key] as Record<string, string>)["en"] || ""
  }, [])

  const getCameraViews = useCallback(() => manifest.camera_views || [], [manifest])

  const getGroupLabel = useCallback((groupId: string, lang: string) => {
    const group = (manifest.parameter_groups || []).find((g) => g.id === groupId)
    if (!group) return groupId
    return getLabel(group, "label", lang)
  }, [manifest, getLabel])

  const getViewerConfig = useCallback(() => manifest.viewer || {}, [manifest])

  const getEstimateConstants = useCallback(() => manifest.estimate_constants || {}, [manifest])

  const value = useMemo(() => ({
    manifest,
    renderRevision,
    loading,
    ready,
    manifestError,
    manifestAuthRequired,
    projects,
    projectSlug: projectSlug || manifest.project.slug,
    switchProject,
    getMode,
    getParametersForMode,
    getPartColors,
    getDefaultParams,
    getDefaultColors,
    getLabel,
    getCameraViews,
    getGroupLabel,
    getViewerConfig,
    getEstimateConstants,
    presets: manifest.presets || [],
  }), [manifest, renderRevision, loading, ready, manifestError, manifestAuthRequired, projects, projectSlug, switchProject, getMode, getParametersForMode, getPartColors, getDefaultParams, getDefaultColors, getLabel, getCameraViews, getGroupLabel, getViewerConfig, getEstimateConstants])

  return <ManifestContext.Provider value={value}>{children}</ManifestContext.Provider>
}

/**
 * The schema lets a preset carry a `slug` in place of an `id` (202 presets in 14
 * cartridges do). The Studio knows presets by `id` alone: in the address, to mark
 * the active one, and to tell a new preset from the one already applied. Filled
 * in here, once, so no reader has to know there are two spellings.
 */
function withPresetIds(manifest: Manifest): Manifest {
  if (!manifest.presets?.some(p => !p.id && p.slug)) return manifest
  return {
    ...manifest,
    presets: manifest.presets.map(p => (p.id || !p.slug ? p : { ...p, id: String(p.slug) })),
  }
}

function _getProjectSlug(location: Location): string | null {
  if (!location) return null;
  // Primary: path-based /project/slug (BrowserRouter)
  const pathParts = location.pathname.split('/').filter(Boolean)
  if (pathParts[0] === 'project' && pathParts.length >= 2) {
    return pathParts[1]
  }

  // Legacy fallback: hash-based #/slug (auto-redirected by main.jsx pre-mount script)
  const hash = location.hash.replace(/^#\/?/, '')
  const hashParts = hash.split('/').filter(Boolean)
  if (hashParts.length >= 1) return hashParts[0]

  return null
}

export const useManifest = (): ManifestContextValue => {
  const context = useContext(ManifestContext)
  if (context === undefined) throw new Error("useManifest must be used within a ManifestProvider")
  return context
}
