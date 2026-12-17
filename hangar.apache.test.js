import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || 'chrome',
  args: ['--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage({ viewport: { width: 1152, height: 720 } })
  const errors = []
  page.on('console', (message) => {
    if (message.type() === 'error' && message.text().includes('Shader Error'))
      errors.push(message.text())
  })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('http://localhost/kestrel/hangar.html')
  await page.waitForSelector('canvas[data-engine]')
  const key = page.keyboard
  const mode = async (m) => {
    await page.locator('#mode').getByText(m, { exact: true }).waitFor()
    console.log(m)
    assert.deepEqual(errors, [])
  }
  const screenshot = async (name) => {
    if (process.argv.includes('--screenshots'))
      await page.screenshot({ path: process.env.TEMP + '/' + name + '.png' })
  }
  await mode('walker')
  await page.waitForSelector('#physics:enabled')
  assert.equal(await page.locator('#physics').inputValue(), 'rapier')
  await page.click('#colliders')
  assert.equal(await page.locator('#colliders').getAttribute('aria-pressed'), 'true')
  await page.locator('#gravity').fill('16')
  await page.locator('#friction').fill('0.4')
  await page.selectOption('#physics', 'classic')
  assert.ok(await page.locator('#colliders').isDisabled())
  await key.press('r')
  assert.equal(await page.locator('#gravityOut').textContent(), '16 m/s²')
  assert.equal(await page.locator('#frictionOut').textContent(), '0.40')
  await page.selectOption('#physics', 'rapier')
  await page.click('#colliders')
  await page.locator('#gravity').fill('24')
  await page.locator('#friction').fill('1')
  await page.locator('#friction').blur()
  // Space no longer starts a jump. Holding Up powers the jets after takeoff.
  await key.down('Space')
  await page.waitForTimeout(450)
  await key.up('Space')
  assert.equal(await page.locator('#alt').textContent(), '0.0 m')
  await key.down('ArrowUp')
  await page.waitForFunction(() => parseInt(document.querySelector('#fuel').textContent) < 100)
  await key.up('ArrowUp')
  await key.press('r')
  // A low airborne transformation should impact once and still reach flight.
  await key.press('ArrowUp')
  await page.waitForFunction(() => parseFloat(document.querySelector('#alt').textContent) > 2)
  await key.press('t')
  await mode('launch')
  await mode('flight')
  assert.ok(parseInt(await page.locator('#hp').textContent(), 10) < 100)
  await key.press('r')
  await mode('walker')
  // Exercise both mappings and verify that jumping out of a sprint
  // goes directly back into the loop after the landing.
  // Capture short clips even when browser automation polls between frames.
  await page.evaluate(() => {
    const canvas = document.querySelector('#arena')
    window.played = [canvas.dataset.motion]
    new MutationObserver(() => window.played.push(canvas.dataset.motion)).observe(canvas, {
      attributes: true,
      attributeFilter: ['data-motion'],
    })
  })
  const clip = async (name) => {
    await page
      .waitForFunction(
        (key) => {
          const index = window.played.indexOf(key)
          if (index === -1) return false
          window.played.splice(0, index + 1)
          return true
        },
        name,
        { timeout: 12000 },
      )
      .catch(async (error) => {
        console.log(name, await page.evaluate(() => window.played), errors)
        throw error
      })
    console.log(name)
  }
  await clip('Idle_Loop')
  for (const keyName of ['ArrowRight', 'ArrowLeft']) {
    await key.press(keyName)
    await page.waitForFunction(() => window.played.includes('step'))
    await page.waitForFunction(() => window.played.includes('Idle_Loop'))
    assert.equal(await page.evaluate(() => window.played.some((c) => c.startsWith('Sprint'))), false)
    await clip('step')
    await clip('Idle_Loop')
    await key.press('r')
  }
  // Releasing during a short run should close the stride without sliding.
  await key.down('ArrowRight')
  await clip('Sprint_Enter')
  await key.up('ArrowRight')
  const noSlide = async (next) => {
    await page.waitForFunction((label) => window.played.includes(label), next)
    assert.equal(await page.evaluate(() => window.played.includes('Sprint_Exit')), false)
    await clip(next)
  }
  await noSlide('Idle_Loop')
  await key.press('r')
  for (const rig of ['old', 'new']) {
    await page.selectOption('#rig', rig)
    const shift = rig === 'old' ? 'ShiftLeft' : 'ShiftRight'
    await key.down(shift)
    await key.down('ArrowRight')
    await clip('Walk_Loop')
    await key.up(shift)
    await clip('Sprint_Enter')
    await clip('Sprint_Loop')
    assert.match(await page.locator('#extra').innerText(), /↑/)
    await key.press('Space')
    await page.waitForTimeout(80)
    assert.equal(await page.locator('#arena').getAttribute('data-motion'), 'Sprint_Loop')
    await key.press('ArrowUp')
    await clip('Jump_Start')
    await clip('Jump_Loop')
    await clip('Jump_Land')
    await clip('Sprint_Loop')
    await key.down(shift)
    await noSlide('Walk_Loop')
    await key.up('ArrowRight')
    await key.up(shift)
    await clip('Idle_Loop')
    await key.press('r')
  }
  // A sustained run still has enough momentum for the full stop.
  await key.down('ArrowRight')
  await clip('Sprint_Loop')
  await page.waitForTimeout(1100)
  await key.up('ArrowRight')
  await clip('Sprint_Exit')
  await clip('Idle_Loop')
  await key.press('r')
  await page.click('#kneel')
  await page.getByText('Stand', { exact: true }).waitFor()
  await page.click('#slow')
  assert.equal(await page.locator('#slow').getAttribute('aria-pressed'), 'true')
  await page.click('#slow')
  await key.press('k')
  await page.getByText('Kneel', { exact: true }).waitFor()
  await key.down('ArrowRight')
  await page.getByText('Stop and tap', { exact: false }).waitFor()
  await page.waitForTimeout(900)
  await key.up('ArrowRight')
  await key.press('ArrowUp')
  await mode('climb')
  await clip('ClimbLedge_RM')
  await page.waitForTimeout(165)
  await screenshot('pull')
  await mode('walker')
  // The first deck is now inside the safe fall range.
  await key.down('ArrowLeft')
  await page.waitForFunction(() => parseFloat(document.querySelector('#alt').textContent) > 1)
  await clip('Jump_Loop')
  await clip('Jump_Land')
  await page.locator('#alt').getByText('0.0 m', { exact: true }).waitFor()
  await key.up('ArrowLeft')
  const hp = parseInt(await page.locator('#hp').textContent(), 10)
  assert.equal(hp, 100)
  await key.press('r')
  await key.press('t')
  await mode('flight')
  await screenshot('hover')
  await key.press('d')
  await page.getByText('Gear down', { exact: false }).waitFor()
  await key.press('l')
  await mode('parked')
  await key.press('t')
  await key.press('d')
  await mode('parked')
  await key.press('l')
  await mode('flight')
  await key.down('ArrowUp')
  await page.getByText('Impact damage', { exact: false }).waitFor()
  await key.up('ArrowUp')
  await key.press('t')
  await page.getByText('Hard landing', { exact: false }).waitFor()
  assert.ok(parseInt(await page.locator('#hp').textContent(), 10) < 100)
  await key.press('r')
  await key.press('t')
  await mode('flight')
  await key.down('ArrowUp')
  await page.getByText('Fatal', { exact: false }).waitFor()
  await key.up('ArrowUp')
  await key.press('t')
  await mode('broken')
  await clip('Death01')
  await screenshot('collapse')
  await page.getByRole('button', { name: /Restart/ }).click()
  await mode('walker')
  assert.equal(await page.locator('#hp').textContent(), '100%')
} finally {
  await browser.close()
}
