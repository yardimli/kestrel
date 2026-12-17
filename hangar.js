import * as T from 'three'
import { createSparks } from './sparks.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { build, flightTiming } from './model.js'
import { extendingRotor, returnRotor } from './rotor.js'
import { createExhaust } from './exhaust.js'
import { drawHangar, width } from './map.js'
import { Arena, safeHeight, fatalHeight } from './arena.js'

const $ = (id) => document.getElementById(id)
const sim = new Arena(),
  held = new Set()
const clamp = T.MathUtils.clamp,
  smooth = T.MathUtils.smoothstep
const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(37, 1, 0.75, 105)
const renderer = new T.WebGLRenderer({ canvas: $('arena'), antialias: true })
renderer.setPixelRatio(Math.min(1.75, devicePixelRatio))
renderer.toneMapping = T.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.05
renderer.shadowMap.enabled = true
renderer.shadowMap.type = T.PCFSoftShadowMap
scene.background = new T.Color(0x27465b)
scene.fog = new T.Fog(0x284155, 24, 55)
const gen = new T.PMREMGenerator(renderer),
  room = new RoomEnvironment()
scene.environment = gen.fromScene(room, 0.04).texture
scene.environmentIntensity = 0.64
room.dispose()
gen.dispose()
const key = new T.DirectionalLight(0xfff2da, 2.65)
const rim = new T.DirectionalLight(0x8edfff, 3.2)
scene.add(key, key.target, rim, new T.HemisphereLight(0xcaebff, 0x5d697b, 0.82))
rim.position.set(1, 4, -6)
key.castShadow = true
key.shadow.mapSize.set(1024, 1024)
Object.assign(key.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 0.1, far: 45 })
key.shadow.normalBias = 0.02
key.shadow.bias = -0.0002
drawHangar(scene)
const sparks = createSparks(scene)
sim.onImpact = sparks.burst
const model = build(scene),
  root = model.root
const exhaust = createExhaust(scene, root)
const canvas = document.createElement('canvas')
canvas.width = canvas.height = 96
const ctx = canvas.getContext('2d')
const shade = ctx.createRadialGradient(48, 48, 0, 48, 48, 48)
shade.addColorStop(0, '#001328')
shade.addColorStop(1, '#00132800')
ctx.fillStyle = shade
ctx.fillRect(0, 0, 96, 96)
const shadow = new T.Mesh(
  new T.PlaneGeometry(2, 2),
  new T.MeshBasicMaterial({
    map: new T.CanvasTexture(canvas),
    transparent: true,
    depthWrite: false,
  }),
)
shadow.rotation.x = -Math.PI / 2
scene.add(shadow)

// Resolve key presses once. The held set drives continuous movement only.
const controls = [
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'ShiftLeft',
  'ShiftRight',
  'Space',
  'KeyR',
  'KeyD',
  'KeyL',
  'KeyT',
  'KeyK',
]
let angle = 0,
  tail = 0,
  brake,
  entryAngle = 0,
  time = 0,
  camX = 0,
  camY = 4.75
function command(code) {
  const before = sim.mode
  sim.action(code, Number(held.has('ArrowRight')) - Number(held.has('ArrowLeft')))
  if (before !== sim.mode && sim.mode === 'return') {
    brake = returnRotor(angle, flightTiming)
    entryAngle = tail
  }
  if (code === 'KeyR') {
    handoff = null
    previousMode = 'walker'
    winding = false
    reaching = false
    sparks.reset()
    held.clear()
    $('over').close()
    camX = 0
    camY = 4.25
    angle = tail = 0
  }
}
let slow = false
$('slow').onclick = () => {
  slow = !slow
  $('slow').setAttribute('aria-pressed', String(slow))
}
$('kneel').onclick = () => command('KeyK')
for (const button of document.querySelectorAll('.actions button'))
  button.addEventListener('pointerup', () => button.blur())
