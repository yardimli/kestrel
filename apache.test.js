import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

// Use an installed browser against the running Apache site. This checks
// asset paths and controls together without starting a development server.
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
  args: ['--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('response', (response) => {
    if (!response.ok()) errors.push(response.status() + ' ' + response.url())
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()

  // Wait for the visible state instead of assuming a fixed rendering speed.
  async function status(name) {
    await page.locator('#status').getByText(name, { exact: true }).waitFor()
    console.log(name)
    assert.deepEqual(errors, [])
  }

  // Only refresh the tracked README images when explicitly requested.
  async function capture(name) {
    if (process.argv.includes('--screenshots')) {
      await page.screenshot({ path: 'docs/' + name + '.png' })
    }
  }

  await page.goto('http://localhost/kestrel/')
  await page.evaluate(() => document.fonts.ready)
  assert.deepEqual(errors, [])
  await page.waitForSelector('canvas[data-engine]')
  await status('Systems online')
  await capture('walker')
  await click('Slow motion')
  assert.equal(await button('Slow motion').getAttribute('aria-pressed'), 'true')
  await click('Slow motion')
  await click('Walk')
  await click('Run')
  await page.waitForTimeout(600)
  await click('Transform to helicopter')
  await status('Gear retracted')
  assert.ok(await button('Land').isDisabled())
  await capture('flight')

  // Exercise the landing locks, then take off with the wheels still down
  // to check automatic retraction during the return to walker mode.
  await click('Deploy gear')
  await status('Gear deployed')
  await click('Land')
  await status('Landed')
  assert.ok(await button('Retract gear').isDisabled())
  assert.ok(await button('Transform to walker').isDisabled())
  await capture('landed')
  await click('Take off')
  await status('Gear deployed')
  await click('Transform to walker')
  await status('Systems online')
  assert.equal(await button('Idle').getAttribute('aria-pressed'), 'true')
} finally {
  await browser.close()
}
