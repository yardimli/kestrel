import { animatedCounter, stageHud } from './stage-hud.js'
import { labControls,automaticCamera,flightView,flightHeight,flightYaw,manualScale } from './lab-controls.js'
import {lab} from './lab-layout.js'
import { tuning } from './lab-balance.js'
import * as T from 'three'
import { groundHeight } from './motion.js'
import { hangarMotion } from './hangar-motion.js'
import { damageFeedback } from './damage-feedback.js'
import { createSparks } from './sparks.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { build, flightTiming } from './model.js'
import { returnRotor } from './rotor.js'
import { flightInput } from './flight-input.js'
import { hangarAudio } from './hangar-audio.js'
import { createExhaust, thrust } from './exhaust.js'
import { drawHangar, width, roof } from './map.js'
import { Arena, safeHeight, fatalHeight, fuelCapacity } from './arena.js'

const $ = (id) => document.getElementById(id)
import { createRapierWorld } from './rapier-world.js'
const rapier = await createRapierWorld().catch(error => {
  $('message').textContent = 'Unable to start Rapier 2D. Reload to retry.'
  throw error
})
const sim = Arena.spawn(rapier),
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
const labView = lab ? (await import('./lab-scene.js')).createLab(scene,key,rim) : null
if(!lab) drawHangar(scene)

const colliders = $('colliders')
const outlines = new T.LineSegments(
  new T.BufferGeometry(),
  new T.LineBasicMaterial({ color: 0x44ffcb, depthTest: false, depthWrite: false, toneMapped: false }),
)
outlines.frustumCulled = false
outlines.renderOrder = 100
outlines.visible = false
scene.add(outlines)
colliders.onclick = () => {
  outlines.visible = !outlines.visible
  colliders.setAttribute('aria-pressed', String(outlines.visible))
}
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
const sound = hangarAudio(model, $('volume'), $('volumeOut'), !!$('fire'))
const range = (await import('./training.js')).createRange(scene, rapier, u => supplies?.kill(u,sim.mode))
const weapons = $('fire')
  ? (await import('./weapons.js')).createWeapons(scene, model, rapier, sparks, sound, range)
  : null
const supplyModule = weapons ? await import('./supplies.js') : null
const rewards = supplyModule?.rewardEffects(scene,camera)
const supplies = supplyModule?.createSupplies(scene,weapons.ammo,rewards.show)
const stage = lab ? stageHud() : null
const countersAnimated = supplies ? Object.fromEntries(
  ['score','coins','kills'].map(id=>[id,animatedCounter($(id))])
) : {}
const pulseDamage = damageFeedback(root, weapons?.mount)
labView?.armor(root)
const exhaust = createExhaust(scene, root)
let animateWalker
const rigSelector = $('rig')
if (rigSelector) {
  rigSelector.disabled = true
  rigSelector.onchange = () => rigSelector.blur()
}
const walkerReady = document.body.dataset.motion === 'mixamo'
  ? import('./mixamo-motion.js').then(({ mixamoMotion }) => mixamoMotion(model))
  : hangarMotion(model, sim)