window.addEventListener('keydown', (e) => {
  if (!controls.includes(e.code) || e.ctrlKey || e.metaKey || e.altKey) return
  if (e.code === 'Space' && e.target.matches('button:focus-visible')) return
  if (e.target.type === 'range' && e.code.startsWith('Arrow')) return
  e.preventDefault()
  if (!e.repeat) {
    held.add(e.code)
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight')
      sim.jumpDirection(e.code === 'ArrowLeft' ? -1 : 1)
    command(e.code)
  }
})
window.addEventListener('keyup', (e) => held.delete(e.code))
window.addEventListener('blur', () => held.clear())
$('again').onclick = () => command('KeyR')
for (const name of ['wind', 'gait']) {
  const input = $(name)
  input.oninput = () => {
    const value = Number(input.value)
    if (name === 'wind') {
      sim.wind = value
      $('windOut').textContent = value
        ? (value < 0 ? '← ' : '→ ') + Math.abs(value).toFixed(1) + ' m/s'
        : 'Calm'
    } else {
      sim.response = value
      $('gaitOut').textContent = value.toFixed(1) + '×'
    }
  }
  input.onpointerup = () => input.blur()
}
// Keep the orbit on the playable side of the hangar, clear of the rear wall.
const orbit = new OrbitControls(camera, renderer.domElement)
orbit.enablePan = false
orbit.enableDamping = true
orbit.dampingFactor = 0.16
orbit.rotateSpeed = 0.55
orbit.zoomSpeed = 0.7
orbit.minAzimuthAngle = -0.93
orbit.maxAzimuthAngle = 0.93
orbit.minPolarAngle = 1.04
orbit.maxPolarAngle = Math.PI / 2 - 0.035
let framing = 0
function resetView() {
  orbit.target.set(camX, camY, 0)
  camera.position.set(camX + 3.35, camY + 4.8, framing)
  orbit.update()
}
$('arena').addEventListener('dblclick', resetView)
function resize() {
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  const old = framing
  framing = Math.max(innerHeight < 610 ? 29 : 23, 20 / camera.aspect)
  orbit.minDistance = framing * 0.68
  orbit.maxDistance = framing * 1.32
  if (!old) resetView()
  else
    camera.position
      .sub(orbit.target)
      .multiplyScalar(framing / old)
      .add(orbit.target)
  renderer.setSize(innerWidth, innerHeight, false)
}
window.addEventListener('resize', resize)
resize()

// Sparks and fragments are reused after every restart.
const debris = Array.from({ length: 58 }, (_, i) => {
  const part = new T.Mesh(
    new T.BoxGeometry(0.13, 0.13, 0.13),
    new T.MeshBasicMaterial({ color: [0xff5512, 0xffac25, 0xffeeac, 0x132d39][i % 4] }),
  )
  const velocity = new T.Vector3(Math.random() * 16 - 8, Math.random() * 12, Math.random() * 7 - 3)
  scene.add(part)
  part.visible = false
  return { part, velocity }
})
const flash = new T.PointLight(0xff6a0e, 0, 12)
scene.add(flash)
function explosion() {
  const t = sim.age
  flash.position.set(sim.x, sim.y + 2, 1)
  flash.intensity = sim.mode === 'broken' ? 280 * Math.exp(-t * 6) : 0
  for (const { part, velocity } of debris) {
    part.visible = sim.mode === 'broken' && t < 1.5
    if (!part.visible) continue
    part.position.copy(velocity).multiplyScalar(t)
    part.position.x += sim.x
    part.position.y = sim.y + Math.max(0.1, 2 + part.position.y - 12 * t * t)
    part.scale.setScalar((1.5 - t) * 2)
    part.rotation.set(velocity.x * t, velocity.y * t, t)
  }
  if (sim.mode === 'broken' && t > 0.68 && !$('over').open) $('over').showModal()
}

// Begin an interrupt from the last rendered joints, including when a
// queued command starts between frames. Keep world travel and rotor spin
// under the simulation's control throughout the blend.
let previousMode = 'walker',
  winding = false,
  reaching = false,
  handoff = null
