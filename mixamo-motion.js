import * as T from 'three'
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js'
import { unzipSync } from 'three/addons/libs/fflate.module.js'
import { urls } from './mixamo-catalog.js'
import { safeHeight, fatalHeight } from './arena.js'
import { groundHeight } from './motion.js'

const loose = [
  'Idle To Sprint',
  'Sprint',
  'Start Walking',
  'Stop Walking',
  'Walking Turn 180',
  'Running Turn 180',
  'Standing Jump',
  'Running Jump (1)',
  'Falling To Landing',
  'Standing Jump Running Landing',
  'Stand To Freehang',
  'Freehang Climb',
  'Kneeling Down',
  'Kneeling',
  'Standing',
  'Standing React Death Backward',
]
const packed = ['idle', 'walking', 'running', 'run to stop', 'hard landing', 'falling idle']
async function read(file) {
  const response = await fetch(urls[file])
  if (!response.ok) throw new Error(file + ' HTTP ' + response.status)
  return response.arrayBuffer()
}

// One invisible skeleton supplies every pose. Only Kestrel's original rigid
// panels get rendered, so the very same parts can fold into the helicopter.
async function library() {
  const [zip, ...files] = await Promise.all([
    read('Action Adventure Pack (1).zip'),
    ...loose.map((name) => read(name + '.fbx')),
  ])
  const pack = unzipSync(new Uint8Array(zip))
  const loader = new FBXLoader()
  const unpack = (name) => loader.parse(pack[name + '.fbx'].slice().buffer, '')
  const source = unpack('Kestrel-07-Rigged')
  const clips = new Map()
  packed.forEach((name) => clips.set(name, unpack(name).animations[0]))
  loose.forEach((name, i) => clips.set(name, loader.parse(files[i], '').animations[0]))
  return { source, clips }
}

function bind(model, source) {
  const { root, joints } = model
  const stage = new T.Group()
  stage.add(source)
  stage.rotation.y = Math.PI / 2
  stage.scale.setScalar(2.64 / 91.409)
  stage.updateMatrixWorld(true)
  // Match the T-pose used by the rig exporter before comparing bone axes.
  model.pose(0, 0)
  root.rotation.y = 0
  root.position.set(0, 0, 0)
  for (const j of joints) {
    j.upper.rotation.set(0, (-j.s * Math.PI) / 2, 0)
    j.arm.rotation.set(0, 0, 0)
    j.thigh.rotation.z = -Math.PI / 2
    j.shin.rotation.z = 0
    j.foot.rotation.z = Math.PI / 2
  }
  root.updateMatrixWorld(true)
  const links = []
  function link(part, name) {
    const bone = source.getObjectByName('mixamorig' + name)
    const offset = bone
      .getWorldQuaternion(new T.Quaternion())
      .invert()
      .multiply(part.getWorldQuaternion(new T.Quaternion()))
    links.push({ part, bone, offset })
  }
  link(model.pelvis, 'Hips')
  model.vertebrae.forEach((part, i) => link(part, ['Spine', 'Spine1', 'Spine2'][i]))
  link(model.head, 'Head')
  for (const j of joints) {
    const side = j.s === 1 ? 'Right' : 'Left'
    for (const [part, name] of Object.entries({
      collar: 'Shoulder',
      upper: 'Arm',
      arm: 'ForeArm',
      hand: 'Hand',
      thigh: 'UpLeg',
      shin: 'Leg',
      foot: 'Foot',
      toePivot: 'ToeBase',
    }))
      link(j[part], side + name)
  }
  model.pose(0, 0)
  const world = new T.Quaternion(),
    yaw = new T.Quaternion()
  const up = new T.Vector3(0, 1, 0),
    point = new T.Vector3(),
    bounds = new T.Box3()
  return (sim, turn, running) => {
    model.pose(0, 0)
    root.rotation.y = 0
    root.position.set(0, 0, 0)
    stage.updateMatrixWorld(true)
    // Cancel the clip's half-turn. The arena already rotates the entire
    // robot in either direction, including its collision and facing state.
    yaw.setFromAxisAngle(up, turn * Math.PI)
    for (const { part, bone, offset } of links) {
      part.parent
        .getWorldQuaternion(part.quaternion)
        .invert()
        .multiply(yaw)
        .multiply(bone.getWorldQuaternion(world))
        .multiply(offset)
    }
    root.updateMatrixWorld(true)
    if (sim.mode === 'broken') {
      bounds.makeEmpty()
      root.traverseVisible((p) => {
        if (p.isMesh) bounds.expandByObject(p, true)
      })
      root.position.y = -bounds.min.y
      return links[0].bone.getWorldPosition(point).x * sim.dir
    }
    // Discard FBX travel. Keep soles on the deck without pulling tucked
    // feet down to the ground during the ballistic part of a jump.
    const plant = -Math.min(
      ...joints.map((j) => Math.min(groundHeight(j), j.shin.matrixWorld.elements[13] - 0.21)),
    )
    if (sim.mode === 'climb')
      root.position.y = T.MathUtils.lerp(
        2.5,
        plant,
        T.MathUtils.smoothstep(sim.climbPhase, 0.4, 0.72),
      )
    else root.position.y = sim.grounded ? plant : Math.max(2.45, plant - sim.altitude)
    // A sprint has a suspension phase when neither boot touches the deck.
    if (running)
      root.position.y = Math.max(root.position.y, links[0].bone.getWorldPosition(point).y)
    return 0
  }
}

