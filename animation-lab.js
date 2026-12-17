import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { build } from './model.js'

const $ = (s) => document.querySelector(s)
const scene = new T.Scene(),
  camera = new T.OrthographicCamera(-7, 7, 4, -4, 0.1, 80)
const renderer = new T.WebGLRenderer({ canvas: $('canvas'), antialias: true, alpha: true })
renderer.setPixelRatio(Math.min(2, devicePixelRatio))
camera.position.set(0, 4.6, 24)
camera.lookAt(0, 2.65, 0)
function resize() {
  const { clientWidth: w, clientHeight: h } = $('main')
  const half = Math.max(4.2, (6.7 * h) / w)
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
stage.rotation.y = Math.PI / 2
stage.scale.setScalar(3.15)
const limbs = rig.joints
const articulated = build(scene, undefined, true)
const q = new T.Quaternion(),
  inverseParent = new T.Quaternion(),
  axisZ = new T.Vector3(0, 0, 1)
const down = new T.Quaternion().setFromAxisAngle(axisZ, -Math.PI / 2)
const solePoint = new T.Vector3()

// Measure heel, ball and toe in their own local frames after all of the
// hips, knees and boot hinges have moved. Include both sides of the sole.
function groundHeight({ foot, toePivot }) {
  let y = Infinity
  for (const side of [-1, 1]) {
    for (const x of [-0.26, 0.207])
      y = Math.min(y, solePoint.set(x, -0.279, side * 0.09).applyMatrix4(foot.matrixWorld).y)
    for (const x of [0, 0.23, 0.333])
      y = Math.min(
        y,
        solePoint
          .set(x, x === 0.333 ? -0.094 : -0.099, side * 0.1)
          .applyMatrix4(toePivot.matrixWorld).y,
      )
  }
  return y
}

const url = './Universal%20Animation%20Library%5BSource%5D/Unreal-Godot/UAL1.glb'
async function start() {
  const { scene: source, animations } = await new GLTFLoader().loadAsync(url)
  stage.add(source)
  const mixer = new T.AnimationMixer(source)
  const bones = {}
  source.traverse((n) => {
    if (n.isBone) bones[n.name] = { node: n, p: new T.Vector3() }
  })
  const pos = (n) => bones[n].p
  const angle = (a, b) => Math.atan2(pos(b).y - pos(a).y, pos(b).x - pos(a).x)
  const delta = (a) => Math.atan2(Math.sin(a), Math.cos(a))
  const limit = T.MathUtils.clamp
  function sample(time) {
    // Evaluate in the same coordinate system regardless of inspection angle.
    stage.rotation.y = Math.PI / 2
    stage.position.y = 0
    if (time === null) mixer.update(0)
    else mixer.setTime(time)
    source.updateWorldMatrix(true, true)
    for (const { node, p } of Object.values(bones)) p.setFromMatrixPosition(node.matrixWorld)
  }
  // Record the source bind directions in scene space. Subtracting this
  // reference avoids copying Blender bone axes onto the robot's local +X links.
  const reference = mixer.clipAction(animations.find((c) => c.name === 'A_TPose')).play()
  sample(0)
  for (const bone of Object.values(bones)) {
    bone.bind = bone.node.getWorldQuaternion(new T.Quaternion()).invert()
  }
  reference.stop()
  function rotation(name) {
    const bone = bones[name]
    return bone.node.getWorldQuaternion(q).multiply(bone.bind)
  }
  function local(part, world) {
    part.parent.getWorldQuaternion(inverseParent).invert()
    part.quaternion.copy(world).premultiply(inverseParent)
  }
  function torso() {
    const { root, pelvis, vertebrae, head } = articulated
    root.position.set(0, 0, 0)
    root.rotation.set(0, 0, 0)
    pelvis.position.z = limit(pos('pelvis').z, -0.23, 0.23)
    pelvis.quaternion.identity().slerp(rotation('pelvis'), 0.8)
    // Drive each section by its absolute source rotation, removing its
    // parent's rotation so twist and forward lean are not counted twice.
    vertebrae[0].position.z = pelvis.position.z
    // Limit the swing of the rigid cockpit and engine rack.
    vertebrae.forEach((part, i) => {
      local(part, rotation('spine_0' + (i + 1)))
      part.quaternion.slerp(identity, 0.23)
    })
    local(head, rotation('Head'))
  }
  function articulate(j, leg) {
    const { suffix, collar, thigh, shin, foot, toePivot } = j
    local(collar, rotation('clavicle' + suffix))
    // Retain hip abduction and twist. Apply the smoothed side-view
    // angle about world Z while keeping the mechanical knee single-axis.
    const hip = rotation('thigh' + suffix).multiply(down)
    projected.copy(axis).applyQuaternion(hip)
    const correction = delta(leg.thigh - Math.atan2(projected.y, projected.x))
    hip.premultiply(adjust.setFromAxisAngle(axisZ, correction))
    local(thigh, hip)
    shin.rotation.z = -leg.bend
    const ankle = rotation('foot' + suffix)
    projected.copy(axis).applyQuaternion(ankle)
    ankle.premultiply(
      adjust.setFromAxisAngle(axisZ, delta(leg.sole - Math.atan2(projected.y, projected.x))),
    )
    local(foot, ankle)
    const toe = angle('ball' + suffix, 'ball_leaf' + suffix)
    toePivot.rotation.z = limit(delta(toe - leg.sole), -0.28, 1.15)
    foot.updateWorldMatrix(true, true)
    return groundHeight(j)
  }
  const adjust = new T.Quaternion(),
    identity = new T.Quaternion(),
    projected = new T.Vector3()
  function readLeg(suffix) {
    const direction = (a, b) => angle(a + suffix, b + suffix)
    const thigh = direction('thigh', 'calf')
    const bend = limit(delta(thigh - direction('calf', 'foot')), 0, 2.65)
    const sole = limit(direction('foot', 'ball') + 0.54, -1.2, 0.55)
    return { thigh, bend, sole }
  }
  // Average both sides of each source frame, wrapping across the loop seam.
  // Bake once per clip so seeking and quarter-speed playback give identical poses.
  const softened = new Set(['Walk_Loop', 'Walk_Formal_Loop', 'Sprint_Loop'])
  const cache = new Map()
  function legTrack(clip) {
    if (!softened.has(clip.name)) return null
    if (cache.has(clip.name)) return cache.get(clip.name)
    const count = Math.round(clip.duration * 30)
    const frames = Array.from({ length: count }, (_, i) => {
      sample((i * clip.duration) / count)
      return limbs.map((l) => readLeg(l.suffix))
    })
    const track = frames.map((pair, i) =>
      pair.map((_, side) => {
        let thigh = 0,
          bend = 0,
          sole = 0
        const weights = [1, 4, 6, 4, 1]
        for (let k = -2; k <= 2; k++) {
          const leg = frames[(i + k + count) % count][side]
          const w = weights[k + 2] / 16
          thigh += w * leg.thigh
          bend += w * leg.bend
          sole += w * leg.sole
        }
        // Ease into extension instead of locking the knee. Split the extra
        // flex between both links to preserve the hip-to-ankle direction.
        const flex = Math.hypot(bend, 0.25 * Math.exp(-bend * bend * 2))
        return { thigh: thigh + (flex - bend) / 2, bend: flex, sole }
      }),
    )
    cache.set(clip.name, track)
    return track
  }
  function interpolate(track, phase, side) {
    const t = phase * track.length
    const i = Math.floor(t),
      u = t - i
    const value = (key) => {
      const at = (k) => track[(i + k + track.length) % track.length][side][key]
      const a = at(-1),
        b = at(0),
        c = at(1),
        d = at(2)
      return b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)))
    }
    return { thigh: value('thigh'), bend: value('bend'), sole: value('sole') }
  }
  const clip = $('#clip')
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
  const clips = new Map(animations.map((c) => [c.name, c]))
  const enter = clips.get('Sprint_Enter').duration
  const stride = clips.get('Sprint_Loop').duration
  const exit = clips.get('Sprint_Exit').duration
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
  for (const { name } of animations) {
    const index = families.findIndex(([, pattern]) => pattern.test(name))
    groups[index].append(new Option(name.replaceAll('_', ' '), name))
  }
  let duration,
    elapsed = 0,
    playing = true,
    track,
    sequenceMode
  let layers = []
  function select() {
    mixer.stopAllAction()
    layers = []
    sequenceMode = clip.value === 'sequence'
    $('#steps').hidden = !sequenceMode
    elapsed = 0
    if (sequenceMode) {
      for (const name of ['Walk_Loop', 'Sprint_Loop']) {
        mixer.clipAction(clips.get(name)).setEffectiveWeight(1).play()
        legTrack(clips.get(name))
        mixer.stopAllAction()
      }
      duration = total
      track = null
    } else {
      const current = clips.get(clip.value)
      mixer.clipAction(current).reset().setEffectiveWeight(1).play()
      track = legTrack(current)
      duration = current.duration
    }
  }
  function layer(name, time, weight) {
    if (weight <= 0) return
    const c = clips.get(name)
    const action = mixer.clipAction(c).play()
    // A one-shot must never wrap to its first pose during a crossfade.
    action.time = name.endsWith('_Loop')
      ? ((time % c.duration) + c.duration) % c.duration
      : limit(time, 0, c.duration - 0.00001)
    action.setEffectiveWeight(weight)
    layers.push({ action, weight, phase: action.time / c.duration, track: cache.get(name) })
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
  function sequenceFrame() {
    for (const { action } of layers) action.setEffectiveWeight(0)
    layers = []
    const i = steps.findLastIndex((s) => elapsed >= s.start)
    const current = steps[i],
      previous = steps[i - 1]
    const t = elapsed - current.start
    const blend = i ? smooth(t, 0, current.fade) : 1
    if (blend < 1) poseStep(previous, previous.length + t, 1 - blend)
    poseStep(current, t, blend)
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
  function currentLeg(side, suffix) {
    if (!sequenceMode) return track ? interpolate(track, elapsed / duration, side) : readLeg(suffix)
    const raw = readLeg(suffix)
    for (const layer of layers) {
      if (!layer.track) continue
      const target = interpolate(layer.track, layer.phase, side)
      const w = layer.weight ** 2
      for (const key of ['thigh', 'bend', 'sole']) raw[key] += w * (target[key] - raw[key])
    }
    return raw
  }
  clip.value = 'sequence'
  clip.onchange = select
  select()
  function play(on) {
    playing = on
    $('#play').textContent = on ? 'Pause' : 'Play'
  }
  $('#play').onclick = () => play(!playing)
  $('#seek').oninput = (e) => {
    play(false)
    elapsed = (e.target.value / 1000) * duration
  }
  $('#status').textContent = animations.length + ' Source clips'
  const axis = new T.Vector3(1, 0, 0)
  const humerus = new T.Vector3()
  const forearm = new T.Vector3()
  const inverse = new T.Quaternion()
  let last = performance.now()
  function frame(now) {
    if (playing)
      elapsed =
        (elapsed + limit((now - last) / 1000, 0, 0.1) * Number($('#speed').value)) % duration
    last = now
    const lift = sequenceMode ? sequenceFrame() : 0
    if (!sequenceMode) sample(Math.min(elapsed, duration - 0.00001))
    const lean = limit(Math.PI / 2 - angle('pelvis', 'neck_01'), -0.25, 0.65)
    const useNew = $('#rig').value === 'new'
    const active = useNew ? articulated : rig
    root.visible = !useNew
    articulated.root.visible = useNew
    if (useNew) torso()
    else rig.walker(0, 0, 0, 0, { pitch: lean })
    let lowest = Infinity
    for (const [side, { foot, shin, thigh, upper, arm, suffix }] of active.joints.entries()) {
      const leg = currentLeg(side, suffix)
      if (useNew) lowest = Math.min(lowest, articulate(active.joints[side], leg))
      else {
        thigh.rotation.z = leg.thigh
        shin.rotation.z = -leg.bend
        const sole = leg.sole
        foot.rotation.z = sole - thigh.rotation.z - shin.rotation.z
        const ankle =
          1.19 * Math.sin(thigh.rotation.z) + 1.17 * Math.sin(thigh.rotation.z + shin.rotation.z)
        lowest = Math.min(
          lowest,
          ankle - 0.28 * Math.cos(sole) + Math.min(-0.32 * Math.sin(sole), 0.54 * Math.sin(sole)),
        )
      }
      // Preserve lateral reaches. Both links point along local +X, and
      // the elbow inherits the shoulder rotation.
      humerus.subVectors(pos('lowerarm' + suffix), pos('upperarm' + suffix)).normalize()
      forearm.subVectors(pos('hand' + suffix), pos('lowerarm' + suffix)).normalize()
      if (useNew) {
        upper.parent.getWorldQuaternion(inverseParent).invert()
        humerus.applyQuaternion(inverseParent)
        forearm.applyQuaternion(inverseParent)
      }
      upper.quaternion.setFromUnitVectors(axis, humerus)
      forearm.applyQuaternion(inverse.copy(upper.quaternion).invert())
      arm.quaternion.setFromUnitVectors(axis, forearm)
    }
    // Transfer airborne clearance separately from the different leg lengths.
    const clearance = Math.max(
      0,
      Math.min(
        ...['_l', '_r'].flatMap((s) => [pos('foot' + s).y - 0.31, pos('ball' + s).y - 0.05]),
      ),
    )
    active.root.position.y = clearance - lowest + lift
    stage.position.y = lift
    const spacing = -camera.left / 2
    active.root.position.x = spacing
    stage.position.x = -spacing
    const yaw = T.MathUtils.degToRad(Number($('#view').value))
    active.root.rotation.y = yaw
    stage.rotation.y = Math.PI / 2 + yaw
    $('#seek').value = (1000 * elapsed) / duration
    $('output').textContent = elapsed.toFixed(2) + ' / ' + duration.toFixed(2) + ' s'
    renderer.render(scene, camera)
    requestAnimationFrame(frame)
  }
  frame(last)
}
start().catch((e) => {
  $('#status').textContent = e.message
  console.error(e)
})
