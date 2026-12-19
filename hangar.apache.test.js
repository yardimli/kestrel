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
  // Observe real decoded Web Audio sources without replacing playback.
  await page.addInitScript(() => {
    const files = new WeakMap()
    const read = Response.prototype.arrayBuffer
    Response.prototype.arrayBuffer = async function () {
      const bytes = await read.call(this)
      if (this.url.endsWith('.wav')) files.set(bytes, this.url.split('/').pop())
      return bytes
    }
    const decode = AudioContext.prototype.decodeAudioData
    AudioContext.prototype.decodeAudioData = async function (bytes) {
      const buffer = await decode.call(this, bytes)
      files.set(buffer, files.get(bytes))
      return buffer
    }
    window.sounds = []
    window.loops = new Set()
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.sounds.push(files.get(this.buffer))
      if (this.loop) {
        window.loops.add(this)
        this.addEventListener('ended', () => window.loops.delete(this))
      }
      return start.apply(this, args)
    }
  })
  const mixamo = process.argv.includes('--mixamo')
  await page.goto('http://localhost/kestrel/' + (mixamo ? 'hangar-mixamo.html' : 'hangar.html'))
  if (mixamo) await page.waitForSelector('canvas[data-clip=idle]')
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
  assert.equal(await page.locator('#physics').textContent(), 'Rapier 2D')
  await page.click('#colliders')
  assert.equal(await page.locator('#colliders').getAttribute('aria-pressed'), 'true')
  await page.locator('#volume').fill('0')
  assert.equal(await page.locator('#volumeOut').textContent(), '0%')
  await page.locator('#volume').fill('42')
  await page.locator('#gravity').fill('16')
  await page.locator('#friction').fill('0.4')
  await key.press('r')
  assert.equal(await page.locator('#volumeOut').textContent(), '42%')
  assert.equal(await page.locator('#gravityOut').textContent(), '16 m/s²')
  assert.equal(await page.locator('#frictionOut').textContent(), '0.40')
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
  await page.waitForFunction(() => {
    const height = parseFloat(document.querySelector('#alt').textContent)
    window.jumpPeak = Math.max(window.jumpPeak || 0, height)
    return window.jumpPeak > 2 && height < window.jumpPeak - 0.6
  })
  await key.press('t')
  await page.getByText('Braking for transformation').waitFor()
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
    if (mixamo) assert.equal(await page.locator('#arena').getAttribute('data-clip'), rig === 'old' ? 'Sprint' : 'running')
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
  if (!mixamo) {
    await page.waitForFunction(() => Number(document.querySelector('#coins').textContent) === 5)
    assert.equal(await page.locator('#score').textContent(),'125')
    assert.equal(await page.locator('#hp').textContent(),'100%')
    assert.equal(await page.locator('#kills').textContent(),'0')
  }
  await page.getByText('Stop and tap', { exact: false }).waitFor()
  await page.waitForTimeout(900)
  await key.up('ArrowRight')
  await key.press('ArrowUp')
  await mode('climb')
  await clip('ClimbLedge_RM')
  if (mixamo) assert.equal(await page.locator('#arena').getAttribute('data-clip'), 'Freehang Climb')
  await page.waitForTimeout(165)
  await screenshot('pull')
  await mode('walker')
  const deckHealth = parseInt(await page.locator('#hp').textContent(),10)
  const landings = await page.evaluate(() => window.sounds.filter(n => n === 'land.wav').length)
  // The first deck is now inside the safe fall range.
  await key.down('ArrowLeft')
  await page.waitForFunction(() => parseFloat(document.querySelector('#alt').textContent) > 1)
  await clip('Jump_Loop')
  await clip('Jump_Land')
  await page.locator('#alt').getByText('0.0 m', { exact: true }).waitFor()
  await key.up('ArrowLeft')
  const hp = parseInt(await page.locator('#hp').textContent(), 10)
  // A safe drop still plays the normal landing cue, even when the
  // return path crosses a surviving tank or drone.
  assert.equal(await page.evaluate(() => window.sounds.filter(n => n === 'land.wav').length), landings + 1)
  if (mixamo) assert.equal(hp, deckHealth)
  else {
    assert.ok(hp > 0 && hp <= deckHealth)
    assert.equal((deckHealth - hp) % 10, 0)
    assert.equal(await page.locator('#kills').textContent(), '0')
  }
  await key.press('r')
  await key.press('t')
  await mode('flight')
  await screenshot('hover')
  if (mixamo) {
    await key.press('d')
    await page.getByText('Gear down', { exact: false }).waitFor()
  } else {
    assert.equal(await page.locator('#bullets').textContent(),'500')
    assert.equal(await page.locator('#missilesLeft').textContent(),'50')
    await page.getByText('Twin guns', { exact: true }).waitFor()
    await key.down('Space')
    await key.press('ControlLeft')
    await page.waitForTimeout(950)
    await key.up('Space')
    assert.ok(Number(await page.locator('#bullets').textContent())<500)
    assert.equal(await page.locator('#missilesLeft').textContent(),'49')
    await page.getByText('L   /   Auto-deploy gear and land', { exact: false }).waitFor()
  }
  await key.press('l')
  await mode('parked')
  await page.waitForFunction(() => !window.loops.size)
  await key.press('t')
  await key.press('d')
  await mode('parked')
  await key.press('l')
  await mode('flight')
  await key.down('ArrowUp')
  await page.getByText('Impact damage', { exact: false }).waitFor()
  const crashes = await page.evaluate(() => window.sounds.filter(n => n === 'crash.wav').length)
  await key.up('ArrowUp')
  await key.press('t')
  await page.getByText('Hard landing', { exact: false }).waitFor()
  assert.equal(await page.evaluate(() => window.sounds.filter(n => n === 'crash.wav').length), crashes + 1)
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
  await page.waitForFunction(() => !window.loops.size)
  const played = await page.evaluate(() => window.sounds)
  console.log('Audio', played)
  if (!mixamo) {
    for (const name of ['cannon', 'ricochet', 'launch', 'rocket', 'strike', 'blast'])
      assert.ok(played.includes(name + '.wav'), 'Missing weapon playback for ' + name)
  }
  for (const name of ['walk', 'run', 'rotor', 'startup', 'shutdown', 'jet', 'ignition', 'jump', 'climb', 'land', 'crash'])
    assert.ok(played.includes(name + '.wav'), 'No playback for ' + name)
} finally {
  await browser.close()
}
