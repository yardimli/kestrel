import { after, test as run } from 'node:test'
import { createWeapons } from './weapons.js'
import { Box3, Scene, Vector3 } from 'three'
import { build } from './model.js'
import assert from 'node:assert/strict'
import { Arena, safeHeight, fatalHeight } from './arena.js'
import { width, roof } from './map.js'
import RAPIER from '@dimforge/rapier2d-compat'
import { createRapierWorld } from './rapier-world.js'

const rapier = await createRapierWorld()
after(() => rapier.free())
function test(name, scenario) {
  run('Rapier: ' + name, () => scenario(rapier))
}

test('gravity and traction tune the walker and survive restart', (physics) => {
  function measure(gravity, friction) {
    const a = new Arena(physics)
    a.gravity = gravity
    a.friction = friction
    a.action('KeyR')
    assert.equal(a.gravity, gravity)
    assert.equal(a.friction, friction)
    a.action('ArrowUp')
    tick(a, 3)
    const peak = a.peak
    tick(a, 2, 1, 0, true)
    const x = a.x
    tick(a, 2)
    assert.equal(a.gait.state, 'idle')
    return { peak, coast: a.x - x }
  }
  const low = measure(12, 0.2)
  const high = measure(36, 2)
  assert.ok(low.peak > 2 * high.peak)
  assert.ok(low.coast > high.coast)
})

run('Rapier world updates gravity, contact friction and the player hull', () => {
  const a = new Arena(rapier)
  a.gravity = 17
  a.friction = 0.5
  a.x = 8
  a.step(1 / 120)
  assert.equal(rapier.world.gravity.y, -17)
  rapier.world.forEachCollider((c) => assert.equal(c.friction(), 0.5))
  assert.equal(rapier.hull.translation().x, 8)
  assert.ok(Math.abs(rapier.hull.halfExtents().x - 1.65) < 0.001)
  a.action('KeyT')
  tick(a, 3.5)
  assert.ok(Math.abs(rapier.hull.halfExtents().x - 4.22) < 0.001)
})

run('Rapier integrates the jump, external impulses and gravity exactly once per tick', () => {
  const a = new Arena(rapier)
  const { player, world } = rapier
  assert.ok(player.isDynamic())
  a.action('ArrowUp')
  tick(a, 0.35)
  assert.ok(a.vy > 0)
  const start = player.linvel()
  player.applyImpulse({ x: 3 * player.mass(), y: 2 * player.mass() }, true)
  const before = world.step
  let steps = 0
  world.step = function (...args) {
    steps++
    return before.apply(this, args)
  }
  try {
    tick(a, 0.1)
    assert.equal(steps, 12)
    assert.equal(player.gravityScale(), 1)
    assert.ok(Math.abs(a.vy - (start.y + 2 - a.gravity * 0.1)) < tolerance)
    assert.ok(Math.abs(a.vx - 3) < tolerance)
    assert.equal(a.y, player.translation().y)
    assert.equal(a.x, player.translation().x)
  } finally {
    world.step = before
  }
})

run('native contact friction slows a sliding dynamic body on the hangar floor', () => {
  const { world } = rapier
  function slide(friction) {
    rapier.configure(24, friction)
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(-20, 0.51).setLinvel(8, 0).lockRotations(),
    )
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.5, 0.5).setFriction(0.5), body)
    try {
      for (let i = 0; i < 120; i++) world.step()
      assert.ok(Math.abs(body.translation().y - 0.5) < 0.01)
      return body.translation().x + 20
    } finally {
      world.removeRigidBody(body)
    }
  }
  assert.ok(slide(0.2) > slide(2) + 1)
})

// Rapier uses float32 for world coordinates and velocities. Allow less
// than a millimetre of accumulated drift across multi-step comparisons.
const tolerance = 0.0005
const tick = (a, seconds, dx = 0, dy = 0, run = false) => {
  for (let i = 0; i < Math.round(120 * seconds); i++) a.step(1 / 120, { dx, dy, run })
}
function fly(physics) {
  const a = new Arena(physics)
  a.action('KeyT')
  tick(a, 3.4)
  assert.equal(a.mode, 'flight')
  return a
}
test('touchdown keeps the airborne bend, compresses once and rises smoothly', (physics) => {
  const a = new Arena(physics)
  a.action('ArrowUp')
  tick(a, 0.4)
  let before
  while (!a.grounded && a.age < 2) {
    before = a.landingDip
    tick(a, 1 / 120)
  }
  assert.ok(before > 0.13)
  assert.equal(a.landingDip, before)
  const dips = [before]
  for (let i = 0; i < 56; i++) {
    tick(a, 1 / 120)
    dips.push(a.landingDip)
  }
  const peak = dips.indexOf(Math.max(...dips))
  assert.ok(dips[peak] > 0.4)
  for (let i = 1; i < dips.length; i++)
    assert.ok(i <= peak ? dips[i] >= dips[i - 1] : dips[i] <= dips[i - 1])
  assert.equal(dips.at(-1), 0)
})

test('a second jump reverses the current landing bend without a neutral frame', (physics) => {
  for (const speed of [0, 1, 2])
    for (const delay of [0, 0.06, 0.13, 0.21, 0.35, 0.42]) {
      const a = new Arena(physics)
      if (speed) tick(a, 0.8, 1, 0, speed === 2)
      a.action('ArrowUp')
      tick(a, 0.4)
      while (!a.grounded && a.age < 3) tick(a, 1 / 120)
      tick(a, delay)
      const dip = a.landingDip
      assert.ok(dip > 0)
      a.action('ArrowUp')
      assert.ok(Math.abs(a.jumpDip + a.landingDip - dip) < 1e-6)
      let last = dip
      for (let i = 0; i < 18; i++) {
        tick(a, 1 / 120)
        assert.ok(a.jumpDip >= last - 1e-6)
        last = a.jumpDip
      }
      tick(a, 0.1)
      assert.ok(a.jumping && a.vy > 0)
    }
})

