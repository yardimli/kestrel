import { lab } from './lab-layout.js'
import { groundHeight } from './motion.js'
import { rotorRates } from './rotor.js'

// The browser can fetch ahead, but audio playback needs a user gesture.
export function hangarAudio(model, slider, output, armed = false) {
  const files = ['walk', 'run', 'jump', 'climb', 'land', 'crash', 'ignition', 'jet', 'rotor', 'startup', 'shutdown']
  if (armed) files.push('cannon', 'ricochet', 'launch', 'rocket', 'strike', 'blast')
  const buffers = new Map()
  const voices = new Map()
  let context, master
  const key = 'kestrel.hangar.volume'
  const muteKey = 'kestrel.hangar.lab.muted'
  const mute = lab ? document.createElement('button') : null
  let previousVolume = slider.defaultValue
  if (mute) {
    mute.id = 'mute'
    mute.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M2 9h4l6-5v16l-6-5H2z"/>
      <g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
        <path class="waves" d="M15 8q4 4 0 8M18 5q7 7 0 14"/>
        <path class="cross" d="m16 9 6 6m0-6-6 6"/>
      </g></svg>`
    document.querySelector('header .sector').before(mute)
    mute.onclick = () => {
      slider.value = Number(slider.value) ? 0 : previousVolume
      // Notify the lab slider snapshot too, so it cannot restore a stale volume.
      slider.dispatchEvent(new Event('input', { bubbles: true }))
      mute.blur()
    }
  }
  try {
    slider.value = localStorage.getItem(key) ?? slider.defaultValue
    if (mute) {
      // Older lab sessions stored mute as zero volume.
      previousVolume = Number(slider.value) ? slider.value :
        localStorage.getItem(key + '.previousVolume') ?? previousVolume
      if (localStorage.getItem(muteKey) === 'true') slider.value = 0
    }
  } catch {
    // Private browsing can disable storage.
  }

  function volume() {
    const level = Number(slider.value)
    if (level) previousVolume = slider.value
    if (mute) {
      mute.title = level ? 'Mute audio' : 'Unmute audio'
      mute.setAttribute('aria-label', mute.title)
      mute.classList.toggle('muted', !level)
    }
    output.value = level + '%'
    master?.gain.setTargetAtTime((level / 100) ** 1.6, context.currentTime, 0.015)
  }
  volume()
  slider.oninput = () => {
    volume()
    try {
      const muted = mute && !Number(slider.value)
      if (mute) localStorage.setItem(muteKey, String(muted))
      localStorage.setItem(key, muted ? previousVolume : slider.value)
    } catch {
      // Keep the setting for this page only.
    }
  }
  slider.onpointerup = () => slider.blur()

  const pending = files.map(async name => {
    try {
      const response = await fetch(new URL(`./sounds/${name}.wav`, import.meta.url))
      if (!response.ok) throw Error(response.statusText)
      return [name, await response.arrayBuffer()]
    } catch (error) {
      console.warn('Missing hangar sound', name, error)
    }
  })

  function unlock() {
    if (!window.AudioContext) return
    if (!context) {
      context = new AudioContext()
      master = context.createGain()
      // Start at the saved level before the first sound can play.
      master.gain.value = (Number(slider.value) / 100) ** 1.6
      master.connect(context.destination)
      for (const file of pending) file.then(async entry => {
        if (!entry) return
        const [name, data] = entry
        try {
          buffers.set(name, await context.decodeAudioData(data))
        } catch (error) {
          console.warn('Cannot decode hangar sound', name, error)
        }
      })
    }
    if (context.state === 'suspended') context.resume()
  }
  window.addEventListener('keydown', unlock)
  window.addEventListener('pointerdown', unlock)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) context?.suspend()
    else context?.resume()
  })

  function stop(name) {
    const voice = voices.get(name)
    if (!voice) return
    const now = context.currentTime
    voice.gain.gain.setTargetAtTime(0, now, 0.018)
    voice.source.stop(now + 0.1)
    voices.delete(name)
  }

  // Reuse a running loop while the rotor or jet changes speed. An old
  // source finishing its fade must never remove its replacement.
  function play(name, level, rate = 1, loop = false) {
    if (!buffers.has(name)) return
    if (!level) return stop(name)
    const now = context.currentTime
    let voice = voices.get(name)
    if (!loop || !voice) {
      stop(name)
      const source = context.createBufferSource()
      const gain = context.createGain()
      source.buffer = buffers.get(name)
      source.loop = loop
      source.playbackRate.value = rate
      gain.gain.value = loop ? 0 : level
      source.connect(gain).connect(master)
      voice = { source, gain }
      voices.set(name, voice)
      source.onended = () => {
        if (voices.get(name) === voice) voices.delete(name)
        source.disconnect()
        gain.disconnect()
      }
      source.start()
    }
    if (loop) {
      voice.gain.gain.setTargetAtTime(level, now, 0.035)
      voice.source.playbackRate.setTargetAtTime(rate, now, 0.055)
    }
  }

  const lifted = new Set()
  let spinning = false, burning = false, previous = 'walker', lastStep = -1
  function reset() {
    for (const name of voices.keys()) stop(name)
    lifted.clear()
    burning = spinning = false
    previous = 'walker'
    lastStep = -1
  }

  function update(sim, power, time, slow) {
    if (!context || document.hidden) return
    const { mode, rpm, gait } = sim
    // Sample the final blended soles, so both rigs, pivots and single
    // steps follow the actual contact frame. Hysteresis filters toe jitter.
    if (mode === 'walker' && sim.grounded && !sim.windup && !sim.knee &&
        (gait.stride || sim.alignment || Math.abs(sim.vx) > 0.1 || lifted.size)) {
      for (const joint of model.joints) {
        joint.foot.updateWorldMatrix(true, true)
        const height = groundHeight(joint) - sim.y
        if (height > 0.11) lifted.add(joint)
        if (height < 0.055 && lifted.delete(joint) && time - lastStep > 0.105) {
          const running = gait.run > 0.5
          play(running ? 'run' : 'walk', (running ? 0.9 : 0.69) + Math.random() * 0.07,
            (slow ? 0.78 : 0.96) + Math.random() * 0.08)
          lastStep = time
        }
      }
    } else lifted.clear()

    const jet = power > 0.025 && mode !== 'broken'
    if (jet && !burning) play('ignition', 0.55)
    if (!jet && burning) stop('ignition')
    burning = jet
    play('jet', jet ? 0.57 * power : 0, slow ? 0.8 : 1, true)

    const active = ['flight', 'launch', 'takeoff', 'parked', 'landing', 'return'].includes(mode)
    const turning = active && rpm > 0.01
    if (turning && ((!spinning && (mode === 'launch' || mode === 'takeoff')) ||
        (lab && mode === 'takeoff' && previous === 'parked'))) {
      stop('shutdown')
      play('startup', 0.42)
    }
    if (mode !== previous && ((!lab && mode === 'parked') || mode === 'return') && (spinning || turning)) {
      stop('startup')
      play('shutdown', 0.49)
    }
    if (!turning && spinning) {
      stop('shutdown')
      stop('startup')
    }
    const speed = rpm / rotorRates.hover
    play('rotor', turning ? 0.62 * Math.min(1.14, speed) : 0,
      (0.35 + 0.65 * speed) * (slow ? 0.75 : 1), true)
    spinning = turning
    previous = mode
  }
  // Physics events are independent of frame rate and animation rig.
  function walkerCue(name, impact, slow) {
    if (!context || document.hidden) return
    lifted.clear()
    const rate = slow ? 0.78 : 1
    if (name === 'jump') play(name, 0.66, rate)
    if (name === 'climb') play(name, 0.73, rate * 0.64)
    if (name === 'land' || name === 'crash') {
      stop('jump')
      const hard = name === 'crash'
      play(name, hard ? 1.06 : 0.36 + impact * 0.76, rate * (1.08 - impact * 0.27))
    }
  }
  // Fire one report for a paired salvo. The missile motor remains audible
  // until the last powered missile makes contact or burns out.
  const levels = { cannon: 0.74, ricochet: 0.26, launch: 0.52, rocket: 0.35, strike: 0.44, blast: 0.65 }
  let lastHit = -1
  function weapon(name, active = true) {
    if (!active) return stop(name)
    // Paired rounds often hit on the same tick. Keep one metallic hit
    // instead of starting and immediately fading an identical voice.
    if (name === 'ricochet' && voices.has(name) && context.currentTime - lastHit < 0.035) return
    if (name === 'ricochet' && context) lastHit = context.currentTime
    play(name, levels[name], name === 'rocket' ? 1 : 0.94 + 0.12 * Math.random(), name === 'rocket')
  }
  return { update, reset, walkerCue, weapon }
}
