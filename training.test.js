import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSupplies, ammoLimits } from './supplies.js'
import { Scene, PerspectiveCamera } from 'three'
import { createRapierWorld } from './rapier-world.js'
import { createRange } from './training.js'
import { createWeapons } from './weapons.js'
import { build } from './model.js'
import { Arena } from './arena.js'

async function setup(t) {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  const scene = new Scene()
  const sim = new Arena(physics)
  const range = createRange(scene, physics)
  const dt = 1 / 120
  function advance(ticks, fire, input) {
    for (let i = 0; i < ticks; i++) {
      range.before(dt, sim)
      sim.step(dt, input)
      fire?.step(dt)
      range.after(dt, sim)
    }
  }
  advance(1)
  return { range, scene, physics, sim, advance }
}

test('patrol limits, armor, fixed-step respawn and removal of debris', async (t) => {
  const { range, advance, physics } = await setup(t)
  for (const { route, w } of range.units) assert.ok(Math.abs(route.x) - route.range - w > 28)
  const [disc, tank, orb] = range.units
  const rover = range.units.find((u) => u.kind === 'rover')
  assert.ok(orb.hp < disc.hp && disc.hp < rover.hp && rover.hp < tank.hp)
  const count = physics.world.bodies.len()
  const y = orb.y,
    x = disc.x
  advance(120)
  assert.notEqual(y, orb.y)
  assert.notEqual(x, disc.x)
  for (let i = 1; i < orb.max; i++) assert.equal(range.damage(orb), false)
  assert.ok(range.damage(orb))
  assert.ok(range.damage(tank, true))
  assert.equal(range.score, 2)
  assert.equal(tank.collider.isEnabled(), false)
  assert.ok(physics.world.bodies.len() > count)
  for (let i = 0; i < 30; i++) {
    advance(i === 29 ? 119 : 120)
    for (const u of range.units) assert.ok(Math.abs(u.x - u.route.x) <= u.route.range + 0.0001)
  }
  assert.equal(tank.hp, 0)
  assert.equal(physics.world.bodies.len(), count)
  advance(1)
  assert.equal(tank.hp, tank.max)
  assert.equal(orb.hp, orb.max)
  assert.ok(tank.collider.isEnabled())
  range.reset()
  assert.equal(range.score, 0)
})

test('automatic fire changes locks, respects cover and detects sweeping rounds', async (t) => {
  const { range, advance, physics } = await setup(t)
  const origin = { x: 29, y: 10.5 }
  const first = range.gunTarget(origin, 1)
  assert.equal(
    first,
    range.units
      .filter((u) => u.x > 0)
      .sort(
        (a, b) =>
          Math.hypot(a.x - origin.x, a.y - origin.y) - Math.hypot(b.x - origin.x, b.y - origin.y),
      )[0],
  )
  advance(15)
  assert.equal(range.gunTarget(origin, 1), first)
  advance(45)
  assert.notEqual(range.gunTarget(origin, 1), first)
  const disc = range.units[0]
  const hit = physics.trace({ x: 29, y: 7 }, { x: 44, y: 7 }, range.colliders)
  assert.equal(hit.target, disc)
  assert.ok(physics.trace({ x: 0, y: 1 }, { x: 40, y: 1 }).x > 27.99)
  assert.equal(physics.trace({ x: 27, y: 1 }, { x: 45, y: 7 }, range.colliders).target, undefined)
  assert.ok(range.gunTarget({ x: -29, y: 10.5 }, -1).x < 0)
})

test('camera zoom controls locks within weapon range and cannot extend it', async (t) => {
  const { range } = await setup(t)
  const camera = new PerspectiveCamera(37, 2, 0.75, 200)
  const origin = { x: -17, y: 10.5 }
  const disc = range.units[0]
  for (const u of range.units) if (u !== disc) u.hp = 0
  function zoom(z) {
    camera.position.set(origin.x, origin.y, z)
    range.setView(camera)
  }
  zoom(95)
  assert.ok(disc.x - origin.x > 48)
  assert.equal(range.gunTarget(origin, 1), null)
  assert.ok(!range.nearest(origin))
  origin.x = 15
  zoom(95)
  assert.equal(range.gunTarget(origin, 1)?.kind, disc.kind)
  const lock = range.nearest(origin)
  assert.equal(lock?.kind, disc.kind)
  zoom(20)
  assert.ok(!range.gunTarget(origin, 1))
  assert.ok(!range.nearest(origin, lock))
  zoom(95)
  assert.ok(range.nearest(origin) === disc)
  camera.lookAt(-100, origin.y, 0)
  range.setView(camera)
  assert.ok(!range.nearest(origin, disc))
})