test('transition from a loaded pose keeps both boots on the ground', (physics) => {
  const rig = build(new Scene(), () => {})
  const boots = rig.root.getObjectsByProperty('name', 'boot')
  rig.walker(0, 0, 0, 0, { dip: 0.42, pitch: 0.1 })
  const starts = boots.map((boot) => boot.parent.rotation.z)
  const from = rig.captureWalker(0)
  for (let i = 0; i <= 10; i++) {
    rig.pose(0.17, 0)
    from(i / 10, true)
    boots.forEach((boot, j) => {
      assert.ok(Math.abs(boot.getWorldPosition(new Vector3()).y - 0.28) < 1e-5)
      if (i === 0) assert.ok(Math.abs(boot.parent.rotation.z - starts[j]) < 1e-6)
      assert.ok(boot.parent.rotation.z <= starts[j] + 1e-6)
    })
  }
})

test('ground launch crests, falls through assembly and catches above each deck', (physics) => {
  for (const [x, floor] of [[0, 0], [220, 47]]) {
    const a = new Arena(physics)
    a.x = x
    a.y = floor
    a.action('KeyT')
    tick(a, 1.05)
    const peak = a.y
    assert.ok(peak > floor + 5.8 && peak <= roof - 2.8)
    // Compare against the previous free fall at equal points on the arc.
    const speed = a.vy
    tick(a, 0.4)
    assert.ok(a.vy < 0 && a.rpm === 0)
    assert.ok(Math.abs(a.vy - (speed * 2 - 24 * 0.2) / 2) < tolerance)
    tick(a, 0.4)
    assert.ok(a.rpm > 0 && a.vy < 0 && a.y < peak - 1)
    const falling = a.vy
    tick(a, 0.4)
    assert.ok(a.vy > falling && a.vy < 0)
    while (a.mode === 'launch') tick(a, 1 / 120)
    assert.equal(a.mode, 'flight')
    assert.ok(a.y > floor + 2 && a.vy < 0)
    const catchHeight = a.y
    tick(a, 0.04)
    assert.ok(a.y < catchHeight)
    tick(a, 0.7)
    assert.equal(a.health, 100)
    assert.ok(Math.abs(a.y - floor - 4.45) < tolerance)
  }
})

test('planned takeoffs clear the runway and decks at both gravity limits', (physics) => {
  for (const gravity of [12, 36]) {
    for (const [x, y] of [[0, 0], [40, 6.5], [220, 47]]) {
      const a = new Arena(physics)
      Object.assign(a, { x, y, gravity })
      a.action('KeyT')
      tick(a, 3.6)
      assert.equal(a.mode, 'flight')
      assert.equal(a.health, 100)
      assert.ok(Math.abs(a.y - y - 4.45) < tolerance)
    }
  }
})

test('only walker-to-flight requires a ten percent reserve', (physics) => {
  for (const grounded of [true, false]) {
    const a = new Arena(physics)
    Object.assign(a, { grounded, y: grounded ? 0 : 32, vy: grounded ? 0 : -12, fuel: 1.499 })
    a.action('KeyT')
    assert.equal(a.mode, 'walker')
    assert.equal(a.launchBrake, null)
    assert.match(a.notice, /10%/)
    a.fuel = 1.5
    a.action('KeyT')
    if (!grounded) {
      assert.ok(a.jet && a.launchBrake)
      for (let i = 0; i < 60 && a.launchBrake; i++) {
        assert.ok(a.jet && a.mode === 'walker')
        const speed = a.vy
        tick(a, 1 / 120)
        assert.ok(a.vy >= speed && a.vy <= 0)
      }
      assert.equal(a.vy, 0)
      assert.ok(!a.jet && a.fuel < 1.5)
      tick(a, 1 / 120)
      assert.ok(a.vy < 0 && a.vy > -0.1)
    }
    assert.equal(a.mode, 'launch')
    tick(a, 3)
    assert.equal(a.mode, 'flight')
    a.fuel = 0
    a.action('KeyT')
    assert.equal(a.mode, 'return')
  }
})

test('a mid-fold hit bounces clear and damages the hull just once', (physics) => {
  const a = new Arena(physics)
  const hits = []
  Object.assign(a, { grounded: false, x: -40, y: 10.5, vy: -6, onImpact: hit => hits.push(hit) })
  a.action('KeyT')
  for (let i = 0; i < 360 && !hits.length; i++) tick(a, 1 / 120)
  assert.equal(hits.length, 1)
  assert.equal(hits[0].y, 6.5)
  assert.ok(a.launchProgress > 0.6 && a.launchProgress < 1 && a.vy > 0)
  const contact = a.y
  tick(a, 0.2)
  assert.ok(a.y > contact + 0.6)
  tick(a, 2)
  assert.equal(hits.length, 1)
  assert.ok(a.mode === 'flight' && a.health < 100)
})

