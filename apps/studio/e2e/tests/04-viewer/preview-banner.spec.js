import { test, expect } from '../../fixtures/app.fixture.js'
import { MOCK_MANIFEST } from '../../helpers/api-mocker.js'
import { setLanguage } from '../../helpers/test-utils.js'

// Four views with long names, as book-fold-phone and plug-in-media have them.
// In Spanish their row is over 400 px wide.
const VIEWS = [
  ['iso', 'Isometric', 'Isométrico', [50, 50, 50]],
  ['cover', 'Cover Face', 'Cara de portada', [0, 100, 0]],
  ['camera', 'Camera Face', 'Cara de cámara', [0, -100, 0]],
  ['spine', 'Spine End', 'Extremo del lomo', [100, 0, 0]],
].map(([id, en, es, position]) => ({ id, label: { en, es }, position }))

/** The controls over the 3D stage that the banner covers, by name. */
function coveredControls(page) {
  return page.evaluate(() => {
    const banner = document.querySelector('[data-testid="prerendered-preview-badge"]')
    if (!banner) return ['no banner']
    const b = banner.getBoundingClientRect()
    return [...document.querySelectorAll('[data-testid="viewer-root"] :is(button, select)')]
      .filter(el => {
        const r = el.getBoundingClientRect()
        return r.width > 0 && r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top
      })
      .map(el => el.getAttribute('aria-label') || el.textContent)
  })
}

test.describe('Prerendered preview banner', () => {
  test.beforeEach(async ({ page }) => {
    // Later routes win over the fixture's. The estimate is far over the warning
    // threshold, so the page never renders by itself and the preview stays. It
    // needs all three numbers: without one it is NaN, which stops no render.
    await page.route('**/api/projects/*/manifest', route => route.fulfill({
      json: {
        ...MOCK_MANIFEST,
        camera_views: VIEWS,
        estimate_constants: { base_time: 6000, per_unit: 0, per_part: 0, warning_threshold_seconds: 1 },
      },
    }))
    await page.route('**/models/manifest.json', route => route.fulfill({
      json: {
        version: 2,
        source: { commons_pin: '0123456789abcdef' },
        models: [{ slug: 'test', lod0: { file: 'test.lod0.glb' } }],
      },
      headers: { 'Access-Control-Allow-Origin': '*' },
    }))
    // The banner is under test, not the mesh: leave its request unanswered.
    await page.route('**/models/*.glb', () => {})
    await setLanguage(page, 'es')
  })

  /** Open the project in a mode, and wait for the banner and the project's own views. */
  async function open(page, mode, width) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto(`/project/test/${mode}/small`)
    await expect(page.getByTestId('viewer-root')).toContainText('Cara de portada')
    await expect(page.getByTestId('prerendered-preview-changed')).toBeVisible()
  }

  for (const width of [390, 700, 1100, 1440]) {
    test(`covers no viewer control at ${width} px`, async ({ page }) => {
      await open(page, 'cup', width)
      await expect.poll(() => coveredControls(page)).toEqual([])
    })
  }

  test('covers no viewer control on a phone in a mode with a play button', async ({ page }) => {
    await open(page, 'grid', 390)
    await expect(page.getByTestId('animation-toggle')).toBeVisible()
    await expect.poll(() => coveredControls(page)).toEqual([])
  })
})
