import { test, expect, effectiveTier, landingPath } from './fixtures';
import type { Locator } from '@playwright/test';

/** Visible can still mean underneath the fixed header. Sample the whole target. */
async function reachable(control: Locator, bottomInset: number) {
  await expect.poll(() => control.evaluate((el, bottom) => {
    const box = el.getBoundingClientRect();
    const header = document.querySelector('header')!.getBoundingClientRect();
    // Allow for the two-pixel ring and its offset, even before focus moves.
    if (box.width < 44 || box.height < 44 || box.top < header.bottom + 4 || box.bottom + 4 > innerHeight - bottom) {
      return false;
    }
    const points = [0.2, 0.5, 0.8];
    return points.every((x) => points.every((y) =>
      el.contains(document.elementFromPoint(box.left + x * box.width, box.top + y * box.height))));
  }, bottomInset)).toBe(true);
}

for (const [path, notice, width, height] of [
  ['/en/', 'No pressure rating.', 740, 360],
  ['/', 'Sin presión nominal certificada.', 667, 320],
] as const) {
  test(`an exact design search leads straight to the matching Studio project at ${path}`, async ({ page, tier }) => {
    const mode = effectiveTier(tier);
    const bottom = mode === 'lite' ? 8 : 0;
    if (mode === 'lite') {
      await page.setViewportSize({ width, height });
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 12, bottom } });
    }
    await page.goto(landingPath(path, tier) + '#gallery');
    const stage = page.getByTestId(mode === 'still' ? 'commons-still' : 'commons-stage');
    await expect(stage).toBeVisible();
    const search = page.getByTestId('commons-search');
    await search.fill('drip-fitting');
    const studio = stage.getByRole('link').first();
    await expect(studio).toHaveAttribute('href', /\/project\/drip-fitting$/);
    if (mode === 'still') return;

    const viewport = page.getByTestId('stage-viewport');
    await viewport.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await expect(viewport.locator('canvas')).toBeVisible();
    await expect(viewport.locator('img')).toHaveCount(0, { timeout: 30_000 });
    await expect(stage.locator('h3 + p')).toContainText(notice);
    const [prev, next] = [stage.getByRole('button').first(), stage.getByRole('button').last()];
    for (const control of [prev, next, studio]) await reachable(control, bottom);
    if (mode === 'lite') {
      await next.tap();
      await expect(studio).toHaveAttribute('href', /\/project\/drip-manifold$/);
      await prev.tap();
    } else {
      await page.keyboard.press('Tab');
      await expect(prev).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(next).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(studio).toHaveAttribute('href', /\/project\/drip-manifold$/);
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Enter');
    }
    await expect(studio).toHaveAttribute('href', /\/project\/drip-fitting$/);
  });
}