run('Rapier sweeps the rotor span during braking, assembly and rebound', () => {
  const a = new Arena(rapier)
  Object.assign(a, { grounded: false, x: 40, y: 10.5, vy: -6 })
  const cast = rapier.world.castShape
  let casts = 0
  rapier.world.castShape = function (...args) {
    if (args[2].y < 0) casts++
    return cast.apply(this, args)
  }
  try {
    a.action('KeyT')
    for (let i = 0; i < 480 && a.mode !== 'flight'; i++) {
      const before = casts
      tick(a, 1 / 120)
      assert.ok(casts > before)
      assert.ok(Math.abs(rapier.hull.translation().y - a.collisionBox.y) < 1e-4)
    }
    assert.ok(a.launchHit && a.mode === 'flight')
  } finally {
    rapier.world.castShape = cast
  }
})

test('air launch brakes a fall and preserves an existing jetpack ascent', (physics) => {
  for (const velocity of [9, -8]) {
    const a = new Arena(physics)
    Object.assign(a, { grounded: false, jet: velocity > 0, y: 34, vy: velocity })
    a.action('KeyT')
    assert.equal(a.vy, velocity)
    const height = a.y
    tick(a, 0.1)
    assert.ok((a.y - height) * velocity > 0 && a.vy * velocity > 0)
    if (velocity < 0) assert.ok(a.vy > velocity)
    tick(a, 0.65)
    assert.ok(a.vy < 0 && a.mode === 'launch')
    while (a.mode === 'launch') {
      const speed = a.vy
      tick(a, 1 / 120)
      assert.ok(Math.abs(a.vy - speed) < 1)
    }
    assert.equal(a.mode, 'flight')
    assert.ok(a.vy < 0)
    const catchHeight = a.y
    tick(a, 0.5)
    assert.ok(a.y < catchHeight && a.vy === 0)
    assert.equal(a.health, 100)
  }
})

test('a late air launch hits once, finishes folding on deck and respects lethal damage', (physics) => {
  const model = build(new Scene(), () => {}, true)
  for (const health of [100, 1]) {
    const a = new Arena(physics)
    const hits = []
    Object.assign(a, { x: 40, y: 7, grounded: false, vy: -8, health, onImpact: hit => hits.push(hit) })
    a.action('KeyT')
    tick(a, 0.1)
    assert.ok(a.launchHit && a.mode === 'launch' && a.health < health)
    const remaining = a.health
    while (a.mode === 'launch') {
      if (health === 100) {
        model.pose(a.launchProgress, 0)
        model.root.position.y = a.y
        model.root.updateMatrixWorld(true)
        const box = new Box3()
        model.root.traverseVisible(part => {
          if (part.isMesh) box.expandByObject(part, true)
        })
        assert.ok(box.min.y >= 6.499, 'deck penetration at ' + a.launchProgress)
      }
      tick(a, 1 / 120)
    }
    assert.equal(hits.length, 1)
    assert.equal(hits[0].y, 6.5)
    assert.equal(a.health, remaining)
    assert.equal(a.mode, health === 100 ? 'flight' : 'broken')
    tick(a, 0.5)
    assert.equal(a.x, 40)
    if (health === 100) assert.ok(a.y >= 8.5)
  }
})

test('landing and returning retain current hover motion and fade it out', (physics) => {
  for (const key of ['KeyL', 'KeyT']) {
    const a = fly(physics)
    a.down = true
    a.gear = 1
    const weight = a.hoverWeight
    a.action(key)
    assert.equal(a.hoverWeight, weight)
    tick(a, 0.16)
    assert.ok(a.hoverWeight > 0 && a.hoverWeight < weight)
    tick(a, 0.18)
    assert.equal(a.hoverWeight, 0)
  }
})

test('jump only takes off once, and either wall can be climbed', (physics) => {
  for (const dir of [1, -1]) {
    const a = new Arena(physics)
    a.action('ArrowUp')
    tick(a, 0.25)
    const speed = a.vy
    a.action('ArrowUp')
    assert.equal(a.vy, speed)
    tick(a, 1.2)
    assert.ok(a.grounded)
    tick(a, 5, dir, 0, true)
    assert.ok(Math.abs(a.x) < 26.35 && Math.abs(a.x) >= 26.05 - 1e-6)
    a.action('KeyT')
    assert.equal(a.mode, 'walker')
    a.action('ArrowUp')
    tick(a, 1.16, dir)
    assert.equal(a.mode, 'climb')
    tick(a, 1.1)
    assert.equal(a.y, 6.5)
    assert.ok(a.grounded)
  }
})
test('flight reaches 20 m/s in one second then glides twice the former distance', (physics) => {
  for (const dir of [-1, 1]) {
    const a = fly(physics)
    tick(a, 0.5, dir)
    assert.ok(Math.abs(a.vx - dir * 10) < tolerance)
    tick(a, 0.5, dir)
    assert.ok(Math.abs(a.vx - dir * 20) < tolerance)
    const start = a.x
    tick(a, 86 / 120)
    assert.equal(a.vx, 0)
    assert.ok(Math.abs((a.x - start) * dir - 7.14) < 0.09)
    const stop = a.x
    tick(a, 0.25)
    assert.ok(a.vx * dir < 0 && (a.x - stop) * dir < 0)
    tick(a, 0.25)
    const back = a.x
    tick(a, 0.2)
    assert.ok(a.vx * dir > 0 && (a.x - back) * dir > 0)
    tick(a, 0.25)
    assert.equal(a.vx, 0)
    assert.ok((stop - a.x) * dir > 0 && (a.x - back) * dir > 0)
  }
})

test('flight corrections respect wind drift and new steering cancels the rebound', (physics) => {
  const a = fly(physics)
  a.wind = 2
  tick(a, 0.65, 1)
  tick(a, 0.6)
  assert.ok(a.vx < a.wind)
  const before = a.vx
  tick(a, 1 / 120, 1)
  assert.ok(a.vx > before)
  tick(a, 2)
  assert.equal(a.vx, a.wind)
})

