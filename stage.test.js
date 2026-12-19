import test from 'node:test'
import assert from 'node:assert/strict'
import { flightInput } from './flight-input.js'
import { Scene, PerspectiveCamera } from 'three'

// Lab selection normally comes from the page before map modules load.
globalThis.document = { body: { dataset: { lab: '1' } } }
const { entry, exit, labRoutes, labSupplies, passages, passageHeight } = await import(
  './lab-layout.js'
)
const { width, solids } = await import('./map.js')
const { Arena } = await import('./arena.js')
const { createRange } = await import('./training.js')
const { createRapierWorld } = await import('./rapier-world.js')
const { animatedCounter, frameRate } = await import('./stage-hud.js')
const { autoDistance, automaticCamera, flightView, flightYaw } = await import('./lab-controls.js')
delete globalThis.document

test('FPS counts rendered intervals and excludes pauses', () => {
  const el = { textContent: '— FPS' }
  const frame = frameRate(el)
  for (let i = 0; i < 30; i++) frame(i * 1000 / 60)
  assert.equal(el.textContent, '— FPS')
  frame(500)
  assert.equal(el.textContent, '60.0 FPS')
  frame(520)
  frame()
  for (let i = 0; i <= 15; i++) frame(8000 + i * 1000 / 30)
  assert.equal(el.textContent, '30.0 FPS')
})

test('FPS distinguishes uneven delivery from a steady 30 FPS average', () => {
  const el = {}
  const frame = frameRate(el)
  for (let i = 0; i < 15; i++) frame(i * 25)
  frame(500)
  assert.equal(el.textContent, '30.0 FPS')
  assert.match(el.title, /Longest 150.0 ms/)
})

test('flight rendering moves evenly across uneven batches of 120 Hz physics ticks', () => {
  const sim = { mode: 'flight', x: 0, y: 20, vx: 40, heading: 0, tilt: 0 }
  const view = flightView()
  const tick = 1 / 120
  let remainder = 0, elapsed = 0
  for (const dt of [0.0166, 0.0168, 0.0333, 0.0334, 0.004, 0.007]) {
    elapsed += dt
    remainder += dt
    while (remainder >= tick) {
      view.capture(sim)
      sim.x += sim.vx * tick
      remainder -= tick
    }
    const x = sim.x
    const pose = view.sample(sim, remainder / tick, 3)
    assert.ok(Math.abs(pose.x - (elapsed - tick) * 40) < 1e-8)
    assert.equal(pose.altitude, 17)
    assert.equal(sim.x, x)
  }
  sim.mode = 'landing'
  assert.equal(view.sample(sim, 0.5, 3), sim)
})

test('valley strips meet without overlapping and share edge shading', async () => {
  const { landscape } = await import('./lab-terrain.js')
  const scene = new Scene()
  landscape(scene, width)
  let previous
  for (const { geometry } of scene.children) {
    const { widthSegments, heightSegments } = geometry.parameters
    const stride = widthSegments + 1
    const { position } = geometry.attributes
    for (let i = 0; i < position.count; i++) {
      if (position.getZ(i) >= -16) assert.ok(position.getY(i) < -3)
    }
    if (previous) {
      for (let row = 0; row <= heightSegments; row++) {
        const start = row * stride
        const end = start + widthSegments
        for (const key of ['position', 'normal', 'color']) {
          const left = previous.attributes[key]
          const right = geometry.attributes[key]
          assert.equal(left.getX(end), right.getX(start))
          assert.equal(left.getY(end), right.getY(start))
          assert.equal(left.getZ(end), right.getZ(start))
        }
      }
    }
    previous = geometry
  }
})

test('flight sliders change Rapier acceleration, gear, drag and camera', async t => {
  const { tuning, coastDistance } = await import('./lab-balance.js')
  const original = { ...tuning }
  const physics = await createRapierWorld()
  t.after(() => {
    Object.assign(tuning, original)
    physics.free()
  })
  assert.ok(Math.abs(coastDistance(4) - 19.13) < 0.05)
  Object.assign(tuning, { speed: 20, backward: 50, ramp: 1, airResistance: 0, zoomAt: 50,
    climb: 12, climbRamp: 1, maxRotor: 32, spool: 1, gearHeight: 8, gearMs: 500 })
  assert.equal(coastDistance(4), Infinity)
  assert.equal(flightYaw(10), 0)
  assert.ok(flightYaw(15) < 0)
  const s = Arena.spawn(physics)
  s.enter('flight')
  Object.assign(s, { x: entry.x + 45, y: 60, gear: 0, down: false })
  for (let i = 0; i < 120; i++) s.step(1 / 120, { dx: -1 })
  assert.ok(Math.abs(s.vx + 10) < 0.01)
  assert.ok(Math.abs(s.rpm - 32) < 0.001)
  // Isolate level climb and zero horizontal drag from tilted thrust.
  s.bank = 0
  for (let i = 0; i < 120; i++) s.step(1 / 120, { dy: 1 })
  assert.ok(Math.abs(s.vy - 12) < 0.01)
  assert.ok(Math.abs(s.vx + 10) < 0.01)
  s.step(1 / 120)
  assert.ok(Math.abs(s.vy - (12 - s.gravity / 120)) < 0.01)
  Object.assign(s, { y: entry.y + 7, vy: 0, vx: 0, foldAssist: 1 })
  for (let i = 0; i < 30; i++) s.step(1 / 120)
  assert.ok(Math.abs(s.gear - 0.5) < 0.001)
  s.bank = 0
  tuning.steerLift = 80
  s.step(1 / 120, { dx: 1 })
  assert.ok(s.vy < 0)
  tuning.landingDamage = 0
  s.crash(entry.y, 12, 10)
  assert.equal(s.health, 100)
})

test('two-arrow climbs keep the bank and split climb speed along the tilt', async t => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  for (const degrees of [-45, -10, 0, 10, 45]) {
    const s = new Arena(physics)
    s.enter('flight')
    const bank = degrees * Math.PI / 180
    Object.assign(s, { grounded: false, x: entry.x + 50, y: 40, bank })
    for (let i = 0; i < 360; i++) s.step(1 / 120, { dy: 1 })
    assert.equal(s.bank, bank)
    assert.ok(Math.abs(s.vx - 22.2 * Math.sin(bank)) < 0.01)
    assert.ok(Math.abs(s.vy - 22.2 * Math.cos(bank)) < 0.01)
    for (let i = 0; i < 60; i++) s.step(1 / 120)
    const expected = Math.abs(degrees) >= 30 ? degrees - Math.sign(degrees) * 12.5 : degrees
    assert.ok(Math.abs(s.bank * 180 / Math.PI - expected) < 0.001)
  }
})

test('reversals follow the opposite tilt rate and extreme slider values remain finite', async t => {
  const { tuning } = await import('./lab-balance.js')
  const { flightGroups } = await import('./flight-settings.js')
  const original = { ...tuning }
  const physics = await createRapierWorld()
  t.after(() => {
    Object.assign(tuning, original)
    physics.free()
  })
  const s = Arena.spawn(physics)
  s.enter('flight')
  s.y = 60
  s.bank = tuning.maxBank * Math.PI / 180
  for (let i = 0; i < 270; i++) s.horizontalMotor(1 / 120, -1)
  assert.ok(Math.abs(s.bank + 11.71875 * Math.PI / 180) < 0.001)
  for (let i = 0; i < 60; i++) s.horizontalMotor(1 / 120, -1)
  assert.ok(Math.abs(s.bank + 30.46875 * Math.PI / 180) < 0.001)
  for (const bound of [3, 4]) {
    for (const [, rows] of flightGroups) for (const row of rows) tuning[row[0]] = row[bound]
    for (const dx of [-1, 0, 1]) {
      for (const dy of [0, 1, -1]) {
        s.step(1 / 120, { dx, dy })
        for (const n of [s.vx, s.vy, s.bank, s.rpm, flightYaw(s.vx), autoDistance(23, s)])
          assert.ok(Number.isFinite(n))
      }
    }
  }
})

