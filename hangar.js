import * as T from 'three'
import { groundHeight } from './motion.js'
import { hangarMotion } from './hangar-motion.js'
import { createSparks } from './sparks.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { build, flightTiming } from './model.js'
import { returnRotor } from './rotor.js'
import { createExhaust } from './exhaust.js'
import { drawHangar, width, roof } from './map.js'
import { Arena, classicPhysics, safeHeight, fatalHeight } from './arena.js'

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

// Both engines share the current simulation state, so switching engines
// does not reset the player or interrupt a transformation.
const physics = $('physics')
const colliders = $('colliders')
let rapier
const outlines = new T.LineSegments(
  new T.BufferGeometry(),
  new T.LineBasicMaterial({ color: 0x44ffcb, depthTest: false, depthWrite: false, toneMapped: false }),
)
outlines.frustumCulled = false
outlines.renderOrder = 100
outlines.visible = false
scene.add(outlines)
function selectPhysics() {
  sim.physics = physics.value === 'rapier' ? rapier : classicPhysics
  colliders.disabled = sim.physics !== rapier
  outlines.visible = !colliders.disabled && colliders.getAttribute('aria-pressed') === 'true'
  physics.blur()
}
physics.onchange = selectPhysics
colliders.onclick = () => {
  outlines.visible = !outlines.visible
  colliders.setAttribute('aria-pressed', String(outlines.visible))
}
import('./rapier-world.js')
  .then(({ createRapierWorld }) => createRapierWorld())
  .then((engine) => {
    rapier = engine
    physics.disabled = false
    selectPhysics()
  })
  .catch((error) => {
    console.error(error)
    physics.value = 'classic'
    physics.title = 'Rapier unavailable. Using Classic physics.'
  })

// Rapier emits pairs of XY vertices. Draw them on the gameplay plane.
function drawColliders() {
  const { vertices } = rapier.world.debugRender()
  const count = vertices.length / 2
  let position = outlines.geometry.getAttribute('position')
  if (!position || position.count < count) {
    outlines.geometry.dispose()
    position = new T.BufferAttribute(new Float32Array(count * 3), 3)
    outlines.geometry.setAttribute('position', position)
  }
  for (let i = 0; i < count; i++) position.setXYZ(i, vertices[2 * i], vertices[2 * i + 1], 0)
  position.needsUpdate = true
  outlines.geometry.setDrawRange(0, count)
}
const sparks = createSparks(scene)
sim.onImpact = sparks.burst
const model = build(scene, undefined, true),
  root = model.root