test('climb and descent coast to hover in 0.7 seconds', (physics) => {
  for (const dir of [-1, 1]) {
    const a = fly(physics)
    a.y = 25
    tick(a, 0.6, 0, dir)
    assert.ok(Math.abs(a.vy - dir * 11.1) < tolerance)
    const start = a.y
    tick(a, 0.35)
    assert.ok(Math.abs(a.vy - dir * 5.55) < tolerance)
    tick(a, 0.35)
    assert.ok(Math.abs(a.vy) < 1e-6)
    assert.ok(Math.abs((a.y - start) * dir - 3.885) < 0.05)
  }
})

test('wind drifts, reverse pitches tail down and a held reverse turns', (physics) => {
  const a = fly(physics)
  a.wind = 3
  tick(a, 0.65)
  assert.ok(a.x > 1)
  a.wind = 0
  tick(a, 0.55, -1)
  assert.equal(a.dir, 1)
  assert.ok(a.tilt > 0)
  tick(a, 0.65, -1)
  assert.equal(a.dir, -1)
  assert.ok(a.tilt < 0)
})
test('flight envelope clears walls, roof, ledges and floor', (physics) => {
  const a = fly(physics)
  tick(a, 4, 1)
  assert.ok(a.x < 24)
  tick(a, 9, 0, 1)
  assert.ok(a.y <= roof - 2.8)
  assert.equal(a.rpm, 20)
  tick(a, 25, 1)
  assert.ok(a.x <= width - 4 && a.x > width - 7)
  tick(a, 4, 0, -1)
  assert.equal(a.y, 49)
  a.action('KeyT')
  tick(a, 3)
  assert.ok(a.grounded)
  assert.equal(a.y, 47)
  assert.equal(a.health, 100)
})
test('deck underside stops both rotor and walker', (physics) => {
  const a = fly(physics)
  // Coast into the gap above the first deck and below the second.
  tick(a, 0.4, 0, 1)
  tick(a, 4, 1)
  assert.ok(a.x > 60)
  tick(a, 2, 0, 1)
  assert.ok(a.y <= 10.8)
  a.action('KeyT')
  tick(a, 3)
  assert.equal(a.y, 0)
  a.action('ArrowUp')
  tick(a, 0.6)
  assert.ok(a.y < 4)
})
test('landing locks gear and transformation through rotor stop and restart', (physics) => {
  const a = fly(physics)
  a.action('KeyL')
  assert.equal(a.mode, 'landing')
  assert.ok(a.down)
  tick(a, 0.3)
  assert.ok(a.gear > 0 && a.gear < 1)
  tick(a, 4)
  assert.equal(a.gear, 1)
  assert.equal(a.mode, 'parked')
  assert.equal(a.rpm, 0)
  a.action('KeyD')
  a.action('KeyT')
  assert.ok(a.down)
  assert.equal(a.mode, 'parked')
  a.action('KeyL')
  tick(a, 3)
  assert.equal(a.mode, 'flight')
  assert.equal(a.rpm, 20)
})
test('forearm guns follow the walker in both directions and close after a burst', (physics) => {
  const scene = new Scene()
  const rig = build(scene, () => {}, true)
  const weapons = createWeapons(scene, rig, physics, { burst() {} })
  const held = new Set(['Space'])
  for (const dir of [1, -1]) {
    const walkerYaw = dir === 1 ? 0 : Math.PI
    const pilot = { mode: 'walker', walkerYaw }
    function pose(keys, dt) {
      rig.pose(0, 0)
      rig.root.rotation.y = walkerYaw
      weapons.update(pilot, keys, dt)
    }
    pose(held, 0.1)
    for (const j of rig.joints)
      assert.ok(j.armLight.parent.position.y > 0.15)
    pose(held, 0.24)
    for(const j of rig.joints){
      assert.ok(j.arm.getObjectByName('walker-sleeve').visible)
      assert.ok(Math.abs(j.arm.getObjectByName('muzzle-sleeve').position.x-.74)<.001)
    }
    const shots = scene.children.filter(o => o.name === 'round')
    assert.equal(shots.length, 2)
    for (const shot of shots) assert.ok(dir * (shot.position.x - rig.root.position.x) > 2.5)
    pose(new Set(), 0.6)
    assert.ok(rig.joints.every(j => j.arm.getObjectByName('telescoping-gun').visible))
    pose(new Set(), 0.8)
    assert.ok(rig.joints.every(j => !j.arm.getObjectByName('telescoping-gun').visible))
    weapons.reset()
  }
})

