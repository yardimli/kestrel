import { defaults, tuning, landingLimits, shafts, onStation, gust } from './lab-balance.js'
import { halfSpan } from './lab-layout.js'

// Yaw and zoom share the same horizontal dead zone in both directions.
function flightFraction(vx) {
  return Math.min(1, Math.max(0, (Math.abs(vx) - 10) / 30))
}

export function flightYaw(vx) {
  const turn = flightFraction(vx)
  return turn ? -Math.sign(vx) * 0.32 * turn : 0
}

export function manualScale(sim) {
  return sim.mode === 'flight' ? 1 + flightFraction(sim.vx) * tuning.zoom / 100 : 1
}

export function autoDistance(framing, sim) {
  if (!sim || !['parked', 'takeoff', 'flight', 'landing'].includes(sim.mode)) return framing * 4.7
  const travel = sim.mode === 'flight' ? flightFraction(sim.vx || 0) : 0
  return framing * (2.25 + 1.28 * flightHeight(sim) + 1.6 * travel * tuning.zoom / 100)
}

// Pull back over the first few rotor spans, then hold the high flight view.
export function flightHeight(sim) {
  if (sim.mode !== 'flight') return 0
  const h = Math.min(1, Math.max(0, ((sim.altitude ?? 0) - 3) / 20))
  return h * h * (3 - 2 * h)
}

