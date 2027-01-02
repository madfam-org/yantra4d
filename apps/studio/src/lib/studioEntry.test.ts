import { webcrypto } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  beginJanuaSignIn, hasStoredJanuaSession, PKCE_STORAGE_KEYS, prepareStudioEntry,
  RETURN_PATH_KEY, TOKEN_STORAGE_KEYS,
} from './januaSso'

const config = {
  baseURL: 'https://auth.example.test',
  clientId: 'test-studio',
  redirectUri: window.location.origin,
}
const navigate = vi.fn<(url: string) => void>()
const exchange = vi.fn<typeof fetch>()
const visit = (path: string) => window.history.replaceState(null, '', path)

async function launch() {
  visit('/?sso=1')
  expect(await prepareStudioEntry(config, navigate)).toBe('leaving')
  expect(window.location.search).toBe('')
  return new URL(navigate.mock.calls[0][0]).searchParams
}

beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto)
  vi.stubGlobal('fetch', exchange)
  exchange.mockResolvedValue(new Response(JSON.stringify({ access_token: 'test-session' })))
})

afterEach(() => {
  visit('/')
  vi.unstubAllGlobals()
  localStorage.clear()
  vi.restoreAllMocks()
  navigate.mockReset()
  exchange.mockReset()
})

describe('Studio entry', () => {
  it.each([
    '/', '/projects', '/?set=nesting-vessel', '/?state=preview', '/?sso=0', '/?sso=1&sso=1',
    '/?sso=1&embed=true', '/?sso=1&returnTo=https://example.test', '/?sso=1#project',
    '/project/sample?sso=1', '/onboard?sso=1', '/projects?sso=1', '/project/sample?code=view&state=preview',
  ])('keeps ordinary browsing at %s public', async path => {
    visit(path)
    expect(await prepareStudioEntry(config, navigate)).toBe('ready')
    expect(window.location.href).toBe(config.redirectUri + path)
    expect(navigate).not.toHaveBeenCalled()
    expect(exchange).not.toHaveBeenCalled()
  })

  it.each([{ baseURL: '' }, { clientId: '' }, { redirectUri: 'https://elsewhere.example.test' }])(
    'does not initiate sign-in on an unsupported deployment', async overrides => {
      visit('/?sso=1')
      expect(await prepareStudioEntry({ ...config, ...overrides }, navigate)).toBe('ready')
      expect(window.location.search).toBe('')
      expect(navigate).not.toHaveBeenCalled()
    },
  )

  it('does not send a visitor to an insecure external provider', async () => {
    visit('/?sso=1')
    const unsafe = { ...config, baseURL: 'http://auth.example.test' }
    expect(await prepareStudioEntry(unsafe, navigate)).toBe('failed')
    expect(window.location.search).toBe('')
    expect(navigate).not.toHaveBeenCalled()
  })

  it.each([
    undefined, { ...config, baseURL: '' }, { ...config, clientId: '' },
    { ...config, redirectUri: 'https://elsewhere.example.test' },
    { ...config, baseURL: 'http://auth.example.test' },
    { ...config, baseURL: 'not a URL' },
  ])('scrubs a callback before an unsupported deployment can expose or replay it', async unsupported => {
    const params = await launch()
    const callback = '/?code=temporary&state=' + params.get('state') + '&iss=example&sso=1'
    visit(callback)
    const result = prepareStudioEntry(unsupported, navigate)
    expect(window.location.search).toBe('')
    expect(await result).toBe('failed')
    expect(await prepareStudioEntry(config, navigate)).toBe('ready')
    visit(callback)
    expect(await prepareStudioEntry(config, navigate)).toBe('failed')
    expect(navigate).toHaveBeenCalledOnce()
    expect(exchange).not.toHaveBeenCalled()
  })

  it('cleans a provider error before a legacy hash can move it to a project', async () => {
    visit('/?error=denied&error_description=detail&error_uri=example&state=unknown#/sample')
    expect(await prepareStudioEntry(undefined, navigate)).toBe('failed')
    expect(window.location.search).toBe('')
    expect(window.location.hash).toBe('#/sample')
    expect(navigate).not.toHaveBeenCalled()
    expect(exchange).not.toHaveBeenCalled()
  })

  it('preserves embedded catalog controls and never exchanges a callback in an iframe', async () => {
    const params = await launch()
    const state = params.get('state')
    visit('/?code=temporary&state=' + state + '&embed=true&mode=storefront#part')
    expect(await prepareStudioEntry(config, navigate)).toBe('ready')
    expect(window.location.search + window.location.hash).toBe('?embed=true&mode=storefront#part')
    visit('/?code=temporary&state=' + state + '&instrument=one')
    vi.stubGlobal('window', { location: window.location, history: window.history, top: window })
    expect(await prepareStudioEntry(config, navigate)).toBe('ready')
    expect(window.location.search).toBe('?instrument=one')
    expect(navigate).toHaveBeenCalledOnce()
    expect(exchange).not.toHaveBeenCalled()
  })

  it('leaves for a clean local page if history rejects a callback update', async () => {
    visit('/?code=temporary&state=unknown&sso=1')
    vi.spyOn(window.history, 'replaceState').mockImplementationOnce(() => { throw new Error('blocked') })
    expect(await prepareStudioEntry(config, navigate)).toBe('leaving')
    expect(navigate).toHaveBeenCalledWith('/')
    expect(exchange).not.toHaveBeenCalled()
  })

  it('treats an expired local session as a fresh launch', async () => {
    const payload = btoa(JSON.stringify({ exp: 1 }))
    localStorage.setItem(TOKEN_STORAGE_KEYS.accessToken, 'test.' + payload + '.example')
    await launch()
    expect(navigate).toHaveBeenCalledOnce()
  })

  it('recovers from unavailable browser storage without an automatic retry', async () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { throw new Error('blocked') } })
    visit('/?sso=1')
    expect(await prepareStudioEntry(config, navigate)).toBe('failed')
    expect(await prepareStudioEntry(config, navigate)).toBe('ready')
    expect(navigate).not.toHaveBeenCalled()
  })

  it('uses a stored session without another provider visit', async () => {
    visit('/?sso=1')
    localStorage.setItem(TOKEN_STORAGE_KEYS.accessToken, 'test-session')
    expect(await prepareStudioEntry(config, navigate)).toBe('ready')
    expect(window.location.search).toBe('')
    expect(navigate).not.toHaveBeenCalled()
    expect(exchange).not.toHaveBeenCalled()
  })

  it('starts one hosted PKCE exchange and removes the response before rendering', async () => {
    const params = await launch()
    expect(params.get('code_challenge_method')).toBe('S256')
    expect(params.get('redirect_uri')).toBe(config.redirectUri)
    expect(params.get('scope')).toBe('openid profile email')
    expect(params.get('login_method')).toBe('magic_link')
    expect(params.has('prompt')).toBe(false)
    expect(params.has('code_verifier')).toBe(false)
    expect(params.has('sso')).toBe(false)
    const callback = '/?code=temporary&state=' + params.get('state')
    visit(callback)
    const pending = prepareStudioEntry(config, navigate)
    expect(window.location.search).toBe('')
    expect(await pending).toBe('ready')
    expect(hasStoredJanuaSession()).toBe(true)
    visit(callback)
    expect(await prepareStudioEntry(config, navigate)).toBe('failed')
    expect(await prepareStudioEntry(config, navigate)).toBe('ready')
    expect(navigate).toHaveBeenCalledOnce()
    expect(exchange).toHaveBeenCalledOnce()
  })

  it('preserves a pending manual return including the project, query and fragment', async () => {
    const target = '/project/sample?mode=part#view'
    await beginJanuaSignIn(config, { navigate: vi.fn(), returnTo: target })
    const manual = localStorage.getItem(PKCE_STORAGE_KEYS.state)
    const params = await launch()
    visit('/?error=access_denied&state=' + params.get('state'))
    expect(await prepareStudioEntry(config, navigate)).toBe('failed')
    expect(localStorage.getItem(PKCE_STORAGE_KEYS.state)).toBe(manual)
    expect(localStorage.getItem(RETURN_PATH_KEY)).toBe(target)
    visit('/?code=manual&state=' + manual)
    expect(await prepareStudioEntry(config, navigate)).toBe('ready')
    expect(window.location.href).toBe(config.redirectUri + target)
    expect(localStorage.getItem(RETURN_PATH_KEY)).toBeNull()
    expect(exchange).toHaveBeenCalledOnce()
  })

  it.each([
    'error=access_denied&error_description=detail&state=STATE',
    'error=login_required&state=STATE&code=ambiguous&sso=1',
    'code=a&code=b&state=STATE', 'code=a&state=STATE&state=STATE',
    'code=a&state=unrelated', 'code=a', 'code=&state=STATE', 'state=STATE',
  ])('rejects invalid responses and never retries %s', async query => {
    const params = await launch()
    visit('/?' + query.replaceAll('STATE', params.get('state')!))
    expect(await prepareStudioEntry(config, navigate)).toBe('failed')
    expect(window.location.search).toBe('')
    expect(await prepareStudioEntry(config, navigate)).toBe('ready')
    expect(hasStoredJanuaSession()).toBe(false)
    expect(exchange).not.toHaveBeenCalled()
    expect(navigate).toHaveBeenCalledOnce()
  })

  it('returns to public browsing on an outage without retrying the exchange', async () => {
    const params = await launch()
    exchange.mockRejectedValueOnce(new Error('offline'))
    const callback = '/?code=test&state=' + params.get('state')
    visit(callback)
    expect(await prepareStudioEntry(config, navigate)).toBe('failed')
    expect(window.location.search).toBe('')
    visit(callback)
    expect(await prepareStudioEntry(config, navigate)).toBe('failed')
    expect(exchange).toHaveBeenCalledOnce()
    expect(navigate).toHaveBeenCalledOnce()
    expect(hasStoredJanuaSession()).toBe(false)
  })
})