test('camera pulls back with height and adds travel zoom above quarter speed', () => {
  const idle = autoDistance(23)
  const height = 2 * idle * Math.tan((37 * Math.PI) / 360)
  assert.ok(height > 71 && height < 74)
  for (const mode of ['walker', 'climb', 'launch', 'return']) {
    assert.equal(autoDistance(23, { mode, vx: 40, vy: -30 }), idle)
  }
  const flying = (vx, vy = 0, altitude = 3) => autoDistance(23, { mode: 'flight', vx, vy, altitude })
  const pad = autoDistance(23, { mode: 'parked' })
  assert.ok(pad < flying(0, 0, 12) && flying(0, 0, 12) < flying(0, 0, 24))
  assert.equal(flying(0, 0, 24), flying(0, 0, 65))
  for (const vx of [-10, -5, 0, 5, 10]) {
    assert.equal(flying(vx, 22.2), pad)
    assert.equal(flying(vx, -35), pad)
  }
  assert.ok(flying(11) > pad)
  assert.equal(flying(25, 22), flying(-25, -30))
  assert.ok(flying(40) > flying(25))
  assert.equal(flying(-80), flying(40))
})

test('landing zoom shares one duration in both directions and leaves flight zoom independent', async t => {
  const { tuning } = await import('./lab-balance.js')
  const original = { ...tuning }
  t.after(() => Object.assign(tuning, original))
  const parked = { mode: 'parked' }
  const landing = { mode: 'landing' }
  const takeoff = { mode: 'takeoff' }
  const flight = { mode: 'flight', altitude: 24, vx: 40 }
  const distance = automaticCamera()
  const base = autoDistance(24, takeoff)
  const airborne = autoDistance(24, flight)
  assert.equal(distance(24, parked), base)
  Object.assign(tuning, { landingZoom: 200, zoomTime: 2 })
  assert.equal(distance(24, parked, 2), base / 2)
  assert.equal(distance(24, takeoff, 1), base * 0.75)
  assert.equal(distance(24, takeoff, 1), base)
  assert.equal(distance(24, landing, 1), base * 0.75)
  assert.equal(distance(24, parked, 1), base / 2)
  assert.equal(autoDistance(24, flight), airborne)
  assert.equal(distance(24, takeoff, 1), base * 0.75)
  assert.equal(distance(24, landing, 0), base * 0.75)
  tuning.zoomTime = 0
  tuning.landingZoom = 50
  assert.equal(distance(24, parked, 0.01), base * 2)
  assert.equal(distance(24, takeoff, 0.01), base)
})

test('Stage 01 has an airborne coin path to the exit and five flight tunnels with walker clearance', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  const sim = Arena.spawn(physics)
  const checkStart = () => {
    assert.equal(sim.x, entry.x)
    assert.equal(sim.y, entry.y + 1.036)
    assert.equal(sim.mode, 'parked')
    assert.equal(sim.gear, 1)
    assert.equal(sim.down, true)
    assert.ok(sim.rpm > 0)
  }
  checkStart()
  sim.action('Lift')
  for (let i = 0; i < 133; i++) sim.step(1 / 120)
  assert.equal(sim.mode, 'flight')
  sim.action('KeyR')
  checkStart()
  // Sweep the whole rotor along the high route, including both switchbacks.
  let last = null
  labSupplies(solids, (kind, x, y) => {
    assert.ok(physics.clear(x, 0.6, y - 0.6, y + 0.6), kind)
    if (kind !== 'coin' || y < 23) return
    if (last) {
      for (let j = 1; j <= 20; j++) {
        const px = last.x + ((x - last.x) * j) / 20,
          py = last.y + ((y - last.y) * j) / 20
        assert.ok(physics.clear(px, 4.22, py - 2, py + 2.8), 'blocked over metre ' + (px + width))
      }
    }
    last = { x, y }
  })
  assert.ok(last.x > exit.x - 12)
  for (const p of passages) {
    assert.ok(physics.clear(p.left + 5, 1.65, p.y, p.y + 5.55))
    assert.equal(physics.ceilingAt(p.left + 5, p.y + 1, 1.65), p.y + passageHeight)
    assert.ok(physics.clear(p.left + 5, 4.22, p.y + 0.2, p.y + 5))
  }
  labRoutes(solids, (kind, x, y, r, role) =>
    assert.ok(
      kind === 'orb'
        ? physics.clear(x, r + 0.83, y - 2.08, y + 2.08)
        : physics.clear(x, r + 1.35, y, y + (role === 'sentry' ? 1 : 1.8)),
      kind,
    ),
  )
})

test('the upper entry is clear and the first sky patrol is a single quadcopter', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  const range = createRange(new Scene(), physics)
  const upper = range.units.filter(u => u.route.y >= entry.y)
  assert.ok(upper.every(u => u.route.x - u.route.range - u.w > 101 - width))
  const drones = upper.filter(u => u.air && u.route.x < 200 - width)
  assert.equal(drones.length, 1)
  const [u] = drones
  assert.equal(u.props.length, 4)
  u.body.setLinvel({ x: 10, y: 0 }, true)
  u.vx = 10
  u.route.x = u.x - 20
  range.before(1 / 120)
  assert.ok(u.body.linvel().x > 9.89 && u.body.linvel().x < 10)
})

test('lab drones close in and the walker takes damage', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  const sim = new Arena(physics)
  const range = createRange(new Scene(), physics)
  sim.x = 34 - width
  const drone = range.units.find((u) => u.air)
  drone.route.phase = 0
  drone.route.y = 39
  drone.route.x = sim.x + 14.9
  drone.route.range = 1
  range.reset()
  const x = drone.x
  for (let i = 0; i < 240; i++) {
    range.before(1 / 120, sim)
    sim.step(1 / 120)
    range.after(1 / 120, sim)
  }
  assert.ok(drone.x < x - 5)
  assert.ok(sim.health < 100 && sim.health > 0)
})

test('tally increments individually for small gains, accelerates for large gains and resets immediately', () => {
  const el = { textContent: '0', animate() {} }
  const count = animatedCounter(el)
  for (let i = 0; i <= 5; i++) {
    count(5, i * 44)
    assert.equal(Number(el.textContent), i)
  }
  count(10000, 300)
  count(10000, 400)
  assert.ok(el.textContent > 6 && el.textContent < 10000)
  count(10000, 2200)
  assert.equal(Number(el.textContent), 10000)
  count(0, 2300)
  assert.equal(Number(el.textContent), 0)
})

test('camera zoom gates enemy fire and interrupts a rover burst', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  const scene = new Scene()
  const range = createRange(scene, physics)
  const sim = new Arena(physics)
  const rover = range.units.find(u => u.kind === 'rover')
  sim.x = rover.route.x - 14
  sim.y = rover.route.y - rover.h
  rover.route.range = 0
  range.reset()
  for (const u of range.units) if (u !== rover) u.hp = 0
  const camera = new PerspectiveCamera(37, 1, 0.75, 200)
  function advance(z, n) {
    camera.position.set(sim.x, sim.y + 2, z)
    range.setView(camera)
    for (let i = 0; i < n; i++) {
      range.before(1 / 120, sim)
      sim.step(1 / 120)
      range.after(1 / 120, sim)
    }
    return scene.children.filter((o) => o.name === 'hostile-rover').length
  }
  assert.equal(advance(20, 90), 0)
  assert.equal(advance(90, 70), 1)
  assert.equal(advance(20, 20), 1)
})