function animate(dt) {
  const { mode, x, y, age, gait } = sim
  if (mode === 'launch' && previousMode === 'walker') {
    handoff = { blend: model.captureWalker(sim.base), duration: 0.17 * 1.68, elapsed: 0, mode }
  } else if (mode === 'walker' && sim.windup && !winding && previousMode === 'walker') {
    handoff = { blend: model.captureWalker(y), duration: 0.065, elapsed: 0, mode }
  }
  if (mode === 'walker' && reaching && !sim.grab && sim.jet) {
    handoff = { blend: model.captureWalker(y), duration: 0.14, elapsed: 0, mode, armsOnly: true }
  }
  reaching = !!sim.grab
  previousMode = mode
  winding = !!sim.windup
  let progress = 0,
    back = false,
    pitch = 0
  root.visible = mode !== 'broken'
  if (mode === 'walker' || mode === 'climb') {
    const hang = mode === 'climb'
    const impact = sim.landingDip
    // Start the overhead reach during compression and hold the hands
    // at the world-space lip through the first half of the pull.
    const grip = sim.gripBlend
    const reach = hang
      ? 1 - smooth(age, 0.45, 0.72)
      : T.MathUtils.lerp(sim.jumpReach, 1, grip * Number(sim.jumping))
    const swing = hang ? Math.sin(Math.PI * smooth(age, 0.09, 1)) : 0
    const arms = {
      reach,
      jump: sim.jumpPose,
      handX: sim.grab ? T.MathUtils.lerp(0.95, Math.abs(sim.grab.edge - x) + 0.04, grip) : 0.95,
      handY: sim.grab ? T.MathUtils.lerp(6.22, sim.grab.top - y + 0.09, grip) : 6.22,
    }
    const dip = hang ? 0.57 * swing + 0.14 * (1 - smooth(age, 0, 0.15)) : impact
    if (sim.grounded) {
      const compression = sim.jumpDip + impact
      model.walker(time, gait.phase, gait.stride, gait.run, {
        ...gait,
        ...arms,
        kneel: smooth(sim.knee, 0, 1),
        dip: gait.dip + compression,
        pitch: gait.pitch + compression * 0.25,
      })
    } else if (sim.fallingStride) {
      const weight = sim.fallingStride
      model.walker(time, gait.phase, gait.stride * weight, gait.run, {
        ...gait,
        lip: sim.departureLip,
        feet: { 1: gait.feet[1] * weight, [-1]: gait.feet[-1] * weight },
        dip: gait.dip * weight,
        shift: gait.shift * weight,
        pitch: gait.pitch * weight,
      })
    } else
      model.walker(time, 0, 0, 0, {
        dip,
        pitch: hang ? dip * 0.22 + 0.19 * swing : dip * 0.25,
        tuck: swing,
        ...arms,
      })
    root.position.y += y
    angle = tail = 0
  } else if (mode === 'launch') {
    progress = Math.min(1, age / 1.68)
    // Blend directly toward the loaded launch pose, skipping the
    // transformation clip's neutral first frame.
    model.pose(handoff?.mode === 'launch' ? Math.max(progress, 0.17) : progress, 0)
    const lift = root.position.y
    // Preserve planted feet during compression. Blend into game altitude
    // once the walker is airborne and settle onto the flight controller.
    root.position.y = sim.base + T.MathUtils.lerp(lift, 4.45, smooth(progress, 0.79, 1))
    if (!sim.fromGround) root.position.y = sim.base + 2.64 + 1.81 * smooth(progress, 0, 1)
    angle = extendingRotor(progress, flightTiming).angle
  } else if (mode === 'return') {
    back = true
    progress = 1 - (1 - flightTiming.rotorEnd) * clamp(age / 1.52, 0, 1)
    model.pose(progress, sim.gear, true)
    root.position.y = y
    angle = brake((1 - progress) * flightTiming.returnSeconds)
    tail =
      entryAngle +
      (Math.ceil((entryAngle + 3) / Math.PI) * Math.PI - entryAngle) *
        (1 - (1 - Math.min(1, age / 0.55)) ** 2)
    pitch = sim.tilt
  } else if (mode !== 'broken') {
    progress = 1
    model.pose(1, sim.gear, false, 1, 0)
    root.position.y = y
    pitch = sim.tilt
    angle = (angle + dt * sim.rpm) % (2 * Math.PI)
    tail = (tail + dt * sim.rpm) % (2 * Math.PI)
  }
  root.position.x = x
  root.rotation.order = 'YXZ'
  // Turn through the front-facing pose as the boots exchange support.
  root.rotation.y = mode === 'walker' ? sim.walkerYaw : sim.heading
  root.rotation.z += pitch
  if (sim.hoverWeight) {
    root.position.y += sim.hoverWeight * 0.08 * Math.sin(time * 2.4)
    root.rotation.x += sim.hoverWeight * 0.035 * Math.sin(time * 1.8)
    root.rotation.z += sim.hoverWeight * 0.017 * Math.sin(time * 2.2)
  }
  if (handoff) {
    handoff.elapsed += dt
    if (mode !== handoff.mode || handoff.elapsed >= handoff.duration) handoff = null
    else {
      const height = root.position.y
      handoff.blend(
        smooth(handoff.elapsed, 0, handoff.duration),
        mode === 'launch' ? sim.fromGround : sim.grounded,
      )
      if (handoff.armsOnly) root.position.y = height
    }
  }
  model.spin(angle, tail)
  exhaust(progress, back, time, dt, sim.jet)
  explosion()
  const ground = sim.ground
  shadow.position.set(x, ground + 0.025, 0)
  shadow.scale.set(1.55 + sim.altitude * 0.13, 0.88 + sim.altitude * 0.12, 1)
  shadow.material.opacity = root.visible ? 0.42 / (1 + sim.altitude) : 0
  // Track the character while leaving room to see the next landing.

  // Move the focus toward the hips as the camera closes in, leaving
  // space below the boots for the controls. Ignore the bob of each step.
  const closeUp = 1 - smooth(orbit.getDistance() / framing, 0.68, 1)
  // Lead the descent slightly so camera smoothing doesn't cancel out
  // the torso drop as the boots touch down.
  const focusY = sim.jumping && !sim.grab ? Math.max(ground, y + Math.min(0, sim.vy) * 0.12) : y
  const normalHeight = Math.max(
    innerWidth <= 1080 ? 4.05 : 4.75,
    mode === 'walker' ? focusY + 3.88 : root.position.y,
  )
  const targetY = T.MathUtils.lerp(
    normalHeight,
    mode === 'walker' ? focusY + 2.83 : root.position.y,
    closeUp,
  )
  camY = T.MathUtils.damp(camY, Math.min(29, targetY), 9, dt)
  camX = T.MathUtils.damp(camX, clamp(x + sim.vx * 0.29, -width + 4, width - 4), 6, dt)
  // Translate both ends of the viewing vector to follow without undoing user input.
  camera.position.x += camX - orbit.target.x
  camera.position.y += camY - orbit.target.y
  orbit.target.set(camX, camY, 0)
  orbit.update()
  key.target.position.set(x, y, 0)
  key.position.set(x + 5, y + 12, 5)
}

