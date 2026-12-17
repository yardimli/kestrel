import test from 'node:test'
import { Scene, Vector3 } from 'three'
import { build } from './model.js'
import assert from 'node:assert/strict'
import { Arena, safeHeight, fatalHeight } from './arena.js'
import { width, roof } from './map.js'
const tick = (a, seconds, dx = 0, dy = 0, run = false) => {
  for (let i = 0; i < Math.round(120 * seconds); i++) a.step(1 / 120, { dx, dy, run })
}
function fly() {
  const a = new Arena()
  a.action('KeyT')
  tick(a, 2.4)
  assert.equal(a.mode, 'flight')
  return a
}
test('touchdown keeps the airborne bend, compresses once and rises smoothly', () => {
  const a = new Arena()
  a.action('Space')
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

test('a second jump reverses the current landing bend without a neutral frame', () => {
  for (const speed of [0, 1, 2])
    for (const delay of [0, 0.06, 0.13, 0.21, 0.35, 0.42]) {
      const a = new Arena()
      if (speed) tick(a, 0.8, 1, 0, speed === 2)
      a.action('Space')
      tick(a, 0.4)
      while (!a.grounded && a.age < 3) tick(a, 1 / 120)
      tick(a, delay)
      const dip = a.landingDip
      assert.ok(dip > 0)
      a.action('Space')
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

test('transition from a loaded pose keeps both boots on the ground', () => {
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

test('landing and returning retain current hover motion and fade it out', () => {
  for (const key of ['KeyL', 'KeyT']) {
    const a = fly()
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

test('jump only takes off once, and either wall can be climbed', () => {
  for (const dir of [1, -1]) {
    const a = new Arena()
    a.action('Space')
    tick(a, 0.25)
    const speed = a.vy
    a.action('Space')
    assert.equal(a.vy, speed)
    tick(a, 1.2)
    assert.ok(a.grounded)
    tick(a, 5, dir, 0, true)
    assert.ok(Math.abs(a.x) < 26.35 && Math.abs(a.x) >= 26.05 - 1e-6)
    a.action('KeyT')
    assert.equal(a.mode, 'walker')
    a.action('Space')
    tick(a, 1.16, dir)
    assert.equal(a.mode, 'climb')
    tick(a, 1.1)
    assert.equal(a.y, 6.5)
    assert.ok(a.grounded)
  }
})
test('wind drifts, reverse pitches tail down and a held reverse turns', () => {
  const a = fly()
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
test('flight envelope clears walls, roof, ledges and floor', () => {
  const a = fly()
  tick(a, 4, 1)
  assert.ok(a.x < 24)
  tick(a, 6, 0, 1)
  assert.ok(a.y <= roof - 2.8)
  assert.equal(a.rpm, 20)
  tick(a, 8, 1)
  assert.ok(a.x <= width - 4)
  tick(a, 4, 0, -1)
  assert.equal(a.y, 25)
  a.action('KeyT')
  tick(a, 3)
  assert.ok(a.grounded)
  assert.equal(a.y, 23)
  assert.equal(a.health, 100)
})
test('deck underside stops both rotor and walker', () => {
  const a = fly()
  tick(a, 0.8, 0, 1)
  tick(a, 7, 1)
  assert.ok(a.x > 60)
  tick(a, 2, 0, 1)
  assert.ok(a.y <= 10.8)
  a.action('KeyT')
  tick(a, 3)
  assert.equal(a.y, 0)
  a.action('Space')
  tick(a, 0.6)
  assert.ok(a.y < 4)
})
test('landing locks gear and transformation through rotor stop and restart', () => {
  const a = fly()
  a.action('KeyL')
  assert.equal(a.mode, 'flight')
  a.action('KeyD')
  tick(a, 1)
  a.action('KeyL')
  tick(a, 4)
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
test('safe, damaging, cumulative and fatal falls, followed by restart', () => {
  const a = fly()
  function drop(y) {
    a.y = y
    a.action('KeyT')
    tick(a, 4)
  }
  drop(safeHeight)
  assert.equal(a.health, 100)
  a.action('KeyT')
  tick(a, 2)
  drop(14)
  assert.ok(a.health > 0 && a.health < 100)
  a.action('KeyT')
  tick(a, 2)
  drop(14)
  assert.equal(a.mode, 'broken')
  a.action('KeyR')
  assert.equal(a.health, 100)
  a.action('KeyT')
  tick(a, 2)
  drop(fatalHeight)
  assert.equal(a.health, 0)
})
test('changing response alters acceleration and braking while speed settles', () => {
  const a = new Arena(),
    b = new Arena()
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

test('jump crouches on planted boots, ignores repeated presses and extends into liftoff', () => {
  const a = new Arena()
  a.action('Space')
  tick(a, 0.14)
  assert.ok(a.grounded && a.jumpDip > 0.5)
  a.action('Space')
  tick(a, 0.07)
  assert.ok(a.grounded && a.jumpDip < 0.04)
  tick(a, 0.02)
  assert.ok(!a.grounded && a.vy > 12 && a.y > 0)
})

test('support boot stays fixed in world space through push-off, cruising and braking', () => {
  const rig = build(new Scene(), () => {})
  const feet = rig.root.getObjectsByProperty('name', 'boot')
  for (const run of [false, true]) {
    const a = new Arena()
    let side, anchor
    for (let i = 0; i < 260; i++) {
      const last = a.x
      a.step(1 / 120, { dx: i < 130 ? 1 : 0, run })
      const g = a.gait
      rig.walker(0, g.phase, g.stride, g.run, g)
      rig.root.position.x = a.x
      const boot = feet.map((f) => f.getWorldPosition(new Vector3())).find((p) => p.z * g.side > 0)
      if (side !== g.side) {
        side = g.side
        anchor = boot.x
      }
      assert.ok(Math.abs(boot.x - anchor) < 1e-5)
      assert.ok(Math.abs(boot.y - 0.28) < 1e-5)
      if (g.stride > 0.001 && g.progress < 0.99999) assert.ok(a.x > last)
    }
    assert.equal(a.gait.state, 'idle')
    assert.equal(a.vx, 0)
  }
})
test('held reversals exchange pivot feet and continue the stride without standing idle', () => {
  for (const run of [false, true]) {
    const a = new Arena()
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

test('ground ends at the drawn lip and side clearance never teleports a falling walker', () => {
  for (const dir of [1, -1])
    for (const [edge, top] of [
      [28, 6.5],
      [60, 15],
      [96, 23],
    ]) {
      const a = new Arena()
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

test('all three ledges are targeted during compression and caught while rising', () => {
  for (const dir of [1, -1])
    for (const [edge, base, top] of [
      [28, 0, 6.5],
      [60, 6.5, 15],
      [96, 15, 23],
    ]) {
      const a = new Arena()
      a.dir = dir
      a.x = dir * (edge - 1.65)
      a.y = base
      a.action('Space')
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
test('flight sparks fire once per impact, at the wall or ceiling beyond the buffer', () => {
  for (const dir of [-1, 1]) {
    const a = fly(),
      hits = []
    a.onImpact = (hit) => hits.push(hit)
    tick(a, 4, dir)
    assert.equal(hits.length, 1)
    assert.equal(hits[0].x, dir * 28)
    assert.equal(hits[0].nx, -dir)
    tick(a, 0.45, -dir)
    tick(a, 2, dir)
    assert.equal(hits.length, 2)
    tick(a, 6, 0, 1)
    assert.equal(hits.length, 3)
    assert.equal(hits[2].y, roof)
    assert.equal(hits[2].ny, -1)
    assert.equal(a.health, 100)
  }
})
test('walker sparks occur only at damaging touchdowns', () => {
  const a = new Arena(),
    hits = []
  a.onImpact = (hit) => hits.push(hit)
  a.action('Space')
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
test('helicopter heading, pitch and position stay continuous through both reversals', () => {
  for (const dir of [1, -1]) {
    const a = fly()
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
      assert.ok((a.x - x) * dir < 0 && Math.abs(a.x - x) <= 10 / 120 + 1e-7)
    }
    assert.equal(a.dir, -dir)
    assert.equal(a.turn, 0)
    assert.ok(a.tilt < 0)
  }
})

test('kneeling reverses smoothly and stands before moving, jumping or launching', () => {
  for (const action of ['walk', 'run', 'Space', 'KeyT', 'KeyK']) {
    const a = new Arena()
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
    if (action === 'Space') assert.ok(a.jumping)
  }
})

test('open jumps keep the arms below the overhead reach', () => {
  const a = new Arena()
  a.action('Space')
  tick(a, 0.17)
  assert.ok(a.grounded && a.jumpReach === 0 && !a.grab)
  tick(a, 0.48)
  assert.ok(a.vy > 0 && a.jumpReach === 0)
  tick(a, 0.42)
  assert.ok(a.vy < 0 && a.jumpReach === 0)
  tick(a, 0.45)
  assert.ok(a.grounded && a.jumpReach === 0)
})
test('10.8 m is safe and 16.2 m is fatal at full integrity', () => {
  for (const [height, health] of [
    [10.8, 100],
    [10.81, 99],
    [16.19, 1],
    [16.2, 0],
  ]) {
    const a = new Arena()
    a.grounded = false
    a.y = a.peak = height
    tick(a, 2)
    assert.equal(a.health, health)
  }
})

test('directional launch accepts either key order but arrows turn without changing momentum', () => {
  for (const dir of [-1, 1]) {
    for (const order of ['arrow first', 'space first', 'vertical']) {
      const a = new Arena()
      a.action('Space', order === 'arrow first' ? dir : 0)
      tick(a, 0.05, order === 'space first' ? dir : 0)
      tick(a, 0.23)
      assert.ok(a.jumping)
      const x = a.x
      const speed = order === 'vertical' ? 0 : dir * 3.3
      tick(a, 0.4, -dir, 0, true)
      assert.ok(Math.abs(a.x - x - 0.4 * speed) < 1e-6)
      assert.equal(a.vx, speed)
      assert.equal(a.dir, -dir)
      assert.equal(Math.round(Math.cos(a.walkerYaw)), -dir)
    }
  }
})
test('turning away from a ledge cancels the catch without steering the jump', () => {
  for (const dir of [-1, 1]) {
    const a = new Arena()
    a.dir = dir
    tick(a, 0.75, dir, 0, true)
    a.action('Space')
    tick(a, 0.26)
    const vx = a.vx
    tick(a, 0.14, -dir)
    assert.ok(Math.abs(Math.cos(a.walkerYaw)) < 0.04)
    assert.equal(a.vx, vx)
    tick(a, 1)
    assert.ok(a.grounded && a.dir === -dir && a.y === 0)
  }
})

test('walk and run off every deck without losing the stride or skipping the fall', () => {
  for (const dir of [-1, 1])
    for (const run of [false, true])
      for (const [edge, top, floor] of [
        [28, 6.5, 0],
        [60, 15, 6.5],
        [96, 23, 15],
      ]) {
        const a = new Arena()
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
              assert.notEqual(a.gait.phase, phase)
              assert.equal(a.fallingStride, 1)
            }
          } else if (frames) break
        }
        assert.ok(frames > 80 && a.grounded && a.y === floor)
      }
})

test('walking and running preserve horizontal launch velocity on key release', () => {
  for (const run of [false, true]) {
    const a = new Arena()
    tick(a, 0.72, 1, 0, run)
    const vx = a.vx
    a.action('Space')
    tick(a, 0.55)
    assert.ok(a.jumping && vx > 3)
    assert.equal(a.vx, vx)
    tick(a, 0.15, -1)
    assert.equal(a.vx, vx)
  }
})
test('moving jump keeps every step of horizontal travel through the crouch and liftoff', () => {
  for (const dir of [-1, 1])
    for (const run of [false, true])
      for (const held of [false, true]) {
        const a = new Arena()
        a.dir = dir
        tick(a, 0.78, dir, 0, run)
        const { vx, x } = a
        a.action('Space')
        for (let i = 1; i <= 42; i++) {
          tick(a, 1 / 120, held ? dir : 0, 0, run)
          assert.equal(a.vx, vx)
          assert.ok(Math.abs(a.x - x - (vx * i) / 120) < 1e-6)
        }
        assert.ok(a.jumping)
      }
})
test('both boots stay planted through moving jump compression and runs lean farther', () => {
  const rig = build(new Scene(), () => {})
  const boots = rig.root.getObjectsByProperty('name', 'boot')
  const lean = []
  for (const run of [false, true]) {
    const a = new Arena()
    tick(a, 0.75, 1, 0, run)
    a.action('Space')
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
test('moving jumps carry the stride past takeoff and never grab a lip', () => {
  for (const dir of [-1, 1])
    for (const run of [false, true]) {
      const a = new Arena()
      a.dir = dir
      a.x = dir * (28 - (run ? 10 : 4))
      tick(a, 0.75, dir, 0, run)
      const lead = -a.gait.side
      a.action('Space')
      tick(a, 0.7)
      assert.equal(a.jumpPose.lead, lead)
      assert.ok(a.jumpPose.tuck > 0.9 && !a.jumpReach)
      tick(a, 1)
      assert.ok(a.grounded && a.y === 0 && a.mode === 'walker')
    }
})
test('short approach step aligns a standing jump from either side of the ideal gap', () => {
  for (const gap of [0.4, 2.95]) {
    const a = new Arena()
    a.x = 60 - gap
    a.y = 6.5
    a.action('Space')
    assert.ok(a.alignment)
    tick(a, 1.55)
    assert.equal(a.mode, 'climb')
    assert.ok(a.startY > 15 - 3.8)
  }
})
test('jetpack restarts in air and runs for 15 seconds with a minute refill', () => {
  const a = new Arena()
  a.action('Space')
  tick(a, 0.95)
  assert.ok(a.vy < 0 && a.fuel === 15)
  const press = (n) => {
    for (let i = 0; i < n * 120; i++) a.step(1 / 120, { space: true, dx: -1 })
  }
  press(0.4)
  assert.ok(a.jet && a.vy > 0 && a.x === 0)
  press(14.6)
  assert.equal(a.fuel, 0)
  press(0.1)
  assert.ok(!a.jet && a.fuel === 0)
  a.y = a.peak = 0
  tick(a, 30)
  assert.ok(Math.abs(a.fuel - 7.5) < 1e-7)
  tick(a, 30)
  assert.ok(a.fuel > 14.999)
})
test('helicopter uses a full tank in 45 seconds then returns to walker', () => {
  const a = fly()
  a.fuel = 15
  tick(a, 44.9)
  assert.equal(a.mode, 'flight')
  tick(a, 0.11)
  assert.equal(a.mode, 'return')
  assert.equal(a.fuel, 0)
})
test('wall impact eases out the stride and rebounds just once per sustained press', () => {
  for (const dir of [-1, 1]) {
    const a = new Arena()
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