for (const dy of [-1, 1]) {
  const surface = dy > 0 ? 'ceiling' : 'floor'
  test(`flight contacts every passage ${surface} in both directions without snapping`, async (t) => {
    const physics = await createRapierWorld()
    t.after(() => physics.free())
    const dt = 1 / 120
    for (const gate of passages) {
      for (const dx of [-1, 1]) {
        const sim = new Arena(physics)
        const edge = dx > 0 ? gate.right : gate.left
        const height = gate.y + (dy > 0 ? passageHeight - 2.8 : 2)
        sim.enter('flight')
        sim.grounded = false
        sim.dir = dx
        sim.x = edge - dx * 2
        sim.y = height
        sim.vx = dx * 20
        // The floor arrests travel. Ceiling strikes still allow a lateral exit.
        for (let i = 0; i < 120 && (sim.x - edge) * dx < 4.22; i++) {
          const y = sim.y
          sim.step(dt, { dx, dy })
          assert.ok(
            Math.abs(sim.y - y) <= 22.2 * dt + 0.005,
            `${surface} exit at ${edge + width} moved from ${y} to ${sim.y}`,
          )
          if (dy < 0) assert.ok(sim.y <= y + 0.001)
          else if ((sim.x - edge) * dx < 4.22) assert.ok(Math.abs(sim.y - height) < 0.53)
        }
        if (dy < 0) {
          assert.equal(sim.mode, 'parked')
          assert.ok(Math.abs(sim.y - gate.y - 0.64) < 0.005)
        } else assert.ok((sim.x - edge) * dx > 4.22)
      }
    }
  })
}

test('direct jet liftoff burns energy immediately without a jump impulse', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  const s = new Arena(physics)
  const dt = 1 / 120
  s.step(dt)
  const fuel = s.fuel
  s.step(dt, { dy: 1 })
  assert.ok(s.jet && !s.grounded && !s.jumping)
  assert.ok(s.fuel < fuel && s.heat > 0)
  assert.ok(s.vy > 0 && s.vy < 1)
  for (let i = 0; i < 90; i++) s.step(dt, { dy: 1 })
  assert.ok(s.y > entry.y + 5)
  for (const state of [{ fuel: 0 }, { heat: 1, hot: true }]) {
    const blocked = Object.assign(new Arena(physics), state)
    blocked.step(dt, { dy: 1 })
    assert.ok(blocked.grounded && !blocked.jet)
  }
})

test('side jets slow the fall, both arrows lift, and release restores gravity', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  for (const dx of [-1, 1]) {
    const s = new Arena(physics)
    Object.assign(s, { grounded: false, y: entry.y + 15 })
    const tick = input => {
      for (let i = 0; i < 30; i++) s.step(1 / 120, input)
    }
    const fuel = s.fuel
    tick({ dx })
    assert.ok(s.jet && s.fuel < fuel)
    assert.ok(dx * s.vx > 4 && Math.abs(s.vy + 3.6) < 0.01)
    const speed = dx * s.vx
    tick({ dy: 1 })
    assert.ok(s.jet && s.vy > 4)
    assert.ok(dx * s.vx > 0 && dx * s.vx < speed)
    const vy = s.vy
    tick({})
    assert.ok(!s.jet && Math.abs(s.vy - vy + 6) < 0.01)
  }
})

test('a walker clears both service shafts on one burn while a rotor cannot fit', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  for (const x of [629.5, 930.5]) {
    const sim = new Arena(physics)
    sim.x = x - width
    sim.y = 6
    assert.ok(!physics.clear(sim.x, 4.22, 13, 18))
    sim.step(1 / 120)
    sim.action('ArrowUp')
    let hot = false
    for (let i = 0; i < 480; i++) {
      sim.step(1 / 120, { dx: i >= 218 ? 1 : 0, dy: i < 218 ? 1 : 0, run: true })
      if (sim.hot) hot = true
    }
    assert.ok(hot)
    assert.ok(sim.grounded)
    assert.equal(sim.y, 19)
    assert.ok(sim.x > x - width + 5)
    assert.equal(sim.health, 100)
  }
})

test('shield, charging pad, deployment and aircraft armor share the energy rules', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  const sim = new Arena(physics)
  sim.step(1 / 120, { shield: true })
  sim.hitPatrol({ x: sim.x, y: 36 }, 12)
  assert.equal(sim.health, 100)
  assert.ok(Math.abs(sim.fuel - 13.2) < 0.001)
  sim.x = 27 - width
  for (let i = 0; i < 80; i++) sim.step(1 / 120)
  assert.equal(sim.fuel, 15)
  sim.action('KeyT')
  assert.equal(sim.fuel, 14.25)
  for (let i = 0; i < 360; i++) sim.step(1 / 120)
  assert.equal(sim.mode, 'parked')
  sim.action('Lift')
  for (let i = 0; i < 133; i++) sim.step(1 / 120)
  assert.equal(sim.mode, 'flight')
  sim.hitPatrol({ x: sim.x, y: 36 }, 12)
  assert.equal(sim.health, 82)
})

test('breaching the lower lane opens the collider and restoring the gate blocks it again', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  const trace = () => physics.trace({ x: 710 - width, y: 4 }, { x: 719 - width, y: 4 })
  assert.ok(trace().gate)
  physics.strikeGate(36)
  physics.world.step()
  assert.equal(trace(), null)
  physics.resetGate()
  physics.world.step()
  assert.ok(trace().gate)
})

test('walker arms lock independently to opposite sides while flight guns only lock forward', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  const range = createRange(new Scene(), physics)
  for (const u of range.units) u.hp = 0
  const [a, b] = range.units
  const origin = { x: 35 - width, y: 39 }
  Object.assign(a, { hp: 3, x: origin.x - 7, y: 39 })
  Object.assign(b, { hp: 3, x: origin.x + 7, y: 39 })
  const targets = range.armTargets(origin)
  assert.ok(targets.includes(a) && targets.includes(b))
  assert.ok(range.gunTarget(origin, 1) === b)
  b.y = 48
  assert.equal(range.gunTarget(origin, 1), null)
})

test('open hydraulic presses clear a walker and live floors spare hovering aircraft', async (t) => {
  const { equipment } = await import('./lab-equipment.js')
  const { MeshBasicMaterial } = await import('three')
  const mat = new MeshBasicMaterial(),
    noop = () => {}
  const gear = equipment(new Scene(), {
    box: noop,
    brace: noop,
    sign: noop,
    halo: noop,
    flush: noop,
    metal: () => mat,
    glow: () => mat,
    dark: mat,
    edge: mat,
  })
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  const sim = new Arena(physics)
  sim.x = 64 - width
  sim.y = 19
  gear.step(sim, 1 / 120)
  assert.equal(sim.health, 100)
  gear.step(sim, 2.5)
  assert.ok(sim.health < 100)
  sim.action('KeyR')
  sim.enter('flight')
  sim.x = 130 - width
  sim.y = 2
  gear.step(sim, 1)
  assert.equal(sim.health, 100)
  sim.enter('walker')
  sim.y = 0
  gear.step(sim, 1 / 120)
  assert.equal(sim.health, 86)

  for (const tunnel of passages) {
    gear.reset()
    const walker = new Arena(physics)
    walker.x = (tunnel.left + tunnel.right) / 2
    walker.y = tunnel.y + 1
    gear.step(walker, 1)
    assert.equal(walker.health, 100)
    walker.y = tunnel.y
    gear.step(walker, 1 / 120)
    assert.equal(walker.health, 75)
    gear.step(walker, 0.34)
    assert.equal(walker.health, 75)
    for (let i = 0; i < 3; i++) gear.step(walker, 0.35)
    assert.equal(walker.mode, 'broken')
    const heli = Arena.spawn(physics)
    heli.enter('flight')
    heli.x = walker.x
    heli.y = tunnel.y + 2
    gear.step(heli, 1)
    assert.equal(heli.health, 100)
    heli.enter('parked')
    heli.y = tunnel.y + 1.036
    gear.step(heli, 1 / 120)
    assert.equal(heli.health, 75)
  }
})
test('lab supply packs are partial and switching forms earns double points', async (t) => {
  const { createSupplies, ammoLimits } = await import('./supplies.js')
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  const sim = new Arena(physics)
  const supplies = createSupplies(new Scene(), { ...ammoLimits })
  const pack = supplies.items.find((item) => item.kind === 'fuel')
  sim.enter('flight')
  sim.x = pack.x
  sim.y = pack.y
  sim.fuel = 1
  supplies.step(1 / 120, sim)
  assert.equal(sim.fuel, 4.75)
  supplies.reset()
  const target = { kind: 'orb', x: sim.x, y: sim.y }
  supplies.kill(target, 'walker')
  supplies.kill(target, 'flight')
  assert.equal(supplies.score, 300)
})

