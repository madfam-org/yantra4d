import { useState, useEffect, useRef } from 'react'

/** Why this URL may not be loaded, or null when it may: same-origin only. */
function pluginUrlError(url) {
  try {
    const { origin } = new URL(url, window.location.origin)
    return origin === window.location.origin ? null : `Plugin origin not allowed: ${origin}`
  } catch {
    return `Invalid plugin URL: ${url}`
  }
}

/**
 * Dynamic plugin loader for custom parameter widgets.
 * Loads ES modules from URLs specified in manifest parameter `widget` config.
 * Plugin interface: { value, onChange, param } → React element
 *
 * Security: Only loads from same-origin or allowlisted domains.
 */
export default function PluginLoader({ url, value, onChange, param }) {
  const [Component, setComponent] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const urlError = url ? pluginUrlError(url) : null
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  useEffect(() => {
    if (!url || urlError) return

    import(/* @vite-ignore */ url)
      .then(mod => {
        if (mountedRef.current) {
          setComponent(() => mod.default || mod.Widget)
        }
      })
      .catch(err => {
        if (mountedRef.current) {
          setLoadError(`Failed to load plugin: ${err.message}`)
        }
      })
  }, [url, urlError])

  if (!url) return null

  const error = urlError ?? loadError
  if (error) {
    return <div className="text-xs text-destructive-readable">{error}</div>
  }

  if (!Component) {
    return <div className="text-xs text-muted-foreground">Loading plugin…</div>
  }

  return <Component value={value} onChange={onChange} param={param} />
}
