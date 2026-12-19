import { shafts, stations } from './lab-balance.js'
import { exit, passages, passageHeight, theme } from './lab-layout.js'
import { solids, width, roof } from './map.js'

// Use real time so slow motion doesn't stretch a HUD animation. Consecutive
// pickups start from the current display, even in the middle of a count.
export function animatedCounter(el) {
  let from = 0,
    value = Number(el.textContent),
    target = value,
    started = 0,
    duration = 0
  return (next, now) => {
    if (next !== target) {
      const deadline = value === target ? now + 1800 : started + duration
      from = value
      target = next
      started = now
      duration = next > value ? Math.max(0, Math.min(deadline - now, (next - value) * 44)) : 0
      if (duration)
        el.animate(
          [
            { transform: 'scale(1.24)', color: '#fff', textShadow: '0 0 12px #ffb737' },
            { transform: 'scale(1)' },
          ],
          { duration: 360, easing: 'ease-out' },
        )
    }
    if (target === value) return
    const t = duration ? Math.min(1, (now - started) / duration) : 1
    value = from + Math.floor((target - from) * t)
    el.textContent = value
  }
}

export function stageHud() {
  const map = document.createElement('canvas')
  map.id = 'route'
  map.setAttribute(
    'aria-label',
    'Stage 01 route. White marks Kestrel, cyan marks flight passages and green marks the exit.',
  )
  map.width = width * 2
  map.height = roof * 2
  document.body.append(map)
  const c = map.getContext('2d')
  c.setTransform(1, 0, 0, -2, width, roof * 2)
  const dialog = document.createElement('dialog')
  dialog.id = 'success'
  dialog.innerHTML =
    '<small>Stage 01 &nbsp; / &nbsp; ' +
    theme.name +
    ' &nbsp; / &nbsp; Exit reached</small><h1>Well done!</h1><p></p><button>Play again &nbsp; [R]</button>'
  dialog.oncancel = (e) => e.preventDefault()
  dialog.querySelector('button').onclick = () => document.getElementById('again').click()
  document.body.append(dialog)
  return {
    dialog,
    update(sim) {
      c.clearRect(-width, 0, width * 2, roof)
      c.fillStyle = '#54728d'
      for (const p of solids) c.fillRect(p.left, p.bottom, p.right - p.left, p.top - p.bottom)
      c.fillStyle = '#44deff'
      for (const p of passages) c.fillRect(p.left, p.y, p.right - p.left, passageHeight)
      c.fillStyle = '#ff5935'
      for (const p of passages) c.fillRect(p.left, p.y, p.right - p.left, 1.5)
      c.fillStyle = '#ffce61'
      for (const x of shafts) c.fillRect(x - width - 3.5, 6, 7, 15)
      c.fillStyle = '#67ffe1'
      for (const [x, y] of stations) c.fillRect(x - width - 3, y, 6, 3)
      c.fillStyle = '#73ffac'
      c.fillRect(exit.x - 4, exit.y - 3, 9, 6)
      c.fillStyle = 'white'
      c.beginPath()
      c.ellipse(sim.x, sim.collisionBox.y, 8, 4, 0, 0, Math.PI * 2)
      c.fill()
      const gate = passages.find(
        (p) =>
          sim.x >= p.left - 15 &&
          sim.x <= p.right + 5 &&
          Math.abs(sim.collisionBox.y - p.y - passageHeight / 2) < 7,
      )
      if (gate)
        return sim.mode === 'flight'
          ? 'Live floor   ·   Hold ← or → to keep altitude'
          : 'Live floor   ·   Fly or use jetpack'
      if (sim.x < -width + 29) return 'Stage 01   ·   Reach the green exit →'
      if (sim.x > exit.x - 14) return 'Exit →'
      return ''
    },
    reached(sim) {
      return sim.health > 0 && sim.x >= exit.x - 1 && Math.abs(sim.collisionBox.y - exit.y) < 5
    },
    win(supplies, range) {
      dialog.querySelector('p').textContent =
        'Score ' + supplies.score + '   ·   Coins ' + supplies.coins + '   ·   Kills ' + range.score
      dialog.showModal()
    },
  }
}