test('lab kills persist past the old respawn timer until restart', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  const sim = new Arena(physics)
  const scene = new Scene()
  const range = createRange(scene, physics)
  for (const tank of range.units.filter((u, i, all) =>
    all.findIndex(v => v.role === u.role && v.kind === u.kind) === i)) {
    assert.ok(tank)
    for (const missile of [false, true]) {
      const before = scene.children.length
      assert.equal(range.damage(tank, missile, tank.max), true)
      assert.ok(scene.children.length > before)
      assert.equal(tank.root.visible, false)
      range.before(31, sim)
      assert.equal(tank.hp, 0)
      assert.equal(tank.collider.isEnabled(), false)
      range.reset()
      assert.equal(tank.hp, tank.max)
      assert.equal(tank.root.visible, true)
    }
  }
})

test('manual flight holds its climb angle and retains rotor lift even at zero reserve', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  const s = new Arena(physics)
  s.enter('flight')
  s.grounded = false
  s.y = 62
  s.fuel = 0
  const tick = (n, dx, dy) => {
    for (let i = 0; i < n; i++) s.step(1 / 120, { dx, dy })
  }
  tick(60, 0, 0)
  assert.ok(s.vy < -5.8 && s.vy > -6.1)
  tick(60, 1, 0)
  assert.ok(s.vy < 0 && s.vy > -1)
  const angle = s.bank
  tick(24, 0, 1)
  assert.equal(s.bank, angle)
  tick(192, 0, 0)
  assert.ok(Math.abs(s.bank - (angle - 40 * Math.PI / 180)) < 0.001)
  tick(675, 1, 0)
  assert.ok(Math.abs(s.vx - 40) < 0.01)
  // Keep the diagonal climb clear of the next tunnel wall.
  s.x = entry.x + 30
  tick(145, 0, 1)
  assert.equal(s.mode, 'flight')
  assert.ok(Math.abs(s.vy - 145 / 120 * 7.4 * Math.cos(s.bank)) < 0.01)
  for (let i = 0; i < 360 && s.health === 100; i++) tick(1, 0, 1)
  assert.ok(s.health < 100 && s.y < 96)
})

test('wheel landings tolerate moderate tilt and an unattended descent', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  for (const tilted of [true, false]) {
    const s = new Arena(physics)
    s.enter('flight')
    s.grounded = false
    s.y = 38.25
    s.fuel = 0
    if (tilted) s.bank = 0.15
    s.action('KeyD')
    s.action('KeyL')
    assert.equal(s.mode, 'flight')
    assert.equal(s.down, false)
    s.down = true
    s.gear = 1
    for (let i = 0; i < 180; i++) s.step(1 / 120)
    if (!tilted) {
      assert.equal(s.mode, 'parked')
      assert.equal(s.health, 100)
      s.action('Lift')
      // A single arrow now climbs high enough to damage an unattended drop.
      for (let i = 0; i < 480; i++) s.step(1 / 120)
      assert.ok(s.health < 100 && s.health >= 50)
      assert.equal(s.mode, 'parked')
      continue
    }
    assert.equal(s.health, 100)
    assert.equal(s.mode, 'parked')
  }
})

test('low hover lands safely, higher drops scale with speed and cap at 50 integrity', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  let previous = 0
  for (const height of [4.45, 7, 12, 28, 50]) {
    const s = new Arena(physics)
    s.enter('flight')
    Object.assign(s, { grounded: false, y: entry.y + height, rpm: 23 })
    for (let i = 0; i < 840 && s.mode !== 'parked'; i++) {
      s.step(1 / 120)
      if (s.mode === 'flight') {
        assert.ok(s.vy >= -14.01)
        assert.ok(s.rpm >= 21)
      }
    }
    assert.equal(s.mode, 'parked')
    const damage = 100 - s.health
    if (height < 5) {
      assert.equal(damage, 0)
      assert.equal(s.gear, 1)
    } else assert.ok(damage > 0 && damage >= previous && damage <= 50)
    previous = damage
  }
  const weak = new Arena(physics)
  weak.enter('flight')
  Object.assign(weak, { grounded: false, health: 35, y: entry.y + 3, vy: -33 })
  for (let i = 0; i < 20; i++) weak.step(1 / 120)
  assert.equal(weak.mode, 'broken')
})

test('touchdown ignores steering corrections until a fresh press while parked', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  const s = Arena.spawn(physics)
  s.enter('flight')
  s.y = entry.y + 2.2
  s.vy = -2
  for (let i = 0; i < 60 && s.mode === 'flight'; i++) s.step(1 / 120)
  assert.equal(s.mode, 'landing')
  s.action('Lift')
  for (let i = 0; i < 180; i++) s.step(1 / 120, { dx: -1 })
  assert.equal(s.mode, 'parked')
  assert.equal(s.gear, 1)
  assert.ok(Math.abs(s.y - entry.y - 1.036) < 0.001)
  assert.equal(s.rpm, 12)
  s.step(1 / 120)
  s.action('Lift')
  assert.equal(s.mode, 'takeoff')
  const y = s.y
  s.step(1 / 120, { dy: 1 })
  assert.ok(s.y > y && s.rpm > 0)
})

test('walk to rotor clearance on either side, then fold once', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  for (const [x, y, direction] of [[2, 36, 1], [1618, 19, -1], [238, 0, -1]]) {
    const s = new Arena(physics)
    Object.assign(s, { x: x - width, y })
    const fuel = s.fuel
    s.action('KeyT')
    assert.ok(s.alignment?.fold)
    assert.equal(s.fuel, fuel)
    for (let i = 0; i < 240 && s.mode === 'walker'; i++) {
      const prev = s.x
      s.step(1 / 120)
      assert.ok(Math.abs(s.x - prev) < 0.06)
    }
    assert.equal(s.mode, 'launch')
    assert.ok((s.x - (x - width)) * direction > 2)
    assert.ok(physics.clear(s.x, 4.22, y, y + 8.1))
    assert.ok(Math.abs(fuel - s.fuel - 0.75) < 0.001)
    for (let i = 0; i < 500; i++) s.step(1 / 120)
    assert.equal(s.mode, 'parked')
  }
})

test('single-arrow takeoff triples the old climb and respects a low roof', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  for (const dx of [-1, 1]) {
    for (const roof of [entry.y + 9, entry.y + 45]) {
      const s = Arena.spawn({ ...physics, ceilingAt: () => roof })
      const start = s.y
      s.action('Lift')
      for (let i = 0; i < 150 && s.mode === 'takeoff'; i++) s.step(1 / 120, { dx })
      assert.equal(s.mode, 'flight')
      const expected = Math.min(start + 3 * (entry.y + 4.45 - start), roof - 2.8)
      assert.ok(Math.abs(s.y - expected) < 0.001)
    }
  }
})

test('live flight settings allow zero overshoot and independent steering rates', async (t) => {
  const { tuning } = await import('./lab-balance.js')
  const previous = { ...tuning }
  const physics = await createRapierWorld()
  t.after(() => {
    Object.assign(tuning, previous)
    physics.free()
  })
  Object.assign(tuning, { tiltMs: 500, levelMs: 1000, counterMs: 250, oppositeMs: 1500,
    maxBank: 40, overshoot: 0, airResistance: 0 })
  const s = new Arena(physics)
  s.enter('flight')
  s.y = 60
  const check = (seconds, dx, degrees) => {
    for (let i = 0; i < seconds * 120; i++) s.horizontalMotor(1 / 120, dx)
    assert.ok(Math.abs(s.bank * 180 / Math.PI - degrees) < 0.001)
  }
  check(0.5, 1, 40)
  check(0.25, -1, 0)
  check(0.75, -1, -30)
  check(0.75, -1, -40)
  check(0.5, 0, -10)
  check(1, 0, 0)
  s.vx = 12
  assert.ok(s.horizontalMotor(1 / 120, 0) === 0)
  tuning.airResistance = 200
  assert.ok(Math.abs(s.horizontalMotor(1 / 120, 0) + 3) < 0.001)
})

