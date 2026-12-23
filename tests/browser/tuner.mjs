// Run with node tests/browser/tuner.mjs after building the public package.
import { deepStrictEqual, equal, ok } from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, webkit, firefox } from 'playwright'

const folder = mkdtempSync(join(tmpdir(), 'glascii-tune-'))
const bundle = execFileSync('bun', ['build', 'src/core/index.ts', '--target=browser'])
const server = createServer((req, res) => {
  if (req.url === '/lens.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript' })
    return res.end(bundle)
  }
  res.writeHead(200, { 'Content-Type': 'text/html' })
  res.end(`<!doctype html><style>
    body {margin:0;background:linear-gradient(100deg, #97c8f4, #fff6c2);height:160vh}
    button {width:90px;height:48px;margin:1rem;border-radius:16px;
            border:2px solid green;background:#fff;box-shadow:0 0 2px black}
  </style>
  <button>First</button><button>Second</button><button>Other</button>`)
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const origin = `http://127.0.0.1:${server.address().port}`
async function trial(engine) {
  const output = join(folder, `${engine.name()}.json`)
  const session = spawn(process.execPath, ['skills/glascii/scripts/session.mjs', origin, output])
  const done = once(session, 'exit')
  const browser = await engine.launch(
    engine === chromium && process.env.TUNER_CHROME ? { channel: 'chrome' } : {},
  )
  try {
    const [line] = await once(session.stdout, 'data')
    const url = line.toString().trim()
    const mobile = engine === webkit
    const viewport = mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 }
    const page = await browser.newPage({ viewport })
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.setDefaultTimeout(6000)
    await page.goto(origin)
    await page.evaluate(async (url) => {
      const kit = await import(url)
      const core = await import('/lens.js')
      const { mountGlassLens } = core
      await kit.loadGlassControls(core)
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: (s) => {
            window.copied = s
          },
        },
      })
      window.start = () => {
        window.live = kit.tuneElements({
          targets: Array.from(document.querySelectorAll('body > button')).slice(0, 2),
          label: 'Test buttons',
          kind: 'button',
          mountGlassLens,
          suggested: { light: { frost: 5 }, dark: { frost: 3 } },
          current: { light: { frost: 2 } },
          setTheme: (tone) => {
            document.body.dataset.tone = tone
          },
          save: kit.saveSettings,
        })
      }
      window.start()
    }, url)
    const panel = page.locator('[data-glascii-tuner]')
    const current = () => page.evaluate(() => window.live.tuner.settings)
    const buttons = () =>
      page.evaluate(() =>
        Array.from(
          document.querySelectorAll('body > button'),
          (el) => getComputedStyle(el).borderTopColor,
        ),
      )
    const original = ['rgb(0, 128, 0)', 'rgb(0, 128, 0)', 'rgb(0, 128, 0)']
    const tuned = ['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)', original[2]]
    deepStrictEqual(await buttons(), tuned)
    equal((await current()).light.frost, 5)
    equal(await panel.locator('input[type=range]').count(), 9)
    ok(await panel.getByRole('heading', { name: 'Glascii Studio' }).isVisible())
    await panel.getByRole('radio', { name: 'Before' }).click()
    await page.waitForTimeout(250)
    deepStrictEqual(await buttons(), original)
    ok(await panel.getByText('Apply', { exact: true }).isDisabled())
    await panel.getByRole('radio', { name: 'After' }).click()
    await page.waitForTimeout(300)
    deepStrictEqual(await buttons(), tuned)
    const slider = panel.getByRole('slider', { name: 'Refraction', exact: true })
    const range = panel.locator('.range:has(#refraction)')
    const grip = range.locator('.range-grip')
    const rest = await grip.boundingBox()
    ok(rest.width < 27 && rest.height < 17)
    const box = await slider.boundingBox()
    const middle = box.y + box.height / 2
    await page.mouse.move(box.x + 42, middle)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * 0.6, middle, { steps: 5 })
    await page.waitForTimeout(500)
    ok(
      await range.evaluate(
        (el) => el.classList.contains('held') && !el.classList.contains('solid'),
      ),
    )
    const held = await grip.boundingBox()
    ok(held.width > 40 && held.width < 47)
    ok(Math.abs(held.x + held.width / 2 - (box.x + box.width * 0.6)) < 3)
    // The held grip refracts: a filter in Chromium, a redrawn track elsewhere.
    ok(
      await grip.evaluate(
        (el) => el.style.backdropFilter.includes('url(') || !!el.querySelector('svg [data-fill]'),
      ),
    )
    ok((await current()).light.refraction < 0.8)
    await page.mouse.up()
    await page.waitForTimeout(700)
    ok(!(await range.evaluate((el) => el.classList.contains('held'))))
    equal(await grip.evaluate((el) => el.style.backdropFilter + el.innerHTML), '')
    const before = (await current()).light.refraction
    await slider.focus()
    await page.keyboard.press('ArrowRight')
    ok((await current()).light.refraction > before)
    equal(await slider.getAttribute('aria-valuetext'), String((await current()).light.refraction))
    await panel.getByText('Reset', { exact: true }).click()
    equal((await current()).light.frost, 2)
    await panel.getByText('Use suggestion').click()
    equal((await current()).light.frost, 5)
    await panel.getByLabel('Frost value').fill('8')
    await panel.getByLabel('Tint color').fill('#9ebbee')
    await panel.getByLabel('Tint opacity value').fill('7')
    equal((await current()).light.tint, 'rgba(158,187,238,0.07)')
    await panel.getByRole('radio', { name: 'Dark' }).click()
    await page.waitForTimeout(320)
    equal(await page.evaluate(() => document.body.dataset.tone), 'dark')
    equal(await panel.getByLabel('Frost value').inputValue(), '3')
    await panel.getByLabel('Frost value').fill('6')
    await panel.getByText('Lighting and shape').click()
    await panel.getByLabel('Light angle value').fill('-75')
    await panel.getByText('Copy settings').click()
    const settings = await current()
    deepStrictEqual(await page.evaluate(() => JSON.parse(window.copied)), settings)
    equal(settings.light.frost, 8)
    equal(settings.dark.frost, 6)
    equal(settings.dark.lightAngle, -75)
    // The panel starts clear of the glass and stays where the person puts it.
    const side = () => panel.getAttribute('data-side')
    equal(await side(), 'right')
    const pin = (on) =>
      page.evaluate((on) => {
        for (const el of Array.from(document.querySelectorAll('body > button')).slice(0, 2)) {
          Object.assign(
            el.style,
            on
              ? { position: 'fixed', right: '20px', bottom: '20px' }
              : { position: '', right: '', bottom: '' },
          )
        }
        window.dispatchEvent(new Event('resize'))
      }, on)
    await pin(true)
    equal(await side(), 'left')
    await panel.getByLabel('Move panel').click()
    await pin(true)
    equal(await side(), 'right')
    await pin(false)
    await panel.getByLabel('Minimize').click()
    ok(await panel.locator('section').isHidden())
    await panel.getByText('Tune glass', { exact: true }).click()
    ok(await panel.locator('section').isVisible())
    ok(await panel.locator('#reopen').isHidden())
    await panel.getByLabel('Cancel tuning').click()
    equal(await panel.count(), 0)
    deepStrictEqual(await buttons(), original)
    equal(await page.evaluate(() => document.body.dataset.tone), 'light')
    await page.evaluate(() => window.start())
    await panel.getByLabel('Frost value').fill('12')
    const expected = await current()
    await panel.getByText('Apply', { exact: true }).click()
    await panel.waitFor({ state: 'detached' })
    deepStrictEqual(JSON.parse(readFileSync(output, 'utf8')), { ...expected, mode: 'light' })
    deepStrictEqual(await buttons(), tuned)
    await page.evaluate(() => window.live.dispose())
    deepStrictEqual(await buttons(), original)
    deepStrictEqual(errors, [])
    console.log(engine.name(), 'tuner passed')
  } finally {
    if (session.exitCode === null) session.kill()
    await done
    await browser.close()
  }
}
try {
  for (const engine of [chromium, webkit, firefox]) {
    if (process.argv.length === 2 || process.argv.includes(engine.name())) await trial(engine)
  }
} finally {
  server.close()
  rmSync(folder, { recursive: true, force: true })
}
