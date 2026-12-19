import RAPIER from '@dimforge/rapier2d-compat'
import { lab } from './lab-layout.js'
import { solids, width, roof } from './map.js'

// Keep the map's exact deck coordinates for animation anchors. Rapier
// stores positions as floats, so allow a small query margin near seams.
const pad = 0.001
const fixed = RAPIER.QueryFilterFlags.ONLY_FIXED
let initialized

export async function createRapierWorld() {
  initialized ??= RAPIER.init()
  await initialized
  const world = new RAPIER.World({ x: 0, y: -24 })
  const terrain = new Map()
  const surfaces = []
  // Keep the origin at the boots or flight pivot. Changing the armor
  // envelope must not change the mass or move the centre of mass.
  const player = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().lockRotations().setAdditionalMass(1)
      .setCanSleep(false).setCcdEnabled(true),
  )
  const hull = world.createCollider(
    RAPIER.ColliderDesc.cuboid(1.65, 2.775).setDensity(0).setTranslation(0, 2.775), player,
  )
  hull.setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
  // Terrain sees the navigation margin. Patrols see only the inner armor,
  // attached to the same body so both kinds of contact transfer momentum.
  const armor = world.createCollider(
    RAPIER.ColliderDesc.cuboid(1, 2.775).setTranslation(0, 2.775)
      .setDensity(0).setCollisionGroups(0x40008000), player,
  )
  let armorWidth, armorHeight, armorOffset
  let lastWidth, lastHeight, lastFriction, lastOffset

  // Reserve one group for the current walk-off height. Large levels can
  // have more distinct deck heights than Rapier's 16 collision bits.
  let skippedHeight = null
  function ignoreLip(height) {
    if (height === skippedHeight) return
    for (const collider of surfaces) {
      const deck = terrain.get(collider.handle)
      if (deck && (deck.top === height || deck.top === skippedHeight))
        collider.setCollisionGroups(deck.top === height ? 0x0004bfff : 0x0002bfff)
    }
    skippedHeight = height
  }
  function addBox(box, wall = false) {
    const { left, right, top, bottom } = box
    const shape = RAPIER.ColliderDesc.cuboid((right - left) / 2, (top - bottom) / 2)
    shape.setTranslation((left + right) / 2, (top + bottom) / 2)
    shape.setCollisionGroups(((wall ? 0x2000 : 2) << 16) | 0xbfff)
    const collider = world.createCollider(shape)
    surfaces.push(collider)
    // The end walls also participate in queries, but cannot support a landing.
    if (!wall) terrain.set(collider.handle, box)
    return collider
  }
  for (const box of solids) addBox(box)
  addBox({ left: -width - 1, right: -width, bottom: 0, top: roof }, true)
  addBox({ left: width, right: width + 1, bottom: 0, top: roof }, true)

  // This bulkhead spans the lower route from the floor to the deck underside.
  const gate=lab?addBox({left:713-width,right:715-width,bottom:0,top:15},true):null
  let gateHP=36
  function resetGate(){gateHP=36;gate?.setEnabled(true)}
  function strikeGate(damage){
    gateHP=Math.max(0,gateHP-damage)
    if(!gateHP)gate?.setEnabled(false)
  }

  function configure(gravity, friction) {
    world.gravity.y = -gravity
    if (friction === lastFriction) return
    lastFriction = friction
    for (const collider of surfaces) collider.setFriction(friction)
    hull.setFriction(friction)
    armor.setFriction(friction)
  }

  // Let Rapier integrate rounds alongside the player. Sweep the entire
  // path against fixed surfaces so fast shots cannot tunnel or hit the pilot.
  function projectile(x, y, vx, vy, missile) {
    return world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(x, y).setLinvel(vx, vy).setAdditionalMass(1)
      .setGravityScale(missile ? 1 : 0).setCanSleep(false))
  }

  function trace(from, to, targets, ignore) {
    const x = to.x - from.x, y = to.y - from.y
    if (x * x + y * y < 1e-12) return null
    const ray = new RAPIER.Ray({ x: from.x, y: from.y }, { x, y })
    // Only weapon sweeps include patrol bodies. Navigation, debris and
    // sight lines continue to query the fixed hangar geometry alone.
    const hit = targets
      ? world.castRayAndGetNormal(ray, 1, true, 0,
          undefined, ignore, player, c => !c.parent() || !!targets.get(c.handle)?.hp)
      : world.castRayAndGetNormal(ray, 1, true, fixed)
    if (!hit) return null
    const point = { ...ray.pointAt(hit.timeOfImpact), nx: hit.normal.x, ny: hit.normal.y }
    if (gate && hit.collider===gate)point.gate=true
    if (targets) point.target = targets.get(hit.collider.handle)
    return point
  }

  // A centre ray lets a walker leave the lip immediately. A broad sweep
  // checks the full rotor span for hovering, landing and transforming.
  function vertical(x, y, radius, up, margin) {
    const dir = { x: 0, y: up ? 1 : -1 }
    const origin = { x, y: y - dir.y * pad }
    const accepts = (collider) => {
      const p = terrain.get(collider.handle)
      return !!p && x + radius > p.left + 1e-6 && x - radius < p.right - 1e-6 &&
        (up ? p.bottom >= y + margin : p.top <= y + 0.00001)
    }
    const hit = radius
      ? world.castShape(origin, 0, dir, new RAPIER.Cuboid(radius + pad, pad), 0,
          roof + 4, true, fixed, undefined, undefined, undefined, accepts)
      : world.castRay(new RAPIER.Ray(origin, dir), roof + 4, true, fixed,
          undefined, undefined, undefined, accepts)
    const box = hit && terrain.get(hit.collider.handle)
    return up ? (box?.bottom ?? roof) : (box?.top ?? 0)
  }

  function obstacles(x, r, low, high) {
    const hits = []
    world.intersectionsWithShape(
      { x, y: (low + high) / 2 }, 0, new RAPIER.Cuboid(r + pad, (high - low) / 2 + pad),
      (collider) => {
        const box = terrain.get(collider.handle)
        if (box && low < box.top - 1e-6 && high > box.bottom + 1e-6 &&
            x + r > box.left + 1e-6 && x - r < box.right - 1e-6) hits.push(box)
        return true
      }, fixed,
    )
    return hits
  }

  // Spawning, resetting and changing from boot to hip coordinates are
  // discontinuities. Ordinary movement always comes from the solver.
  let owner, lastVX, lastVY

  // Read impulses applied between ticks (for example, knockback) before
  // interpreting input. A fresh spawn or an explicit action takes priority.
  function begin(sim) {
    if (sim !== owner) return
    const v = player.linvel()
    if (sim.vx === lastVX) sim.vx = v.x
    if (sim.vy === lastVY) sim.vy = v.y
  }

  function sync(sim) {
    owner = sim
    lastVX = sim.vx
    lastVY = sim.vy
    const { x, y, radius, halfHeight } = sim.collisionBox
    const p = player.translation()
    if (p.x !== Math.fround(x) || p.y !== Math.fround(sim.y))
      player.setTranslation({ x, y: sim.y }, true)
    if (lastWidth !== radius || lastHeight !== halfHeight) {
      hull.setShape(new RAPIER.Cuboid(radius, halfHeight))
      lastWidth = radius
      lastHeight = halfHeight
    }
    const offset = Math.fround(y - sim.y)
    if (lastOffset !== offset) {
      hull.setTranslationWrtParent({ x: 0, y: offset })
      // Update the debug hull immediately on a post-step mode change.
      hull.setTranslation({ x, y })
      lastOffset = offset
    }
    const walker = sim.mode === 'walker' || sim.mode === 'climb' || (sim.mode === 'broken' && !sim.launchHit)
    const w = walker ? 1.2 : 3.13
    const h = walker ? 2.67 : 0.98
    const center = walker ? h : 0.32
    if (armorWidth !== w || armorHeight !== h) {
      armor.setShape(new RAPIER.Cuboid(w, h))
      armorWidth = w
      armorHeight = h
    }
    if (armorOffset !== center) {
      armor.setTranslationWrtParent({ x: 0, y: center })
      armorOffset = center
    }
    world.propagateModifiedBodyPositionsToColliders()
    const v = player.linvel()
    if (v.x !== Math.fround(sim.vx) || v.y !== Math.fround(sim.vy))
      player.setLinvel({ x: sim.vx, y: sim.vy }, true)
  }

  function step(dt, sim, gravityScale, ax, ay) {
    configure(sim.gravity, sim.friction)
    sync(sim)
    // Powered flight and the climb motor must slide freely along walls.
    hull.setFriction(sim.mode === 'walker' && sim.grounded ? sim.friction : 0)
    const skip = sim.departingDeck
    ignoreLip(skip ?? null)
    hull.setCollisionGroups(0x0001fffb)
    player.setGravityScale(gravityScale, true)
    player.resetForces(true)
    if (ax || ay) player.addForce({ x: ax * player.mass(), y: ay * player.mass() }, true)
    world.timestep = dt
    world.step()
    const p = player.translation()
    const v = player.linvel()
    sim.x = p.x
    sim.y = p.y
    sim.vx = v.x
    sim.vy = v.y
    // Only load-bearing contacts count. Proximity alone must not fire
    // sparks or interrupt a jump moving away from the ground.
    const contact = { side: 0, floor: false, ceiling: null }
    world.contactPairsWith(hull, other => {
      world.contactPair(hull, other, (manifold, flipped) => {
        let loaded = false
        for (let i = 0; i < manifold.numContacts(); i++)
          if (manifold.contactImpulse(i) > 0) loaded = true
        if (!loaded) return
        const normal = manifold.normal()
        const sign = flipped ? -1 : 1
        if (Math.abs(normal.x) > 0.5) {
          contact.side = Math.sign(normal.x) * sign
          contact.wall = terrain.get(other.handle)
        } else if (normal.y * sign > 0) {
          // A rotor can clear the lip during this tick. Keep the actual
          // surface instead of casting up again from the new position.
          contact.ceiling = terrain.get(other.handle)
        } else {
          contact.floor = true
          contact.top = terrain.get(other.handle)?.top
        }
      })
    })
    return contact
  }

  // Populate the query pipeline before the first spawn or clearance check.
  configure(24, 1)
  world.timestep = 1 / 120
  world.step()
  return {
    strikeGate, resetGate, get gateHP(){return gateHP},
    world, player, hull, armor, projectile, trace, begin, sync, step, configure, obstacles,
    floorAt: (x, y, r = 0) => vertical(x, y, r, false, 0),
    ceilingAt: (x, y, r, margin = 0.001) => vertical(x, y, r, true, margin),
    clear: (x, r, low, high) => Math.abs(x) + r <= width && !obstacles(x, r, low, high).length,
    free: () => world.free(),
  }
}