test('staggered lift arrows do not inherit the single-arrow takeoff surge', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  for (const dx of [-1, 1]) {
    for (const delay of [0, 6, 12, 30, 60]) {
      const s = Arena.spawn(physics)
      s.action('Lift')
      const start = s.y
      for (let i = 0; i < 120; i++) s.step(1 / 120, i < delay ? { dx } : { dy: 1 })
      assert.equal(s.mode, 'flight')
      // Takeoff uses vertical lift until clearance, then follows the remaining bank.
      assert.ok(s.vy <= 7.41 && s.vy >= 7.4 * Math.cos(s.bank) - 0.01)
      if (delay <= 12) assert.ok(s.y - start < 4)
    }
  }
})

test('only the first release from two-key takeoff automatically faces the held direction', async t => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  for (const dir of [-1, 1]) {
    for (const ticks of [12, 120]) {
      for (const held of [-1, 0, 1]) {
        const s = Arena.spawn(physics)
        s.dir = dir
        s.action('Lift')
        for (let i = 0; i < ticks; i++) s.step(1 / 120, { dy: 1 })
        assert.equal(s.mode, ticks === 12 ? 'takeoff' : 'flight')
        s.step(1 / 120, { dx: held })
        assert.equal(s.dir, held || dir)
        assert.equal(s.turn > 0, held === -dir)
        for (let i = 0; i < 90; i++) s.step(1 / 120, { dy: 1 })
        assert.equal(s.mode, 'flight')
        assert.ok(Math.abs(Math.cos(s.heading) - (held || dir)) < 0.001)
        s.step(1 / 120, { dx: -s.dir })
        assert.equal(s.dir, held || dir)
        assert.equal(s.turn, 0)
      }
    }
  }
})

test('held lift accelerates through the takeoff handoff and wheel retraction', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  const s = Arena.spawn(physics)
  s.action('Lift')
  for (let i = 0; i < 360; i++) {
    const speed = s.vy
    s.step(1 / 120, { dy: 1 })
    if (speed > 0.1 && speed < 22.1) assert.ok(s.vy > speed)
    if (i < 359) assert.ok(s.vy < 22.2 && s.rpm < 29)
    if (i === 179) assert.ok(Math.abs(s.vy - 11.1) < 0.01 && Math.abs(s.rpm - 20.5) < 0.01)
  }
  assert.equal(s.mode, 'flight')
  assert.equal(s.gear, 0)
  assert.ok(Math.abs(s.vy - 22.2) < 0.01 && Math.abs(s.rpm - 29) < 0.01)
})

test('a level sliding approach has a safety margin', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  const s = new Arena(physics)
  s.enter('flight')
  Object.assign(s, { grounded: false, y: entry.y + 2.3, vx: 6, vy: -7, bank: 0.23, gear: 1, down: true })
  for (let i = 0; i < 120; i++) s.step(1 / 120)
  assert.equal(s.mode, 'parked')
  assert.equal(s.health, 100)
})

test('enemy range scales engagement on both sides of the default', async (t) => {
  const { tuning } = await import('./lab-balance.js')
  const physics = await createRapierWorld()
  t.after(() => {
    tuning.detection = 1
    physics.free()
  })
  const range = createRange(new Scene(), physics)
  const sim = new Arena(physics)
  const turret = range.units.find(u => u.role === 'turret')
  for (const [scale, distance, fires] of [[0.5, 12, false], [1, 12, true], [1, 21, false], [1.5, 21, true]]) {
    tuning.detection = scale
    range.reset()
    sim.x = turret.x - distance
    sim.y = 39
    physics.sync(sim)
    for (let i = 0; i < 40; i++) range.before(1 / 120, sim)
    assert.equal(turret.burst > 0, fires)
  }
})

test('a rapid turret fires two seven-round bursts then a missile while flak ignores walkers', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  const scene = new Scene()
  const range = createRange(scene, physics)
  const sim = new Arena(physics)
  const turret = range.units.find((u) => u.role === 'turret')
  const flak = range.units.find((u) => u.role === 'flak' && u.route.y > 54)
  sim.x = turret.x - 24
  sim.y = 39
  physics.sync(sim)
  for (const u of range.units)
    if (u !== turret && u !== flak) {
      u.hp = 0
      u.remaining = 30
    }
  for (let i = 0; i < 120; i++) range.before(1 / 120, sim)
  assert.equal(turret.salvos, 0)
  assert.equal(turret.burst, 0)
  sim.x = turret.x - 11
  physics.sync(sim)
  for (let i = 0; i < 400; i++) range.before(1 / 120, sim)
  assert.equal(scene.children.filter((o) => o.name === 'hostile-rover').length, 14)
  assert.equal(scene.children.filter((o) => o.name === 'hostile-tank').length, 1)
  sim.x = flak.x - 7
  sim.y = flak.route.y - flak.h
  physics.sync(sim)
  for (let i = 0; i < 120; i++) range.before(1 / 120, sim)
  assert.equal(flak.salvos, 0)
  sim.enter('flight')
  sim.y += 9
  physics.sync(sim)
  for (let i = 0; i < 60; i++) range.before(1 / 120, sim)
  assert.equal(flak.salvos, 1)
})

test('rotors idle after folding and gear retracts on liftoff', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  for (const airborne of [false, true]) {
    const s = new Arena(physics)
    if (airborne) Object.assign(s, { grounded: false, y: 40, vy: -3 })
    s.action('KeyT')
    for (let i = 0; i < 800; i++) {
      s.step(1 / 120)
      if (s.mode === 'parked') assert.ok(s.rpm > 0)
    }
    assert.equal(s.mode, 'parked')
    assert.equal(s.gear, 1)
    assert.ok(Math.abs(s.y - entry.y - 1.036) < 0.001)
    assert.equal(s.health, 100)
    s.action('KeyL')
    assert.equal(s.mode, 'parked')
    s.action('ArrowUp')
    assert.equal(s.mode, 'parked')
    s.action('Lift')
    for (let i = 0; i < 133; i++) s.step(1 / 120)
    assert.equal(s.mode, 'flight')
    assert.equal(s.gear, 0)
    assert.ok(s.rpm > 0)
  }
})

test('gentle level approach lowers the wheels without a land command', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  const s = new Arena(physics)
  s.enter('flight')
  Object.assign(s, { grounded: false, y: 43, vy: -2 })
  for (let i = 0; i < 2000; i++) {
    s.step(1 / 120, { dy: s.vy < -3.5 ? 1 : 0 })
    if (i === 35) assert.ok(s.gear > 0 && s.gear < 1 && s.mode === 'flight')
    if (i === 100) assert.ok(s.gear === 1 && s.mode === 'flight')
  }
  assert.equal(s.mode, 'parked')
  assert.equal(s.gear, 1)
  assert.equal(s.health, 100)
})

test('steering survives overlapping arrows and a fresh pair can climb', () => {
  for (const dir of [-1, 1]) {
    const keys = flightInput()
    keys.press(dir, 0, true)
    keys.press(-dir, 150, true)
    assert.equal(keys.steering, dir)
    keys.release(-dir)
    keys.press(dir, 160, true)
    assert.equal(keys.steering, -dir)
    keys.release(dir)
    keys.release(0)
    keys.press(-dir, 300, true, 0.15)
    assert.equal(keys.press(dir, 340, true, 0.12), 0.15)
    assert.equal(keys.steering, 0)
    keys.release(dir)
    keys.press(-dir, 350, true)
    assert.equal(keys.steering, dir)
    keys.release(0)
    keys.press(dir, 500, false)
    keys.press(-dir, 900, false)
    assert.equal(keys.steering, 0)
  }
})

