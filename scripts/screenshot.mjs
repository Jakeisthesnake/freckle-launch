#!/usr/bin/env node
/*
 * Drive the harness at the iPhone SE viewport and capture what it looks like.
 *
 *   npm run phone            # in one terminal
 *   npm i -D --no-save playwright@1.62.1 && npx playwright install chromium   # once
 *   node scripts/screenshot.mjs
 *
 * This is desktop Chromium at 375x667 with a FAKE camera and a FAKE GPS fix,
 * not an iPhone. It proves layout, states and wiring. It does not prove iOS
 * Safari, real permission prompts, Add to Home Screen, or a real camera —
 * those are the reporter's acceptance test on the device.
 */
let chromium
try {
  ({ chromium } = await import('playwright'))
} catch {
  console.error(`
This QA script needs Playwright, which is deliberately NOT a dependency of this
repo: its postinstall downloads a ~115MB browser, and './verify' runs 'npm ci'.

One-time setup:
  npm i -D --no-save playwright@1.62.1 && npx playwright install chromium
`)
  process.exit(1)
}
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const BASE = process.env.HARNESS_URL ?? 'https://localhost:5173'
const OUT = join(process.cwd(), 'docs', 'screenshots', 'device-harness')
mkdirSync(OUT, { recursive: true })

const shot = async (page, name) => {
  const file = join(OUT, `${name}.png`)
  await page.screenshot({ path: file })
  console.log(`  ${name}.png`)
}

const browser = await chromium.launch({
  args: [
    // A fake camera device, so the camera check exercises its real code path
    // (getUserMedia -> video element -> canvas -> pixel dimensions) instead of
    // being stubbed out.
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    // Browser-wide, unlike context ignoreHTTPSErrors: service worker script
    // fetches are not covered by the context flag, and without this the SW
    // never registers against the mkcert certificate.
    '--ignore-certificate-errors',
  ],
})

const context = await browser.newContext({
  viewport: { width: 375, height: 667 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  ignoreHTTPSErrors: true, // the mkcert CA is not in this machine's system store
  permissions: ['geolocation', 'camera'],
  geolocation: { latitude: 37.8044, longitude: -122.2712, accuracy: 12 },
  locale: 'en-US',
  timezoneId: 'America/Los_Angeles',
})

const page = await context.newPage()
page.on('console', (m) => { if (m.type() === 'error') console.log('  [console.error]', m.text()) })
page.on('pageerror', (e) => console.log('  [pageerror]', e.message))

console.log(`capturing ${BASE} at 375x667`)

await page.goto(BASE, { waitUntil: 'networkidle' })
await page.waitForTimeout(600)
await shot(page, '01-home')

// Self-test, before running.
await page.click('text=Run self-test')
await page.waitForTimeout(400)
await shot(page, '02-self-test-idle')

// Run it. Geolocation is granted above, so this completes without a human.
await page.click('.card >> text=Run self-test')
await page.waitForTimeout(1200)
await shot(page, '03-self-test-running')

await page.waitForSelector('text=/ALL GREEN|FAILURES/', { timeout: 30_000 })
await page.waitForTimeout(400)
await shot(page, '04-self-test-results')

// The lower half of the results list: camera and geolocation.
await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
await page.waitForTimeout(300)
await shot(page, '04b-self-test-results-scrolled')
await page.evaluate(() => window.scrollTo(0, 0))

// Report sheet.
await page.click('.report-fab')
await page.waitForTimeout(300)
await page.fill('#note', 'Ran the self-test from the Home Screen icon and the camera row looked wrong.')
await shot(page, '05-report-sheet')

await page.click('text=Send to the laptop')
await page.waitForSelector('text=/SENT|QUEUED|REJECTED/', { timeout: 15_000 })
await page.waitForTimeout(300)
await shot(page, '06-report-sent')

await page.click('text=Done')
await page.waitForTimeout(200)

// Diagnostics.
await page.click('nav.tabs >> text=Diagnostics')
await page.waitForTimeout(500)
await shot(page, '07-diagnostics')

// Offline: the queue path, which is the one that silently loses data if wrong.
await context.setOffline(true)
await page.click('.report-fab')
await page.waitForTimeout(200)
await page.fill('#note', 'Filed this one with the wifi off, to prove it queues.')
await page.click('text=Send to the laptop')
await page.waitForSelector('text=QUEUED', { timeout: 15_000 })
await page.waitForTimeout(300)
await shot(page, '08-report-queued-offline')

await context.setOffline(false)
await page.close()
await browser.close()
console.log(`\nwrote ${OUT}`)
