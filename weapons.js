import * as T from 'three'
import { lab } from './lab-layout.js'
import { tuning } from './lab-balance.js'
import { reach, travel } from './ballistics.js'
import { ammoLimits } from './supplies.js'
import { weaponEffects } from './weapon-fx.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

const V = T.Vector3,
  X = new V(1, 0, 0),
  Z = new V(0, 0, 1)
const { clamp, smoothstep } = T.MathUtils
const armor = (color) => new T.MeshStandardMaterial({ color, metalness: 0.49, roughness: 0.38 })
const glow = (color) => new T.MeshBasicMaterial({ color, toneMapped: false })
const carbon = armor(0x14212b),
  alloy = armor(0x697d8e),
  orange = armor(0xff581e),
  white = armor(0xd4e2e5),
  teal = armor(0x064257),
  heat = glow(0xffae37),
  core = glow(0xfff6c4)
function part(parent, object, x = 0, y = 0, z = 0) {
  parent.add(object)
  object.position.set(x, y, z)
  return object
}
const group = (p, ...pos) => part(p, new T.Group(), ...pos)
const box = (p, m, x, y, z, w, h, d) =>
  part(p, new T.Mesh(new RoundedBoxGeometry(w, h, d, 1, 0.024), m), x, y, z)
function tube(p, m, x, y, z, r, len) {
  const mesh = part(p, new T.Mesh(new T.CylinderGeometry(r, r, len, 14), m), x, y, z)
  mesh.rotation.z = Math.PI / 2
  return mesh
}
// The teal forearm insert faces out in both forms. In flight the elbow
// points forward, so the nested sleeves leave the opposite end of the bay.
function cannon({ arm, s, armLight }) {
  const bay = group(arm, 0.565, 0.072, s * 0.29)
  bay.name = 'forearm-bay'
  bay.rotation.y = s * 0.098
  box(bay, carbon, 0, 0, 0, 0.482, 0.157, 0.029)
  const door = group(bay)
  box(door, teal, 0, 0, 0.022 * s, 0.49, 0.16, 0.032)
  door.add(armLight)
  armLight.position.set(0, 0, s * 0.042)
  armLight.rotation.y = 0
  const piston = box(bay, alloy, 0, 0, 0, 0.14, 0.096, 0.1)
  const slide = group(arm, 0.565, 0.072)
  slide.name = 'telescoping-gun'
  // Flight exposes only the narrow tip. The walker first draws
  // an intermediate sleeve to carry that same muzzle past its fist.
  tube(slide, carbon, 0, 0, 0, 0.077, 0.452)
  tube(slide, alloy, 0.191, 0, 0, 0.082, 0.063)
  tube(slide, orange, -0.154, 0, 0, 0.079, 0.038)
  const middle = group(slide)
  middle.name = 'walker-sleeve'
  tube(middle, alloy, 0, 0, 0, 0.061, 0.444)
  tube(middle, carbon, 0.192, 0, 0, 0.065, 0.048)
  const tip = group(slide)
  tip.name = 'muzzle-sleeve'
  tube(tip, carbon, 0, 0, 0, 0.048, 0.448)
  tube(tip, alloy, 0.165, 0, 0, 0.062, 0.124)
  tube(tip, orange, 0.112, 0, 0, 0.063, 0.027)
  for (let i = 0; i < 6; i++) {
    const vent = group(tip)
    vent.rotation.x = (i * Math.PI) / 3
    box(vent, carbon, 0.178, 0.061, 0, 0.056, 0.009, 0.024)
  }
  tube(tip, carbon, 0.232, 0, 0, 0.059, 0.03)
  tube(tip, alloy, 0.249, 0, 0, 0.043, 0.01)
  tube(tip, carbon, 0.256, 0, 0, 0.034, 0.01)
  const flash = group(tip, 0.264)
  flash.visible = false
  function deploy(u, flight, kick, pitch) {
    const open = smoothstep(u, 0, 0.24)
    door.position.y = 0.168 * open
    door.position.z = s * 0.019 * open
    const lift = smoothstep(u, 0.2, 0.48)
    slide.visible = piston.visible = lift > 0
    const travel = (flight ? 0.214 : 0.13) * lift
    piston.position.z = (s * travel) / 2
    piston.scale.z = Math.max(0.01, travel * 10)
    slide.position.z = s * (0.215 + travel + 0.078 * lift)
    slide.rotation.z = flight ? Math.PI + pitch * smoothstep(u, 0.46, 0.88) : 0
    middle.visible = !flight
    middle.position.x = flight ? 0 : 0.36 * smoothstep(u, 0.44, 0.76)
    tip.position.x = middle.position.x + 0.38 * smoothstep(u, flight ? 0.46 : 0.67, 1) - kick
  }
  deploy(0, false, 0)
  return { flash, deploy }
}