walkerReady
  .then((controller) => {
    animateWalker = controller
    if(rigSelector)rigSelector.disabled = false
  })
  .catch((error) => {
    console.error(error)
    if(rigSelector)rigSelector.options[0].textContent = 'Motion unavailable'
    else $('message').textContent='Motion unavailable'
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
// Keep physical keys separate from actions so releasing A while ← is
// still held neither stops movement nor counts as another steering tap.
const movementKeys = new Map([
  ['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight'],
  ['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown'],
])
const pressed = new Map()
const flightKeys = flightInput()
function horizontalAxis() {
  return Number(held.has('ArrowRight')) - Number(held.has('ArrowLeft'))
}
function clearKeys() {
  flightKeys.release(0)
  pressed.clear()
  held.clear()
}
const controls = [
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'ShiftLeft',
  'ShiftRight',
  'KeyR',
  ...(lab ? [] : ['KeyD', 'KeyL']),
  'KeyT',
  'KeyK',
  ...(weapons ? ['Space', 'ControlLeft', 'ControlRight'] : []),
]
let angle = 0,
  tail = 0,
  brake,
  entryAngle = 0,
  time = 0,
  camX = sim.x,
  camY = sim.y + 4.75
// Latch even a press and release between simulation ticks. Start with a
// planted walking step and promote it to a sprint only if the key stays down.
let stepPress = null
function groundInput(input) {
  const press = stepPress
  if (!press) return
  const pressing = input.dx === press.dir
  if (
    sim.mode !== 'walker' ||
    (lab && input.dy > 0) ||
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
  if (stage?.dialog.open && code !== "KeyR") return
  if (code === 'Space' || code.startsWith('Control')) return weapons?.press(code, sim.mode)
  if (!weapons && code === 'KeyL' && sim.mode === 'flight' && (!sim.down || sim.gear < 1))
    return sim.hint('Deploy gear with D before landing')
  const before = sim.mode
  sim.action(code, horizontalAxis())
  if (before !== sim.mode && sim.mode === 'return') {
    if (sim.parkedReturn) {
      // Brake forward into a folding position without reversing the blades.
      const start = angle
      const travel = Math.ceil((start + 0.8) / Math.PI) * Math.PI - start
      brake = t => start + travel * (1 - (1 - Math.min(1, t / 0.32)) ** 2)
    } else brake = returnRotor(angle, flightTiming)
    entryAngle = tail
  }
  if (code === 'KeyR') {
    if (lab) {
      root.visible = weapons.mount.visible = true
      deathStage = 0
    }
    rapier.resetGate()
    labView?.reset()
    stepPress = null
    handoff = null
    previousMode = sim.mode
    winding = false
    reaching = false
    weapons?.reset()
    range?.reset()
    supplies?.reset()
    rewards?.reset()
    sparks.reset()
    sound.reset()
    clearKeys()
    $('over').close()
    stage?.dialog.close()
    camX = sim.x
    camY = Math.max(sim.y + 4.25, viewMargin(orbit.getDistance()))
    if(lab && !orbit.enabled)resetView()
    angle = tail = 0
  }
}
let slow = false
sim.onWalkerCue = (name, impact) => sound.walkerCue(name, impact, slow)
$('slow').onclick = () => {
  slow = !slow
  $('slow').setAttribute('aria-pressed', String(slow))
}
$('kneel').onclick = () => command('KeyK')
for (const button of document.querySelectorAll('.actions button'))
  button.addEventListener('pointerup', () => button.blur())
window.addEventListener('keydown', (e) => {
  if (e.target === rigSelector || controlsLab?.paused) return
  if(lab && e.ctrlKey && ['KeyT','KeyR','KeyK'].includes(e.code))e.preventDefault()
  const code = lab ? movementKeys.get(e.code) ?? e.code : e.code
  if (!controls.includes(code) || e.metaKey || e.altKey) return
  if (!lab && e.ctrlKey && (!weapons || (!e.code.startsWith('Control') && e.code !== 'Space' && !e.code.startsWith('Arrow')))) return
  if (e.code === 'Space' && e.target.closest('button')) return
  if (e.target.type === 'range' && e.code.startsWith('Arrow')) return
  e.preventDefault()
  if (!e.repeat) {
    pressed.set(e.code, code)
    if (held.has(code)) return
    held.add(code)
    if (code === 'ArrowLeft' || code === 'ArrowRight') {
      const dir = code === 'ArrowLeft' ? -1 : 1
      if (lab) {
        const climbBank = flightKeys.press(dir, e.timeStamp, sim.mode === 'flight', sim.bank)
        if (climbBank !== undefined) sim.bank = climbBank
        sim.flightPress(horizontalAxis(), e.timeStamp)
      }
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
    const lift = lab && sim.mode === 'parked' &&
      (code === 'ArrowLeft' || code === 'ArrowRight')
    command(lift ? 'Lift' : code)
  }
})
window.addEventListener('keyup', (e) => {
  const code = pressed.get(e.code)
  if (!code) return
  pressed.delete(e.code)
  for (const action of pressed.values()) if (action === code) return
  held.delete(code)
  if (lab && (code === 'ArrowLeft' || code === 'ArrowRight'))
    flightKeys.release(horizontalAxis())
})
window.addEventListener('blur', () => {
  if (lab) sim.flightPress(0)
  clearKeys()
  weapons?.clearTriggers()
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
orbit.minPolarAngle = lab ? 0.62 : 1.04
orbit.maxPolarAngle = Math.PI / 2 - (lab ? 0 : 0.035)
// Use the former zoom-out limit as the unit for the wider views.
const controlsLab = lab ? labControls(orbit,resetView) : null

const wideView = 1.32
let framing = 0
let manualPullback = 1
const cameraDistance = automaticCamera()
const flightPose = flightView()
const tick = 1 / 120
function viewMargin(distance) {
  const halfHeight = distance * Math.tan(T.MathUtils.degToRad(camera.fov / 2))
  return Math.min(roof / 2, halfHeight * 0.62)
}
// Leave a thin strip of boundary wall visible in the automatic wide shot.
function followX(x, distance, vx = sim.vx) {
  const halfView = distance * Math.tan(T.MathUtils.degToRad(camera.fov / 2)) * camera.aspect
  if (lab && !orbit.enabled && ['parked', 'takeoff', 'flight', 'landing'].includes(sim.mode)) {
    // Leave space ahead without pinning the aircraft to the map edge.
    return clamp(x + clamp(vx / tuning.speed, -1, 1) * tuning.ahead, -width + 14, width - 14)
  }
  const pad = lab && !orbit.enabled ? clamp(halfView - 1.5, 4, width) : 4
  return clamp(x + vx * 0.29, -width + pad, width - pad)
}
function resetView() {
  manualPullback = 1
  const distance = lab ? cameraDistance(framing, sim) : 2 * wideView * framing
  if (lab && !orbit.enabled) camX = followX(sim.x, distance)
  const margin = viewMargin(distance)
  if (lab && sim.mode === 'parked') camY = sim.y
  camY = clamp(camY, margin, roof - margin)
  if (sim.grounded && sim.y === 0) camY = margin
  orbit.target.set(camX, camY, 0)
  camera.position
    .set(lab ? 0 : 3.35, lab ? framing * Math.tan(tuning.pitch * Math.PI / 180) : 4.8, framing)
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
  orbit.maxDistance = (lab ? 11 : 3 * wideView) * framing
  camera.far = orbit.maxDistance + (lab ? 320 : 100)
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
    if (lab) {
      // Break the fuselage apart first, then ignite the two outboard pods.
      if (!deathStage) {
        range.shatterAircraft(root)
        root.visible = weapons.mount.visible = false
        weapons.aircraftBlast(sim.x, sim.y, true)
        deathStage = 1
      }
      if (deathStage === 1 && sim.age >= 0.14) {
        weapons.aircraftBlast(sim.x - 2.2, sim.y + 0.6, false)
        deathStage++
      }
      if (deathStage === 2 && sim.age >= 0.27) {
        weapons.aircraftBlast(sim.x + 2, sim.y + 0.3, false)
        deathStage++
      }
      if (sim.age >= 1.5 && !$('over').open) $('over').showModal()
      return
    }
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
function pinHands(weight = 1 - smooth(sim.climbPhase, 0.4, 0.57)) {
  if (!weight) return
  for (const { upper, arm, hand } of model.joints) {
    upper.getWorldPosition(shoulderPos)
    const dx = (sim.grab.edge - shoulderPos.x) * sim.dir + 0.06
    const dy = sim.grab.top + 0.14 - shoulderPos.y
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
let previousMode = sim.mode,
  winding = false,
  reaching = false,
  handoff = null
let wobblePhase = 0
function animate(dt, input) {
  const ground = sim.ground
  const view = lab ? flightPose.sample(sim, remainder / tick, ground) : sim
  const { x, y } = view
  const { mode, age, gait } = sim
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
  const motion = animateWalker?.(sim, input, dt, !rigSelector || rigSelector.value === 'new')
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
  if (motion?.clip) renderer.domElement.dataset.clip = motion.clip
  else delete renderer.domElement.dataset.clip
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
    model.pose(loading && handoff?.mode === 'launch' ? Math.max(progress, 0.17) : progress, sim.gear)
    root.position.y = loading ? sim.base + root.position.y : y
    // Keep the blades on the same speed curve as the simulated lift.
    angle = (angle + dt * sim.rpm) % (2 * Math.PI)
    if (lab) tail = (tail + dt * sim.rpm) % (2 * Math.PI)
  } else if (mode === 'return' && sim.parkedReturn) {
    progress = 1 - clamp(age / 1.52, 0, 1)
    model.pose(progress, sim.gear)
    root.position.y = y
    angle = brake(age)
    tail = entryAngle + (Math.ceil((entryAngle + 0.8) / Math.PI) * Math.PI - entryAngle) * (1 - (1 - Math.min(1, age / 0.32)) ** 2)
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
    pitch = view.tilt
    angle = (angle + dt * sim.rpm) % (2 * Math.PI)
    tail = (tail + dt * sim.rpm) % (2 * Math.PI)
  }
  root.position.x = x + (motion?.offset ?? 0)
  root.rotation.order = 'YXZ'
  // Turn through the front-facing pose as the boots exchange support.
  root.rotation.y = mode === 'walker' || mode === 'broken' ? sim.walkerYaw : view.heading
  root.rotation.z += pitch
  const lean = sim.walkerLean
  if (lean) root.rotateOnWorldAxis(hinge, -lean)
  if (sim.hoverWeight) {
    wobblePhase += dt * tuning.wobbleRate / 100
    const phase = lab ? wobblePhase : time
    const weight = sim.hoverWeight * (lab ? tuning.wobble / 100 : 1)
    root.position.y += weight * 0.08 * Math.sin(phase * 2.4)
    root.rotation.x += weight * 0.035 * Math.sin(phase * 1.8)
    // Keep the idle bob, but avoid pitching the nose during vertical travel.
    const idlePitch = lab ? 1 - smooth(Math.abs(sim.vy), 0, 1) : 1
    root.rotation.z += idlePitch * weight * 0.017 * Math.sin(phase * 2.2)
  }
  if (mode === 'return' && sim.parkedReturn) {
    for (const joint of model.joints) joint.foot.updateWorldMatrix(true, true)
    const soles = Math.min(...model.joints.map(groundHeight))
    root.position.y += (sim.base - soles) * smooth(age, 0.68, 0.85)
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
  if (mode === 'walker' && sim.grab && motion?.clip) pinHands(sim.gripBlend)
  const lip = sim.departureLip
  if (lip) clearLip(lip)
  model.spin(angle, tail)
  // An airborne launch already fired the braking jets. Only a ground
  // launch needs the transformation's separate push-off burst.
  const jetProgress = (mode === 'launch' && !sim.fromGround) || sim.parkedReturn ? 0 : progress
  exhaust(jetProgress, back, time, dt, sim.jet, lean)
  sound.update(sim, sim.jet ? 1.55 : thrust(jetProgress, back), time, slow)
  collapseEffects(motion)
  const altitude = Math.max(0, y - ground)
  shadow.position.set(root.position.x, ground + 0.025, 0)
  shadow.scale.set(1.55 + altitude * 0.13, 0.88 + altitude * 0.12, 1)
  shadow.material.opacity = root.visible ? 0.42 / (1 + altitude) : 0
  // Track the character while leaving room to see the next landing.

  // Move the focus toward the hips as the camera closes in, leaving
  // space below the boots for the controls. Ignore the bob of each step.
  if(lab && !orbit.enabled){
    const distance = cameraDistance(framing, view, dt)
    // Swing behind the direction of travel, keeping gameplay on the XY plane.
    const yaw = T.MathUtils.damp(orbit.getAzimuthalAngle(),
      mode === 'flight' ? flightYaw(view.vx) : 0, 3, dt)
    const pitch = T.MathUtils.damp(Math.PI / 2 - orbit.getPolarAngle(),
      tuning.pitch * Math.PI / 180 + 0.12 * flightHeight(view), 2.4, dt)
    camera.position.set(Math.sin(yaw), Math.tan(pitch), Math.cos(yaw)).setLength(distance).add(orbit.target)
    manualPullback = manualScale(view)
  } else if (lab) {
    // Multiply the user's own wheel distance by the speed change only.
    const base = orbit.getDistance() / manualPullback
    const scale = manualScale(view)
    manualPullback = T.MathUtils.damp(manualPullback, scale, 3.6, dt)
    const distance = clamp(base * manualPullback, orbit.minDistance, orbit.maxDistance)
    camera.position.sub(orbit.target).setLength(distance).add(orbit.target)
  }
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
  const flying = lab && !orbit.enabled && mode === 'flight'
  // Frame the landing area below the aircraft as it gains altitude.
  const aimY = flying ? targetY - 0.13 * orbit.getDistance() * flightHeight(view) : targetY
  const follow = 1000 / Math.max(1, tuning.follow)
  camY = T.MathUtils.damp(camY, clamp(aimY, margin, roof - margin), flying ? follow * 1.125 : 9, dt)
  camX = T.MathUtils.damp(camX, followX(x, orbit.getDistance(), view.vx), flying ? follow : 6, dt)
  // Offset camera and target together so shake never accumulates in the follow position.
  const shake = flying ? sim.damageTime * tuning.shake / 100 : 0
  const viewX = camX + shake * Math.sin(time * 64)
  const viewY = camY + shake * Math.sin(time * 87)
  // Translate both ends of the viewing vector to follow without undoing user input.
  camera.position.x += viewX - orbit.target.x
  camera.position.y += viewY - orbit.target.y
  orbit.target.set(viewX, viewY, 0)
  orbit.update()
  range?.setView(camera)
  weapons?.update(sim, held, dt, controlsLab?.autoFire)
  // Keep the same haze behind the walker at every camera distance.
  scene.fog.near = Math.max(24, orbit.getDistance() + 1)
  scene.fog.far = scene.fog.near + 31
  key.target.position.set(x, y, 0)
  key.position.set(x + 5, y + 12, 5)
}

function warning(label, percent) {
  label.parentElement.classList.toggle('warn', percent < 30 && percent >= 10)
  label.parentElement.classList.toggle('critical', percent < 10)
}
let lastMode = ''
function hud() {
  const { mode, gear, health } = sim
  $('kneel').disabled = !sim.canKneel
  $('kneel').setAttribute('aria-pressed', String(sim.kneeling))
  $('kneelLabel').textContent = sim.kneeling ? 'Stand' : 'Kneel'
  const fuel = Math.floor((sim.fuel * 100) / fuelCapacity + 1e-7)
  if ($('fuel').textContent !== fuel + '%') {
    $('fuel').textContent = fuel + '%'
    $('tank').style.width = fuel + '%'
    warning($('fuel'), fuel)
  }
  if (lastMode !== mode) {
    lastMode = mode
    const walking = ['walker', 'climb', 'launch', 'broken'].includes(mode)
    $('mode').textContent = mode
    $('move').textContent = walking ? 'Tap step / hold run' : lab ? 'Move + hold altitude' : 'Fly'
    if (lab) $('move').insertAdjacentHTML('afterbegin', '/ <kbd>A</kbd><kbd>D</kbd> ')
    if (weapons) {
      $('fire').textContent = walking ? 'Arm guns' : 'Twin guns'
      $('missiles').hidden = walking && !lab
      if(lab)$('missiles').innerHTML='<kbd>Ctrl</kbd>'+(walking?'Shield':'Missiles')
    }
    $('extra').innerHTML = walking
      ? lab ? '<kbd>Shift</kbd> Walk <kbd>↑ / W</kbd> Jump <kbd>←+→ / A+D</kbd> Jets'
        : '<kbd>Shift</kbd> Walk &nbsp; <kbd>↑</kbd> Jump / hold for jets'
      : lab && mode === 'parked' ? '<kbd>← / A</kbd> or <kbd>→ / D</kbd> Take off'
      : lab ? '<kbd>←+→ / A+D</kbd> Lift <kbd>↓ / S</kbd> Dive' : '<kbd>↑</kbd><kbd>↓</kbd> Altitude'
    if (!lab) $('land').textContent = mode === 'parked' ? 'Take off' : 'Land'
  }
  if ($('hp').textContent !== health + '%') {
    $('hp').textContent = health + '%'
    $('fill').style.width = health + '%'
    warning($('hp'), health)
  }
  const heightText = (mode === 'flight' ? sim.dropDistance : sim.altitude).toFixed(1) + ' m'
  if ($('alt').textContent !== heightText) $('alt').textContent = heightText
  if (lab) {
    stage.update(sim)
    controlsLab.update(sim)
    return
  }
  let hint = ''
  const drop = sim.dropDistance
  if (mode === 'flight')
    hint =
      drop > safeHeight
        ? 'High drop  /  ' + (drop >= fatalHeight ? 'Fatal' : 'Impact damage')
        : gear === 1
          ? 'Gear down   ·   L to land'
          : weapons ? 'L   /   Auto-deploy gear and land' : 'Gear up   ·   D to deploy'
  if (sim.jet) hint = sim.launchBrake ? 'Braking for transformation' : '← / →   Steer jetpack'
  if (sim.nearLedge) hint = 'Stop and tap ↑ to climb'
  if (mode === 'return' && !sim.fuel) hint = 'Fuel empty · returning to walker'
  if (mode === 'parked') hint = 'L   /   Take off'
  $('message').classList.toggle('above', mode === 'walker' && sim.noticeTime > 0)
  $('message').textContent = sim.noticeTime > 0 ? sim.notice : hint
}
// Prepare shaders and canvas textures before new scenery scrolls into view.
if (lab) {
  await renderer.compileAsync(scene, camera)
  labView.initTextures(renderer)
}
let last = performance.now(),
  remainder = 0
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)) * (slow ? 0.25 : 1)
  last = now
  if(controlsLab?.paused){
    stage.frame()
    clearKeys()
    stepPress=null
    weapons?.clearTriggers()
    sound.reset()
    return
  }
  if(stage?.dialog.open) {
    stage.frame()
    for(const [id,update] of Object.entries(countersAnimated))update(Number($(id).dataset.total),now)
    return
  }
  time += dt
  const axis = (a, b) => Number(held.has(a)) - Number(held.has(b))
  const keys = {
    dx: axis('ArrowRight', 'ArrowLeft'),
    // Up is a discrete walker jump. Both forms share the same lift chord.
    dy: lab ? Number(held.has('ArrowLeft') && held.has('ArrowRight')) : axis('ArrowUp', 'ArrowDown'),
    shield: lab && (held.has('ControlLeft') || held.has('ControlRight')),
    run: !held.has('ShiftLeft') && !held.has('ShiftRight'),
  }
  // Slow motion can render more than one frame per physics tick.
  const input = { ...keys, step: !!stepPress }
  range?.setView(camera)
  remainder += dt
  while (remainder >= tick) {
    const before = sim.mode
    Object.assign(input, keys, { step: false })
    if (lab && before === 'flight') {
      if (input.dy && flightKeys.steering) {
        input.dx = flightKeys.steering
        input.dy = 0
      }
      if (held.has('ArrowDown')) input.dy = -1
    }
    groundInput(input)
    labView?.step(sim, tick)
    range.before(tick, sim)
    if (lab && remainder < 2 * tick) flightPose.capture(sim)
    sim.step(tick, input)
    weapons?.step(tick)
    range?.after(tick, sim)
    supplies?.step(tick, sim)
    if(stage?.reached(sim)) {
      remainder = 0
      clearKeys()
      weapons.clearTriggers()
      stage.win(supplies,range)
      break
    }
    if (before === 'flight' && sim.mode === 'return') {
      brake = returnRotor(angle, flightTiming)
      entryAngle = tail
    }
    remainder -= tick
  }
  animate(dt, input)
  if(stage?.dialog.open)sound.reset()
  pulseDamage(sim.damageTime)
  range.render(sim, dt, camera)
  if (supplies) {
    supplies.render(sim)
    rewards.render(dt)
    const counters={kills:range.score,score:supplies.score,finalScore:supplies.score,coins:supplies.coins,bullets:weapons.ammo.bullets,missilesLeft:weapons.ammo.missiles}
    for(const [id,value] of Object.entries(counters)){
      if(countersAnimated[id]){
        if($(id).dataset.total!==String(value)) $(id).dataset.total=value
        countersAnimated[id](value,now)
      }else if($(id).textContent!==String(value)) $(id).textContent=value
    }
    for(const id of ['bullets','missilesLeft']) $(id).parentElement.classList.toggle('empty',!counters[id])
  }
  sparks.update(dt)
  hud()
  if (outlines.visible) drawColliders()
  labView?.update(orbit.target, time, orbit.getDistance(), sim,rapier)
  renderer.render(scene, camera)
  stage?.frame(now)
})
