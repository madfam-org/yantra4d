/* global Buffer */
import { test, expect } from '../../fixtures/app.fixture.js'
import { forceBackendRender, goToStudio, setLanguage } from '../../helpers/test-utils.js'

/**
 * The writable graph editor, end to end against mocked API routes:
 * open a graph cartridge (a fork), add nodes from the palette, connect them by
 * dragging between sockets, set a parameter, bind one to a manifest parameter,
 * watch the live validation turn valid, and export the .graph.json.
 *
 * The fork matters: the editor only ever writes a project whose
 * project.meta.json says `source.type: "fork"`, so /meta answers that, and the
 * save path's two writes (the graph, then the bindings) are captured here.
 */

const GRAPH = {
  version: '1.0.0',
  units: 'mm',
  nodes: [{ id: 'base', type: 'box', params: { w: 40, d: 20, h: 8 } }],
  outputs: { body: 'base' },
}

/** A rail of pegs: long enough to open folded, with a copy rule and a limit. */
const RAIL = {
  version: '1.1.0',
  units: 'mm',
  parameters: { height: { default: 10 } },
  nodes: [
    { id: 'peg', type: 'cylinder', params: { r: 2, h: { expr: 'height' } }, meta: { label: 'Peg' } },
    { id: 'pegs', type: 'repeat', inputs: { shape: 'peg' }, params: { count: 4, x: { expr: '10 * i' } }, meta: { label: 'Row of pegs' } },
    { id: 'plate', type: 'box', params: { w: 40, d: 20, h: 8 }, meta: { label: 'Plate' } },
    // Rounded, moved, rounded again: what makes this graph too long to read at once.
    ...Array.from({ length: 24 }, (_, i) => ({ id: `step_${i}`, type: 'translate', inputs: { shape: i === 0 ? 'plate' : `step_${i - 1}` }, params: { z: 0.1 } })),
    { id: 'rail', type: 'union', inputs: { a: 'step_23', b: 'pegs' }, meta: { label: 'Rail' } },
    { id: 'safe', type: 'require', inputs: { shape: 'rail' }, params: { when: { expr: 'height <= 200' } }, meta: { label: 'Room to print' } },
  ],
  outputs: { body: 'safe' },
}

async function mockGraphCartridge(page, graph = GRAPH) {
  const writes = { files: [], bindings: [] }
  let stored = `${JSON.stringify(graph, null, 2)}\n`

  await page.route('**/api/projects/test/git/status', (route) =>
    route.fulfill({ json: { clean: true, files: [], branch: 'main' } }))
  await page.route('**/api/projects/test/meta', (route) =>
    route.fulfill({ json: { source: { type: 'fork', forked_from: 'demo' } } }))
  await page.route('**/api/projects/test/files', (route) =>
    route.fulfill({ json: [{ path: 'part.graph.json', name: 'part.graph.json', size: stored.length }] }))
  await page.route('**/api/projects/test/files/part.graph.json', async (route) => {
    if (route.request().method() === 'PUT') {
      const { content } = route.request().postDataJSON()
      writes.files.push(JSON.parse(content))
      stored = content
      return route.fulfill({ json: { path: 'part.graph.json', size: content.length } })
    }
    return route.fulfill({ json: { path: 'part.graph.json', content: stored, size: stored.length } })
  })
  await page.route('**/api/projects/test/manifest/bindings', (route) => {
    const body = route.request().postDataJSON()
    writes.bindings.push(body)
    const bindings = Object.fromEntries(Object.entries(body.bindings).filter(([, v]) => v !== null))
    return route.fulfill({ json: { bindings } })
  })
  return writes
}

