import { coastDistance, defaults, tuning, landingLimits, shafts, onStation, gust } from './lab-balance.js'
import { flightGroups } from './flight-settings.js'
import { preferences } from './lab-presets.js'
import { halfSpan } from './lab-layout.js'

// Yaw and zoom share the same horizontal dead zone in both directions.
function flightFraction(vx) {
  const start = tuning.zoomAt / 100
  return start === 1 ? 0 : Math.min(1, Math.max(0, (Math.abs(vx) / tuning.speed - start) / (1 - start)))
}

export function flightYaw(vx) {
  const turn = flightFraction(vx)
  return turn ? -Math.sign(vx) * tuning.yaw * Math.PI / 180 * turn : 0
}

export function manualScale(sim) {
  return sim.mode === 'flight' ? 1 + flightFraction(sim.vx) * tuning.zoom / 100 : 1
}

export function autoDistance(framing, sim) {
  if (!sim || !['parked', 'takeoff', 'flight', 'landing'].includes(sim.mode)) return framing * 4.7
  const travel = sim.mode === 'flight' ? flightFraction(sim.vx || 0) : 0
  return framing * tuning.baseZoom / 100 * (2.25 + 1.28 * flightHeight(sim) + 1.6 * travel * tuning.zoom / 100)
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
  const { register, reset, save, dialog } = preferences()
  const dock = document.createElement('aside')
  dock.id = 'flightSettings'
  dock.innerHTML = '<div class="flightBar"><button id="foldSettings" aria-expanded="true" aria-controls="flightRows">Flight tuning</button><button id="managePresets">Presets</button><button id="flightDefaults">Defaults</button></div><div id="flightRows" class="flightScroll"></div>'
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
  $('managePresets').onclick = () => {
    $('managePresets').blur()
    dialog.showModal()
  }
  function group(title) {
    const details = document.createElement('details')
    details.innerHTML = '<summary>' + title + '</summary><button class="resetGroup">Reset</button>'
    const button = details.querySelector('button')
    button.setAttribute('aria-label', 'Reset ' + title)
    button.onclick = () => {
      reset(details)
      button.blur()
    }
    rows.append(details)
    return details
  }
  if (innerWidth <= 750 || innerHeight < 510) {
    $('foldSettings').click()
  }
  const telemetry = document.createElement('details')
  telemetry.id = 'flightTelemetry'
  telemetry.innerHTML = '<summary>Live telemetry</summary><dl></dl>'
  rows.append(telemetry)
  telemetry.title = 'Coast distance assumes calm air and no obstacles. Touchdown checks gear, tilt and speed.'
  rows.addEventListener('toggle', e => {
    if (e.target.open) e.target.scrollIntoView({ block: 'nearest' })
  }, true)
  const readings = ['Horizontal', 'Vertical', 'Acceleration X', 'Tilt', 'Rotor power', 'Altitude', 'Coast distance', 'Touchdown']
    .map(label => {
      const dl = telemetry.querySelector('dl')
      dl.insertAdjacentHTML('beforeend', '<dt>' + label + '</dt><dd></dd>')
      return dl.lastChild
    })
  function report(sim) {
    if (!telemetry.open || rows.hidden) return
    const safe = sim.gear === 1 && Math.abs(sim.bank) <= landingLimits.bank &&
      Math.abs(sim.vx) <= landingLimits.slide && sim.vy >= -landingLimits.sink
    const m = n => n.toFixed(1)
    const values = [
      m(sim.vx) + ' m/s', m(sim.vy) + ' m/s', m(sim.accelerationX) + ' m/s²',
      m(sim.bank * 180 / Math.PI) + '°', Math.round(sim.rpm * 100 / tuning.maxRotor) + '%',
      m(sim.altitude) + ' m', !tuning.airResistance && sim.vx ? '∞' : m(coastDistance(sim.vx)) + ' m',
      sim.mode === 'flight' ? (safe ? 'Safe' : 'Unsafe') : sim.mode,
    ]
    readings.forEach((el, i) => {
      if (el.textContent !== values[i]) el.textContent = values[i]
    })
    readings[7].classList.toggle('unsafe', values[7] === 'Unsafe')
  }
  const sections = {}
  for (const [title, controls] of flightGroups) {
    const section = group(title)
    sections[title] = section
    for (const [key, text, initial, min, max, step, unit] of controls) {
      const label = document.createElement('label')
      label.innerHTML = text + '<output></output><input type="range">'
      const input = label.querySelector('input')
      // Keep the existing storage key when moving speed zoom out of Balance.
      Object.assign(input, { id: key === 'zoom' ? 'balance-zoom' : key, min, max, step, value: initial })
      input.setAttribute('aria-label', text)
      input.oninput = () => {
        tuning[key] = input.valueAsNumber
        const value = key === 'recenterMs' && !tuning[key] ? 'Hold' : input.value + unit
        label.querySelector('output').value = value
        input.setAttribute('aria-valuetext', value)
      }
      section.append(label)
      input.oninput()
      register(input, initial)
    }
  }
  const moved = document.querySelector('footer .settings')
  group('World & audio').append(moved)
  sections['Rotor & wind'].append($('wind').closest('label'))
  for (const input of [...moved.querySelectorAll('input'), $('wind')]) register(input, input.defaultValue)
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
    register(input, defaults[key], key === 'detection' ? slider : null)
  }
  slider.addEventListener('input', save)
  $('restore').onclick = $('flightDefaults').onclick = (event) => {
    reset()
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
    get paused() { return panel.open || dialog.open },
    get autoFire() { return autoFire },
    update(sim) {
      report(sim)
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
      if (sim.mode === 'flight' && sim.vy < 0 && sim.altitude <= tuning.gearHeight) {
        if (sim.vy < -landingLimits.sink) return '← + → Lift  ·  Reduce descent to ' + tuning.safeSink + ' m/s'
        if (Math.abs(sim.vx) > landingLimits.slide) return 'Brake  ·  Reduce sideways speed to ' + tuning.safeSlide + ' m/s'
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