const exhaust = createExhaust(scene, root)
let animateWalker
const rigSelector = $('rig')
rigSelector.disabled = true
rigSelector.onchange = () => rigSelector.blur()
hangarMotion(model, sim)
  .then((controller) => {
    animateWalker = controller
    rigSelector.disabled = false
  })
  .catch((error) => {
    console.error(error)
    rigSelector.options[0].textContent = 'Motion unavailable'
  })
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
// Latch even a press and release between simulation ticks. Start with a
// planted walking step and promote it to a sprint only if the key stays down.
let stepPress = null
function groundInput(input) {
  const press = stepPress
  if (!press) return
  const pressing = input.dx === press.dir
  if (
    sim.mode !== 'walker' ||
    !sim.grounded ||
    sim.windup ||
    sim.alignment ||
    sim.rebound ||
    (input.dx && !pressing) ||
    (pressing && performance.now() - press.time >= 150) ||
    (!pressing && press.started && sim.gait.state === 'idle')
  ) {
    stepPress = null
    return
  }
  if (!press.started) {
    input.dx = press.dir
    press.started = !sim.knee && sim.airFacing === null && !sim.queuedAction
  }
  input.step = true
  input.run = false
}
function command(code) {
  const before = sim.mode
  sim.action(code, Number(held.has('ArrowRight')) - Number(held.has('ArrowLeft')))
  if (before !== sim.mode && sim.mode === 'return') {
    brake = returnRotor(angle, flightTiming)
    entryAngle = tail
  }
  if (code === 'KeyR') {
    stepPress = null
    handoff = null
    previousMode = 'walker'
    winding = false
    reaching = false
    sparks.reset()
    held.clear()
    $('over').close()
    camX = 0
    camY = Math.max(4.25, viewMargin(orbit.getDistance()))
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
  if (e.target === rigSelector || e.target === physics) return
  if (!controls.includes(e.code) || e.ctrlKey || e.metaKey || e.altKey) return
  if (e.target.type === 'range' && e.code.startsWith('Arrow')) return
  e.preventDefault()
  if (!e.repeat) {
    held.add(e.code)
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      const dir = e.code === 'ArrowLeft' ? -1 : 1
      sim.jumpDirection(dir)
      if (
        sim.mode === 'walker' &&
        sim.grounded &&
        (sim.gait.state === 'idle' || stepPress) &&
        !sim.windup &&
        !sim.alignment &&
        !held.has('ShiftLeft') &&
        !held.has('ShiftRight')
      )
        stepPress = { dir, started: false, time: performance.now() }
    }
    command(e.code)
  }
})
window.addEventListener('keyup', (e) => held.delete(e.code))
window.addEventListener('blur', () => {
  held.clear()
  stepPress = null
})
$('again').onclick = () => command('KeyR')
for (const name of ['wind', 'gait', 'gravity', 'friction']) {
  const input = $(name)
  input.oninput = () => {
    const value = Number(input.value)
    if (name === 'wind') {
      sim.wind = value
      $('windOut').textContent = value
        ? (value < 0 ? '← ' : '→ ') + Math.abs(value).toFixed(1) + ' m/s'
        : 'Calm'
    } else if (name === 'gravity' || name === 'friction') {
      sim[name] = value
      $(name + 'Out').textContent = name === 'gravity' ? value + ' m/s²' : value.toFixed(2)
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
orbit.zoomSpeed = 1.25
orbit.minAzimuthAngle = -0.93
orbit.maxAzimuthAngle = 0.93
orbit.minPolarAngle = 1.04
orbit.maxPolarAngle = Math.PI / 2 - 0.035
// Use the former zoom-out limit as the unit for the wider views.
const wideView = 1.32
let framing = 0
function viewMargin(distance) {
  const halfHeight = distance * Math.tan(T.MathUtils.degToRad(camera.fov / 2))
  return Math.min(roof / 2, halfHeight * 0.62)
}
function resetView() {
  const distance = 2 * wideView * framing
  const margin = viewMargin(distance)
  camY = clamp(camY, margin, roof - margin)
  if (sim.grounded && sim.y === 0) camY = margin
  orbit.target.set(camX, camY, 0)
  camera.position
    .set(3.35, 4.8, framing)
    .setLength(distance)
    .add(orbit.target)
  orbit.update()
}
$('arena').addEventListener('dblclick', resetView)
function resize() {
  camera.aspect = innerWidth / innerHeight
  const old = framing
  framing = Math.max(innerHeight < 610 ? 29 : 23, 20 / camera.aspect)
  orbit.minDistance = framing * 0.68
  orbit.maxDistance = 3 * wideView * framing
  camera.far = orbit.maxDistance + 100
  camera.updateProjectionMatrix()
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

// The initial impact already sparks at the feet. Follow it with a short
// electrical discharge and a second impact when the backpack hits the deck.
let deathStage = 0
function collapseEffects(motion) {
  if (sim.mode !== 'broken') {
    deathStage = 0
    return
  }
  if (sim.launchHit) {
    // A lethal mid-assembly impact leaves the completed aircraft on deck.
    if (sim.age > 0.6 && !$('over').open) $('over').showModal()
    return
  }
  if (deathStage === 0 && sim.age >= 0.36) {
    sparks.burst({ x: root.position.x, y: root.position.y + 1, nx: sim.dir, ny: 0, strength: 0.6 })
    deathStage++
  }
  if (deathStage === 1 && sim.age >= 1.1) {
    sparks.burst({ x: root.position.x - sim.dir, y: sim.y, nx: 0, ny: 1, strength: 1 })
    deathStage++
  }
  // Keep restart available even if the animation library failed to load.
  if ((motion?.finished ?? sim.age >= 2.4) && !$('over').open) $('over').showModal()
}

// The source mannequin has different arm lengths. Pin each fist to the
// actual lip in world space, then release as the shoulders pass over it.
const shoulderPos = new T.Vector3()
const gripRotation = new T.Quaternion()
const gripParent = new T.Quaternion()
const hinge = new T.Vector3(0, 0, 1)
function pinHands() {
  const weight = 1 - smooth(sim.climbPhase, 0.4, 0.57)
  if (!weight) return
  for (const { upper, arm, hand } of model.joints) {
    upper.getWorldPosition(shoulderPos)
    const dx = (sim.grab.edge - shoulderPos.x) * sim.dir + 0.06
    const dy = sim.base + 0.14 - shoulderPos.y
    const a = arm.position.x, b = hand.position.x + 0.22
    const bend = Math.acos(clamp((dx * dx + dy * dy - a * a - b * b) / (2 * a * b), -1, 1))
    const angle = Math.atan2(dy, dx) - Math.atan2(b * Math.sin(bend), a + b * Math.cos(bend))
    upper.parent.getWorldQuaternion(gripParent).invert()
    gripRotation.setFromAxisAngle(hinge, angle).premultiply(root.quaternion).premultiply(gripParent)
    upper.quaternion.slerp(gripRotation, weight)
    arm.quaternion.slerp(gripRotation.setFromAxisAngle(hinge, bend), weight)
  }
}

// Keep the trailing boot above the deck until it clears the corner.
const heel = new T.Vector3()
function clearLip({ side, edge, top }) {
  let correction = 0
  for (const joint of model.joints) {
    joint.foot.updateWorldMatrix(true, true)
    const ankle = heel.setFromMatrixPosition(joint.foot.matrixWorld)
    const clearance = side * (ankle.x - edge)
    const weight = 1 - smooth(clearance, 0.38, 0.8)
    correction = Math.max(correction, (top - groundHeight(joint)) * weight)
  }
  root.position.y += correction
}

// Begin an interrupt from the last rendered joints, including when a
// queued command starts between frames. Keep world travel and rotor spin
// under the simulation's control throughout the blend.
let previousMode = 'walker',
  winding = false,
  reaching = false,
  handoff = null
function animate(dt, input) {
  const { mode, x, y, age, gait } = sim
  if (mode === 'launch' && previousMode === 'walker') {
    handoff = {
      blend: model.captureWalker(sim.base),
      duration: sim.fromGround ? 0.17 * 1.68 : 0.13,
      elapsed: 0,
      mode,
    }
  } else if (mode === 'walker' && sim.windup && !winding && previousMode === 'walker') {
    handoff = { blend: model.captureWalker(y), duration: 0.065, elapsed: 0, mode }
  }
  if (mode === 'walker' && reaching && !sim.grab && sim.jet) {
    handoff = { blend: model.captureWalker(y), duration: 0.14, elapsed: 0, mode, armsOnly: true }
  }
  const motion = animateWalker?.(sim, input, dt, rigSelector.value === 'new')
  if (motion?.blend) {
    handoff = {
      blend: motion.blend,
      duration: motion.duration ?? 0.14,
      elapsed: 0,
      mode,
      clip: true,
    }
  }
  const label = motion?.state || (input.step ? 'step' : mode)
  if (renderer.domElement.dataset.motion !== label) renderer.domElement.dataset.motion = label
  reaching = !!sim.grab
  previousMode = mode
  winding = !!sim.windup
  let progress = 0,
    back = false,
    pitch = 0
  if (motion?.state) {
    root.position.y += y
    angle = tail = 0
  } else if (mode === 'walker' || mode === 'climb') {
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
      handX: sim.grab ? T.MathUtils.lerp(0.95, Math.abs(sim.grab.edge - x) + 0.06, grip) : 0.95,
      handY: sim.grab ? T.MathUtils.lerp(6.22, sim.grab.top - y + 0.14, grip) : 6.22,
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
    progress = sim.launchProgress
    // Keep the boots planted during ground compression only. In the air
    // the simulation drives the pivot, including during the pose blend.
    const loading = sim.fromGround && progress <= 0.28
    model.pose(loading && handoff?.mode === 'launch' ? Math.max(progress, 0.17) : progress, 0)
    root.position.y = loading ? sim.base + root.position.y : y
    // Keep the blades on the same speed curve as the simulated lift.
    angle = (angle + dt * sim.rpm) % (2 * Math.PI)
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
  } else if (mode !== 'broken' || sim.launchHit) {
    progress = 1
    model.pose(1, sim.gear, false, 1, 0)
    root.position.y = y
    pitch = sim.tilt
    angle = (angle + dt * sim.rpm) % (2 * Math.PI)
    tail = (tail + dt * sim.rpm) % (2 * Math.PI)
  }
  root.position.x = x + (motion?.offset ?? 0)
  root.rotation.order = 'YXZ'
  // Turn through the front-facing pose as the boots exchange support.
  root.rotation.y = mode === 'walker' || mode === 'broken' ? sim.walkerYaw : sim.heading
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
        !handoff.clip && (mode === 'launch' ? sim.fromGround : sim.grounded),
      )
      if (handoff.armsOnly || (mode === 'launch' && !sim.fromGround)) root.position.y = height
      // Blending joint rotations can sweep a boot through the floor,
      // even if both endpoint poses are clear.
      if (handoff.clip && sim.grounded) {
        let floor = Infinity
        for (const joint of model.joints) {
          joint.foot.updateWorldMatrix(true, true)
          floor = Math.min(floor, groundHeight(joint))
        }
        root.position.y += Math.max(0, y - floor)
      }
    }
  }
  if (mode === 'climb' && motion?.state) pinHands()
  const lip = sim.departureLip
  if (lip) clearLip(lip)
  model.spin(angle, tail)
  exhaust(progress, back, time, dt, sim.jet)
  collapseEffects(motion)
  const ground = sim.ground
  shadow.position.set(root.position.x, ground + 0.025, 0)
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
  // At wide angles keep the floor and roof near the edges of the view.
  const margin = viewMargin(orbit.getDistance())
  camY = T.MathUtils.damp(camY, clamp(targetY, margin, roof - margin), 9, dt)
  camX = T.MathUtils.damp(camX, clamp(x + sim.vx * 0.29, -width + 4, width - 4), 6, dt)
  // Translate both ends of the viewing vector to follow without undoing user input.
  camera.position.x += camX - orbit.target.x
  camera.position.y += camY - orbit.target.y
  orbit.target.set(camX, camY, 0)
  orbit.update()
  // Keep the same haze behind the walker at every camera distance.
  scene.fog.near = Math.max(24, orbit.getDistance() + 1)
  scene.fog.far = scene.fog.near + 31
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
    const walking = ['walker', 'climb', 'launch', 'broken'].includes(mode)
    $('mode').textContent = mode
    $('move').textContent = walking ? 'Tap step / hold run' : 'Fly'
    $('extra').innerHTML = walking
      ? '<kbd>Shift</kbd> Walk &nbsp; <kbd>↑</kbd> Jump / hold for jets'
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
  if (sim.nearLedge) hint = 'Stop and tap ↑ to climb'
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
  const keys = {
    dx: axis('ArrowRight', 'ArrowLeft'),
    dy: axis('ArrowUp', 'ArrowDown'),
    run: !held.has('ShiftLeft') && !held.has('ShiftRight'),
  }
  // Slow motion can render more than one frame per physics tick.
  const input = { ...keys, step: !!stepPress }
  remainder += dt
  while (remainder >= 1 / 120) {
    const before = sim.mode
    Object.assign(input, keys, { step: false })
    groundInput(input)
    sim.step(1 / 120, input)
    if (before === 'flight' && sim.mode === 'return') {
      brake = returnRotor(angle, flightTiming)
      entryAngle = tail
    }
    remainder -= 1 / 120
  }
  animate(dt, input)
  sparks.update(dt)
  hud()
  if (outlines.visible) drawColliders()
  renderer.render(scene, camera)
})