function launcher(parent, s) {
  const bay = group(parent, 0.41, -0.585, s * 0.318)
  bay.rotation.z = -0.124
  box(bay, carbon, 0, 0, 0, 0.88, 0.041, 0.296)
  const doors = [-1, 1].map((side) => box(bay, white, side * 0.216, -0.026, 0, 0.427, 0.047, 0.302))
  const rack = group(bay)
  box(rack, teal, 0, 0, 0, 0.766, 0.203, 0.256)
  box(rack, alloy, -0.06, 0.095, 0, 0.55, 0.13, 0.19)
  box(rack, orange, 0.278, 0, 0, 0.045, 0.208, 0.26)
  tube(rack, carbon, 0.39, 0, 0, 0.099, 0.102)
  tube(rack, alloy, 0.432, 0, 0, 0.104, 0.035)
  tube(rack, carbon, 0.455, 0, 0, 0.081, 0.022)
  tube(rack, orange, 0.472, 0, 0, 0.042, 0.024)
  const rail = group(rack, 0.5)
  function deploy(u) {
    const open = smoothstep(u, 0, 0.42)
    doors.forEach((door, i) => {
      door.position.x = (i ? 1 : -1) * (0.216 + 0.399 * open)
      door.position.y = -0.026 + 0.058 * open
    })
    const drop = smoothstep(u, 0.34, 1)
    rack.position.y = 0.117 - 0.247 * drop
    rack.visible = drop > 0
  }
  return { rail, deploy }
}

// Preserve the locomotion pose below the shoulders and cancel the chest
// rotation at each shoulder so both barrels track the same elevation.
function aimArms(model, pitch, weight, kick) {
  for (const [i, { upper, arm }] of model.joints.entries()) {
    const aim = new T.Quaternion().setFromAxisAngle(Z, Array.isArray(pitch) ? pitch[i] : pitch)
    const target = upper.parent
      .getWorldQuaternion(new T.Quaternion())
      .invert()
      .multiply(model.root.quaternion)
      .multiply(aim)
    const elbow = new T.Quaternion().setFromAxisAngle(Z, 0.095 + kick * 2)
    upper.quaternion.slerp(target.multiply(elbow.clone().invert()), weight)
    arm.quaternion.slerp(elbow, weight)
  }
}

// Revolve a radius profile around the projectile axis. The tip of the
// cannon round is the swept Rapier contact point.
function turned(parent, material, profile) {
  const points = profile.map(([x, r]) => new T.Vector2(r, x))
  const shell = part(parent, new T.Mesh(new T.LatheGeometry(points, 20), material))
  shell.rotation.z = -Math.PI / 2
}
export function round() {
  const r = new T.Group()
  const copper = armor(0xd98946)
  turned(r, alloy, [
    [-0.344, 0],
    [-0.344, 0.055],
    [-0.31, 0.072],
    [-0.137, 0.072],
    [-0.117, 0.063],
    [-0.117, 0],
  ])
  turned(r, copper, [
    [-0.127, 0.065],
    [-0.079, 0.057],
    [-0.032, 0.035],
    [0, 0.006],
    [0, 0],
  ])
  tube(r, carbon, -0.158, 0, 0, 0.073, 0.034)
  for (const x of [-0.294, -0.251]) tube(r, copper, x, 0, 0, 0.076, 0.024)
  tube(r, heat, -0.349, 0, 0, 0.046, 0.015)
  return r
}

