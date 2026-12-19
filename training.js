import { tuning } from './lab-balance.js'
import { reach } from './ballistics.js'
import { labCombat } from './lab-combat.js'
import { lab, labRoutes } from './lab-layout.js'
import * as T from 'three'
import RAPIER from '@dimforge/rapier2d-compat'
import { solids } from './map.js'
import { armorFragments, targetModel } from './target-models.js'

const specs = {
  orb: lab ? { hp: 4, w: 1.17, h: 0.58 } : { hp: 4, w: 0.83, h: 0.83 },
  disc: { hp: 8, w: 1.14, h: 0.5 },
  rover: { hp: 12, w: 1.28, h: 0.875 },
  tank: { hp: 18, w: 1.35, h: 0.84 },
}
// Relative to Kestrel's unit mass.
const mass = { orb: 0.22, disc: 0.46, rover: 0.78, tank: 1.55 }
const tau = 2 * Math.PI
const plane = new T.PlaneGeometry(1, 1)
const solid = (color) =>
  new T.MeshBasicMaterial({
    color,
    toneMapped: false,
    depthWrite: false,
    transparent: true,
    side: T.DoubleSide,
  })
const dark = solid(0x19202d),
  lit = solid(0xff4c43),
  lock = solid(0xffdd62)
function plate(p, m, x, y, w, h) {
  const o = new T.Mesh(plane, m)
  o.renderOrder = m === dark ? 6 : 7
  o.position.set(x, y, 0)
  o.scale.set(w, h, 1)
  p.add(o)
  return o
}
function indicator(root, { w, h }) {
  const marker = new T.Group(),
    brackets = new T.Group()
  marker.position.z = 1.25
  marker.add(brackets)
  root.add(marker)
  plate(marker, dark, 0, h + 0.35, 1.85, 0.153)
  const bar = plate(marker, lit, 0, h + 0.35, 1.75, 0.079)
  bar.position.z = 0.012
  for (const s of [-1, 1])
    for (const t of [-1, 1]) {
      plate(brackets, lock, s * (w + 0.06), t * (h + 0.136), 0.31, 0.054)
      plate(brackets, lock, s * (w + 0.19), t * h, 0.054, 0.32)
    }
  return { marker, bar, brackets }
}

// Patrol coordinates refer to the same walking surfaces as the collision map.
function routes() {
  const list = []
  function add(kind, x, y, range, role) {
    const id = list.length
    list.push({
      id,
      role,
      kind,
      x,
      y: y + (kind === 'orb' ? 0 : specs[kind].h),
      range,
      rate: !range ? 0 : (kind === 'orb' ? 3.4 : kind === 'tank' ? 1.65 : 2.35) *
        (lab ? (kind === 'orb' ? 1.5 : kind === 'tank' ? 2 : 3) : 1) / range,
      phase: 1.91 * id,
    })
  }
  if (lab) {
    labRoutes(solids, add)
    return list
  }
  for (const s of [1, -1]) {
    // The entire central bay between the first ledges stays clear.
    add('disc', s * 37, 6.5, 3.7)
    add(s === 1 ? 'tank' : 'rover', s * 51, 6.5, 4.7)
    add('orb', s * 43, 14.6, 6.3)
    add('orb', s * 51, 20, 8)
  }
  for (const s of [-1, 1]) {
    add('orb', s * 83, 33, 13)
    add('orb', s * 138, 43, 14)
    add('orb', s * 43, 32, 11)
    add('orb', s * 113, 51, 13)
  }
  for (const deck of solids.slice(2)) {
    if (deck.top === 6.5) continue
    const mid = (deck.left + deck.right) / 2
    add(['tank', 'rover', 'disc'][Math.floor(Math.abs(mid) / 36) % 3], mid, deck.top, 10.8)
    add('orb', mid, deck.top + 5.5, 11)
  }
  return list
}

