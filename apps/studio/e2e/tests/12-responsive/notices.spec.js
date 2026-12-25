import { test, expect } from '../../fixtures/app.fixture.js'
import { MOCK_MANIFEST } from '../../helpers/api-mocker.js'
import { setLanguage } from '../../helpers/test-utils.js'

/** The controls under a notice, by name. */
function coveredControls(page) {
  return page.evaluate(() => {
    const notices = [...document.querySelectorAll('[data-sonner-toast]')].map(el => el.getBoundingClientRect())
    if (!notices.length) return ['no notice']
    return [...document.querySelectorAll('button, a[href], select, input, textarea, [role=tab], [role=slider]')]
      .filter(el => !el.closest('[data-sonner-toaster]') && el.checkVisibility())
      // With a sheet open, the page behind it is dimmed and takes no taps.
      .filter(el => !document.querySelector('[role=dialog]') || el.closest('[role=dialog]'))
      .filter(el => {
        const r = el.getBoundingClientRect()
        return r.width > 1 && notices.some(n => r.left < n.right && r.right > n.left && r.top < n.bottom && r.bottom > n.top)
      })
      .map(el => el.getAttribute('aria-label') || el.textContent)
  })
}

test.describe('Notices on a phone', () => {
  test.beforeEach(async ({ page }) => {
    // Later routes win over the fixture's. An estimate far over the threshold
    // makes the page say that it did not render by itself: a long notice.
    await page.route('**/api/projects/*/manifest', route => route.fulfill({
      json: {
        ...MOCK_MANIFEST,
        estimate_constants: { base_time: 6000, per_unit: 0, per_part: 0, warning_threshold_seconds: 1 },
      },
    }))
    await setLanguage(page, 'es')
  })

  for (const [width, height] of [[390, 844], [320, 640]]) {
    test(`cover no control at ${width} px, with the settings closed or open, or the AI chat open`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.goto('/project/test/cup/small')
      await expect(page.locator('[data-sonner-toast]')).toBeVisible()
      await expect.poll(() => coveredControls(page)).toEqual([])

      // The notice stays for 6 s; every new visit gives it back its full time.
      await page.reload()
      await expect(page.locator('[data-sonner-toast]')).toBeVisible()
      await page.getByRole('button', { name: 'Abrir controles' }).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await expect.poll(() => coveredControls(page)).toEqual([])

      await page.evaluate(() => sessionStorage.setItem('yantra4d-ai-panel', 'true'))
      await page.reload()
      await expect(page.locator('[data-sonner-toast]')).toBeVisible()
      await expect(page.getByRole('textbox')).toBeVisible()
      await expect.poll(() => coveredControls(page)).toEqual([])
    })
  }
})