export function rocket() {
  const r = new T.Group()
  turned(r, white, [
    [-0.429, 0],
    [-0.429, 0.095],
    [-0.34, 0.12],
    [0.26, 0.12],
    [0.408, 0.106],
    [0.408, 0],
  ])
  turned(r, carbon, [
    [0.401, 0.106],
    [0.494, 0.087],
    [0.56, 0.055],
    [0.59, 0.023],
    [0.59, 0],
  ])
  tube(r, orange, 0.291, 0, 0, 0.121, 0.095)
  tube(r, alloy, 0.389, 0, 0, 0.11, 0.026)
  tube(r, teal, -0.249, 0, 0, 0.123, 0.15)
  for (const x of [-0.367, 0.19]) tube(r, carbon, x, 0, 0, 0.121, 0.022)
  turned(r, alloy, [
    [-0.553, 0.105],
    [-0.476, 0.084],
    [-0.433, 0.115],
    [-0.401, 0.111],
  ])
  tube(r, carbon, -0.559, 0, 0, 0.106, 0.03)
  tube(r, core, -0.579, 0, 0, 0.079, 0.014).name = 'motor'
  // Swept tail fins, smaller steering vanes and external cable channels.
  const shape = new T.Shape()
  shape.moveTo(-0.437, 0.089)
  shape.lineTo(-0.512, 0.258)
  shape.lineTo(-0.39, 0.258)
  shape.lineTo(-0.143, 0.089)
  shape.closePath()
  const fin = new T.ExtrudeGeometry(shape, { depth: 0.022, bevelEnabled: false })
  for (let i = 0; i < 4; i++) {
    const wing = group(r)
    wing.rotation.x = (i * Math.PI) / 2 + Math.PI / 4
    part(wing, new T.Mesh(fin, teal), 0, 0, -0.011)
    box(wing, orange, -0.447, 0.25, 0, 0.119, 0.029, 0.027)
    box(wing, alloy, 0.109, 0.147, 0, 0.122, 0.091, 0.029).rotation.z = -0.37
    box(wing, alloy, -0.042, 0.118, 0, 0.35, 0.023, 0.028)
  }
  return r
}