test('reverse thrust brakes gradually and only a double press changes facing', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  for (const dir of [1, -1]) {
    const s = new Arena(physics)
    s.enter('flight')
    Object.assign(s, { x: entry.x + 55, y: 60, grounded: false, dir, vx: dir * 32 })
    const start = s.x
    for (let i = 0; i < 120; i++) s.step(1 / 120, { dx: -dir })
    assert.ok((s.x - start) * dir > 25 && Math.abs(s.vx * dir - 19) < 0.01)
    for (let i = 0; i < 420; i++) s.step(1 / 120, { dx: -dir })
    assert.ok(s.vx * dir < -12)
    assert.equal(s.dir, dir)
    const speed = s.vx
    // Slow presses, a lift chord, and changing direction cancel the gesture.
    s.flightPress(-dir, 0)
    s.flightPress(-dir, 400)
    s.flightPress(0, 550)
    s.flightPress(-dir, 600)
    s.flightPress(dir, 750)
    s.flightPress(-dir, 800)
    assert.equal(s.dir, dir)
    s.flightPress(-dir, 1000)
    assert.equal(s.dir, -dir)
    assert.equal(s.vx, speed)
    assert.ok(s.turn > 0)
    for (let i = 0; i < 60; i++) s.step(1 / 120, { dx: -dir })
    assert.ok(Math.abs(Math.cos(s.heading) + dir) < 0.001)
  }
})

test('automatic helicopter guns and missiles require a lock and leave walker fire manual', async (t) => {
  const { build } = await import('./model.js')
  const { createWeapons } = await import('./weapons.js')
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  const scene = new Scene()
  const range = createRange(scene, physics)
  const rig = build(scene, () => {}, true)
  rig.pose(1, 0)
  rig.root.position.set(entry.x, 50, 0)
  const guns = createWeapons(scene, rig, physics, { burst() {} }, null, range)
  const sim = { mode: 'flight', heading: 0 }
  const tick = (auto, held = new Set()) => guns.update(sim, held, 0.4, auto)
  tick()
  assert.equal(guns.ammo.bullets, 500)
  const drone = range.units.find(u => u.air)
  Object.assign(drone, { x: entry.x + 14, y: 50 })
  tick(false)
  assert.equal(guns.ammo.bullets, 500)
  tick()
  assert.deepEqual(guns.ammo, { bullets: 498, missiles: 49 })
  drone.x = entry.x - 4
  tick()
  assert.equal(guns.ammo.bullets, 498)
  tick(false, new Set(['Space']))
  assert.equal(guns.ammo.bullets, 496)
  sim.mode = 'walker'
  sim.walkerYaw = 0
  rig.pose(0, 0)
  tick()
  assert.deepEqual(guns.ammo, { bullets: 496, missiles: 49 })
})

test('auto missiles wait three seconds between launches and respect the toggle', async (t) => {
  const { build } = await import('./model.js')
  const { createWeapons } = await import('./weapons.js')
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  const scene = new Scene()
  const range = createRange(scene, physics)
  const rig = build(scene, () => {}, true)
  rig.pose(1, 0)
  rig.root.position.set(entry.x, 50, 0)
  const guns = createWeapons(scene, rig, physics, { burst() {} }, null, range)
  const tick = (dt, auto = true, held = new Set()) =>
    guns.update({ mode: 'flight', heading: 0 }, held, dt, auto)
  const drone = range.units.find(u => u.air)
  Object.assign(drone, { x: entry.x + 40.1, y: 50 })
  tick(1)
  assert.equal(guns.ammo.missiles, 50)
  drone.x = entry.x + 40
  tick(0.4)
  assert.deepEqual(guns.ammo, { bullets: 500, missiles: 49 })
  drone.x = entry.x + 30.1
  tick(0.4)
  assert.equal(guns.ammo.bullets, 500)
  drone.x = entry.x + 30
  tick(0.4)
  assert.equal(guns.ammo.bullets, 498)
  guns.reset()
  guns.ammo.bullets = 0
  drone.x = entry.x + 14
  tick(0.4, false)
  assert.equal(guns.ammo.missiles, 50)
  tick(0.4)
  assert.equal(guns.ammo.missiles, 49)
  tick(2.99)
  assert.equal(guns.ammo.missiles, 49)
  tick(0.01)
  assert.equal(guns.ammo.missiles, 48)
  // Repeated taps bypass the automatic timer without resetting it.
  for (let i = 1; i <= 2; i++) {
    guns.press('ControlLeft', 'flight')
    tick(0.01, true, new Set(['ControlLeft']))
    assert.equal(guns.ammo.missiles, 48 - i)
  }
  tick(0.1, true, new Set(['ControlLeft']))
  assert.equal(guns.ammo.missiles, 46)
  tick(2.88)
  assert.equal(guns.ammo.missiles, 45)
  tick(3.1, false)
  assert.equal(guns.ammo.missiles, 45)
  drone.hp = 0
  tick(2)
  assert.equal(guns.ammo.missiles, 45)
})

test('takeoff alone levels without overshoot', async t => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  for (const dir of [-1, 1]) {
    const s = Arena.spawn(physics)
    s.action('Lift')
    for (let i = 0; i < 180 && s.mode === 'takeoff'; i++) s.step(1 / 120, { dx: dir })
    assert.equal(s.mode, 'flight')
    assert.ok(s.bank * dir > 0)
    s.foldAssist = 4
    for (let i = 0; i < 360; i++) {
      s.step(1 / 120)
      assert.ok(s.bank * dir >= 0)
    }
    assert.equal(s.bank, 0)
  }
})

test('straight steering with 45° max tilt overshoots on release at 20° and above', async t => {
  const { tuning } = await import('./lab-balance.js')
  const original = { ...tuning }
  const physics = await createRapierWorld()
  t.after(() => {
    Object.assign(tuning, original)
    physics.free()
  })
  Object.assign(tuning, { maxBank: 45, cruiseBank: 20 })
  for (const dir of [-1, 1]) {
    for (const degrees of [19.5, 20, 20.5, 45]) {
      const s = new Arena(physics)
      s.enter('flight')
      Object.assign(s, { x: entry.x + 60, y: 65, grounded: false })
      // Stop at the requested angle on the quadratic tilt curve.
      const duration = 0.75 * (1 - Math.sqrt(1 - degrees / 45))
      s.horizontalMotor(duration, dir)
      assert.ok(Math.abs(s.bank * 180 / Math.PI - dir * degrees) < 0.001)
      s.foldAssist = 4
      for (let i = 0; i < 360; i++) s.step(1 / 120)
      const expected = degrees < 20 ? 0 : -dir * tuning.overshoot
      assert.ok(Math.abs(s.bank * 180 / Math.PI - expected) < 0.001)
    }
  }
})

test('only full release triggers a swing and reverse steering immediately takes over', async t => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  for (const dir of [-1, 1]) {
    const s = new Arena(physics)
    s.enter('flight')
    s.y = 60
    const check = (ticks, dx, dy, degrees) => {
      for (let i = 0; i < ticks; i++) s.horizontalMotor(1 / 120, dx * dir, dy)
      assert.ok(Math.abs(s.bank * dir * 180 / Math.PI - degrees) < 0.001)
    }
    check(90, 1, 0, 50)
    check(360, 0, 1, 50)
    check(240, 0, 0, 0)
    check(120, 0, 0, -10)
    check(90, -1, 0, -50)
    check(240, 1, 0, 0)
    check(120, 1, 0, 37.5)
    check(120, 1, 0, 50)
    check(120, 0, 0, 25)
    check(120, -1, 0, 0)
    check(120, -1, 0, -37.5)
  }
})