export function labControls(orbit, resetView) {
  const $ = (id) => document.getElementById(id)
  document
    .querySelector('.actions')
    .insertAdjacentHTML(
      'beforeend',
      '<button id="autoFire" aria-pressed="true" title="Automatically fire helicopter guns and guided missiles at visible targets">Auto fire on</button>' +
      '<button id="mouse" aria-pressed="false">Mouse camera</button><button id="balance">Balance</button>',
    )
  document.body.insertAdjacentHTML(
    'beforeend',
    '<div id="jetMeter"><span>Jet heat</span><meter min="0" max="1" value="0"></meter><b>Ready</b></div>' +
      '<dialog id="tuning"><form method="dialog"><h2>Lab balance</h2><button>Resume</button></form><section></section><button id="restore">Restore defaults</button></dialog>',
  )
  const fireButton = $('autoFire')
  let autoFire = true
  fireButton.onclick = () => {
    autoFire = !autoFire
    fireButton.setAttribute('aria-pressed', String(autoFire))
    fireButton.textContent = autoFire ? 'Auto fire on' : 'Auto fire off'
    fireButton.blur()
  }
  const panel = $('tuning')
  // All four labs share preferences. Range inputs clamp restored values
  // to their current bounds before passing them to the simulation.
  const storageKey = 'kestrel.labs.sliders.v1'
  let saved = {}
  try {
    const data = JSON.parse(localStorage.getItem(storageKey))
    if (data && typeof data === 'object' && !Array.isArray(data)) saved = data
  } catch {
    // Storage may be unavailable in private windows.
  }
  const sliders = new Map()
  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(
        [...sliders].map(([input]) => [input.id, input.valueAsNumber]),
      )))
    } catch {
      // The live controls still work without storage.
    }
  }
  function register(input, initial) {
    sliders.set(input, initial)
    if (Number.isFinite(saved[input.id])) {
      input.value = saved[input.id]
      input.oninput()
    }
    input.addEventListener('input', save)
    input.onpointerup = () => input.blur()
  }
  const dock = document.createElement('aside')
  dock.id = 'flightSettings'
  dock.innerHTML = '<div class="flightBar"><button id="foldSettings" aria-expanded="true" aria-controls="flightRows">Flight tuning</button><button id="flightDefaults">Defaults</button></div><div id="flightRows"></div>'
  // Move the original controls so their listeners and pressed states survive.
  const sidebar = document.createElement('div')
  sidebar.id = 'labSidebar'
  sidebar.append($('route'), dock)
  document.body.append(sidebar)
  const buttons = document.createElement('div')
  buttons.id = 'flightButtons'
  buttons.append($('slow'), $('colliders'), $('mouse'), $('balance'))
  dock.append(buttons)
  document.querySelector('footer .keys').append($('kneel'))
  const rows = $('flightRows')
  $('foldSettings').onclick = () => {
    rows.hidden = !rows.hidden
    $('foldSettings').setAttribute('aria-expanded', String(!rows.hidden))
    $('foldSettings').blur()
  }
  const flight = [
    ['tiltMs', 'Tilt to max', 100, 4000, 50, ' ms'],
    ['levelMs', 'Release to level', 100, 6000, 50, ' ms'],
    ['counterMs', 'Reverse to level', 100, 4000, 50, ' ms'],
    ['oppositeMs', 'Opposite tilt', 100, 4000, 50, ' ms'],
    ['maxBank', 'Max tilt', 5, 80, 1, '°'],
    ['overshoot', 'Overshoot', 0, 30, 1, '°'],
    ['airResistance', 'Air resistance', 0, 400, 5, '%'],
  ]
  for (const [key, text, min, max, step, unit] of flight) {
    const label = document.createElement('label')
    label.innerHTML = text + '<output></output><input type="range">'
    const input = label.querySelector('input')
    Object.assign(input, { id: key, min, max, step, value: defaults[key] })
    input.setAttribute('aria-label', text)
    input.oninput = () => {
      tuning[key] = input.valueAsNumber
      label.querySelector('output').value = input.value + unit
      input.setAttribute('aria-valuetext', input.value + unit)
    }
    rows.append(label)
    input.oninput()
    register(input, defaults[key])
  }
  const moved = document.querySelector('footer .settings')
  rows.append(moved)
  for (const input of moved.querySelectorAll('input')) register(input, input.defaultValue)
  // Both controls edit the same multiplier, including Restore defaults.
  const enemy = document.createElement('label')
  enemy.title = 'How close enemies need to be to pursue and fire. Default 100%.'
  enemy.innerHTML = 'Enemy range <output id="enemyRangeOut" for="enemyRange"></output>' +
    '<input id="enemyRange" aria-label="Enemy range" type="range" min="50" max="150" step="5">'
  moved.append(enemy)
  const slider = $('enemyRange')
  slider.onpointerup = () => slider.blur()
  const settings = [
    ['burn', 'Jet burn · s', 1.8, 4, 0.1],
    ['cooling', 'Air cooling · s', 2, 8, 0.5],
    ['jet', 'Jet energy · %/s', 3, 20],
    ['regen', 'Ground regen · %/s', 1, 10],
    ['pickup', 'Energy pack · %', 10, 100, 5],
    ['launch', 'Transform · %', 0, 9],
    ['shield', 'Shield cost ×', 0.25, 2, 0.25],
    ['walkerDamage', 'Arm damage', 1, 5],
    ['airDamage', 'Flight damage taken ×', 1, 3, 0.25],
    ['arc', 'Gun half angle · °', 15, 65, 5],
    ['detection', 'Detection ×', 0.5, 1.5, 0.05],
    ['zoom', 'Speed zoom · %', 0, 100, 5],
  ]
  for (const [key, label, min, max, step = 1] of settings) {
    const row = document.createElement('label')
    row.innerHTML = label + '<output></output><input type="range">'
    const input = row.querySelector('input')
    Object.assign(input, { id: 'balance-' + key, min, max, step, value: tuning[key] })
    input.oninput = () => (row.querySelector('output').value = tuning[key] = Number(input.value))
    if (key === 'detection') {
      const update = input.oninput
      input.oninput = () => {
        update()
        slider.value = Math.round(tuning.detection * 100)
        $('enemyRangeOut').value = slider.value + '%'
        slider.setAttribute('aria-valuetext', slider.value + '%')
      }
      slider.oninput = () => {
        input.value = slider.valueAsNumber / 100
        input.oninput()
      }
    }
    input.oninput()
    panel.querySelector('section').append(row)
    register(input, defaults[key])
  }
  slider.addEventListener('input', save)
  $('restore').onclick = $('flightDefaults').onclick = (event) => {
    for (const [input, initial] of sliders) {
      input.value = initial
      input.oninput()
    }
    save()
    event.currentTarget.blur()
  }
  // Leave Space available to fire immediately after using a toolbar control.
  panel.onclose = () => $('balance').blur()
  $('balance').onclick = () => {
    $('balance').blur()
    panel.showModal()
  }
  orbit.enabled = false
  $('mouse').onclick = () => {
    $('mouse').blur()
    orbit.enabled = !orbit.enabled
    $('mouse').setAttribute('aria-pressed', String(orbit.enabled))
    $('mouse').textContent = orbit.enabled ? 'Mouse on' : 'Mouse camera'
    document.body.classList.toggle('manual', orbit.enabled)
    if (!orbit.enabled) resetView()
  }
  const attitude = document.createElement('div')
  attitude.id = 'attitude'
  document.body.append(attitude)
  const jet = $('jetMeter')
  const status = jet.querySelector('b')
  const meter = jet.querySelector('meter')
  return {
    panel,
    get autoFire() { return autoFire },
    update(sim) {
      attitude.hidden = sim.mode !== 'flight'
      jet.style.display = attitude.hidden ? '' : 'none'
      if (!attitude.hidden) {
        const bank = (sim.bank * 180) / Math.PI
        attitude.classList.toggle('banked', Math.abs(sim.bank) > landingLimits.bank)
        attitude.textContent =
          (bank ? (bank < 0 ? '◀ ' : '▶ ') + Math.abs(bank).toFixed(1) + '°' : 'LEVEL') +
          (sim.gear === 1 ? '   •   GEAR DOWN' : sim.down ? '   •   DEPLOYING' : '') +
          '   /   ' +
          (sim.vy > 0 ? '+' : '') +
          sim.vy.toFixed(1) +
          ' m/s'
      }
      meter.value = sim.heat
      jet.classList.toggle('locked', sim.hot)
      status.textContent = sim.hot
        ? 'Cooling'
        : sim.shield
          ? 'Shield'
          : sim.charging
            ? 'Charging'
            : Math.round(sim.heat * 100) + '%'
      if (sim.mode === 'flight' && sim.vy < 0 && sim.altitude <= 11) {
        if (sim.vy < -landingLimits.sink) return '← + → Lift  ·  Reduce descent to 8 m/s'
        if (Math.abs(sim.vx) > landingLimits.slide) return 'Brake  ·  Reduce sideways speed to 7 m/s'
        if (Math.abs(sim.bank) > landingLimits.bank) return 'Release steering to level before landing'
        if (sim.gear < 1) return 'Hold altitude  ·  Wait for gear down'
      }
      const x = sim.x + halfSpan
      const shaft = shafts.find((s) => Math.abs(s - x) < 21)
      if (x > 676 && x < 716 && sim.y < 14 && sim.physics.gateHP > 0)
        return 'Bulkhead  ·  Hold Space to breach'
      if (shaft && sim.y < 18.9) {
        if (sim.mode === 'flight') return 'Walker shaft  ·  T to transform'
        if (Math.abs(x - shaft) < 1.85)
          return 'Hold ← + → to lift  ·  Release ← above the rim'
        if (sim.grounded) return 'Stand under the yellow arrows  ·  Jump ↑'
      }
      if (gust(sim)) return 'Headwind  ·  Walk or fly above the fans'
      if (onStation(sim)) return 'Charging pad  ·  +24% energy / s'
      return ''
    },
  }
}
