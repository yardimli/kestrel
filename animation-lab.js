import * as T from 'three'
import { durations } from './animations/catalog.js'
import { loadMotion } from './motion.js'
import { loadMixamo, mixamoOptions } from './mixamo-lab.js'
import { build } from './model.js'

const $ = (s) => document.querySelector(s)
const scene = new T.Scene(),
  camera = new T.OrthographicCamera(-7, 7, 4, -4, 0.1, 80)
const renderer = new T.WebGLRenderer({ canvas: $('canvas'), antialias: true, alpha: true })
renderer.setPixelRatio(Math.min(2, devicePixelRatio))
camera.position.set(0, 4.6, 24)
camera.lookAt(0, 2.65, 0)
let showClimbTravel = false
function resize() {
  const { clientWidth: w, clientHeight: h } = $('main')
  // Frame the entire climb against a stationary floor.
  const half = Math.max(showClimbTravel ? 8.1 : 4.2, (6.7 * h) / w)
  camera.position.y = showClimbTravel ? 8.5 : 4.6
  Object.assign(camera, { top: half, bottom: -half, left: (-half * w) / h, right: (half * w) / h })
  camera.updateProjectionMatrix()
  renderer.setSize(w, h)
}
new ResizeObserver(resize).observe($('main'))
resize()
const key = new T.DirectionalLight(0xfff5e8, 2.8),
  rim = new T.DirectionalLight(0xb5edff, 3)