export function createWeapons(scene, model, physics, sparks, sound, range) {
  const ammo = { ...ammoLimits }
  const mount = group(scene),
    aircraft = group(mount)
  aircraft.name = 'flight-weapons'
  const guns = model.joints.map(cannon)
  const pods = [launcher(aircraft, -1), launcher(aircraft, 1)]
  let missiles = 0
  const tracer = round(),
    missile = rocket(),
    fx = weaponEffects(scene)
  let pitch = 0,
    draw = 0,
    bay = 0,
    delay = 0,
    gunTimer = 0,
    rocketTimer = 0,
    autoMissileTimer = 0,
    lastShot = 2,
    queued = 0,
    launch = 0,
    side = 0,
    phase = 0,
    previous = ''
  const rounds = []
  const arms = [0, 0]
  let charge = 0
  function explode(hit, z, heavy, scale = 1) {
    sound?.weapon(heavy ? 'strike' : 'ricochet')
    if (heavy) sound?.weapon('blast')
    fx.impact(hit, z, heavy, scale)
    sparks.burst({ ...hit, strength: heavy ? 1 : 0.36 })
  }
  function impact(hit, z, heavy, amount = 1, angle = null) {
    if (hit.gate) physics.strikeGate(heavy ? 100 : amount)
    const destroyed = hit.target && range.damage(hit.target, heavy, amount, angle)
    if (destroyed) explode({ ...hit, x: hit.target.x, y: hit.target.y }, 0, true)
    else explode(hit, z, heavy)
  }
  function fire(tip, { missileRange, target = null, amount = 1, charged = false, spread = 0 }) {
    const heavy = missileRange !== undefined
    fx.discharge(tip, heavy)
    if (heavy) sound?.weapon('launch')
    const p = tip.getWorldPosition(new V())
    const forward = X.clone().applyQuaternion(tip.getWorldQuaternion(new T.Quaternion()))
    // Put the base of the shell at the muzzle on its first frame.
    if (!heavy) p.addScaledVector(forward, 0.35)
    const dir = Math.sign(forward.x) || 1
    // Check the barrel too, so a muzzle pushed past a thin wall cannot
    // create a shot on the other side of it.
    const start = heavy ? mount.position : origin
    const blocked = physics.trace(start, p, range?.colliders)
    if (blocked) return impact(blocked, p.z, heavy, amount, forward)
    if (heavy) target = range?.nearest(p, null, missileRange)
    // Lead the patrol by the bullet travel time. The two muzzles
    // converge in depth as well as in the Rapier gameplay plane.
    const distance = target ? Math.hypot(target.x - p.x, target.y - p.y) : 0
    const lead = distance / 64
    const angle = target
      ? Math.atan2(target.y + lead * target.vy - p.y, target.x + lead * target.vx - p.x) + spread
      : Math.atan2(forward.y, forward.x)
    // The missile slides clear of the bay before pitching toward a lock.
    // Otherwise a high target sends the nose through the cockpit.
    const vx = heavy ? dir * 21 : 64 * Math.cos(angle)
    const vy = heavy ? -1.6 : 64 * Math.sin(angle)
    const body = physics.projectile(p.x, p.y, vx, vy, heavy)
    // An unlocked motor supports part of the missile's weight, leaving
    // a shallow downward arc until the propellant runs out.
    if (heavy) body.setGravityScale(0.5, true)
    if (heavy && ++missiles === 1) sound?.weapon('rocket', true)
    const mesh = (heavy ? missile : tracer).clone()
    scene.add(mesh)
    mesh.name = heavy ? 'missile' : 'round'
    mesh.position.copy(p)
    mesh.rotation.z = Math.atan2(vy, vx)
    if (charged) mesh.scale.setScalar(1.9)
    rounds.push({
      mesh,
      body,
      heavy,
      target,
      amount,
      charged,
      z: p.z,
      lead,
      age: 0,
      nozzle: null,
      remaining: missileRange ?? (lab ? reach.labGun : reach.gun),
    })
  }
  function stopMotor() {
    if (--missiles === 0) sound?.weapon('rocket', false)
  }
  function remove(i) {
    const { body, mesh, heavy, spent } = rounds.splice(i, 1)[0]
    if (heavy && !spent) stopMotor()
    physics.world.removeRigidBody(body)
    scene.remove(mesh)
  }
  // Called after every fixed Rapier step, even on slow rendering frames.
  function step(dt) {
    fx.step(dt)
    for (let i = rounds.length - 1; i >= 0; i--) {
      const shot = rounds[i],
        { body, mesh, heavy } = shot
      const powered = heavy && !shot.spent
      const p = travel(shot, body.translation())
      if (powered && shot.spent) stopMotor()
      shot.age += dt
      let hit = physics.trace(mesh.position, p, range?.colliders, shot.pierced)
      if (hit) {
        impact(hit, mesh.position.z, heavy, shot.amount, body.linvel())
        if (shot.charged && hit.target && !shot.pierced) {
          shot.pierced = hit.target.collider
          hit = null
        }
      }
      if (hit || (!heavy && shot.spent)) {
        remove(i)
        continue
      }
      if (shot.lead)
        mesh.position.z = shot.z * Math.max(0, 1 - shot.age / (heavy ? shot.lead * 3 : shot.lead))
      mesh.position.set(p.x, p.y, mesh.position.z)
      if (heavy) {
        // Recheck even in flight, since zooming can move the target off screen.
        if (range && !shot.spent) shot.target = range.nearest(p, shot.target, shot.remaining)
        const t = shot.target
        if (t && shot.age >= 0.105) {
          const v = body.linvel()
          const a = Math.atan2(t.y - p.y, t.x - p.x)
          const turn = Math.min(1, dt * 13)
          body.setLinvel(
            {
              x: v.x + (23 * Math.cos(a) - v.x) * turn,
              y: v.y + (23 * Math.sin(a) - v.y) * turn - physics.world.gravity.y * 0.5 * dt,
            },
            true,
          )
        }
        const v = body.linvel()
        mesh.rotation.z = Math.atan2(v.y, v.x)
        if (shot.spent) continue
        // Space vapor along the swept nozzle path, including tight turns.
        const nozzle = mesh.position.clone().addScaledVector(new V(v.x, v.y, 0).normalize(), -0.83)
        if (shot.nozzle) {
          const n = Math.min(10, Math.ceil(nozzle.distanceTo(shot.nozzle) / 0.082))
          for (let i = 1; i <= n; i++) fx.trail(shot.nozzle.clone().lerp(nozzle, i / n))
        }
        shot.nozzle = nozzle
      }
    }
  }

  function clearTriggers() {
    queued = 0
    launch = 0
  }
  function press(code, mode) {
    if (code === 'Space' && (mode === 'walker' || mode === 'flight'))
      queued = Math.min(queued + 1, 3)
    if (code.startsWith('Control') && mode === 'flight') launch = lab ? Math.min(launch + 1, ammo.missiles) : 1
  }
  const origin = new V()
  function update(sim, held, dt, autoFire = !!lab) {
    const flight = sim.mode === 'flight'
    const walking = sim.mode === 'walker' && !sim.grab && !sim.alignment
    if (previous !== sim.mode) {
      delay = phase = gunTimer = rocketTimer = 0
      if (previous) clearTriggers()
      previous = sim.mode
    }
    mount.position.copy(model.root.position)
    mount.quaternion.copy(model.root.quaternion)
    if (!ammo.bullets) queued = 0
    if (!ammo.missiles) launch = 0
    const yaw = flight ? sim.heading : sim.walkerYaw
    const dir = Math.cos(yaw) > 0 ? 1 : -1
    const manual = held.has('Space') || queued > 0
    // Acquire once, before deploying the bays. The same forward arc, range,
    // camera and cover checks apply to manual and automatic gunfire.
    const flightTarget = flight && ammo.bullets && (manual || (autoFire && !sim.turn))
      ? range?.gunTarget(mount.position, dir)
      : null
    const trigger = ammo.bullets > 0 && (manual || !!flightTarget)
    // Missiles use their own homing lock, even when the guns are empty.
    // Each lab Ctrl press queues a shot even while the pods are opening.
    // Only automatic launches use the three-second timer.
    autoMissileTimer = Math.max(0, autoMissileTimer - dt)
    const autoTarget = flight && autoFire && !sim.turn && ammo.missiles > 0
      ? range?.nearest(mount.position, null, reach.autoMissile)
      : null
    const manualMissile = launch > 0 || (!lab && (held.has('ControlLeft') || held.has('ControlRight')))
    const requestMissile = flight && ammo.missiles > 0 && (manualMissile || !!autoTarget)
    const active = flight || walking
    if (!active) clearTriggers()
    if (active && (trigger || requestMissile)) delay = 1
    else delay = Math.max(0, delay - dt)
    const approach = (n, on, duration) => clamp(n + (on ? dt : -dt) / duration, 0, 1)
    draw = walking ? approach(draw, delay > 0, 0.33) : 0
    bay = approach(bay, flight && delay > 0, 0.33)
    aircraft.visible = bay > 0 || flight
    gunTimer = Math.max(0, gunTimer - dt)
    rocketTimer = Math.max(0, rocketTimer - dt)
    lastShot += dt
    const ready = flight ? bay === 1 : draw === 1
    origin.copy(mount.position)
    if (!flight)
      origin
        .copy(model.joints[0].upper.getWorldPosition(new V()))
        .lerp(model.joints[1].upper.getWorldPosition(new V()), 0.5)
    const dual = lab && walking
    const locks = dual && trigger && range ? range.armTargets(origin) : null
    const target = flight ? flightTarget : locks
      ? locks[0]
      : range && trigger && active
        ? range.gunTarget(origin, dir)
        : null
    charge = dual && trigger && ready ? charge + dt * (sim.kneeling ? 1.8 : 1) : 0
    if (!trigger || !active) range?.clearLock()
    // Preserve the practice sweep when no forward target is visible.
    if (!draw) phase = 0
    else if (ready && (trigger || lastShot < 0.16)) phase += dt
    const kick = 0.056 * Math.max(0, 1 - lastShot / 0.096)
    const desired = target
      ? Math.atan2(target.y - origin.y, dir * (target.x - origin.x)) - model.root.rotation.z
      : flight
        ? 0
        : 0.167 * Math.sin(phase * 4.2)
    pitch += clamp(desired - pitch, -dt * 6, dt * 6)
    let aligned = Math.abs(desired - pitch) < 0.09
    if (dual) {
      aligned = true
      for (let i = 0; i < 2; i++) {
        const lock = locks?.[i]
        const a = lock
          ? Math.atan2(lock.y - origin.y, dir * (lock.x - origin.x)) - model.root.rotation.z
          : desired
        const delta = Math.atan2(Math.sin(a - arms[i]), Math.cos(a - arms[i]))
        arms[i] += clamp(delta, -dt * 10, dt * 10)
        if (Math.abs(delta) > dt * 10 + 0.12) aligned = false
      }
    }
    if (draw) aimArms(model, dual ? arms : pitch, smoothstep(draw, 0, 0.89), kick)
    for (const gun of guns) gun.deploy(draw || bay, !walking, kick, pitch)
    for (const pod of pods) pod.deploy(bay)
    const facing = Math.abs(Math.cos(flight ? sim.heading : sim.walkerYaw)) > 0.74
    if (ready && facing && trigger && !gunTimer && aligned) {
      sound?.weapon('cannon')
      const charged = charge >= 0.8
      if (charged) charge = 0
      for (const [i, gun] of guns.entries()) {
        if (!ammo.bullets) break
        ammo.bullets--
        const spread =
          dual && !charged && !sim.kneeling
            ? Math.min(1, Math.abs(sim.vx || 0) / 9) * 0.045 * (i ? 1 : -1)
            : 0
        fire(gun.flash, {
          target: locks?.[i] ?? target,
          amount: dual ? tuning.walkerDamage * (charged ? 3 : 1) : 1,
          charged,
          spread,
        })
      }
      gunTimer = flight ? 0.108 : 0.155
      queued = Math.max(0, queued - 1)
      lastShot = 0
      delay = 1
    }
    if (ready && facing && requestMissile && !rocketTimer && (manualMissile || autoMissileTimer <= 1e-9)) {
      ammo.missiles--
      fire(pods[side].rail, { missileRange: manualMissile ? reach.missile : reach.autoMissile })
      side = 1 - side
      if (manualMissile) launch = Math.max(0, launch - 1)
      else autoMissileTimer = 3
      if (!lab) rocketTimer = 0.56
      delay = 1
    }
    for (const gun of guns) gun.flash.visible = ready && lastShot < 0.083
    fx.render(guns, rounds, lastShot)
  }
  function reset() {
    clearTriggers()
    Object.assign(ammo, ammoLimits)
    while (rounds.length) remove(0)
    fx.reset()
    charge = 0
    arms.fill(0)
    pitch = draw = bay = delay = phase = side = gunTimer = rocketTimer = 0
    autoMissileTimer = 0
    previous = ''
    lastShot = 2
  }
  return {
    step,
    mount,
    aircraftBlast(x, y, primary) {
      const point = { x, y, nx: 0, ny: 1 }
      if (primary) explode(point, 0, true, 2.2)
      else fx.impact(point, 0, true)
    },
    ammo,
    press,
    clearTriggers,
    update,
    reset,
  }
}