test('guided missile tracks the closest moving dummy and kills it in one impact', async (t) => {
  const { range, scene, physics, advance } = await setup(t)
  const model = build(scene, () => {}, true)
  model.pose(1, 0)
  model.root.position.set(29, 10.95, 0)
  const guns = createWeapons(scene, model, physics, { burst() {} }, null, range)
  guns.press('ControlLeft', 'flight')
  guns.update({ mode: 'flight', heading: 0 }, new Set(), 0.35)
  const missile = scene.getObjectByName('missile')
  const target = range.nearest(missile.position)
  const start = missile.rotation.z
  advance(16, guns)
  assert.notEqual(start, missile.rotation.z)
  advance(104, guns)
  assert.equal(target.hp, 0)
  assert.equal(range.score, 1)
  assert.equal(scene.getObjectByName('missile'), undefined)
})

test('one collision damages Kestrel once, without damaging or scoring the dummy', async (t) => {
  const { range, advance, sim } = await setup(t)
  const disc = range.units[0]
  // Keep the overhead orb clear when the disc pushes the walker upward.
  range.units[2].route.y += 3
  range.reset()
  sim.x = disc.x
  sim.y = 6.5
  advance(2)
  assert.equal(disc.hp, disc.max)
  assert.equal(range.score, 0)
  assert.equal(sim.health, 90)
  assert.ok(sim.damageTime > 0)
  advance(75)
  assert.equal(sim.health, 90)
  assert.equal(sim.damageTime, 0)
  sim.x = 0
  advance(3)
  sim.x = disc.x
  advance(2)
  assert.equal(sim.health, 80)
  assert.equal(disc.hp, disc.max)
  sim.action('KeyR')
  assert.equal(sim.health, 100)
  assert.equal(sim.damageTime, 0)
})

test('flight buffer stays safe and fatal fuselage contact leaves the orb alive', async (t) => {
  const { range, advance, sim } = await setup(t)
  const orb = range.units[2]
  sim.enter('flight')
  sim.grounded = false
  sim.x = orb.x - 4.4
  sim.y = orb.y
  advance(2)
  assert.equal(sim.health, 100)
  sim.x = orb.x
  advance(2)
  assert.equal(sim.health, 90)
  assert.ok(sim.damageTime > 0)
  sim.x = 0
  advance(3)
  sim.health = 10
  sim.x = orb.x
  advance(2)
  assert.equal(sim.health, 0)
  assert.equal(sim.mode, 'broken')
  assert.equal(sim.launchHit, true)
  assert.ok(Number.isFinite(sim.launchFloor))
  assert.equal(range.score, 0)
  assert.equal(orb.hp, orb.max)
  advance(60)
  assert.ok(Number.isFinite(sim.y))
})

test('a running walker shoves a disc without crossing it or taking repeated damage', async (t) => {
  const { sim, range, advance } = await setup(t)
  const disc = range.units[0]
  sim.x = disc.x + 4
  sim.y = 6.5
  sim.dir = -1
  const start = disc.x
  for (let i = 0; i < 65; i++) {
    advance(1, null, { dx: -1, run: true })
    assert.ok(sim.x - disc.x >= 1.2 + disc.w - 0.015)
  }
  assert.ok(disc.x < start && disc.vx < 0)
  assert.equal(sim.health, 90)
  assert.equal(disc.hp, disc.max)
})

test('full-speed fuselage contact slows the aircraft and propels the orb forward', async (t) => {
  const { sim, range, advance } = await setup(t)
  const orb = range.units[2]
  sim.enter('flight')
  sim.grounded = false
  sim.x = orb.x - 5
  sim.y = orb.y - 0.32
  sim.vx = 20
  assert.ok(orb.vx < 0)
  for (let i = 0; i < 20; i++) {
    advance(1, null, { dx: 1 })
    assert.ok(orb.x - sim.x >= 3.13 + orb.w - 0.015)
  }
  assert.ok(sim.vx > 0 && sim.vx < 20)
  assert.ok(orb.vx > 10)
  assert.equal(sim.health, 90)
  assert.equal(orb.hp, orb.max)
})

test('an occupied respawn waits until Kestrel clears the patrol', async (t) => {
  const { sim, range, advance } = await setup(t)
  const disc = range.units[0]
  range.damage(disc, true)
  sim.x = disc.x
  sim.y = 6.5
  advance(1)
  disc.remaining = 0
  advance(2)
  assert.equal(disc.hp, 0)
  sim.x = 0
  advance(2)
  assert.equal(disc.hp, disc.max)
  assert.equal(sim.health, 100)
})

