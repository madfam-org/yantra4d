import base from './vite.config.js'
export default {
  ...base,
  plugins: base.plugins.flat(9).filter((p) => p && p.name !== 'sync-manifest'),
  cacheDir: '/private/tmp/claude-501/s/130282552861/scratchpad/vite',
  server: { ...base.server, port: 5391, strictPort: true, host: '127.0.0.1' },
}