test('a tapped salvo launches two level rounds and a falling missile, then stows', (physics) => {
  const sim = new Arena(physics)
  const scene = new Scene()
  const rig = build(scene, () => {}, true)
  rig.pose(1, 0)
  // Keep the wall inside the finite gun range.
  rig.root.position.set(4, 5, 0)
  const impacts = []
  const weapons = createWeapons(scene, rig, physics, { burst: hit => impacts.push(hit) })
  const pilot = { mode: 'flight', heading: 0 }
  const held = new Set()
  const count = physics.world.bodies.len()
  function advance(n) {
    for (let i = 0; i < n; i++) {
      sim.step(1 / 120)
      weapons.step(1 / 120)
      weapons.update(pilot, held, 1 / 120)
    }
  }
  weapons.press('Space', 'flight')
  weapons.press('ControlRight', 'flight')
  advance(50)
  for(const j of rig.joints){
    assert.equal(j.arm.getObjectByName('walker-sleeve').visible,false)
    assert.ok(Math.abs(j.arm.getObjectByName('muzzle-sleeve').position.x-.38)<.02)
  }
  assert.equal(physics.world.bodies.len(), count + 3)
  const rounds = scene.children.filter(m => m.name === 'round' || m.name === 'missile')
  assert.ok(rounds[0].position.z * rounds[1].position.z < 0)
  const rocket = rounds[2]
  const y = rocket.position.y
  advance(10)
  const drop = y - rocket.position.y
  advance(10)
  assert.ok(drop > 0 && y - rocket.position.y > 2 * drop)
  advance(60)
  assert.equal(impacts.length, 3)
  assert.equal(impacts.filter(hit => Math.abs(hit.x - 28) < 0.001 && hit.nx < 0).length, 2)
  assert.ok(impacts.some(hit => Math.abs(hit.y) < 0.001 && hit.ny > 0))
  assert.equal(physics.world.bodies.len(), count)
  const pods = scene.getObjectByName('flight-weapons')
  assert.ok(pods.visible)
  advance(80)
  assert.ok(pods.visible)
  assert.ok(rig.joints.every(j => !j.arm.getObjectByName('telescoping-gun').visible))
  held.add('Space')
  advance(67)
  assert.ok(physics.world.bodies.len() >= count + 4)
  weapons.reset()
  assert.equal(physics.world.bodies.len(), count)
})

test('safe, damaging, cumulative and fatal falls, followed by restart', (physics) => {
  const a = fly(physics)
  function drop(y) {
    a.y = y
    a.action('KeyT')
    tick(a, 4)
  }
  drop(safeHeight)
  assert.equal(a.health, 100)
  a.action('KeyT')
  tick(a, 3.4)
  drop(14)
  assert.ok(a.health > 0 && a.health < 100)
  a.action('KeyT')
  tick(a, 3.4)
  drop(14)
  assert.equal(a.mode, 'broken')
  a.action('KeyR')
  assert.equal(a.health, 100)
  a.action('KeyT')
  tick(a, 3.4)
  drop(fatalHeight)
  assert.equal(a.health, 0)
})
test('changing response alters acceleration and braking while speed settles', (physics) => {
  const a = new Arena(physics),
    b = new Arena(physics)
  a.response = 0.6
  b.response = 2
  tick(a, 0.5, 1)
  tick(b, 0.5, 1)
  assert.ok(b.x > a.x)
  tick(a, 1.3, 1)
  tick(b, 1.3, 1)
  assert.ok(Math.abs(a.vx - 3.3) < 0.01 && Math.abs(b.vx - 3.3) < 0.01)
  tick(a, 0.8)
  tick(b, 0.8)
  assert.equal(b.gait.state, 'idle')
})

test('jump crouches on planted boots, ignores repeated presses and extends into liftoff', (physics) => {
  const a = new Arena(physics)
  a.action('ArrowUp')
  tick(a, 0.14)
  assert.ok(a.grounded && a.jumpDip > 0.5)
  a.action('ArrowUp')
  tick(a, 0.07)
  assert.ok(a.grounded && a.jumpDip < 0.04)
  tick(a, 0.02)
  assert.ok(!a.grounded && a.vy > 12 && a.y > 0)
})

test('only runs longer than a second extend the full stopping distance by 30%', (physics) => {
  for (const dir of [-1, 1])
    for (const ticks of [90, 120, 121, 130, 155, 175]) {
      const a = new Arena(physics)
      a.dir = dir
      tick(a, ticks / 120, dir, 0, true)
      const start = a.x
      const g = a.gait
      const ordinary = (g.progress === 1 ? 0 : g.distance - g.travel) + g.nextReach
      tick(a, 1)
      assert.equal(a.gait.state, 'idle')
      const ratio = dir * (a.x - start) / ordinary
      assert.ok(Math.abs(ratio - (ticks > 120 ? 1.3 : 1)) < tolerance)
    }
})

test('support boot stays fixed through push-off, cruising and non-sliding braking', (physics) => {
  const rig = build(new Scene(), () => {})
  const feet = rig.root.getObjectsByProperty('name', 'boot')
  for (const run of [false, true]) {
    const a = new Arena(physics)
    let side, anchor
    for (let i = 0; i < 260; i++) {
      const last = a.x
      a.step(1 / 120, { dx: i < 120 ? 1 : 0, run })
      const g = a.gait
      rig.walker(0, g.phase, g.stride, g.run, g)
      rig.root.position.x = a.x
      const boot = feet.map((f) => f.getWorldPosition(new Vector3())).find((p) => p.z * g.side > 0)
      if (side !== g.side) {
        side = g.side
        anchor = boot.x
      }
      assert.ok(Math.abs(boot.x - anchor) < tolerance)
      assert.ok(Math.abs(boot.y - 0.28) < 1e-5)
      if (g.stride > 0.001 && g.progress < 0.99999) assert.ok(a.x > last)
    }
    assert.equal(a.gait.state, 'idle')
    assert.equal(a.vx, 0)
  }
})
test('held reversals exchange pivot feet and continue the stride without standing idle', (physics) => {
  for (const run of [false, true]) {
    const a = new Arena(physics)
    tick(a, 0.85, 1, 0, run)
    for (const dir of [-1, 1]) {
      const sides = new Set()
      for (let i = 0; i < 96; i++) {
        a.step(1 / 120, { dx: dir, run })
        assert.notEqual(a.gait.state, 'idle')
        assert.ok(a.gait.stride > 0.85)
        if (a.gait.state === 'turning' && a.gait.progress > 0.25 && a.gait.progress < 0.75)
          sides.add(a.gait.side)
      }
      assert.equal(sides.size, 2)
      assert.equal(a.dir, dir)
      assert.ok(a.vx * dir > 0)
    }
  }
})