key.position.set(5, 9, 5)
rim.position.set(-5, 6, -5)
scene.add(key, rim, new T.HemisphereLight(0xe5f7ff, 0x778da5, 2))
const grid = new T.GridHelper(60, 60, 0x80afbd, 0x608498)
grid.material.transparent = true
grid.material.opacity = 0.37
scene.add(grid)
const rig = build(scene)
const { root } = rig
const stage = new T.Group()
scene.add(stage)
const articulated = build(scene, undefined, true)
async function start() {
  const {
    loadClip,
    clips,
    mixer,
    prepare,
    clear,
    layer: mixLayer,
    sample,
    legTrack,
    apply,
  } = await loadMotion(rig, articulated, stage)
  const limit = T.MathUtils.clamp
  const clip = $('#clip')
  const library = $('#library')
  const mixClip = $('#mixClip')
  const options = mixamoOptions(mixClip)
  const labels = $('.labels')
  const defaultLabels = [...labels.children]
  let preview = null
  const isMixamo = () => library.value === 'mixamo'
  let climbTravel
  const climbName = 'ClimbLedge_RM'
  // Use the file's clip names as the inventory. Keep new or unfamiliar
  // actions accessible even when they don't match a known family.
  const families = [
    ['Walk, run and turn', /^(Walk|Jog|Sprint|Turn)/],
    ['Jump and climb', /^(Jump|Climb|BackFlip|Roll)/],
    ['Crouch, crawl and swim', /^(Crouch|Crawl|Swim)/],
    ['Idle and gestures', /^(Idle|Celebration|Crying|Dance)/],
    ['Combat and reactions', /^(Punch|Kick|Dodge|Hit|Death)/],
    ['Weapons and spells', /^(Pistol|Sword|Spell)/],
    ['Seated', /^(GroundSit|Sitting|Driving)/],
    ['Interaction', /^(Counter|Drink|Fixing|Interact|PickUp|Push)/],
    ['Reference and other', /.*/],
  ]

  const enter = durations.Sprint_Enter
  const stride = durations.Sprint_Loop
  const exit = durations.Sprint_Exit
  // Enter finishes at the start of a stride. Exit begins half a stride
  // later, on the opposite foot. Overlap the last few frames of Enter.
  const overlap = 0.075
  const jump = { takeoff: 0.34, air: 2.2, recovery: 0.49 }
  const touchdown = jump.takeoff + jump.air
  // Give each step a local clock. Overlaps sample both clips at once,
  // including when seeking backward or changing speed mid-transition.
  const sequence = [
    ['Idle', 1.6],
    ['Walk', 2.8],
    ['Jump', touchdown + jump.recovery],
    ['Walk', 2.2],
    ['Enter', enter - 0.24 - overlap, 0.24, 0.23],
    ['Sprint', 3 * stride + overlap, -overlap, overlap],
    ['Jump', touchdown + jump.recovery],
    ['Sprint', 3 * stride, stride / 2, 0.32],
    ['Exit', 1.02, 0, 0.075],
    ['Walk', 2.1, 0, 0.33],
    ['Idle', 1.4],
    // Short standing start and stop, with no walk or jump in between.
    ['Enter', enter - overlap, 0, 0.16],
    ['Sprint', 1.5 * stride + overlap, -overlap, overlap],
    ['Exit', exit - 0.25, 0, 0.075],
    ['Idle', 1.1, 0, 0.25],
  ]
  let total = 0
  const steps = sequence.map(
    ([label, length, offset = 0, fade = label === 'Jump' ? 0.22 : 0.42], i) => {
      const start = total
      total += length
      const button = document.createElement('button')
      button.textContent = label
      button.title = 'Go to step ' + (i + 1) + ' · ' + label
      button.onclick = () => {
        elapsed = start
      }
      $('#steps').append(button)
      return { label, start, length, button, offset, fade }
    },
  )
  clip.add(new Option('Full sequence', 'sequence'))
  const groups = families.map(([label]) => {
    const group = document.createElement('optgroup')
    group.label = label
    clip.add(group)
    return group
  })
  for (const name of Object.keys(durations)) {
    const index = families.findIndex(([, pattern]) => pattern.test(name))
    groups[index].append(new Option(name === climbName ? name : name.replaceAll('_', ' '), name))
  }
  let duration,
    elapsed = 0,
    playing = true,
    track,
    sequenceMode

  const status = $('#status')
  const inventory = Object.keys(durations).length + ' clips available'
  let activeName,
    waiting = false,
    requestId = 0
  function select() {
    requestId++
    waiting = false
    status.textContent = inventory
    activeName = null
    mixer.stopAllAction()
    clear()
    preview?.dispose()
    preview = null
    const mix = isMixamo()
    mixClip.hidden = !mix
    clip.hidden = $('#rig').hidden = mix
    stage.visible = !mix
    grid.position.set(0, 0, 0)
    labels.replaceChildren(...defaultLabels)
    labels.style.gridTemplateColumns = ''
    $('#seek').disabled = $('#play').disabled = $('#speed').disabled = false
    showClimbTravel = !mix && clip.value === climbName
    resize()
    sequenceMode = !mix && clip.value === 'sequence'
    $('#steps').hidden = !sequenceMode
    elapsed = 0
    duration = sequenceMode ? total : durations[clip.value]
    track = null
    if (!mix) return
    const choice = options[mixClip.value]
    const id = requestId
    waiting = true
    root.visible = articulated.root.visible = false
    labels.replaceChildren()
    $('#seek').disabled = true
    $('#seek').value = 0
    $('output').textContent = ''
    status.textContent = 'Loading ' + choice.name
    renderer.render(scene, camera)
    loadMixamo(choice).then(result => {
      if (id !== requestId) return result.dispose()
      preview = result
      preview.mount(scene, labels)
      duration = preview.duration
      $('#seek').disabled = $('#play').disabled = $('#speed').disabled = !duration
      status.textContent = preview.status
      waiting = false
    }).catch(error => {
      if (id !== requestId) return
      console.error(error)
      status.textContent = 'Load failed · press Play to retry'
      waiting = false
      play(false)
    })
  }
  // Freeze the playhead on a cache miss. An old download may fill the
  // cache, but cannot change playback after another selection or seek.
  function ready(names) {
    const missing = names.filter((name) => !clips.has(name))
    if (!missing.length) return true
    const id = ++requestId
    waiting = true
    status.textContent = 'Loading ' + missing.join(', ')
    Promise.all(missing.map(loadClip))
      .then(() => {
        if (id !== requestId) return
        waiting = false
        status.textContent = inventory
      })
      .catch((error) => {
        if (id !== requestId) return
        console.error(error)
        status.textContent = 'Load failed · press Play to retry'
        play(false)
      })
    return false
  }
  function singleFrame() {
    if (!activeName) {
      const current = clips.get(clip.value)
      if (showClimbTravel && !climbTravel) {
        // Apply vertical motion once, after grounding both sets of feet.
        const root = current.tracks.find((t) => t.name === 'root.position')
        climbTravel = root.createInterpolant()
        current.tracks = current.tracks.filter((t) => t !== root)
      }
      mixer.clipAction(current).reset().setEffectiveWeight(1).play()
      track = legTrack(current)
      activeName = clip.value
    }
    sample(Math.min(elapsed, duration - 0.00001))
    return showClimbTravel ? climbTravel.evaluate(elapsed)[1] * stage.scale.y : 0
  }
  const planned = []
  function layer(name, time, weight) {
    if (weight > 0) planned.push([name, time, weight])
  }
  const smooth = T.MathUtils.smoothstep
  function poseStep(step, t, weight) {
    if (step.label === 'Idle') {
      // End and begin on the very same idle frame.
      layer('Idle_Loop', step.start ? t - step.length : t, weight)
    } else if (step.label === 'Jump') {
      // The source starts compressed. Freeze its first pose during load,
      // and finish recovery in the next stride instead of standing idle.
      const loop = smooth(t, 0.95, 1.25)
      const land = smooth(t, touchdown - 0.36, touchdown)
      layer('Jump_Start', Math.max(0, t - 0.22), weight * (1 - loop))
      layer('Jump_Loop', Math.max(0, t - 0.95), weight * loop * (1 - land))
      layer('Jump_Land', Math.max(0, t - touchdown), weight * land)
    } else {
      if (step.label === 'Walk') layer('Walk_Loop', t + 1.19, weight)
      else
        layer(
          step.label === 'Sprint' ? 'Sprint_Loop' : 'Sprint_' + step.label,
          t + step.offset,
          weight,
        )
    }
  }
  function plan(time) {
    planned.length = 0
    const i = steps.findLastIndex((s) => time >= s.start)
    const current = steps[i],
      previous = steps[i - 1]
    const t = time - current.start
    const blend = i ? smooth(t, 0, current.fade) : 1
    if (blend < 1) poseStep(previous, previous.length + t, 1 - blend)
    poseStep(current, t, blend)
    return { current, t }
  }
  const requested = new Set()
  function sequenceFrame() {
    // Look ahead half a second for crossfades, including after a seek.
    if (playing) {
      plan((elapsed + 0.5) % total)
      for (const [name] of planned) {
        if (!requested.has(name)) {
          requested.add(name)
          loadClip(name).catch(() => requested.delete(name))
        }
      }
    }
    const { current, t } = plan(elapsed)
    if (!ready(planned.map(([name]) => name))) return null
    clear()
    prepare()
    for (const args of planned) mixLayer(...args)
    sample(null)
    for (const step of steps) step.button.setAttribute('aria-current', String(step === current))
    // In-place clips have no world trajectory. Add the same vertical
    // motion to both rigs, with room for the source's built-in knee tuck.
    const u = limit((t - jump.takeoff) / jump.air, 0, 1)
    const phase = t < jump.takeoff ? 'Takeoff' : t < touchdown ? 'Airborne' : 'Landing'
    for (const step of steps) {
      if (step.label === 'Jump') {
        const label = step === current ? phase : step.label
        if (step.button.textContent !== label) step.button.textContent = label
      }
    }
    return current.label === 'Jump' ? 1.12 * 4 * u * (1 - u) : 0
  }
  clip.value = 'sequence'
  library.onchange = mixClip.onchange = clip.onchange = select
  select()
  function play(on) {
    if (on && isMixamo() && !preview && !waiting) select()
    if (on && waiting && !isMixamo()) {
      waiting = false
      requestId++
    }
    playing = on
    $('#play').textContent = on ? 'Pause' : 'Play'
  }
  $('#play').onclick = () => play(!playing)
  $('#seek').oninput = (e) => {
    play(false)
    requestId++
    waiting = false
    status.textContent = preview?.status ?? inventory
    elapsed = (e.target.value / 1000) * duration
  }

  let last = performance.now()
  function frame(now) {
    requestAnimationFrame(frame)
    if (waiting) {
      last = now
      return
    }
    if (isMixamo() && !preview) return
    if (!preview && !sequenceMode && !ready([clip.value])) return
    if (playing && duration)
      elapsed =
        (elapsed + limit((now - last) / 1000, 0, 0.1) * Number($('#speed').value)) % duration
    last = now
    if (preview) {
      preview.frame(elapsed, T.MathUtils.degToRad(Number($('#view').value)), -camera.left / 2, grid)
    } else if (!renderQuaternius()) return
    $('#seek').value = duration ? (1000 * elapsed) / duration : 0
    $('output').textContent = duration
      ? elapsed.toFixed(2) + ' / ' + duration.toFixed(2) + ' s'
      : 'Reference poses'
    renderer.render(scene, camera)
  }

  function renderQuaternius() {
    const lift = sequenceMode ? sequenceFrame() : singleFrame()
    if (lift === null) return
    const useNew = $('#rig').value === 'new'
    const active = useNew ? articulated : rig
    root.visible = !useNew
    articulated.root.visible = useNew
    apply(useNew, lift, track, elapsed / duration)
    stage.position.y = lift
    const spacing = -camera.left / 2
    active.root.position.x = spacing
    stage.position.x = -spacing
    const yaw = T.MathUtils.degToRad(Number($('#view').value))
    active.root.rotation.y = yaw
    stage.rotation.y = Math.PI / 2 + yaw
    return true
  }
  frame(last)
}
start().catch((e) => {
  $('#status').textContent = e.message
  console.error(e)
})