async function centreOf(locator) {
  const box = await locator.boundingBox()
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/**
 * Drag from one node's output handle to another node's input socket.
 *
 * Not `dragTo`: React Flow pans the canvas while a connection is dragged near its edge, and this
 * canvas is so short that the sockets are near it. They slide under a pointer that is standing
 * still, and the drop lands on the neighbouring socket. So follow the socket, as a person does,
 * and let go once it has stopped and is the one highlighted.
 */
async function connect(page, source, target, socket) {
  await page.locator('.react-flow__controls-fitview').click()
  const from = page.locator(`.react-flow__handle[data-nodeid="${source}"][data-handleid="out"]`)
  const to = page.locator(`.react-flow__handle[data-nodeid="${target}"][data-handleid="${socket}"]`)
  await from.hover() // waits for "fit view" to stop moving the handle, so the press lands on it
  await page.mouse.down()
  await expect(async () => {
    const aim = await centreOf(to)
    await page.mouse.move(aim.x, aim.y)
    await expect(to).toHaveClass(/\bconnectingto\b/, { timeout: 500 })
    expect(await centreOf(to)).toEqual(aim)
  }).toPass({ intervals: [50], timeout: 10_000 })
  await page.mouse.up()
}

test.describe('Graph editor', () => {
  test.beforeEach(async ({ page }) => {
    await setLanguage(page, 'en')
    await page.addInitScript(() => sessionStorage.setItem('yantra4d-editor-open', 'true'))
    await forceBackendRender(page)
  })

  test('add, connect, set a parameter, bind, validate and export', async ({ page, browserName }) => {
    // The longest flow in the suite. On WebKit, with the runner pool loaded, it outlasted the
    // 60 s budget on all three attempts (main, 2026-10-09) while passing in PR runs, so WebKit
    // alone gets the slow budget (3x) instead of the whole suite getting a longer timeout.
    test.slow(browserName === 'webkit', 'longest flow in the suite; WebKit on a loaded runner pool')
    const writes = await mockGraphCartridge(page)
    await goToStudio(page)

    await page.getByRole('listbox', { name: 'Project files' }).getByText('part.graph.json', { exact: true }).click()
    const editor = page.getByTestId('graph-editor')
    await expect(editor).toBeVisible()
    await expect(page.getByTestId('graph-node-base')).toBeVisible()

    // Palette: a cylinder and a cut.
    await editor.getByRole('button', { name: 'Nodes', exact: true }).click()
    await page.getByTestId('graph-palette-cylinder').click()
    await page.getByTestId('graph-palette-cut').click()
    await expect(page.getByTestId('graph-node-cut_1')).toBeVisible()
    // A cut with nothing connected is invalid, and says where.
    await expect(page.getByText('cut_1.a:')).toBeVisible()
    // Give the canvas the room: close the palette.
    await editor.getByRole('button', { name: 'Nodes', exact: true }).click()

    // Drag-to-connect. A profile could not go here; two solids can.
    await connect(page, 'base', 'cut_1', 'a')
    await connect(page, 'cylinder_1', 'cut_1', 'b')
    await expect(page.locator('.react-flow__edge[data-id="cylinder_1->cut_1.b"]')).toHaveCount(1)
    await expect(page.locator('.react-flow__edge[data-id="base->cut_1.a"]')).toHaveCount(1)

    // Make the cut the part, through the inspector.
    await page.getByTestId('graph-node-cut_1').click()
    const part = page.getByLabel('Part id')
    await part.fill('body')
    await part.press('Enter')
    await expect(page.getByText(/^Valid · 3 nodes · 1 part$/)).toBeVisible()

    // Set a parameter: the cylinder's radius.
    // The inspector can pan the inputs above a short canvas. Bring them back before selecting one.
    await editor.getByRole('button', { name: 'See the whole graph', exact: true }).click()
    await page.getByTestId('graph-node-cylinder_1').click()
    await page.getByLabel('Value of Radius').fill('4')
    await expect.poll(() => writes.files.at(-1)?.nodes.find((n) => n.id === 'cylinder_1')?.params.r).toBe(4)

    // Bind the cylinder's height to the manifest's "height" slider.
    await page.getByLabel('How Height is set').selectOption('bound')
    await page.getByLabel('Setting that drives Height').selectOption('height')
    await expect.poll(() => writes.bindings.at(-1)).toEqual({ bindings: { height: 'cylinder_1.h' } })
    // The graph is always written before the bindings that point into it.
    const saved = writes.files.at(-1)
    expect(saved.nodes.map((n) => n.id)).toEqual(['base', 'cylinder_1', 'cut_1'])
    expect(saved.outputs).toEqual({ body: 'cut_1' })

    // Export what is on screen.
    const download = page.waitForEvent('download')
    await editor.getByRole('button', { name: 'Export .graph.json' }).click()
    const file = await download
    expect(file.suggestedFilename()).toBe('part.graph.json')
    const stream = await file.createReadStream()
    const chunks = []
    for await (const chunk of stream) chunks.push(chunk)
    const exported = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    expect(exported.nodes.find((n) => n.id === 'cut_1').inputs).toEqual({ a: 'base', b: 'cylinder_1' })
    expect(exported.nodes.find((n) => n.id === 'cylinder_1').params.r).toBe(4)
  })

  test('a long model opens folded; a step is found by name and each copy gets its own value', async ({ page }) => {
    const writes = await mockGraphCartridge(page, RAIL)
    await goToStudio(page)
    await page.getByRole('listbox', { name: 'Project files' }).getByText('part.graph.json', { exact: true }).click()
    await expect(page.getByTestId('graph-node-safe')).toBeVisible()
    await expect(page.getByTestId('graph-node-step_3')).toHaveCount(0)

    // Found by name with the keyboard alone, inside whatever it was folded into.
    const find = page.getByRole('combobox', { name: 'Find a node' })
    await find.fill('step 3')
    await find.press('Enter')
    await expect(page.getByTestId('graph-node-step_3')).toBeVisible()
    await expect(page.getByTestId('graph-inspector')).toContainText('step_3')

    // The rule for the copies is a start and a step, with what each copy gets; nobody writes “i”.
    await find.fill('row of pegs')
    await find.press('Enter')
    await page.getByLabel('Move in X: Each next copy adds').fill('12')
    await expect(page.getByTestId('graph-series-copies-pegs-x')).toContainText('36 mm')
    await expect.poll(() => writes.files.at(-1)?.nodes.find((n) => n.id === 'pegs')?.params.x).toEqual({ expr: '12 * i' })
  })

  test('the tablet sheet loads text locally and keeps file actions clear of Close', async ({ page }) => {
    await page.setViewportSize({ width: 834, height: 1024 })
    const externalScripts = []
    page.on('request', request => {
      if (request.resourceType() === 'script' && new URL(request.url()).origin !== new URL(page.url()).origin) {
        externalScripts.push(request.url())
      }
    })
    const writes = await mockGraphCartridge(page)
    await page.route('**/api/projects/test/git/status', route =>
      route.fulfill({ json: { branch: 'main', files: [], clean: true } }))
    await goToStudio(page)

    const sheet = page.getByRole('dialog', { name: 'Code editor' })
    const close = sheet.getByRole('button', { name: 'Close code editor' })
    const newFile = sheet.getByRole('button', { name: 'New file' })
    await expect(close).toBeVisible()
    await expect(newFile).toBeVisible()
    const dismiss = await close.boundingBox()
    expect(dismiss.y + dismiss.height).toBeLessThanOrEqual((await newFile.boundingBox()).y)
    await newFile.click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click()
    await sheet.getByRole('listbox').getByText('part.graph.json', { exact: true }).click()
    await sheet.getByRole('button', { name: 'Text', exact: true }).click()
    // A zero-height editor can mount but will only draw the opening brace.
    const code = sheet.locator('.monaco-editor')
    const lines = code.locator('.view-lines')
    await expect(lines).toContainText('base', { timeout: 30_000 })
    await expect.poll(async () => (await code.boundingBox())?.height).toBeGreaterThan(180)
    await lines.locator('.view-line').first().click({ position: { x: 6, y: 8 } })
    // Monaco chooses Find from the browser user agent. Desktop Safari
    // emulates macOS even when the Playwright process runs on Linux.
    const macEditor = await page.evaluate(() => navigator.userAgent.includes('Macintosh'))
    await page.keyboard.press(macEditor ? 'Meta+f' : 'Control+f')
    await expect(code.locator('.find-widget.visible')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(code.locator('.find-widget.visible')).toHaveCount(0)
    await expect(lines).toBeVisible()
    await sheet.getByRole('button', { name: 'Graph', exact: true }).click()
    await expect(sheet.getByTestId('graph-node-base')).toBeVisible()
    await close.click()
    await expect(sheet).toHaveCount(0)
    expect(externalScripts).toEqual([])
    expect(writes.files).toEqual([])
    expect(writes.bindings).toEqual([])
  })

  test('Escape closes the active search or full graph before the editor sheet', async ({ page }) => {
    await page.setViewportSize({ width: 834, height: 1024 })
    const writes = await mockGraphCartridge(page, RAIL)
    await goToStudio(page)
    const sheet = page.getByRole('dialog', { name: 'Code editor' })
    await sheet.getByRole('listbox').getByText('part.graph.json', { exact: true }).click()
    const editor = sheet.getByTestId('graph-editor')
    const find = editor.getByRole('combobox', { name: 'Find a node' })
    const expand = editor.getByRole('button', { name: 'Fill the window' })
    const collapse = editor.getByRole('button', { name: 'Back to the side panel' })
    const search = async () => {
      await find.fill('row of pegs')
      await expect(editor.getByRole('option', { name: /Row of pegs/ })).toBeVisible()
      await find.press('Escape')
      await expect(find).toHaveValue('')
      await expect(find).toHaveAttribute('aria-expanded', 'false')
    }
    await search()
    await expand.click()
    await search()
    await expect(collapse).toBeVisible()
    await editor.getByTestId('graph-canvas').press('Escape')
    await expect(expand).toBeVisible()
    await expand.press('Enter')
    await collapse.press('Escape')
    await expect(expand).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)
    expect(writes.files).toEqual([])
    expect(writes.bindings).toEqual([])
  })

  test('a commons cartridge is edited in place but never written', async ({ page }) => {
    const writes = await mockGraphCartridge(page)
    await page.unroute('**/api/projects/test/meta')
    await page.route('**/api/projects/test/meta', (route) => route.fulfill({ status: 404, json: { error: 'No meta' } }))
    await goToStudio(page)

    await page.getByRole('listbox', { name: 'Project files' }).getByText('part.graph.json', { exact: true }).click()
    await expect(page.getByTestId('graph-save-status')).toHaveText(/Commons cartridge/)
    await expect(page.getByRole('button', { name: 'Fork to save' })).toBeVisible()

    await page.getByRole('button', { name: 'Nodes', exact: true }).click()
    await page.getByTestId('graph-palette-sphere').click()
    await expect(page.getByTestId('graph-node-sphere_1')).toBeVisible()
    // Past the save debounce: nothing was written.
    await page.waitForTimeout(1500)
    expect(writes.files).toEqual([])
    expect(writes.bindings).toEqual([])
  })
})