test('ground ends at the drawn lip and side clearance never teleports a falling walker', (physics) => {
  for (const dir of [1, -1])
    for (const [edge, top] of [
      [28, 6.5],
      [60, 15],
      [96, 23],
      [132, 31],
      [168, 39],
      [204, 47],
    ]) {
      const a = new Arena(physics)
      a.x = dir * (edge + 1.95)
      a.y = top
      a.dir = -dir
      let crossed = false
      for (let i = 0; i < 180; i++) {
        const x = a.x
        a.step(1 / 120, { dx: -dir })
        assert.ok(Math.abs(a.x - x) < 0.06)
        if (dir * a.x <= edge) {
          assert.ok(!a.grounded && a.y < top)
          crossed = true
          if (a.y < top - 1) break
        }
      }
      assert.ok(crossed)
    }
})

test('all six ledges are targeted during compression and caught while rising', (physics) => {
  for (const dir of [1, -1])
    for (const [edge, base, top] of [
      [28, 0, 6.5],
      [60, 6.5, 15],
      [96, 15, 23],
      [132, 23, 31],
      [168, 31, 39],
      [204, 39, 47],
    ]) {
      const a = new Arena(physics)
      a.dir = dir
      a.x = dir * (edge - 1.65)
      a.y = base
      a.action('ArrowUp')
      tick(a, 0.15)
      assert.equal(a.grab.edge, dir * edge)
      assert.ok(a.jumpDip > 0.48)
      while (a.mode === 'walker' && a.age < 1) {
        assert.ok(a.vy >= 0)
        a.step(1 / 120)
      }
      assert.equal(a.mode, 'climb')
      tick(a, 1.1)
      assert.ok(a.grounded && a.y === top && dir * a.x > edge)
    }
})
test('flight sparks fire once per impact, at the wall or ceiling beyond the buffer', (physics) => {
  for (const dir of [-1, 1]) {
    const a = fly(physics),
      hits = []
    a.onImpact = (hit) => hits.push(hit)
    tick(a, 4, dir)
    assert.equal(hits.length, 1)
    assert.equal(hits[0].x, dir * 28)
    assert.equal(hits[0].nx, -dir)
    tick(a, 0.45, -dir)
    tick(a, 2, dir)
    assert.equal(hits.length, 2)
    tick(a, 9, 0, 1)
    assert.equal(hits.length, 3)
    assert.equal(hits[2].y, roof)
    assert.equal(hits[2].ny, -1)
    assert.equal(a.health, 100)
  }
})
test('walker and post-transform drops play one cue matching actual damage', (physics) => {
  for (const returning of [false, true]) {
    for (const height of [5, 13, 19]) {
      const a = returning ? fly(physics) : new Arena(physics)
      const cues = []
      a.onWalkerCue = name => cues.push(name)
      a.y = a.peak = height
      a.grounded = false
      if (returning) a.action('KeyT')
      tick(a, 4)
      assert.equal(a.health < 100, height > safeHeight)
      assert.deepEqual(cues, [height > safeHeight ? 'crash' : 'land'])
    }
  }
})

test('jump and climb cues follow push-off and grip without a false landing', (physics) => {
  const a = new Arena(physics)
  const cues = []
  a.onWalkerCue = name => cues.push(name)
  a.action('ArrowUp')
  tick(a, 0.15)
  assert.deepEqual(cues, [])
  tick(a, 2)
  assert.deepEqual(cues, ['jump', 'land'])
  a.action('KeyR')
  a.x = 26.25
  a.action('ArrowUp')
  tick(a, 3)
  assert.deepEqual(cues, ['jump', 'land', 'jump', 'climb'])
})

test('walker sparks occur only at damaging touchdowns', (physics) => {
  const a = new Arena(physics),
    hits = []
  a.onImpact = (hit) => hits.push(hit)
  a.action('ArrowUp')
  tick(a, 2)
  assert.equal(hits.length, 0)
  a.x = 40
  a.grounded = false
  a.y = a.peak = 19
  tick(a, 2)
  assert.equal(hits.length, 1)
  assert.equal(hits[0].y, 6.5)
  assert.equal(hits[0].x, 40)
  assert.equal(hits[0].ny, 1)
  assert.ok(a.health < 100)
})
test('helicopter heading, pitch and position stay continuous through both reversals', (physics) => {
  for (const dir of [1, -1]) {
    const a = fly(physics)
    a.dir = dir
    a.x = dir * 7
    for (let i = 0; i < 160; i++) {
      const { x, heading, tilt } = a
      tick(a, 1 / 120, -dir)
      assert.ok(Math.abs(a.heading - heading) < 0.09)
      if (Math.abs(a.turn - 0.23) < 0.005) {
        const noseZ = -Math.sin(a.heading)
        assert.ok(noseZ * dir < -0.99)
      }
      assert.ok(Math.abs(a.tilt - tilt) < 0.006)
      assert.ok((a.x - x) * dir < 0 && Math.abs(a.x - x) <= 20 / 120 + tolerance)
    }
    assert.equal(a.dir, -dir)
    assert.equal(a.turn, 0)
    assert.ok(a.tilt < 0)
  }
})