export async function mixamoMotion(model) {
  const { source, clips } = await library()
  const pose = bind(model, source)
  const mixer = new T.AnimationMixer(source)
  let state = '',
    name = '',
    clock = 0,
    previousY = 0,
    action,
    runningJump = false,
    takeoffSpeed = 0
  // Use the contact windows of the source clips. Windup, landing and
  // ledge timing follow simulation progress even in quarter-speed mode.
  function select(s, input, normal) {
    const g = s.gait
    if (s.mode === 'broken' && !s.launchHit)
      return ['Death01', 'Standing React Death Backward', s.age]
    if (s.mode === 'climb')
      return [
        'ClimbLedge_RM',
        'Freehang Climb',
        s.climbPhase * clips.get('Freehang Climb').duration,
      ]
    if (s.mode !== 'walker' || s.alignment || s.rebound) return []
    if (s.windup) {
      takeoffSpeed = 0
      runningJump = s.jumpStep?.run > 0.5 || Math.abs(s.vx) > 4.5
      const u = s.windup / 0.22
      if (s.grab) return ['Jump_Start', 'Stand To Freehang', 0.12 + 0.4 * u]
      return runningJump
        ? ['Jump_Start', 'Running Jump (1)', 0.12 * u]
        : ['Jump_Start', 'Standing Jump', 0.15 + 0.61 * u]
    }
    if (!s.grounded) {
      if (s.grab) return ['Jump_Loop', 'Stand To Freehang', 0.52 + 2.26 * s.airTime]
      // At the apex vertical speed is zero. Match that to the middle of
      // the clip, even when the gravity slider changes the flight time.
      if (state === 'Jump_Start') takeoffSpeed = s.vy + s.gravity * s.airTime
      if (
        s.walkedOff ||
        s.jet ||
        !s.jumping ||
        name === 'falling idle' ||
        takeoffSpeed <= 0 ||
        s.vy < -takeoffSpeed - 0.5
      )
        return ['Jump_Loop', 'falling idle']
      const u = T.MathUtils.clamp((1 - s.vy / takeoffSpeed) / 2, 0, 1)
      return runningJump
        ? ['Jump_Loop', 'Running Jump (1)', 0.12 + 0.46 * u]
        : ['Jump_Loop', 'Standing Jump', 0.76 + 0.64 * u]
    }
    if (s.kneeling || s.knee) {
      if (!s.kneeling) return ['Stand', 'Standing', 1.75 * (1 - s.knee)]
      return s.knee >= 1
        ? ['Kneel', 'Kneeling']
        : ['Kneel_Start', 'Kneeling Down', 0.8 + 1.6 * s.knee]
    }
    if (input.step) return []
    if (g.state === 'turning') {
      const turn = g.run > 0.5 ? 'Running Turn 180' : 'Walking Turn 180'
      return ['Turn', turn, g.yaw * clips.get(turn).duration]
    }
    const moving = input.dx === s.dir && s.blockedDir !== s.dir
    if (s.recover && (state === 'Jump_Loop' || state === 'Jump_Land')) {
      const u = 1 - s.recover / 0.44
      if (s.impact > 0.2 + 0.52 * Math.sqrt(safeHeight / fatalHeight))
        return ['Jump_Land', 'hard landing', 1.6 * u]
      if (state === 'Jump_Land' ? name === 'Standing Jump Running Landing' : moving && input.run)
        return ['Jump_Land', 'Standing Jump Running Landing', 0.36 + 0.69 * u]
      return ['Jump_Land', 'Falling To Landing', 0.27 + 0.79 * u]
    }
    if (moving && input.run) {
      if (
        state === 'Sprint_Loop' ||
        state === 'Jump_Land' ||
        state === 'Turn' ||
        (state === 'Sprint_Enter' && clock >= 0.3)
      )
        return ['Sprint_Loop', normal ? 'running' : 'Sprint']
      return ['Sprint_Enter', 'Idle To Sprint', null, 0.8 / 0.3]
    }
    if (moving) {
      if (state === 'Idle_Loop' || (state === 'Walk_Start' && clock < 0.36))
        return ['Walk_Start', 'Start Walking', null, 1.05 / 0.36, 0.5]
      return ['Walk_Loop', 'walking']
    }
    if ((s.sprintExit && state === 'Sprint_Loop') || (state === 'Sprint_Exit' && clock < 0.52))
      return ['Sprint_Exit', 'run to stop', null, 0.9 / 0.52]
    if (state === 'Walk_Loop' || (state === 'Walk_Stop' && clock < 0.34))
      return ['Walk_Stop', 'Stop Walking', null, 1.25 / 0.34, 1.1]
    return ['Idle_Loop', 'idle']
  }
  return (sim, input, dt, normal) => {
    const [next = '', file = '', at, rate = 1, start = 0] = select(sim, input, normal)
    const change = file !== name
    const capture =
      state !== 'Death01' && change && (sim.mode === 'walker' || next)
        ? model.captureWalker(previousY)
        : null
    // A captured pose is relative to the previous frame's deck. During
    // jumps and pulls the deck reference moves with the simulated body.
    const blend =
      capture && !sim.grounded
        ? (u) => {
            const { position } = model.root
            const travel = sim.y - base
            position.y -= travel
            capture(u, false)
            position.y += travel
          }
        : capture
    const base = previousY
    previousY = sim.mode === 'return' ? sim.y - 2.45 : sim.y
    state = next
    if (change) {
      action?.stop()
      if (!file) for (const joint of model.joints) joint.hand.quaternion.identity()
      name = file
      clock = 0
      if (name) action = mixer.clipAction(clips.get(name)).play()
    }
    if (!name) return { state, blend }
    const length = clips.get(name).duration
    const loop =
      ['Idle_Loop', 'Walk_Loop', 'Sprint_Loop', 'Kneel'].includes(state) || name === 'falling idle'
    const t = at ?? start + clock * rate
    action.time = loop ? t % length : Math.min(length - 0.00001, Math.max(0, t))
    mixer.update(0)
    const offset = pose(sim, state === 'Turn' ? sim.gait.yaw : 0, state === 'Sprint_Loop')
    const pace = state === 'Walk_Loop' ? 5.36 : state === 'Sprint_Loop' ? (normal ? 14.1 : 18.3) : 0
    clock += dt * (pace ? T.MathUtils.clamp(Math.abs(sim.vx) / pace, 0.5, 1.35) : 1)
    return {
      state,
      clip: name,
      blend,
      offset,
      duration: state.startsWith('Jump') ? 0.095 : 0.14,
      finished: sim.age >= length,
    }
  }
}