export function createRange(scene, physics, onKill) {
  const { world } = physics
  const combat = lab ? labCombat(scene, physics, inView) : null
  const colliders = new Map(),
    chunks = []
  let time = 0,
    score = 0,
    selected = null,
    second = null
  const flash = new WeakMap()
  const shadowGeo = new T.CircleGeometry(1, 24).rotateX(-Math.PI / 2)
  const shadowMat = new T.MeshBasicMaterial({
    color: 0x092039,
    transparent: true,
    opacity: 0.4,
    depthWrite: false,
  })
  const rails = world.createRigidBody(RAPIER.RigidBodyDesc.fixed())
  const units = routes().map((route) => {
    const { kind } = route,
      spec = specs[kind]
    const root = new T.Group(),
      art = targetModel(kind)
    root.name = 'dummy-' + kind
    root.add(art)
    scene.add(root)
    const air = kind === 'orb'
    if (!air) {
      const shadow = new T.Mesh(shadowGeo, shadowMat)
      shadow.position.y = -spec.h + 0.025
      shadow.scale.set(spec.w * 1.05, 1, 0.88)
      if (route.role !== 'sentry') root.add(shadow)
    }
    if (route.role === 'sentry') art.rotation.x = Math.PI
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(route.x, route.y)
        .setGravityScale(0)
        .lockRotations()
        .setCcdEnabled(true)
        .setSoftCcdPrediction(0.25),
    )
    // A horizontal rail keeps wheels on their assigned platform even under
    // sustained pressure. Flyers can be displaced on both axes.
    if (!air) {
      const joint = world.createImpulseJoint(
        RAPIER.JointData.prismatic({ x: route.x, y: route.y }, { x: 0, y: 0 }, { x: 1, y: 0 }),
        rails,
        body,
        true,
      )
      joint.setLimits(-route.range, route.range)
    }
    const shape = air && !lab
      ? RAPIER.ColliderDesc.ball(spec.w)
      : RAPIER.ColliderDesc.cuboid(spec.w, spec.h)
    const collider = world.createCollider(
      shape
        .setMass(mass[kind])
        .setFriction(0)
        .setRestitution(0.12)
        .setCollisionGroups(air ? 0x80007ffe : 0x80004000),
      body,
    )
    const u = {
      ...spec,
      role: route.role,
      route,
      root,
      art,
      body,
      collider,
      air,
      kind,
      ...indicator(root, spec),
      wheels: art.children.filter((c) => c.name === 'wheel'),
      props: art.children.filter((c) => c.name === 'propeller'),
      crown: art.getObjectByName('crown'),
      tower: art.getObjectByName('tower'),
      max: spec.hp,
    }
    if (lab && kind === 'tank') {
      const face = new T.Mesh(
        new T.BoxGeometry(0.16, 0.96, 1.46),
        new T.MeshStandardMaterial({ color: 0x26354b, metalness: 0.6 }),
      )
      face.position.set(1.24, 0.03, 0)
      face.rotation.z = -0.19
      art.add(face)
      if (route.role) {
        const guard = new T.Mesh(
          new T.SphereGeometry(1.5, 24, 14, Math.PI * 0.7, Math.PI * 0.6),
          solid(0x35dfff),
        )
        guard.scale.set(1, 0.84, 1)
        guard.material.opacity = 0.28
        art.add(guard)
      }
      const strip = new T.Mesh(
        new T.BoxGeometry(0.06, 0.54, 1.5),
        solid(route.role ? '#ff4225' : '#ffcd43'),
      )
      strip.position.x = 0.095
      face.add(strip)
      if (route.role === 'turret') {
        // Twin rotary cannons pivot with the tracking tower.
        for (const side of [-1, 1]) {
          const tube = new T.Mesh(new T.CylinderGeometry(0.1, 0.13, 1.65, 12), face.material)
          tube.rotation.z = -Math.PI / 2
          tube.position.set(0.86, 0.26, side * 0.35)
          const tip = new T.Mesh(new T.CylinderGeometry(0.14, 0.14, 0.2, 12), strip.material)
          tip.position.y = 0.75
          tube.add(tip)
          u.tower.add(tube)
        }
      }
      if (route.role === 'flak') {
        for (const side of [-1, 1]) {
          const pod = new T.Mesh(new T.BoxGeometry(0.98, 0.42, 0.36), face.material)
          pod.position.set(-0.18, 0.6, side * 0.44)
          pod.rotation.z = 0.52
          u.tower.add(pod)
        }
      }
    }
    if (air) combat?.flyers.push(u)
    colliders.set(collider.handle, u)
    return u
  })
  function readBody(u) {
    const pos = u.body.translation(),
      velocity = u.body.linvel()
    u.x = pos.x
    u.y = pos.y
    u.vx = velocity.x
    u.vy = velocity.y
  }
  // Follow the patrol with a damped motor. An impact changes the real
  // velocity and the motor eases back onto its path over subsequent ticks.
  function patrol(u, dt, force = false) {
    const r = u.route,
      a = r.phase + time * r.rate
    const x = r.x + r.range * Math.sin(a)
    const y = r.y + (u.air ? 1.25 * Math.sin(time * 1.37 + r.phase) : 0)
    // Carry the difference from the ideal path forward as knockback.
    const previousX = u.pathX,
      previousY = u.pathY
    u.pathX = x
    u.pathY = y
    if (!dt) {
      // Wait for the spawn point to clear rather than materializing inside Kestrel.
      if (!force && physics.armor.intersectsShape(u.collider.shape, { x, y }, 0)) return false
      u.body.setTranslation({ x, y }, true)
      u.body.setLinvel(
        {
          x: r.range * r.rate * Math.cos(a),
          y: u.air ? 1.7125 * Math.cos(time * 1.37 + r.phase) : 0,
        },
        true,
      )
      if (lab && u.air) {
        u.body.setLinvel({ x: 0, y: 0 }, true)
        u.bank = 0
        u.heading = Math.cos(a) > 0 ? 0 : Math.PI
      }
      readBody(u)
      u.pathVX = u.vx
      u.pathVY = u.vy
      return true
    }
    if (lab && u.air) {
      // Track a moving patrol point. Pursuit may replace this request
      // before the same acceleration limit is applied to both behaviours.
      u.goalX = T.MathUtils.clamp(1.8 * (x - u.x), -7, 7)
      u.goalY = T.MathUtils.clamp(2.2 * (y - u.y), -5, 5)
      return
    }
    const drift = Math.exp(-5 * dt)
    const recover = (dv, error) => dv * drift + (1 - drift) * T.MathUtils.clamp(1.5 * error, -4, 4)
    const vx = recover(u.vx - u.pathVX, previousX - u.x)
    const vy = recover(u.vy - u.pathVY, previousY - u.y)
    u.pathVX = (x - previousX) / dt
    u.pathVY = (y - previousY) / dt
    u.body.setLinvel({ x: u.pathVX + vx, y: u.pathVY + vy }, true)
  }
  function flyDrone(u, dt) {
    // Brake before reversing. Retain momentum after impacts or loss of sight.
    const dx = u.goalX - u.vx, dy = u.goalY - u.vy
    const fraction = Math.min(1 - Math.exp(-3.2 * dt), 12 * dt / (Math.hypot(dx, dy) || 1))
    u.body.setLinvel({ x: u.vx + dx * fraction, y: u.vy + dy * fraction }, true)
    const pitch = -0.019 * dx * fraction / dt - 0.009 * u.vx
    u.bank = T.MathUtils.damp(u.bank, pitch, 5, dt)
    if (Math.abs(u.goalX) > 1) u.heading = u.goalX > 0 ? 0 : Math.PI
  }
  const paint = new WeakMap()
  function color(u, hit) {
    u.art.traverse((o) => {
      if (!o.isMesh) return
      if (!paint.has(o)) paint.set(o, o.material)
      const normal = paint.get(o)
      if (hit && normal.emissive && !flash.has(normal)) {
        const hot = normal.clone()
        hot.emissive.setHex(0xff4909)
        hot.emissiveIntensity = 0.63
        flash.set(normal, hot)
      }
      o.material = hit ? (flash.get(normal) ?? normal) : normal
    })
  }
  function spawn(u, force = false) {
    if (!patrol(u, 0, force)) return
    u.hp = u.max
    u.salvos = 0
    u.cooldown = u.aim = u.burst = u.recoil = 0
    u.bearing = null
    u.remaining = u.blink = u.recent = 0
    u.touching = false
    u.last = -1
    color(u, false)
    u.art.rotation.set(0, u.vx > 0 ? 0 : Math.PI, 0)
    u.root.position.set(u.x, u.y, 0)
    u.collider.setEnabled(true)
    u.root.visible = true
  }
  function eject(u) {
    u.root.position.set(u.x, u.y, 0)
    u.root.updateMatrixWorld(true)
    // Eject actual wheels, hull plates and optical assemblies. Each fragment
    // has its own Rapier trajectory, but cannot damage or block the player.
    scatter(armorFragments(u.art), u.vx, 6)
  }
  // Borrow intact panel geometry without detaching anything from the
  // reusable player model. Shared debris cleanup also runs on restart.
  function shatterAircraft(root) {
    root.updateMatrixWorld(true)
    const pieces = []
    root.traverseVisible(part => {
      if (!part.isMesh || part.material.transparent) return
      const geometry = part.geometry
      if (!geometry.boundingSphere) geometry.computeBoundingSphere()
      const size = geometry.boundingSphere.radius * part.matrixWorld.getMaxScaleOnAxis()
      if (size > 0.16 && size < 1.6) pieces.push({part, geometry, offset: new T.Vector3(), size})
    })
    scatter(pieces.sort((a,b)=>b.size-a.size).slice(0, 28), 0, 13)
  }
  function scatter(pieces, vx, spread) {
    for (const [i, { part, geometry, offset }] of pieces.entries()) {
      const mesh = new T.Mesh(geometry, part.material)
      part.matrixWorld.decompose(mesh.position, mesh.quaternion, mesh.scale)
      mesh.position.copy(offset).applyMatrix4(part.matrixWorld)
      scene.add(mesh)
      const dir = i * tau * 0.382
      const body = physics.projectile(
        mesh.position.x,
        mesh.position.y,
        Math.cos(dir) * spread + vx * 0.25,
        3 + Math.random() * 7,
        true,
      )
      chunks.push({
        mesh,
        body,
        scale: mesh.scale.clone(),
        dz: Math.sin(dir) * spread * 0.5,
        spin: Math.random() * 16 - 8,
        age: 0,
        bounced: false,
      })
    }
  }
  function damage(u, heavy = false, amount = 1, angle = null) {
    if (!u.hp) return false
    const front =
      angle && Math.cos(u.art.rotation.y) * angle.x < 0 && Math.abs(angle.x) > Math.abs(angle.y)
    if (lab && !heavy && front && u.kind === 'tank' && amount <= tuning.walkerDamage)
      amount *= u.role === 'flak' ? 0 : 0.25
    u.hp = heavy ? 0 : Math.max(0, u.hp - amount)
    u.recent = 1.65
    if (u.hp) {
      u.blink = 0.075
      color(u, true)
      return false
    }
    if (selected === u) selected = null
    if (second === u) second = null
    score++
    onKill?.(u)
    if (!lab) u.remaining = 30
    u.body.setLinvel({ x: 0, y: 0 }, true)
    u.collider.setEnabled(false)
    color(u, false)
    eject(u)
    u.root.visible = false
    return true
  }
  function discard(i) {
    const { body, mesh } = chunks.splice(i, 1)[0]
    scene.remove(mesh)
    world.removeRigidBody(body)
  }
  function debris(dt) {
    for (let i = chunks.length - 1; i >= 0; i--) {
      const c = chunks[i],
        m = c.mesh,
        p = c.body.translation()
      const hit = physics.trace(m.position, p)
      if ((c.age += dt) > 1.35 || (hit && c.bounced)) {
        discard(i)
        continue
      }
      if (hit) {
        c.bounced = true
        const v = c.body.linvel()
        const impulse = 1.35 * (hit.nx * v.x + hit.ny * v.y)
        p.x = hit.x + hit.nx * 0.04
        p.y = hit.y + hit.ny * 0.04
        c.body.setTranslation(p, true)
        c.body.setLinvel({ x: v.x - hit.nx * impulse, y: v.y - hit.ny * impulse }, true)
      }
      m.position.set(p.x, p.y, m.position.z + c.dz * dt)
      m.rotation.x += c.spin * dt
      m.rotation.z += 7 * dt
      m.scale.copy(c.scale).multiplyScalar(1 - T.MathUtils.smoothstep(c.age, 0.62, 1.35))
    }
  }
  function before(dt, sim) {
    time += dt
    const center = physics.armor.translation()
    let nearby = false
    for (const u of units) {
      if (!u.hp) {
        if (lab) continue
        u.remaining -= dt
        if (u.remaining <= 1e-8) spawn(u)
      } else {
        patrol(u, dt)
        if (combat && sim) combat.direct(u, dt, sim, time)
        if (lab && u.air) flyDrone(u, dt)
        if (Math.abs(center.x - u.x) < 5.5 && Math.abs(center.y - u.y) < 4.5) nearby = true
      }
    }
    // Predict fast head-on impacts only near patrols. Ordinary wall stops
    // and the close-clearance ledge grab keep their exact terrain contacts.
    physics.player.setSoftCcdPrediction(nearby && !sim?.grab && sim?.mode !== 'climb' ? 0.25 : 0)
  }
  function after(dt, sim) {
    if (lab && sim.slam) {
      sim.slam = 0
      sim.shock = 0.48
      for (const u of units)
        if (
          u.hp &&
          Math.hypot(u.x - sim.x, u.y - sim.y) < 8 &&
          !physics.trace({ x: sim.x, y: sim.y + 0.4 }, u)
        )
          damage(u, false, 12)
      sim.onImpact?.({ x: sim.x, y: sim.y, nx: 0, ny: 1, strength: 1 })
    }
    combat?.step(dt, sim)
    debris(dt)
    sim.patrolContact = false
    for (const u of units) {
      if (!u.hp) continue
      if (u.blink > 0 && (u.blink -= dt) <= 0) color(u, false)
      u.recent -= dt
      readBody(u)
      // A tiny release margin prevents solver jitter from charging twice.
      const hit =
        sim.mode !== 'broken' &&
        u.collider.contactCollider(physics.armor, u.touching ? 0.08 : 0.003)
      if (hit && !u.touching) {
        sim.hitPatrol({ x: hit.point1.x, y: hit.point1.y, nx: hit.normal1.x, ny: hit.normal1.y })
      }
      u.touching = !!hit
      if (hit) sim.patrolContact = true
    }
  }
  // Lock on the aim point, but keep drawing partial models at the screen edges.
  const frustum = new T.Frustum()
  const viewProjection = new T.Matrix4()
  const bounds = new T.Sphere()
  let hasView = false
  function setView(camera) {
    camera.updateWorldMatrix(true, false)
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    frustum.setFromProjectionMatrix(viewProjection)
    hasView = true
  }
  function inView(u) {
    return !hasView || frustum.containsPoint(bounds.center.set(u.x, u.y, 0))
  }
  function render(sim, dt, camera) {
    combat?.render()
    for (const u of units) {
      bounds.center.set(u.x, u.y, 0)
      bounds.radius = Math.hypot(u.w, u.h) + 1
      u.root.visible = !!u.hp && (!hasView || frustum.intersectsSphere(bounds))
      if (!u.root.visible) continue
      u.root.position.set(u.x, u.y, 0)
      const facesRight = u.role ? sim.x > u.x : u.vx > 0
      if (lab && u.air) {
        const yaw = T.MathUtils.damp(u.art.rotation.y, u.heading, 3.8, dt)
        u.art.rotation.set(0, yaw, u.bank, 'ZYX')
        for (const prop of u.props) {
          prop.rotation.y += prop.userData.spin * dt * (37 + 1.2 * u.vy + Math.abs(u.bank) * 22)
        }
      } else u.art.rotation.y = T.MathUtils.damp(u.art.rotation.y, facesRight ? 0 : Math.PI, 10, dt)
      if (u.crown) u.crown.rotation.y = time * (u.air ? 1.4 : 2)
      if (u.tower) {
        // Counter-rotate the turret as the wheels turn beneath it.
        if (u.bearing != null) {
          const facing = Math.cos(u.bearing) < 0 ? Math.PI : 0
          u.tower.rotation.y = facing - u.art.rotation.y
          u.tower.rotation.z = (facing ? -1 : 1) * Math.asin(Math.sin(u.bearing))
          u.tower.position.x = -0.13 * u.recoil * Math.cos(u.tower.rotation.y)
        } else {
          u.tower.rotation.set(0, 0.37 * Math.sin(time * 1.5), 0)
          u.tower.position.x = 0
        }
      }
      for (const wheel of u.wheels)
        wheel.rotation.z -= (Math.abs(u.vx) * dt) / (u.kind === 'tank' ? 0.29 : 0.47)
      u.marker.visible = selected === u || second === u || u.recent > 0
      if (combat) u.bar.material = u.aim > 0 ? lock : lit
      if (camera && u.marker.visible) {
        u.marker.position.set(0, 0, 1.25).applyQuaternion(camera.quaternion)
        u.marker.quaternion.copy(camera.quaternion)
      }
      u.brackets.visible = selected === u || second === u
      u.bar.scale.x = (1.75 * u.hp) / u.max
      u.bar.position.x = (u.bar.scale.x - 1.75) / 2
    }
  }
  function candidates(from, dir, limit) {
    return units
      .filter((u) => {
        if (!u.hp || !inView(u)) return false
        const dx = u.x - from.x,
          dy = u.y - from.y
        if (Math.hypot(dx, dy) > limit) return false
        if (
          dir &&
          (dx * dir < 1.4 ||
            Math.abs(dy) > Math.abs(dx) * (lab ? Math.tan((tuning.arc * Math.PI) / 180) : 2.25))
        )
          return false
        return !physics.trace(from, u)
      })
      .sort(
        (a, b) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y),
      )
  }
  function gunTarget(origin, dir) {
    second = null
    const list = candidates(origin, dir, lab ? reach.labGun : reach.gun)
    if (!list.includes(selected) || time - selected.last >= 0.46) {
      // Rotate through nearby targets by time since last burst. Distance
      // breaks ties so the first volley always goes to the closest unit.
      selected = list.slice(0, 4).sort((a, b) => a.last - b.last)[0] ?? null
      if (selected) selected.last = time
    }
    return selected
  }
  function reset() {
    combat?.reset()
    while (chunks.length) discard(0)
    score = time = 0
    selected = second = null
    for (const u of units) spawn(u, true)
  }
  reset()
  return {
    units,
    colliders,
    damage,
    shatterAircraft,
    before,
    after,
    render,
    reset,
    gunTarget,
    armTargets(origin) {
      // Keep the same arm on each target while both remain available.
      // Rotate one lock at a time when a larger group approaches.
      const list = candidates(origin, 0, lab ? reach.labGun : reach.gun).slice(0, 4)
      const pick = (other) =>
        list.filter((u) => u !== other).sort((a, b) => a.last - b.last)[0] ?? null
      if (!list.includes(second)) second = null
      if (!list.includes(selected) || (list.length > 2 && time - selected.last > 0.7)) {
        if (selected) selected.last = time
        selected = pick(second)
        if (selected) selected.last = time
      }
      if (!second || (list.length > 2 && time - second.last > 1)) {
        if (second) second.last = time
        second = pick(selected)
        if (second) second.last = time
      }
      return [selected ?? second, second ?? selected]
    },
    clearLock() {
      selected = second = null
    },
    setView,
    nearest(p, current, remaining = reach.missile) {
      // Preserve a missile's lock through crossings until it dies or leaves the frame.
      if (
        current?.hp &&
        inView(current) &&
        Math.hypot(current.x - p.x, current.y - p.y) <= remaining &&
        !physics.trace(p, current)
      )
        return current
      return candidates(p, 0, remaining)[0]
    },
    get score() {
      return score
    },
  }
}
