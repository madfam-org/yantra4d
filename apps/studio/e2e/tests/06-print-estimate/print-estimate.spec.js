import { Buffer } from 'node:buffer'
import { BoxGeometry, Mesh } from 'three'
import { STLExporter } from 'three/addons/exporters/STLExporter.js'
import { test, expect } from '../../fixtures/app.fixture.js'
import { forceBackendRender, goToStudio, setLanguage } from '../../helpers/test-utils.js'

// Keep the default open triangle for other suites. Only these tests need a
// closed mesh to exercise the STL loader, volume calculation and estimator.
async function serveCube(page, beforeDownload) {
  const geometry = new BoxGeometry(40, 40, 40).translate(20, 20, 20)
  const stl = new STLExporter().parse(new Mesh(geometry), { binary: true })
  const body = Buffer.from(stl.buffer, stl.byteOffset, stl.byteLength)
  await page.route('**/api/render/body.stl*', async route => {
    if (beforeDownload) await beforeDownload
    await route.fulfill({ contentType: 'model/stl', body })
  })
}

const pricing = '**/api/pricing/benchmark**'
function quote(currency) {
  return {
    source: 'forgesight',
    sample_count: 3,
    pricing: { p10_per_kg: 100, p50_per_kg: 200, p90_per_kg: 300, currency },
  }
}

test.describe('Print Estimate Overlay', () => {
  test.use({ reducedMotion: 'reduce' })

  test.beforeEach(async ({ page }) => {
    await setLanguage(page, 'en')
    await forceBackendRender(page)
    await page.route(pricing, route => route.fulfill({ json: {} }))
  })

  test('reports time, weight, filament and local cost only after the mesh loads', async ({ page, viewer }) => {
    const { promise, resolve } = Promise.withResolvers()
    const requested = page.waitForRequest('**/api/render/body.stl*')
    await serveCube(page, promise)
    const estimate = viewer.printEstimate()
    try {
      await Promise.all([goToStudio(page), requested])
      await expect(estimate).toHaveCount(0)
      await expect(viewer.materialSelect()).toHaveCount(0)
      await expect(viewer.infillSelect()).toHaveCount(0)
    } finally {
      resolve()
    }
    // Software WebGL must compile the scene before the viewer reports stats.
    await expect(estimate).toBeVisible({ timeout: 35_000 })
    for (const [field, value] of [
      ['Time', '45m'], ['Weight', '41.3g'], ['Filament', '13.84m'], ['Cost', '~$0.83'],
    ]) {
      const label = estimate.getByText(field + ':', { exact: true })
      await expect(label.locator('..')).toHaveText(field + ':' + value)
    }
    await expect(estimate.getByText(/ForgeSight/)).toHaveCount(0)
  })

  test('offers material and infill options and recomputes weight', async ({ page, viewer }) => {
    await serveCube(page)
    await goToStudio(page)
    await expect(viewer.printEstimate()).toBeVisible({ timeout: 35_000 })
    const material = viewer.materialSelect()
    const infill = viewer.infillSelect()
    await expect(material.locator('option')).toHaveText(['PLA', 'PETG', 'ABS', 'TPU'])
    await expect(infill.locator('option')).toHaveText(['10%', '15%', '20%', '30%', '50%', '100%'])
    await expect(material).toHaveValue('pla')
    await expect(infill).toHaveValue('0.2')
    await infill.selectOption('1')
    await expect(viewer.printEstimate().getByText('79.4g', { exact: true })).toBeVisible()
  })

  test('clears a previous market price while the new material loads', async ({ page, viewer }) => {
    await serveCube(page)
    const pending = Promise.withResolvers()
    await page.route(pricing, route => {
      const material = new URL(route.request().url()).searchParams.get('material')
      if (material === 'tpu') {
        pending.resolve(route)
        return
      }
      return route.fulfill({ json: quote('MXN') })
    })
    await goToStudio(page)
    const estimate = viewer.printEstimate()
    await expect(estimate).toBeVisible({ timeout: 35_000 })
    await expect(estimate.getByText('$4.13 MXN – $12.39 MXN')).toBeVisible()
    await viewer.materialSelect().selectOption('tpu')
    const request = await pending.promise
    await expect(estimate).not.toContainText(/MXN|ForgeSight/)
    await expect(estimate.getByText('40.3g', { exact: true })).toBeVisible()
    await request.fulfill({ json: quote('USD') })
    await expect(estimate.getByText('$4.03 USD – $12.09 USD')).toBeVisible()
    await expect(estimate.getByText('Market pricing via ForgeSight')).toBeVisible()
    await expect(viewer.materialSelect()).toHaveValue('tpu')
  })
})