let lastMode = ''
function hud() {
  const { mode, gear, altitude, health } = sim
  $('kneel').disabled = !sim.canKneel
  $('kneel').setAttribute('aria-pressed', String(sim.kneeling))
  $('kneelLabel').textContent = sim.kneeling ? 'Stand' : 'Kneel'
  const fuel = Math.ceil((sim.fuel * 100) / 15)
  if ($('fuel').textContent !== fuel + '%') {
    $('fuel').textContent = fuel + '%'
    $('tank').style.width = fuel + '%'
    $('tank').style.background = fuel <= 15 ? '#ff6127' : ''
  }
  if (lastMode !== mode) {
    lastMode = mode
    const walking = ['walker', 'climb', 'launch'].includes(mode)
    $('mode').textContent = mode
    $('move').textContent = walking ? 'Walk' : 'Fly'
    $('extra').innerHTML = walking
      ? '<kbd>Shift</kbd> Run &nbsp; <kbd>Space</kbd> Jump / hold for jets'
      : '<kbd>↑</kbd><kbd>↓</kbd> Altitude'
    $('land').textContent = mode === 'parked' ? 'Take off' : 'Land'
  }
  if ($('hp').textContent !== health + '%') {
    $('hp').textContent = health + '%'
    $('fill').style.width = health + '%'
    $('fill').style.background = health <= 40 ? '#ff6127' : ''
  }
  $('alt').textContent = (mode === 'flight' ? sim.dropDistance : altitude).toFixed(1) + ' m'
  let hint = ''
  const drop = sim.dropDistance
  if (mode === 'flight')
    hint =
      drop > safeHeight
        ? 'High drop  /  ' + (drop >= fatalHeight ? 'Fatal' : 'Impact damage')
        : gear === 1
          ? 'Gear down   ·   L to land'
          : 'Gear up   ·   D to deploy'
  if (sim.nearLedge) hint = 'Stop and tap Space to climb'
  if (mode === 'return' && !sim.fuel) hint = 'Fuel empty · returning to walker'
  if (mode === 'parked') hint = 'L   /   Take off'
  $('message').classList.toggle('above', mode === 'walker' && sim.noticeTime > 0)
  $('message').textContent = sim.noticeTime > 0 ? sim.notice : hint
}
let last = performance.now(),
  remainder = 0
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)) * (slow ? 0.25 : 1)
  last = now
  time += dt
  const axis = (a, b) => Number(held.has(a)) - Number(held.has(b))
  const input = {
    dx: axis('ArrowRight', 'ArrowLeft'),
    dy: axis('ArrowUp', 'ArrowDown'),
    space: held.has('Space'),
    run: held.has('ShiftLeft') || held.has('ShiftRight'),
  }
  remainder += dt
  while (remainder >= 1 / 120) {
    const before = sim.mode
    sim.step(1 / 120, input)
    if (before === 'flight' && sim.mode === 'return') {
      brake = returnRotor(angle, flightTiming)
      entryAngle = tail
    }
    remainder -= 1 / 120
  }
  animate(dt)
  sparks.update(dt)
  hud()
  renderer.render(scene, camera)
})