test('kneeling reverses smoothly and stands before moving, jumping or launching', (physics) => {
  for (const action of ['walk', 'run', 'ArrowUp', 'KeyT', 'KeyK']) {
    const a = new Arena(physics)
    a.action('KeyK')
    tick(a, 0.6)
    assert.equal(a.knee, 1)
    const dx = action === 'walk' || action === 'run' ? 1 : 0
    if (!dx) a.action(action)
    tick(a, 0.17, dx, 0, action === 'run')
    assert.ok(a.knee > 0 && a.knee < 1)
    assert.equal(a.mode, 'walker')
    assert.equal(a.x, 0)
    assert.equal(a.gait.state, 'idle')
    tick(a, 0.5, dx, 0, action === 'run')
    assert.equal(a.knee, 0)
    if (dx) assert.ok(a.x > 0)
    if (action === 'KeyT') assert.equal(a.mode, 'launch')
    if (action === 'ArrowUp') assert.ok(a.jumping)
  }
})

test('open jumps keep the arms below the overhead reach', (physics) => {
  const a = new Arena(physics)
  a.action('ArrowUp')
  tick(a, 0.17)
  assert.ok(a.grounded && a.jumpReach === 0 && !a.grab)
  tick(a, 0.48)
  assert.ok(a.vy > 0 && a.jumpReach === 0)
  tick(a, 0.42)
  assert.ok(a.vy < 0 && a.jumpReach === 0)
  tick(a, 0.45)
  assert.ok(a.grounded && a.jumpReach === 0)
})
test('10.8 m is safe and 16.2 m is fatal at full integrity', (physics) => {
  for (const [height, health] of [
    [10.8, 100],
    [10.81, 99],
    [16.19, 1],
    [16.2, 0],
  ]) {
    const a = new Arena(physics)
    a.grounded = false
    a.y = a.peak = height
    tick(a, 2)
    assert.equal(a.health, health)
  }
})

test('directional launch accepts either key order but arrows turn without changing momentum', (physics) => {
  for (const dir of [-1, 1]) {
    for (const order of ['arrow first', 'space first', 'vertical']) {
      const a = new Arena(physics)
      a.action('ArrowUp', order === 'arrow first' ? dir : 0)
      tick(a, 0.05, order === 'space first' ? dir : 0)
      tick(a, 0.23)
      assert.ok(a.jumping)
      const x = a.x
      const speed = order === 'vertical' ? 0 : dir * 3.3
      tick(a, 0.4, -dir, 0, true)
      assert.ok(Math.abs(a.x - x - 0.4 * speed) < tolerance)
      assert.equal(a.vx, Math.fround(speed))
      assert.equal(a.dir, -dir)
      assert.equal(Math.round(Math.cos(a.walkerYaw)), -dir)
    }
  }
})
test('turning away from a ledge cancels the catch without steering the jump', (physics) => {
  for (const dir of [-1, 1]) {
    const a = new Arena(physics)
    a.dir = dir
    tick(a, 0.75, dir, 0, true)
    a.action('ArrowUp')
    tick(a, 0.26)
    const vx = a.vx
    tick(a, 0.14, -dir)
    assert.ok(Math.abs(Math.cos(a.walkerYaw)) < 0.04)
    assert.equal(a.vx, vx)
    tick(a, 1)
    assert.ok(a.grounded && a.dir === -dir && a.y === 0)
  }
})

test('walk and run off every deck with a fresh fall clock and no airborne steps', (physics) => {
  for (const dir of [-1, 1])
    for (const run of [false, true])
      for (const [edge, top, floor] of [
        [28, 6.5, 0],
        [60, 15, 6.5],
        [96, 23, 15],
        [132, 31, 23],
        [168, 39, 31],
        [204, 47, 39],
      ]) {
        const a = new Arena(physics)
        a.x = -dir * (edge + 4)
        a.y = top
        a.dir = dir
        let frames = 0
        for (let i = 0; i < 400; i++) {
          const { x, y, gait } = a
          const phase = gait.phase
          tick(a, 1 / 120, dir, 0, run)
          assert.ok(Math.abs(a.y - y) < 0.18)
          assert.ok(Math.abs(a.x - x) < 0.08)
          if (!a.grounded) {
            if (frames++ < 25) {
              assert.equal(a.gait, gait)
              if (frames > 1) assert.equal(a.gait.phase, phase)
              assert.equal(a.walkedOff, true)
              assert.ok(Math.abs(a.airTime - frames / 120) < 1e-6)
            }
          } else if (frames) break
        }
        assert.ok(frames > 80 && a.grounded && a.y === floor)
        assert.equal(a.walkedOff, false)
      }
})

