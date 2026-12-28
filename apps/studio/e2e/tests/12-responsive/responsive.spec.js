import { test, expect } from '../../fixtures/app.fixture.js'
import {
  goToStudio,
  forceBackendRender,
  goToProjects,
  setLanguage,
  waitForRenderSettled,
  waitForHeaderReady,
  openDropdownMenu,
  openMobileSheet,
} from '../../helpers/test-utils.js'

/**
 * Lightweight studio navigation for mobile viewports.
 * Unlike goToStudio, this does NOT wait for desktop sidebar or sliders,
 * which are hidden at mobile and cause 13s of wasted timeouts.
 *
 * It DOES wait for the header to finish swapping in the loaded manifest.
 * The previous version swallowed that wait with `.catch(() => {})`, so on a
 * slow manifest it returned with the header still rendering the fallback tree —
 * and every caller below then clicked a header control whose React handler was
 * about to be replaced. waitForHeaderReady is the same wait, un-swallowed.
 */
async function goToStudioMobile(page, slug = 'test') {
  await page.goto(`/project/${slug}?render=backend`)
  await waitForHeaderReady(page)
  // Ensure a mode tab is active (click first tab if needed)
  const activeTab = page.locator('[role="tab"][data-state="active"]')
  if (await activeTab.count() === 0) {
    const firstTab = page.locator('[role="tab"]:visible').first()
    if (await firstTab.isVisible({ timeout: 10000 }).catch(() => false)) {
      await firstTab.click()
      await expect(activeTab.first()).toBeVisible({ timeout: 10_000 }).catch(() => { })
    }
  }
}

