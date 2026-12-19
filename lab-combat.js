import { tuning } from './lab-balance.js'
import * as T from 'three'
import RAPIER from '@dimforge/rapier2d-compat'
import { reach, travel } from './ballistics.js'
import { round, rocket } from './weapons.js'
import { weaponEffects } from './weapon-fx.js'

// The bright core identifies hostile fire even against the sunlit labs.
// All shots clone shared geometry and materials.
function ammunition() {
  const glow = (color) => new T.MeshBasicMaterial({ color, toneMapped: false })
  const ember = glow(0xff4930),
    rose = glow(0xff297d),
    white = glow(0xfff4cf)
  const disc = new T.Group()
  const rover = round(),
    tank = rocket()
  rover.scale.setScalar(1.5)
  const bead = new T.Mesh(new T.IcosahedronGeometry(0.13, 2), white)
  bead.scale.x = 1.6
  disc.add(bead)
  for (const [mesh, material, radius] of [
    [disc, rose, 0.21],
    [rover, ember, 0.09],
    [tank, ember, 0.13],
  ]) {
    for (const side of [-1, 1]) {
      const ring = new T.Mesh(new T.TorusGeometry(radius, 0.024, 6, 24), material)
      ring.rotation.y = Math.PI / 2 + side * 0.47
      ring.position.x = mesh === disc ? side * 0.068 : -0.2 + side * 0.045
      mesh.add(ring)
    }
  }
  // Feathered, additive exhaust and bright tracer cores, with a narrow hot spine.
  const pixels = new Uint8Array(64 * 64 * 4)
  for (let i = 0; i < 4096; i++) {
    const radius = Math.hypot((i % 64) - 31.5, Math.floor(i / 64) - 31.5) / 32
    pixels.set([255, 255, 255, 255 * Math.max(0, 1 - radius) ** 2], 4 * i)
  }
  const map = new T.DataTexture(pixels, 64, 64)
  map.needsUpdate = true
  for (const mesh of [disc, rover, tank]) {
    const color = mesh === disc ? 0xff1e85 : 0xff4720
    const halo = new T.Sprite(
      new T.SpriteMaterial({
        map,
        color,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        blending: T.AdditiveBlending,
      }),
    )
    halo.scale.setScalar(mesh === disc ? 1.55 : 1.1)
    halo.position.x = mesh === disc ? 0 : -0.32
    if (mesh === tank) mesh.getObjectByName('motor').add(halo)
    else mesh.add(halo)
    if (mesh === tank) continue
    for (const [radius, length, tint] of [
      [0.075, 1.4, color],
      [0.024, 0.95, 0xffefd6],
    ]) {
      const wake = new T.Mesh(
        new T.ConeGeometry(radius, length, 12).rotateZ(Math.PI / 2),
        new T.MeshBasicMaterial({
          color: tint,
          transparent: true,
          opacity: 0.78,
          depthWrite: false,
          toneMapped: false,
        }),
      )
      wake.position.x = -length / 2 - (mesh === disc ? 0 : 0.39)
      mesh.add(wake)
    }
  }
  return { disc, rover, tank }
}