test('walking and running preserve horizontal launch velocity on key release', (physics) => {
  for (const run of [false, true]) {
    const a = new Arena(physics)
    tick(a, 0.72, 1, 0, run)
    const vx = a.vx
    a.action('ArrowUp')
    tick(a, 0.55)
    assert.ok(a.jumping && vx > 3)
    assert.equal(a.vx, vx)
    tick(a, 0.15, -1)
    assert.equal(a.vx, vx)
  }
})
test('moving jump keeps every step of horizontal travel through the crouch and liftoff', (physics) => {
  for (const dir of [-1, 1])
    for (const run of [false, true])
      for (const held of [false, true]) {
        const a = new Arena(physics)
        a.dir = dir
        tick(a, 0.78, dir, 0, run)
        const { vx, x } = a
        a.action('ArrowUp')
        for (let i = 1; i <= 42; i++) {
          tick(a, 1 / 120, held ? dir : 0, 0, run)
          assert.equal(a.vx, vx)
          assert.ok(Math.abs(a.x - x - (vx * i) / 120) < tolerance)
        }
        assert.ok(a.jumping)
      }
})
test('both boots stay planted through moving jump compression and runs lean farther', (physics) => {
  const rig = build(new Scene(), () => {})
  const boots = rig.root.getObjectsByProperty('name', 'boot')
  const lean = []
  for (const run of [false, true]) {
    const a = new Arena(physics)
    tick(a, 0.75, 1, 0, run)
    a.action('ArrowUp')
    tick(a, 0.075, 1, 0, run)
    let anchors, startHeight
    for (let i = 0; i < 17; i++) {
      const g = a.gait
      rig.walker(0, g.phase, g.stride, g.run, {
        ...g,
        jump: a.jumpPose,
        dip: a.jumpDip,
        pitch: a.jumpDip * 0.25,
      })
      rig.root.position.x = a.x
      const points = boots.map((b) => b.getWorldPosition(new Vector3()))
      anchors ??= points
      startHeight ??= rig.root.position.y
      points.forEach((p, j) => {
        assert.ok(Math.abs(p.y - 0.28) < 1e-5)
        assert.ok(Math.abs(p.x - anchors[j].x) < 1e-5)
      })
      if (i === 9) {
        assert.ok(rig.root.position.y < startHeight - 0.25)
        lean.push(rig.root.getObjectByName('helmet').getWorldPosition(new Vector3()).x - a.x)
      }
      tick(a, 1 / 120, 1, 0, run)
    }
    tick(a, 0.1)
    assert.ok(a.jumping && a.jumpPose.lift > 0)
  }
  assert.ok(lean[1] > lean[0] + 0.1)
})
test('moving jumps carry the stride past takeoff and never grab a lip', (physics) => {
  for (const dir of [-1, 1])
    for (const run of [false, true]) {
      const a = new Arena(physics)
      a.dir = dir
      a.x = dir * (28 - (run ? 10 : 4))
      tick(a, 0.75, dir, 0, run)
      const lead = -a.gait.side
      a.action('ArrowUp')
      tick(a, 0.7)
      assert.equal(a.jumpPose.lead, lead)
      assert.ok(a.jumpPose.tuck > 0.9 && !a.jumpReach)
      tick(a, 1)
      assert.ok(a.grounded && a.y === 0 && a.mode === 'walker')
    }
})
test('short approach step aligns a standing jump from either side of the ideal gap', (physics) => {
  for (const gap of [0.4, 2.95]) {
    const a = new Arena(physics)
    a.x = 60 - gap
    a.y = 6.5
    a.action('ArrowUp')
    assert.ok(a.alignment)
    assert.equal(a.jumpReach, 0)
    tick(a, 1.55)
    assert.equal(a.mode, 'climb')
    assert.ok(a.startY > 15 - 3.8)
  }
})
test('air lean follows both directions and only jet power steers', (physics) => {
  for (const dir of [-1, 1]) {
    const a = new Arena(physics)
    a.action('ArrowUp')
    tick(a, 0.32)
    tick(a, 0.16, dir)
    assert.ok(a.walkerLean * dir > 0.3)
    assert.equal(a.x, 0)
    tick(a, 0.6, dir, 1)
    assert.ok(a.jet && a.x * dir > 2 && a.vx === dir * 10)
    tick(a, 0.5, 0, 1)
    assert.equal(a.walkerLean, 0)
    assert.equal(a.vx, 0)
    tick(a, 0.4, -dir, 1)
    assert.ok(a.walkerLean * dir < 0 && a.vx * dir < 0)
    const speed = a.vx
    tick(a, 0.18)
    assert.equal(a.walkerLean, 0)
    assert.equal(a.vx, speed)
    a.fuel = 0
    tick(a, 0.18, dir, 1)
    assert.equal(a.vx, speed)
    assert.ok(!a.jet)
  }
})

test('jetpack restarts in air and runs for 5 seconds with a minute refill', (physics) => {
  const a = new Arena(physics)
  a.action('ArrowUp')
  tick(a, 0.95)
  assert.ok(a.vy < 0 && a.fuel === 15)
  const press = (n) => {
    for (let i = 0; i < n * 120; i++) a.step(1 / 120, { dy: 1 })
  }
  press(0.4)
  assert.ok(a.jet && a.vy > 0 && a.x === 0)
  assert.ok(Math.abs(a.fuel - 13.8) < 1e-7)
  press(4.6)
  assert.equal(a.fuel, 0)
  press(0.1)
  assert.ok(!a.jet && a.fuel === 0)
  a.y = a.peak = 0
  tick(a, 30)
  assert.ok(Math.abs(a.fuel - 7.5) < 1e-7)
  tick(a, 30)
  assert.ok(a.fuel > 14.999)
})
test('helicopter uses a full tank in 45 seconds then returns to walker', (physics) => {
  const a = fly(physics)
  a.fuel = 15
  tick(a, 44.9)
  assert.equal(a.mode, 'flight')
  tick(a, 0.11)
  assert.equal(a.mode, 'return')
  assert.equal(a.fuel, 0)
})
test('wall impact eases out the stride and rebounds just once per sustained press', (physics) => {
  for (const dir of [-1, 1]) {
    const a = new Arena(physics)
    a.dir = dir
    for (let i = 0; i < 1300 && !a.rebound; i++) a.step(1 / 120, { dx: dir })
    assert.ok(a.rebound)
    const contact = a.x * dir,
      stride = a.gait.stride
    tick(a, 0.16, dir)
    assert.ok(a.x * dir < contact && a.gait.stride < stride && a.gait.stride > 0)
    tick(a, 0.25, dir)
    assert.equal(a.gait.state, 'idle')
    const rest = a.x
    tick(a, 0.6, dir)
    assert.equal(a.x, rest)
  }
})