test('steering and cruise trim slow toward their targets in both directions', async t => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  for (const dir of [-1, 1]) {
    const s = new Arena(physics)
    s.enter('flight')
    s.y = 60
    for (const [speed, target, ticks] of [[0, 50, 90], [40, 30, 38]]) {
      s.vx = dir * speed
      let previous = Infinity
      for (let i = 0; i < ticks; i++) {
        const before = s.bank
        s.horizontalMotor(1 / 120, dir)
        const step = Math.abs(s.bank - before)
        assert.ok(step > 0 && step < previous)
        previous = step
      }
      assert.ok(Math.abs(s.bank * 180 / Math.PI - dir * target) < 0.001)
    }
  }
})

test('overshoot slows every tick and steering can interrupt it in either direction', async t => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  for (const dir of [-1, 1]) {
    const s = new Arena(physics)
    s.enter('flight')
    s.y = 60
    for (let i = 0; i < 90; i++) s.horizontalMotor(1 / 120, dir)
    for (let i = 0; i < 240; i++) s.horizontalMotor(1 / 120, 0)
    let previous = 25 * Math.PI / 180 / 120
    for (let i = 0; i < 72; i++) {
      const bank = s.bank
      s.horizontalMotor(1 / 120, 0)
      const step = (bank - s.bank) * dir
      assert.ok(step > 0 && step < previous)
      if (!i) assert.ok(step > previous * 0.99)
      previous = step
    }
    const bank = s.bank
    s.horizontalMotor(1 / 120, dir)
    assert.ok((s.bank - bank) * dir > 0)
  }
})

test('reversal overshoot starts exactly at the configured cruise tilt in either direction', async t => {
  const { tuning } = await import('./lab-balance.js')
  const original = tuning.cruiseBank
  const physics = await createRapierWorld()
  t.after(() => {
    tuning.cruiseBank = original
    physics.free()
  })
  for (const dir of [-1, 1]) {
    for (const ticks of [119, 120, 121]) {
      const s = new Arena(physics)
      s.enter('flight')
      s.y = 60
      s.bank = -dir * 25 * Math.PI / 180
      // At 25 degrees per second, the first 120 ticks bring the bank to zero.
      tuning.cruiseBank = original
      for (let i = 0; i < 120 + ticks; i++) s.horizontalMotor(1 / 120, dir)
      tuning.cruiseBank = 37.5
      for (let i = 0; i < 360; i++) s.horizontalMotor(1 / 120, 0)
      const expected = ticks < 120 ? 0 : -dir * tuning.overshoot
      assert.ok(Math.abs(s.bank * 180 / Math.PI - expected) < 0.001)
    }
  }
})

test('release after a reversal holds overshoot until short opposite presses trim the angle', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  for (const dir of [-1, 1]) {
    const s = new Arena(physics)
    s.enter('flight')
    Object.assign(s, { grounded: false, x: entry.x + 40, y: 72, dir })
    const check = (ticks, steering, degrees) => {
      for (let i = 0; i < ticks; i++) s.step(1 / 120, { dx: steering * dir })
      assert.ok(Math.abs(s.bank * dir * 180 / Math.PI - degrees) < 0.01)
    }
    check(45, 1, 37.5)
    check(45, 1, 50)
    // Isolate counter-steering from automatic high-speed cruise trim.
    for (let i = 0; i < 480; i++) {
      s.vx = 0
      s.step(1 / 120, { dx: -dir })
      if (i === 239) assert.equal(s.bank, 0)
    }
    check(0, -1, -50)
    s.foldAssist = 4
    check(120, 0, -25)
    check(120, 0, 0)
    // Equal time intervals cover progressively smaller angles, then hold.
    check(24, 0, 4.375)
    check(24, 0, 7.5)
    check(24, 0, 9.375)
    check(24, 0, 10)
    check(120, 0, 10)
    check(12, -1, 7.5)
    check(60, 0, 7.5)
    check(12, -1, 5)
    check(60, 0, 5)
    check(24, -1, 0)
    check(60, 0, 0)
  }
})

test('counter-steering before touchdown can save a steeply banked approach', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  for (const correct of [false, true]) {
    const s = Arena.spawn(physics)
    s.enter('flight')
    Object.assign(s, { y: entry.y + 4.45, vx: 4, bank: Math.PI / 4 })
    for (let i = 0; i < 360; i++) s.step(1 / 120, { dx: correct && i < 150 ? -1 : 0 })
    assert.equal(s.mode, 'parked')
    assert.equal(s.health === 100, correct)
  }
})

test('release coasts while leveling and yaw starts above quarter speed', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  const s = new Arena(physics)
  s.enter('flight')
  Object.assign(s, { grounded: false, y: 64 })
  for (let i = 0; i < 180; i++) s.step(1 / 120, { dx: 1 })
  const bank = s.bank
  assert.ok(s.vx > 10 && bank > 0)
  for (let i = 0; i < 60; i++) s.step(1 / 120)
  assert.ok(s.bank > 0 && s.bank < bank)
  assert.ok(Math.abs(s.vx - 18.125) < 0.01)
  for (let i = 0; i < 30; i++) s.step(1 / 120)
  assert.ok(Math.abs(s.bank - bank + 18.75 * Math.PI / 180) < 0.001)
  assert.ok(s.vx > 6)
  for (const v of [-10, 0, 10]) assert.equal(flightYaw(v), 0)
  assert.ok(flightYaw(11) < 0 && flightYaw(-11) > 0)
  assert.ok(Math.abs(flightYaw(40) + 0.32) < 0.0001)
})

test('Rapier coasts in either direction and counter-steering brakes faster', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  for (const vx of [-40, -12, -4, 4, 12, 40]) {
    const s = new Arena(physics)
    s.enter('flight')
    const dir = Math.sign(vx)
    const x = entry.x + 45
    Object.assign(s, { grounded: false, x, vx, y: 80 })
    for (let i = 0; i < 60; i++) s.step(1 / 120)
    const coastSpeed = dir * s.vx
    assert.ok(coastSpeed > Math.abs(vx) * 0.92 && coastSpeed < Math.abs(vx) * 0.96)
    assert.ok((s.x - x) * dir > Math.abs(vx) * 0.35)
    assert.ok(s.vy < -5.8 && s.vy > -6.1)
    if (Math.abs(vx) === 4) {
      // Hold altitude to isolate the glide. From 4 m/s, stopping now takes
      // about 12.32 seconds instead of 6.16 seconds, in either direction.
      s.foldAssist = 13
      for (let i = 60; i < 1440; i++) s.step(1 / 120)
      assert.ok(dir * s.vx > 0.03)
      for (let i = 0; i < 60; i++) s.step(1 / 120)
      assert.ok(Math.abs((s.x - x) * dir - 19.1) < 0.1)
      assert.equal(s.mode, 'flight')
      assert.ok(Math.abs(s.vx) < 0.001)
    }
    Object.assign(s, { x, vx, y: 65, vy: 0 })
    for (let i = 0; i < 60; i++) s.step(1 / 120, { dx: -dir })
    assert.ok(dir * s.vx < coastSpeed)
  }
})

test('a fast low glide with stowed wheels continues to hull contact before damage', async t => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  for (const dir of [-1, 1]) {
    const s = new Arena(physics)
    s.enter('flight')
    Object.assign(s, { grounded: false, x: entry.x + 36, y: entry.y + 3, vx: dir * 18, dir })
    for (let i = 0; i < 90; i++) s.step(1 / 120, { dx: dir })
    assert.ok(dir * s.vx > 20)
    let passedWheels = false
    for (let i = 0; i < 180 && s.mode === 'flight'; i++) {
      const { x, y } = s
      s.step(1 / 120)
      assert.equal(s.gear, 0)
      assert.ok((s.x - x) * dir > 0)
      assert.ok(s.y <= y && y - s.y <= 14 / 120 + 0.001)
      if (s.y > entry.y + 0.641) {
        assert.equal(s.mode, 'flight')
        assert.equal(s.health, 100)
        if (s.y < entry.y + 1.036) passedWheels = true
      }
    }
    assert.ok(passedWheels)
    assert.equal(s.mode, 'landing')
    assert.ok(s.health < 100)
    assert.ok(Math.abs(s.y - entry.y - 0.64) < 0.001)
  }
})