export function labCombat(scene, physics, inView) {
  const { world, armor } = physics
  const shots = [],
    flyers = [],
    templates = ammunition(),
    fx = weaponEffects(scene)
  const muzzle = new T.Object3D()
  function fire(kind, angle, range) {
    const heavy = kind === 'tank',
      plasma = kind === 'disc'
    const speed = heavy ? 42 : plasma ? 27 : 56
    const mesh = templates[kind].clone()
    mesh.name = 'hostile-' + kind
    mesh.rotation.z = angle
    mesh.position.copy(muzzle.position)
    scene.add(mesh)
    const body = physics.projectile(
      mesh.position.x,
      mesh.position.y,
      Math.cos(angle) * speed,
      Math.sin(angle) * speed,
      false,
    )
    shots.push({ mesh, body, heavy, plasma, remaining: range, age: 0 })
  }

  // Drones can approach from outside firing range. Every round still
  // requires a nearby, visible target, including rounds within bursts.
  const gunRange = 17
  const missileRange = 13
  function direct(u, dt, sim, time) {
    u.cooldown = Math.max(0, u.cooldown - dt)
    u.recoil = Math.max(0, u.recoil - 6 * dt)
    const target = armor.translation()
    const dx = target.x - u.x,
      dy = target.y - u.y
    const distance = Math.hypot(dx, dy)
    const battery = u.role === 'flak' || u.role === 'turret'
    const scale = tuning.detection
    const range = (battery ? 46 : u.air ? (sim.mode === 'flight' ? 32 : 15) : reach[u.kind]) * scale
    const visible =
      sim.health &&
      (u.role !== 'flak' ||
        ['flight', 'launch', 'takeoff', 'landing', 'return'].includes(sim.mode)) &&
      distance < range &&
      Math.abs(sim.x - u.route.x) < u.route.range + range &&
      inView(u) &&
      inView(target) &&
      !physics.trace(u, target)
    if (!visible) {
      u.aim = u.burst = 0
      u.bearing = null
      return
    }
    if (u.air) {
      // Each drone seeks a distinct approach angle and avoids its neighbours.
      const phase = u.route.phase + time * 1.7
      const spread = Math.min(1, distance / 8)
      let x = dx + Math.sin(phase) * spread * 3,
        y = dy + Math.cos(phase) * spread * 3
      for (const other of flyers) {
        if (other === u || !other.hp) continue
        const a = u.x - other.x,
          b = u.y - other.y,
          d = Math.hypot(a, b)
        if (d > 0 && d < 2.8) {
          x += (a * (2.8 - d) * 1.5) / d
          y += (b * (2.8 - d) * 1.5) / d
        }
      }
      // Slow near the target instead of snapping directly onto it.
      const speed = 13 / Math.max(6, Math.hypot(x, y))
      u.goalX = x * speed
      u.goalY = y * speed
    }
    if (distance > gunRange * scale) {
      u.aim = u.burst = 0
      return
    }
    const tank = u.kind === 'tank',
      disc = u.kind === 'disc'
    const height = u.air ? 0 : u.role === 'sentry' ? -0.52 : disc ? 0.52 : 0.62
    const missileSalvo =
      tank && u.role !== 'turret' ? !u.burst && u.salvos % 2 === 0 : !u.burst && u.salvos % 3 === 2
    const missile = missileSalvo && distance <= missileRange * scale
    const lead = Math.min(0.44, distance / (missile ? 42 : 56)) * 0.72
    const angle = Math.atan2(dy - height + sim.vy * lead, dx + sim.vx * lead)
    u.bearing = angle
    if (u.cooldown) return
    u.aim += dt
    u.recent = Math.max(u.recent, 0.2)
    if (!u.burst && u.aim < (battery ? 0.24 : tank ? 0.65 : disc ? 0.68 : 0.55)) return
    const extension = tank ? 1.56 : disc ? 0.35 : 0.77
    muzzle.position.set(
      u.x + extension * Math.cos(angle),
      u.y + height + extension * Math.sin(angle),
      0,
    )
    muzzle.rotation.z = angle
    if (
      physics.trace(u, muzzle.position) ||
      physics.trace(muzzle.position, target) ||
      !inView(muzzle.position)
    )
      return
    u.aim = 0
    u.recoil = 1
    fx.discharge(muzzle, missile, true)
    fire(missile ? 'tank' : disc ? 'disc' : 'rover', angle, missile ? missileRange * scale : range)
    if (disc && !missile) {
      fire('disc', angle - 0.24, range)
      fire('disc', angle + 0.24, range)
    }
    const rounds = missile || disc ? 1 : battery ? 7 : u.air ? 2 : 3
    u.burst = (u.burst + 1) % rounds
    if (!u.burst) u.salvos++
    u.cooldown = u.burst ? (battery ? 0.085 : 0.16) : battery ? 0.68 : 1.65
  }
  function remove(i) {
    const { mesh, body } = shots.splice(i, 1)[0]
    scene.remove(mesh)
    world.removeRigidBody(body)
  }
  function step(dt, sim) {
    fx.step(dt)
    for (let i = shots.length - 1; i >= 0; i--) {
      const shot = shots[i],
        { body, mesh, heavy } = shot
      const prev = mesh.position,
        p = travel(shot, body.translation())
      shot.age += dt
      const ray = new RAPIER.Ray(prev, { x: p.x - prev.x, y: p.y - prev.y })
      const hit = world.castRayAndGetNormal(
        ray,
        1,
        true,
        0,
        undefined,
        undefined,
        undefined,
        (c) => c === armor || !c.parent(),
      )
      if (hit) {
        const pos = ray.pointAt(hit.timeOfImpact)
        const impact = { x: pos.x, y: pos.y, nx: hit.normal.x, ny: hit.normal.y }
        fx.impact(impact, 0, heavy)
        if (hit.collider === armor) sim.hitPatrol(impact, heavy ? 12 : shot.plasma ? 4 : 3)
        else sim.onImpact?.({ ...impact, strength: heavy ? 1 : 0.28 })
      }
      if (hit || (!heavy && shot.spent)) {
        remove(i)
        continue
      }
      prev.set(p.x, p.y, 0)
      if (shot.plasma) mesh.rotation.x += dt * 13
      if (!heavy) continue
      const v = body.linvel()
      mesh.rotation.z = Math.atan2(v.y, v.x)
      if (shot.spent) continue
      fx.trail(prev.clone().addScaledVector(new T.Vector3(v.x, v.y, 0).normalize(), -0.68))
      const target = armor.translation()
      if (!sim.health || !inView(target) || !inView(p) || physics.trace(p, target)) continue
      const desired = Math.atan2(target.y - p.y, target.x - p.x)
      const turn = desired - mesh.rotation.z
      const angle =
        mesh.rotation.z +
        T.MathUtils.clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -dt * 1.6, dt * 1.6)
      body.setLinvel({ x: 42 * Math.cos(angle), y: 42 * Math.sin(angle) }, true)
    }
  }
  return {
    flyers,
    direct,
    step,
    render() {
      fx.render([], shots, 1)
    },
    reset() {
      fx.reset()
      while (shots.length) remove(0)
    },
  }
}
