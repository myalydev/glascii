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
const server = createServer((req, res) => {
  if (req.url === '/worker.js') {
    res.setHeader('Content-Type', 'text/javascript')
    res.end(worker)
  } else if (req.url === '/suite.js') {
    res.setHeader('Content-Type', 'text/javascript')
    res.end(script)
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
      const page = await browser.newPage()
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
