import base from './vitest.config.js'
export default { ...base, cacheDir: '/private/tmp/claude-501/s/130282552861/scratchpad/vitest-cache', test: { ...base.test, maxWorkers: 2, minWorkers: 1, cache: false } }
