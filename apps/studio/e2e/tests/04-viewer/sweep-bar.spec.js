import { test, expect } from '../../fixtures/app.fixture.js'
import { MOCK_MANIFEST } from '../../helpers/api-mocker.js'
import { setLanguage } from '../../helpers/test-utils.js'

// Four views with long names and a long sweep name, as the commons has them.
const VIEWS = [
  ['iso', 'Isometric', 'Isométrico', [50, 50, 50]],
  ['cover', 'Cover Face', 'Cara de portada', [0, 100, 0]],
  ['camera', 'Camera Face', 'Cara de cámara', [0, -100, 0]],
  ['spine', 'Spine End', 'Extremo del lomo', [100, 0, 0]],
].map(([id, en, es, position]) => ({ id, label: { en, es }, position }))
const SWEEP = {
  id: 'fold',
  label: { en: 'Fold the single-screen clamshell, 0 → 180 degrees', es: 'Plegar la consola de una sola pantalla, 0 → 180 grados' },
  frames: 3,
  duration_ms: 3000,
}

/** The controls over the stage, outside the sweep's bar, that the bar covers. */
function coveredControls(page) {
  return page.evaluate(() => {
    const bar = document.querySelector('[data-testid="sweep-status-chip"]')
    if (!bar) return ['no sweep bar']
    const b = bar.getBoundingClientRect()
    return [...bar.parentElement.querySelectorAll('button, select')]
      .filter(el => {
        const r = el.getBoundingClientRect()
        return !bar.contains(el) && r.width > 0 && r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top
      })
      .map(el => el.getAttribute('aria-label') || el.textContent)
  })
}

test.describe('Sweep status bar', () => {
  test.beforeEach(async ({ page }) => {
    // Later routes win over the fixture's. Playing a sweep needs the plan's
    // `animation` feature.
    await page.route('**/api/me', route => route.fulfill({ json: { tier: 'pro', limits: { animation: true } } }))
    await page.route('**/api/projects/*/manifest', route => route.fulfill({
      json: { ...MOCK_MANIFEST, camera_views: VIEWS, animations: [SWEEP] },
    }))
    // The mocks answer a server render, so the page gets a finished model.
    await page.addInitScript(() => localStorage.setItem('y4d.render_placement_preference.v1', 'server'))
    await setLanguage(page, 'es')
  })

  /** Open the project in a wide window, where the sweep's panel is on the page. */
  async function open(page, mode) {
    await page.setViewportSize({ width: 1440, height: 800 })
    await page.goto(`/project/test/${mode}/small`)
    await expect(page.getByTestId('viewer-root')).toContainText('Cara de portada')
  }

  async function startSweep(page) {
    await page.getByTestId('sweep-row-fold').getByRole('button').click()
    await expect(page.getByTestId('sweep-status-chip')).toBeVisible()
  }

  async function expectNothingCovered(page) {
    for (const width of [1440, 1100, 700, 390]) {
      await page.setViewportSize({ width, height: 800 })
      await expect.poll(() => coveredControls(page), { message: `at ${width} px` }).toEqual([])
    }
  }

  test('covers no control while the frames render', async ({ page }) => {
    // Unanswered, the render never ends.
    await page.route('**/animations/fold/render', () => {})
    await open(page, 'cup')
    // The model's size panel stays beside the bar until the first frame shows.
    // It waits for the geometry, which a cold browser is slow to parse.
    await expect(page.getByRole('button', { name: 'Info del modelo' })).toBeVisible({ timeout: 30_000 })
    await startSweep(page)
    await expectNothingCovered(page)
  })

  test('covers no control while a sweep is on screen, in a mode with a play button', async ({ page }) => {
    const frames = [0, 1, 2].map(i => ({ frame_index: i, parts: [{ part: 'body', url: '/api/render/body.stl' }] }))
    await page.route('**/animations/fold/render', route => route.fulfill({
      contentType: 'text/event-stream',
      body: `data: ${JSON.stringify({ event: 'complete', frames })}\n\n`,
    }))
    await open(page, 'grid')
    await startSweep(page)
    await expect(page.getByTestId('viewer-root')).toHaveAttribute('data-sweep-frame', /\d/)
    await expect(page.getByTestId('animation-toggle')).toBeVisible()
    await expectNothingCovered(page)

    // Still at the phone width: the bar moved down to leave the play button in
    // sight, so the "Ready" label may not hide it either.
    const stage = page.getByTestId('viewer-root').locator('..')
    await expect.poll(async () => {
      const play = await stage.getByTestId('animation-toggle').boundingBox()
      const ready = await stage.getByText('Listo', { exact: true }).boundingBox()
      return !!play && !!ready && ready.x >= play.x + play.width
    }).toBe(true)
  })
})