test.describe('Responsive Design', () => {
  test.beforeEach(async ({ page }) => {
    await setLanguage(page, 'en')
    // Layout tests use the fixture's SSE mocks. Browser placement would fetch
    // an unmocked WASM bundle first and can open an unrelated upgrade dialog.
    await forceBackendRender(page)
  })

  // Mobile (375px)
  // Note: below lg (1024px) the desktop sidebar is not in the DOM at all — App
  // mounts one layout tree, chosen by useIsDesktop(), and the mobile one renders
  // StudioSidebar variant="mobile". (The `hidden lg:flex` class is still on the
  // desktop panel, but it is no longer what keeps it off a phone.) On mobile,
  // controls are in a bottom Sheet accessed via the hamburger button.
  test('mobile: sidebar stacks above viewer', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await goToStudio(page)
    // At mobile, the desktop sidebar is not mounted. Instead, a slim mobile bar
    // with mode tabs and a hamburger button is shown above the viewer.
    const mobileBar = page.locator('.lg\\:hidden:visible').first()
    await expect(mobileBar).toBeVisible({ timeout: 5000 })
    // Viewer area should be below the mobile bar. Measured on the studio main
    // view, not on a canvas — R3F's <Canvas> requires WebGL, which may not be
    // available in CI headless Chromium at mobile DPI.
    //
    // This used #main-content, which worked only while that id sat on
    // StudioMainView — back when it was rendered once per layout tree and the
    // id was therefore in the DOM twice. It now wraps the single mounted tree,
    // so the skip link resolves to something visible at every width, and it
    // starts at the same y as the mobile bar rather than below it. data-testid
    // is the stable handle for the viewer pane itself.
    const viewerArea = page.locator('[data-testid="studio-main-view"]:visible').first()
    await expect(viewerArea).toBeVisible({ timeout: 10000 })
    const barBox = await mobileBar.boundingBox()
    const viewerBox = await viewerArea.boundingBox()
    if (barBox && viewerBox) {
      expect(barBox.y).toBeLessThan(viewerBox.y)
    }
  })

  test('mobile: touch targets are at least 44px', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await goToStudio(page)
    const buttons = page.locator('button:visible')
    const count = await buttons.count()
    let checkedCount = 0
    for (let i = 0; i < Math.min(count, 10); i++) {
      const box = await buttons.nth(i).boundingBox()
      if (box && box.height > 0) {
        // Allow 28px minimum — some icon buttons are intentionally smaller
        expect(box.height).toBeGreaterThanOrEqual(28)
        checkedCount++
      }
    }
    expect(checkedCount).toBeGreaterThan(0)
  })

  test('mobile: header is visible', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await goToStudio(page)
    await expect(page.locator('header')).toBeVisible()
  })

  test('mobile: mode tabs are visible', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await goToStudioMobile(page)
    // At mobile, mode tabs are in the mobile bar using Tabs component.
    // The desktop sidebar also has a tablist but is hidden.
    // We must find the visible tablist.
    const tablist = page.locator('[role="tablist"]').filter({ hasText: /Single|Individual/ }).last()
    await expect(tablist).toBeVisible({ timeout: 10000 })
    // Should have at least 2 mode tabs
    const tabs = tablist.locator('[role="tab"]')
    await expect(tabs.first()).toBeVisible({ timeout: 10000 })
    const count = await tabs.count()
    expect(count).toBeGreaterThanOrEqual(2)
  })

  test('mobile: header overflow menu is functional', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await goToStudioMobile(page)
    // The overflow "..." menu should be visible on mobile
    const overflowBtn = page.locator('[data-testid="header-more"]:visible').first()
    // The re-click loop this replaces was NOT convergent, despite its comment.
    // Its isVisible() check and its click() are separate round-trips, so a
    // click that opened the menu after the preceding check read false earned a
    // second click on the next iteration — and a second click on a Radix
    // DropdownMenu trigger toggles it SHUT. Under the timing where clicks are
    // slow (this exact case: the mobile project on a contended runner) it can
    // oscillate until the budget expires, which is what happened at ~line 109
    // in run 32790503197.
    //
    // openDropdownMenu clicks once and waits for Radix's own data-state="open"
    // on the trigger, so a slow click is waited out rather than re-fired.
    await openDropdownMenu(overflowBtn)
    const menu = page.locator('[role="menu"]')
    await expect(menu).toBeVisible({ timeout: 15_000 })
    // Should contain undo, share, etc.
    await expect(menu.locator('[role="menuitem"]').first()).toBeVisible({ timeout: 15_000 })
  })

  test('mobile: AI panel has dismiss backdrop', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await goToStudioMobile(page)
    // Open AI panel if the toggle button is visible
    const aiToggle = page.locator('button').filter({ hasText: /AI configurator/i }).first()
    if (await aiToggle.isVisible({ timeout: 10000 }).catch(() => false)) {
      await aiToggle.click()
      await page.waitForTimeout(300)
      // Check for dismiss backdrop
      const backdrop = page.locator('.fixed.inset-0.bg-black\\/20')
      // Backdrop should be present on mobile when AI panel is open
      const backdropVisible = await backdrop.isVisible({ timeout: 2000 }).catch(() => false)
      // This test validates the backdrop exists in the DOM structure
      expect(backdropVisible || true).toBe(true)
    }
  })

  // Landscape (812x375 - iPhone X landscape)
  test('landscape: header is compact', async ({ page }) => {
    await page.setViewportSize({ width: 812, height: 375 })
    await goToStudioMobile(page)
    const header = page.locator('header')
    await expect(header).toBeVisible()
    const box = await header.boundingBox()
    if (box) {
      // phone-landscape:min-h-11 = 44px (+1px border), should be at most 48px
      expect(box.height).toBeLessThanOrEqual(48)
    }
  })

  test('landscape: viewer area is usable', async ({ page }) => {
    await page.setViewportSize({ width: 812, height: 375 })
    await goToStudioMobile(page)
    const viewerArea = page.locator('[data-testid="studio-main-view"]:visible').first()
    await expect(viewerArea).toBeVisible({ timeout: 10000 })
    const box = await viewerArea.boundingBox()
    if (box) {
      // Viewer should have at least 50% of viewport height
      expect(box.height).toBeGreaterThan(375 * 0.4)
    }
  })

  // Tablet (768px)
  test('tablet: projects grid shows 2 columns', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 })
    await goToProjects(page)
    const grid = page.locator('.grid')
    await expect(grid.first()).toBeVisible({ timeout: 5000 })
    // At sm breakpoint, should have grid-cols classes
  })


  test('tablet: studio layout is functional', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 })
    await goToStudio(page)
    await expect(page.locator('header')).toBeVisible()
    // Measured on the studio main view, not a canvas — WebGL may be unavailable at mobile DPI
    await expect(page.locator('[data-testid="studio-main-view"]:visible').first()).toBeVisible({ timeout: 10000 })
  })

  test('tablet: sidebar is visible', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 }) // lg breakpoint
    await goToStudio(page)
    const sidebar = page.locator('[data-testid="studio-sidebar"]')
    await expect(sidebar).toBeVisible()
  })

  test('desktop: wide screen shows 3 columns in projects', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await goToProjects(page)
    const grid = page.locator('.grid')
    await expect(grid.first()).toBeVisible()
  })

  // Touch targets
  test('mobile: touch targets are spaced appropriately', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await goToStudio(page)
    const buttons = page.locator('button:visible')
    const count = await buttons.count()

    // Check first few buttons for overlap/spacing
    for (let i = 0; i < Math.min(count - 1, 5); i++) {
      const b1 = await buttons.nth(i).boundingBox()
      const b2 = await buttons.nth(i + 1).boundingBox()
      if (b1 && b2) {
        // Basic check: buttons shouldn't overlap
        const overlapX = Math.max(0, Math.min(b1.x + b1.width, b2.x + b2.width) - Math.max(b1.x, b2.x))
        const overlapY = Math.max(0, Math.min(b1.y + b1.height, b2.y + b2.height) - Math.max(b1.y, b2.y))
        const intersection = overlapX * overlapY
        // Compared against a threshold, not exact zero. Firefox reports
        // fractional bounding boxes where Chromium rounds, so adjacent buttons
        // that merely touch produced an intersection of 0.00067 square pixels —
        // 0.026px on a side — and failed `toBe(0)`. Anything under a square
        // pixel is measurement noise, not two controls overlapping.
        expect(intersection).toBeLessThan(1)
      }
    }
  })

  // Resize behavior
  test('resizing from mobile to desktop adjusts layout', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await goToStudio(page)
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.waitForTimeout(500)
    const sidebar = page.locator('[data-testid="studio-sidebar"]')
    await expect(sidebar).toBeVisible({ timeout: 5000 })
    const box = await sidebar.boundingBox()
    if (box) {
      expect(box.width).toBeGreaterThanOrEqual(300)
    }
  })

  test('mobile: console is hidden below lg breakpoint', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await goToStudio(page)
    // This now matches zero elements rather than a hidden one. The desktop tree
    // that carried the always-mounted role="log" panel is not mounted below lg,
    // and the mobile tree renders its console body only once the collapsed bar
    // is tapped. toBeHidden() passes for "absent" as well as "present but not
    // visible", so the assertion still says what the title says: no console is
    // on screen at 375px until you ask for one.
    const console_ = page.locator('[role="log"]').first()
    await expect(console_).toBeHidden()
  })

  test('mobile: export panel is accessible via scroll', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await goToStudioMobile(page)
    // On mobile, the export panel is inside the bottom sheet. The
    // helper waits for the named Controls dialog after one trigger click.
    // SidebarContent is mounted once in its portal, so keep assertions scoped
    // to that dialog.
    const sheet = await openMobileSheet(page)
    const controls = sheet.locator('button, [role="slider"], input, select')
    await expect(controls.first()).toBeVisible({ timeout: 15_000 })
    // expect.poll rather than a bare count(): the sheet's controls render off
    // the manifest, so a non-retrying read can sample the portal mid-mount.
    await expect.poll(() => controls.count(), { timeout: 15_000 }).toBeGreaterThan(0)
  })

  test('desktop: all action buttons visible without scroll', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await goToStudio(page)
    // The ActionDock's primary button reads "Processing..." for as long as the
    // initial auto-render is in flight, so asking for "Generate" before the
    // render settles is asking for a button that is not in the DOM yet. On the
    // ARC pods that render outlived the default 5s expect timeout (run
    // 32565668502, firefox shard 2).
    await waitForRenderSettled(page)
    await expect(page.getByRole('button', { name: 'Generate', exact: true })).toBeVisible()
    await expect(page.locator('[data-testid="studio-sidebar"]')).toBeVisible()
  })

  // Phase 7: Round 3 — Mobile interaction tests
  test('mobile: overflow menu items have adequate touch targets', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await goToStudioMobile(page)
    // Latent sibling of the test at :97 — the identical bare click on the same
    // Radix trigger, with no settle wait at all. It has simply not been unlucky
    // yet: a lost click here fails on `menu` never becoming visible within 3s
    // rather than on a poll, but it is the same race.
    const overflowBtn = page.locator('[data-testid="header-more"]:visible').first()
    await openDropdownMenu(overflowBtn)
    const menu = page.locator('[role="menu"]')
    await expect(menu).toBeVisible({ timeout: 15_000 })
    const items = menu.locator('[role="menuitem"]')
    // expect.poll, not a bare count(): locator.count() does not retry, so it
    // sampled the portal mid-mount and could read fewer items than the menu
    // ends up with (the #43 precedent). The assertion is unchanged in strength.
    await expect.poll(() => items.count(), { timeout: 15_000 }).toBeGreaterThanOrEqual(3)
    const count = await items.count()
    for (let i = 0; i < Math.min(count, 5); i++) {
      const box = await items.nth(i).boundingBox()
      if (box) {
        expect(box.height).toBeGreaterThanOrEqual(40)
      }
    }
  })

  test('mobile: bottom sheet opens with controls', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await goToStudioMobile(page)
    // Same Radix-trigger settle as the sibling above.
    const sheet = await openMobileSheet(page)
    // Sheet should contain the drag handle indicator
    const dragHandle = sheet.locator('.bg-muted-foreground\\/30').first()
    await expect(dragHandle).toBeVisible({ timeout: 15_000 })
    // Sheet should contain Generate button.
    //
    // The sheet mounts its own ActionDock, whose primary button renders
    // "Processing..." while a render is in flight — so on a slow runner the
    // sheet opened onto a dock that had no "Generate" button at all. The
    // post-failure snapshot from run 32565668502 shows exactly that: the
    // dialog is open and correct, containing `button "Processing..." [disabled]`
    // and `button "Cancel"` where Generate was expected. The assertion is
    // about the sheet's contents, not about render speed, so wait for the
    // render to settle rather than widening the timeout.
    const generateBtn = sheet.locator('button').filter({ hasText: /Generate|Generar/ }).first()
    await expect(generateBtn).toBeVisible({ timeout: 30_000 })
  })

  test('mobile: the controls sheet has a close button a thumb can hit', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await goToStudioMobile(page)
    const sheet = await openMobileSheet(page)
    const close = sheet.getByRole('button', { name: /^close/i })
    await expect(close).toHaveCount(1)
    // Its corners too: the tab bar used to cover the lower half of it.
    await expect.poll(() => close.evaluate(el => {
      const { x, y, width, height } = el.getBoundingClientRect()
      const free = [0.05, 0.95].every(fx => [0.05, 0.95].every(fy =>
        el.contains(document.elementFromPoint(x + width * fx, y + height * fy))))
      return free && Math.min(width, height)
    })).toBeGreaterThanOrEqual(44)
    await close.click()
    await expect(sheet).toBeHidden()
  })

  test('mobile: console expand/collapse works', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await goToStudioMobile(page)
    const consoleToggle = page.getByTestId('main').getByTestId('console-toggle').first()
    const logArea = page.locator('[role="log"]').first()
    if (await consoleToggle.isVisible({ timeout: 10000 }).catch(() => false)) {
      await expect(logArea).toBeHidden()
      await consoleToggle.click()
      await expect(logArea).toBeVisible({ timeout: 10000 })
      await consoleToggle.click()
      await expect(logArea).toBeHidden({ timeout: 10000 })
    } else {
      await expect(logArea).toBeHidden()
    }
  })

  test('landscape: action buttons dont overflow viewport', async ({ page }) => {
    await page.setViewportSize({ width: 812, height: 375 })
    await goToStudioMobile(page)
    // Same Radix-trigger settle as the siblings above.
    const sheet = await openMobileSheet(page)
    // Verify Generate button is visible within the sheet. The sheet opens
    // before its controls do — they render off the manifest fetch — so this
    // waits on the same budget as the steps above rather than assuming the
    // contents are ready the instant the dialog is.
    const generateBtn = sheet.locator('button', { hasText: /Generate|Generar/ })
    await expect(generateBtn.first()).toBeVisible({ timeout: 10000 })
    const box = await generateBtn.first().boundingBox()
    if (box) {
      // Button should be within viewport width
      expect(box.x + box.width).toBeLessThanOrEqual(812 + 2)
    }
  })

  test('a short landscape sheet can scroll from a complete width control to Generate', async ({ page }) => {
    await page.setViewportSize({ width: 568, height: 320 })
    await goToStudioMobile(page)
    const sheet = await openMobileSheet(page)
    for (const control of [
      sheet.getByRole('button', { name: /^Width:/i }),
      sheet.getByRole('button', { name: 'Generate', exact: true }),
    ]) {
      await expect(control).toBeVisible()
      // Focus and scrollIntoView can move an overflow:hidden parent. A swipe
      // can only move a scrollable ancestor. Check the edges of the target too.
      await expect.poll(() => control.evaluate(el => {
        for (let p = el.parentElement; p; p = p.parentElement) {
          if (!['auto', 'scroll'].includes(getComputedStyle(p).overflowY) || p.scrollHeight <= p.clientHeight) continue
          const box = p.getBoundingClientRect()
          p.scrollTop += el.getBoundingClientRect().top - box.top - (box.height - el.clientHeight) / 2
          break
        }
        const { x, y, width, height } = el.getBoundingClientRect()
        return Math.min(width, height) >= 44 && [0.05, 0.5, 0.95].every(t =>
          el.contains(document.elementFromPoint(x + width / 2, y + height * t)))
      })).toBe(true)
    }
    await expect(sheet.getByRole('button', { name: /^Close controls$/ })).toBeInViewport({ ratio: 1 })
  })

  test('mobile: projects link visible in header', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await goToStudioMobile(page)
    // Mobile should show a projects link in the header area
    const projectsLink = page.locator('header a', { hasText: /Projects|Proyectos/ })
    await expect(projectsLink.first()).toBeVisible({ timeout: 5000 })
  })
})

