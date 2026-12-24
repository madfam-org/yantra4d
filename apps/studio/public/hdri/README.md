# Environment maps (HDRI)

The ten 1k HDR environment maps `@react-three/drei`'s `<Environment preset=…>` would
otherwise fetch at runtime from `raw.githack.com/pmndrs/drei-assets` (commit
`456060a26bbeb8fdf79326f224b6d99b8bcce736`). They are served from this origin because the
Studio's CSP (`apps/studio/nginx-security-headers.conf`) allows `connect-src 'self'` plus the
API, auth and landing origins only, so a third-party fetch is blocked.

A scene does not need its map: `src/components/viewer/SceneEnvironment.tsx` lights it with a
stand-in while the file loads and when it cannot be loaded, and logs a warning in that case.
Use that component, never `<Environment>` directly: a failed load would take the scene down.

Source: Poly Haven (CC0 1.0), packaged by pmndrs/drei-assets (MIT). Preset → file mapping
lives in `src/lib/environmentPresets.ts`; `src/lib/environmentPresets.test.ts` checks every
mapped file is here and is a Radiance HDR.
