import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { chromium, firefox, webkit } from 'playwright'

const requested = process.argv.slice(2)
const browsers = [chromium, webkit, firefox].filter(
  (engine) => !requested.length || requested.includes(engine.name()),
)
if (requested.length && browsers.length !== new Set(requested).size)
  throw new Error('Unknown browser name')

const script = execFileSync('bun', ['build', 'tests/browser/suite.tsx', '--target=browser'], {
  maxBuffer: 8 * 1024 * 1024,
})
const worker = execFileSync('bun', ['build', 'tests/browser/worker.ts', '--target=browser'])
// 1x1 solid #1070df PNG and 1x1 50%-transparent #1070df PNG for network lifecycle and alpha tests.
const solidBlueSvg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#1070df"/></svg>'
const server = createServer((req, res) => {
  if (req.url === '/worker.js') {
    res.setHeader('Content-Type', 'text/javascript')
    res.end(worker)
  } else if (req.url === '/suite.js') {
    res.setHeader('Content-Type', 'text/javascript')
    res.end(script)
  } else if (req.url?.startsWith('/slow-blue.svg')) {
    res.setHeader('Content-Type', 'image/svg+xml')
    setTimeout(() => res.end(solidBlueSvg), 120)
  } else if (req.url?.startsWith('/missing.png')) {
    res.writeHead(404)
    res.end()
  } else {
    res.setHeader('Content-Type', 'text/html')
    res.end('<!doctype html><title>Glascii integration</title>')
  }
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
try {
  for (const engine of browsers) {
    const browser = await engine.launch()
    try {
      const page = await browser.newPage({ viewport: { width: 800, height: 600 } })
      await page.exposeFunction('__glasciiScreenshot', async (clip) => {
        const buf = await page.screenshot({ clip })
        return buf.toString('base64')
      })
      const errors = []
      page.on('pageerror', (error) => errors.push(error))
      await page.goto(`http://127.0.0.1:${server.address().port}`)
      await page.evaluate(async () => {
        const suite = await import('/suite.js')
        await suite.done
      })
      if (errors.length) throw errors[0]
      console.log(engine.name(), 'passed')
    } finally {
      await browser.close()
    }
  }
} finally {
  server.close()
}