test('late, fast and sliding arrivals damage the aircraft even when wheels are down', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  for (const [gear, vx, vy, finalGear = gear] of [
    [0, 0, -1],
    [0, 0, -15],
    [0.5, 0, -12, 0],
    // Nearly deployed wheels now have enough time to lock before impact.
    [0.95, 0, -12, 1],
    [1, 0, -12],
    [1, 10, -2],
    [1, 0, -33],
  ]) {
    const s = new Arena(physics)
    s.enter('flight')
    Object.assign(s, { grounded: false, y: 38.15, gear, down: !!gear, vx, vy })
    for (let i = 0; i < 90 && s.health === 100; i++) s.step(1 / 120)
    assert.ok(s.health < 100)
    assert.equal(s.gear === 1, finalGear === 1)
    if (finalGear) assert.ok(Math.abs(s.y - entry.y - 1.036) < 0.001)
    else if (s.gear === 0) assert.ok(Math.abs(s.y - entry.y - 0.64) < 0.001)
    else assert.ok(s.y > entry.y + 0.64 && s.y < entry.y + 1.036)
    if (vy === -15) assert.equal(s.gear, 0)
    if (vy === -33) assert.equal(s.health, 50)
    const integrity = s.health
    for (let i = 0; i < 240; i++) {
      const y = s.y
      s.step(1 / 120)
      assert.ok(s.y <= y + 0.001)
      if (s.mode === 'parked' && !finalGear) assert.equal(s.gear, 0)
    }
    assert.equal(s.mode, 'parked')
    assert.equal(s.health, integrity)
    assert.equal(s.gear, finalGear)
    assert.ok(Math.abs(s.y - entry.y - (finalGear ? 1.036 : 0.64)) < 0.005)
    s.action('Lift')
    for (let i = 0; i < 133; i++) s.step(1 / 120)
    assert.equal(s.mode, 'flight')
    assert.equal(s.gear, 0)
  }
})
test('slow wall strikes cause damage and full-speed impacts destroy the aircraft', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  for (const speed of [2, 40]) {
    const s = new Arena(physics)
    s.enter('flight')
    Object.assign(s, { grounded: false, x: 4.24 - width, y: 58, vx: -speed })
    for (let i = 0; i < 15 && s.health === 100; i++) s.step(1 / 120, { dx: -1 })
    assert.ok(s.health < 100)
    assert.equal(s.mode, speed === 40 ? 'broken' : 'flight')
  }
})

test('holding flight controls through a fold needs no second keypress', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  for (const height of [0, 4, 15]) {
    for (const dx of [-1, 0, 1]) {
      const s = new Arena(physics)
      s.x = entry.x + 25
      if (height) Object.assign(s, { grounded: false, y: entry.y + height })
      s.action('KeyT')
      for (let i = 0; i < 850 && s.mode !== 'flight'; i++) {
        s.step(1 / 120, { dx, dy: dx ? 0 : 1 })
      }
      assert.equal(s.mode, 'flight')
      for (let i = 0; i < 60; i++) s.step(1 / 120, { dx, dy: dx ? 0 : 1 })
      assert.ok(s.rpm > 0)
      assert.ok(dx ? s.vx * dx > 2 : s.vy > 3)
      assert.equal(s.health, 100)
    }
  }
})

test('high folds spin up in flight, with the decision made before braking', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  for (const gravity of [12, 24, 36]) {
    const s = new Arena(physics)
    Object.assign(s, { gravity, grounded: false, y: entry.y + 13.3 ** 2 / gravity + 0.01, vy: -18 })
    s.action('KeyT')
    let spun = false
    for (let i = 0; i < 600 && s.mode !== 'flight'; i++) {
      s.step(1 / 120)
      if (s.mode === 'launch' && s.rpm > 0) spun = true
      assert.equal(s.gear, 0)
    }
    assert.ok(spun)
    assert.equal(s.mode, 'flight')
    assert.equal(s.health, 100)
  }
})

test('a parked aircraft brakes its rotors when standing up', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  const s = new Arena(physics)
  s.action('KeyT')
  for (let i = 0; i < 400; i++) s.step(1 / 120)
  assert.equal(s.mode, 'parked')
  s.action('KeyT')
  for (let i = 0; i < 200; i++) {
    s.step(1 / 120)
    if (i > 60) assert.equal(s.rpm, 0)
    assert.ok(s.y <= entry.y + 2.65)
  }
  assert.equal(s.mode, 'walker')
  assert.ok(s.grounded)
  assert.equal(s.gear, 0)
  assert.equal(s.y, entry.y)
})

test('three-second throttle ramp banks to 50 degrees and settles at 30', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  for (const parked of [false, true]) {
    for (const dir of [1, -1]) {
      const s = Arena.spawn(physics)
      s.x = entry.x + (dir > 0 ? 30 : 60)
      if (parked) s.action('Lift')
      else {
        s.enter('flight')
        s.y = 64
        s.rpm = 23
      }
      for (let i = 1; i <= 360; i++) {
        const speed = s.vx * dir
        s.step(1 / 120, { dx: dir })
        if (!parked) assert.ok(Math.abs(s.y - 64) < 0.01)
        assert.ok(s.vx * dir >= speed)
        if (i < 360) assert.ok(s.vx * dir < 40 && s.rpm < 29)
        // Ground clearance delays the start of banking during liftoff.
        if (i === (parked ? 120 : 90)) assert.ok(Math.abs(s.bank * dir - 50 * Math.PI / 180) < 0.01)
        if (i === 180) assert.ok(Math.abs(s.vx * dir - (parked ? 18.16 : 19.25)) < 0.02)
      }
      assert.ok(Math.abs(s.vx * dir - 40) < 0.01)
      assert.ok(Math.abs(s.rpm - 29) < 0.01)
      // The cruise target stops moving at full speed. Ease through the last degree.
      assert.ok(s.bank * dir >= Math.PI / 6 && s.bank * dir < 31 * Math.PI / 180)
      for (let i = 0; i < 30; i++) s.step(1 / 120, { dx: dir })
      assert.ok(Math.abs(s.bank * dir - Math.PI / 6) < 0.0001)
    }
  }
})

test('cutting thrust lets Rapier carry the helicopter through a ballistic apex', async (t) => {
  for (const gravity of [12, 24, 36]) {
    const physics = await createRapierWorld()
    t.after(() => physics.free())
    const s = new Arena(physics)
    s.enter('flight')
    Object.assign(s, { grounded: false, y: 60, gravity })
    const dt = 1 / 120
    for (let i = 0; i < 30; i++) s.step(dt, { dy: 1 })
    const { vy, y } = s
    const g = gravity
    s.step(dt)
    assert.ok(s.y > y && Math.abs(s.vy - (vy - g * dt)) < 0.001)
    for (let i = 1; i <= Math.ceil(vy / (g * dt)); i++) s.step(dt)
    const peak = s.y
    assert.ok(Math.abs(peak - y - vy ** 2 / (2 * g)) < 0.04)
    assert.ok(s.vy < 0)
    for (let i = 0; i < 20; i++) s.step(dt)
    assert.ok(s.y < peak)
  }
})

test('keeping one arrow after climbing eases into level flight', async (t) => {
  const physics = await createRapierWorld()
  t.after(() => physics.free())
  const s = new Arena(physics)
  s.enter('flight')
  Object.assign(s, { grounded: false, y: 60, vy: 10 })
  s.step(1 / 120, { dx: 1 })
  assert.ok(s.vy > 9 && s.vy < 10)
  for (let i = 0; i < 200; i++) s.step(1 / 120, { dx: 1 })
  assert.ok(Math.abs(s.vy) < 0.01)
  s.step(1 / 120)
  assert.ok(s.vy < 0)
})