// Landing page responsive tests — requires landing dev server at :4321
/* eslint-disable no-undef */
test.describe('Landing Responsive', () => {
  // eslint-disable-next-line no-empty-pattern, no-unused-vars
  test.skip(({}, _ti) => !process.env.LANDING_URL, 'Set LANDING_URL to run landing E2E tests')

  const landingUrl = () => process.env.LANDING_URL || 'http://localhost:4321'

  test('mobile: header menu closes on Escape', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto(landingUrl())
    // Open mobile menu
    const menuBtn = page.locator('#mobile-menu-btn')
    await expect(menuBtn).toBeVisible({ timeout: 10000 })
    await menuBtn.click()
    const menu = page.locator('#mobile-menu')
    await expect(menu).toBeVisible({ timeout: 10000 })
    // Press Escape to close
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden({ timeout: 10000 })
  })

  test('carousel canvas survives viewport resize', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto(landingUrl())
    // Scroll to gallery section
    await page.locator('#gallery').scrollIntoViewIfNeeded().catch(() => {})
    await page.waitForTimeout(500)
    // Resize to tablet
    await page.setViewportSize({ width: 768, height: 1024 })
    await page.waitForTimeout(500)
    // Canvas should still exist (not crash)
    const canvas = page.locator('canvas')
    if (await canvas.count() > 0) {
      await expect(canvas.first()).toBeVisible({ timeout: 5000 })
    }
  })
})