test('fatal walker collision uses the walker collapse', async (t) => {
  const { range, advance, sim } = await setup(t)
  sim.health = 5
  sim.x = range.units[0].x
  sim.y = 6.5
  advance(2)
  assert.equal(sim.health, 0)
  assert.equal(sim.mode, 'broken')
  assert.equal(sim.launchHit, false)
  assert.equal(range.score, 0)
})

test('coins, destruction awards and packs share a resettable score', async (t) => {
  const { scene, physics, sim } = await setup(t)
  const ammo = { ...ammoLimits }
  const rewards = []
  const supplies = createSupplies(scene, ammo, (x, y, label) => rewards.push(label))
  function visit(kind) {
    const item = supplies.items.find((o) => o.kind === kind)
    sim.mode = 'flight'
    sim.x = item.x
    sim.y = item.y
    supplies.step(1 / 120, sim)
    return item
  }
  visit('coin')
  visit('coin')
  assert.equal(supplies.score, 25)
  assert.equal(supplies.coins, 1)
  const range = createRange(scene, physics, supplies.kill)
  const tank = range.units.find((u) => u.kind === 'tank')
  range.damage(tank)
  assert.equal(supplies.score, 25)
  range.damage(tank, true)
  range.damage(tank, true)
  assert.equal(supplies.score, 325)
  assert.equal(rewards.length, 2)
  for (const kind of ['health', 'fuel', 'bullets', 'missiles']) assert.equal(visit(kind).wait, 0)
  sim.health = 40
  sim.fuel = 1
  ammo.bullets = 0
  ammo.missiles = 45
  const repair = visit('health')
  assert.equal(sim.health, 80)
  visit('fuel')
  visit('bullets')
  visit('missiles')
  assert.equal(sim.fuel, 15)
  assert.deepEqual(ammo, { bullets: 150, missiles: 50 })
  assert.equal(rewards.length, 6)
  assert.ok(repair.wait > 29)
  supplies.step(30, sim)
  assert.equal(repair.wait, 0)
  visit('health')
  assert.equal(sim.health, 100)
  supplies.reset()
  assert.equal(supplies.score, 0)
  assert.equal(supplies.coins, 0)
  assert.ok(supplies.items.every((o) => o.wait === 0))
})

test('both forms share limited ammo, stop at zero, and refill on restart', async (t) => {
  const { scene, physics } = await setup(t)
  const model = build(scene, () => {}, true)
  const guns = createWeapons(scene, model, physics, { burst() {} })
  const held = new Set(['Space', 'ControlLeft'])
  const pilot = { mode: 'walker', walkerYaw: 0 }
  model.pose(0, 0)
  guns.update(pilot, held, 0.4)
  assert.deepEqual(guns.ammo, { bullets: 498, missiles: 50 })
  model.pose(1, 0)
  model.root.position.y = 4
  pilot.mode = 'flight'
  pilot.heading = 0
  guns.update(pilot, held, 0.4)
  assert.deepEqual(guns.ammo, { bullets: 496, missiles: 49 })
  guns.ammo.bullets = 2
  guns.ammo.missiles = 1
  guns.update(pilot, held, 0.6)
  assert.deepEqual(guns.ammo, { bullets: 0, missiles: 0 })
  const count = physics.world.bodies.len()
  guns.update(pilot, held, 1)
  assert.equal(physics.world.bodies.len(), count)
  guns.reset()
  assert.deepEqual(guns.ammo, { bullets: 500, missiles: 50 })
})

test('bullets expire without impact and spent missiles coast into the floor', async (t) => {
  const { scene, physics, advance } = await setup(t)
  const rig = build(scene, () => {}, true)
  rig.pose(1, 0)
  rig.root.position.set(-15, 19, 0)
  const hits = []
  const guns = createWeapons(scene, rig, physics, { burst: (hit) => hits.push(hit) })
  guns.update({ mode: 'flight', heading: 0 }, new Set(['Space', 'ControlLeft']), 0.36)
  const missile = scene.getObjectByName('missile')
  const motor = missile.getObjectByName('motor')
  assert.ok(scene.getObjectByName('round'))
  advance(50, guns)
  assert.ok(!scene.getObjectByName('round'))
  assert.equal(hits.length, 0)
  assert.ok(motor.visible)
  advance(120, guns)
  assert.equal(motor.visible, false)
  assert.equal(scene.getObjectByName('missile'), missile)
  const { x, y } = missile.position
  advance(5, guns)
  assert.ok(missile.position.x > x && missile.position.y < y)
  advance(150, guns)
  assert.equal(scene.getObjectByName('missile'), undefined)
  assert.equal(hits.length, 1)
  assert.ok(Math.abs(hits[0].y) < 0.001)
})
