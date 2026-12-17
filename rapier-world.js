import RAPIER from '@dimforge/rapier2d-compat'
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
  const player = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased())
  const hull = world.createCollider(RAPIER.ColliderDesc.cuboid(1.65, 2.775), player)
  let lastWidth, lastHeight, lastFriction

  function addBox(box, wall = false) {
    const { left, right, top, bottom } = box
    const shape = RAPIER.ColliderDesc.cuboid((right - left) / 2, (top - bottom) / 2)
    shape.setTranslation((left + right) / 2, (top + bottom) / 2)
    const collider = world.createCollider(shape)
    surfaces.push(collider)
    // The end walls also participate in queries, but cannot support a landing.
    if (!wall) terrain.set(collider.handle, box)
  }
  for (const box of solids) addBox(box)
  addBox({ left: -width - 1, right: -width, bottom: 0, top: roof }, true)
  addBox({ left: width, right: width + 1, bottom: 0, top: roof }, true)

  function configure(gravity, friction) {
    world.gravity.y = -gravity
    if (friction === lastFriction) return
    lastFriction = friction
    for (const collider of surfaces) collider.setFriction(friction)
    hull.setFriction(friction)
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

  function step(dt, sim) {
    configure(sim.gravity, sim.friction)
    const { x, y, radius, halfHeight } = sim.collisionBox
    if (lastWidth !== radius || lastHeight !== halfHeight) {
      hull.setHalfExtents({ x: radius, y: halfHeight })
      lastWidth = radius
      lastHeight = halfHeight
    }
    player.setNextKinematicTranslation({ x, y })
    world.timestep = dt
    world.step()
  }

  // Populate the query pipeline before the first spawn or clearance check.
  configure(24, 1)
  world.timestep = 1 / 120
  world.step()
  return {
    world, hull, step, configure, obstacles,
    floorAt: (x, y, r = 0) => vertical(x, y, r, false, 0),
    ceilingAt: (x, y, r, margin = 0.001) => vertical(x, y, r, true, margin),
    clear: (x, r, low, high) => Math.abs(x) + r <= width && !obstacles(x, r, low, high).length,
    free: () => world.free(),
  }
}
