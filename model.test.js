// These tests inspect the actual Three.js rig without a WebGL renderer.
// Use apache.test.js for the browser controls and page loading checks.

import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene, Vector3, Box3 } from 'three'
import { build, flightTiming } from './model.js'
import { createExhaust, thrust } from './exhaust.js'
import { Gait } from './gait.js'
import { LandingCycle } from './landing.js'
import { airborneRate, extendingRotor, returnRotor, rotorRates } from './rotor.js'

test('bearings, helmet, rotor and turbines keep rigid world transforms in both directions', () => {
  const model = build(new Scene(), () => {})
  const parts = []
  model.root.traverse((obj) => {
    if (obj.name) parts.push(obj)
  })
  assert.equal(parts.filter((p) => p.name === 'bearing').length, 8)
  assert.equal(parts.filter((p) => p.name === 'turbine').length, 2)
  const helmet = model.root.getObjectByName('helmet')
  const height = () => helmet.getWorldPosition(new Vector3()).y - model.root.position.y
  const start = height()
  const axes = [new Vector3(), new Vector3(), new Vector3()]
  for (let i = 0; i <= 240; i++) {
    const t = 1 - Math.abs(i - 120) / 120
    model.pose(t, 0)
    model.root.updateMatrixWorld(true)
    for (const part of parts) {
      part.matrixWorld.extractBasis(...axes)
      for (let k = 0; k < 3; k++) {
        const msg = part.name + ' at frame ' + i
        assert.ok(Math.abs(axes[k].length() - 1) < 1e-6, msg)
        assert.ok(Math.abs(axes[k].dot(axes[(k + 1) % 3])) < 1e-6, msg)
      }
    }
    if (i === 120) assert.ok(height() < 0.1)
  }
  assert.ok(Math.abs(height() - start) < 1e-6)
})

test('tail rotor follows the near ankle while the stabilizer follows the opposite leg', () => {
  const { root, pose } = build(new Scene(), () => {})
  const pos = (name) =>
    root.getObjectByName(name).getWorldPosition(new Vector3()).sub(root.position)
  const fin = pos('stabilizer'),
    fan = pos('tailRotor')
  assert.ok(fin.z < 0 && fan.z > 0)
  assert.ok(fin.y < -2 && fan.y < -2)
  pose(1, 0)
  for (const name of ['stabilizer', 'tailRotor']) {
    const point = pos(name)
    assert.ok(point.x < -2.6 && Math.abs(point.y) < 0.1)
  }
})
test('walk and run alternate planted feet and return to the idle stance', () => {
  const { root, walker } = build(new Scene(), () => {})
  const feet = root.getObjectsByProperty('name', 'boot')
  assert.equal(feet.length, 2)
  for (const run of [0, 1]) {
    for (let i = 0; i < 100; i++) {
      const phase = i / 100
      walker(phase, phase, 1, run)
      feet.forEach((foot) => {
        const cycle = (phase + (foot.getWorldPosition(new Vector3()).z > 0 ? 0 : 0.5)) % 1
        const height = foot.getWorldPosition(new Vector3()).y
        if (cycle < (run ? 0.37 : 0.58)) assert.ok(Math.abs(height - 0.28) < 0.001)
        if (cycle === 0.8) assert.ok(height > 0.55)
      })
    }
  }
  walker(0, 0, 0, 0)
  for (const foot of feet)
    assert.ok(Math.abs(foot.getWorldPosition(new Vector3()).y - 0.28) < 0.001)
})

test('paired blade sleeves telescope monotonically and collapse along the same path', () => {
  const { root, pose } = build(new Scene(), () => {})
  const sleeves = root.getObjectsByProperty('name', 'bladeSleeve')
  const wings = root.getObjectsByProperty('name', 'tailplane')
  assert.equal(sleeves.length, 12)
  assert.equal(wings.length, 2)
  const travel = () =>
    sleeves.filter((b) => b.parent.name === 'bladeSleeve').map((b) => b.position.x)
  const samples = []
  for (let i = 0; i <= 100; i++) {
    pose(i / 100, 0)
    const offsets = travel()
    assert.deepEqual(offsets.slice(0, 5), offsets.slice(5))
    offsets.forEach((x, k) => assert.ok(x >= 0 && x <= 0.52 && (!i || x >= samples[i - 1][k])))
    samples.push(offsets)
  }
  assert.ok(samples[0].every((x) => x === 0))
  assert.ok(samples[100].every((x) => x === 0.52))
  assert.ok(samples[85][0] > samples[85][4])
  for (const wing of wings) assert.ok(Math.abs(wing.rotation.y) < 1e-6)
  for (let i = 100; i >= 0; i--) {
    pose(i / 100, 0)
    assert.deepEqual(travel(), samples[i])
  }
  for (const wing of wings) {
    assert.ok(wing.parent.visible)
    assert.ok(Math.abs(wing.rotation.y) === Math.PI / 2)
    assert.ok(Math.abs(wing.parent.position.z) > 0.29)
  }
})

test('pod shells clear the torso in walker gaits and intakes clear the roof in flight', () => {
  const { root, walker, pose } = build(new Scene(), () => {})
  const core = root.children.find((c) => c.userData.torso)
  const pods = root.getObjectsByProperty('name', 'turbine')
  const pos = new Vector3()
  for (const gait of [0, 1, 2]) {
    for (let i = 0; i < 24; i++) {
      walker(i, i / 24, Number(gait > 0), Number(gait === 2))
      for (const pod of pods) {
        pod.localToWorld(pos.set(0.355, -0.21, 0))
        assert.ok(core.worldToLocal(pos).x < -1.04)
      }
    }
  }
  pose(1, 0)
  for (const pod of pods) {
    pod.localToWorld(pos.set(0.444, -0.213, 0))
    assert.ok(core.worldToLocal(pos).y > 0.596)
  }
})

test('boots stay clear of the pad and remain planted through compression and extension', () => {
  const { root, pose, walker } = build(new Scene(), () => {})
  const feet = root.getObjectsByProperty('name', 'boot')
  const bounds = new Box3()

  // Evaluate the boots in world coordinates so parent rotations and the
  // vertical motion of the whole walker are included in the floor check.
  function check(planted) {
    root.updateMatrixWorld(true)
    for (const foot of feet) {
      const y = bounds.setFromObject(foot, true).min.y
      assert.ok(y >= 0)
      if (planted) assert.ok(y < 0.002)
    }
  }
  for (let i = 0; i <= 300; i++) {
    const t = i / 300
    pose(t, 0)
    check(t <= 0.28)
    pose(t, 0, true)
    check(t <= 0.18)
    for (const run of [0, 1]) {
      walker(t, t, 1, run)
      check(false)
      walker(t, t, 1 - t, run * (1 - t))
      check(t === 1)
    }
  }
})

test('push-off, hover, free fall and landing happen in order', () => {
  const { root, pose } = build(new Scene(), () => {})
  const height = (t, back = false, climb = 0) => {
    pose(t, 0, back, climb)
    return root.position.y
  }
  const rest = height(0)
  assert.ok(height(0.17) < rest - 0.6)
  const extended = height(0.28)
  assert.ok(extended > rest)
  assert.ok(height(0.38) > extended + 0.5)
  const cruise = height(1, false, 1)
  assert.ok(cruise > height(1) + 0.6)
  assert.equal(height(1, true), cruise)
  assert.ok(height(0.99, true) > cruise)
  assert.ok(height(0.36, true) < height(0.52, true))
  assert.ok(height(0.6) > 5)
  assert.ok(height(0.92) > height(1))
  assert.ok(height(1, false, 0.16) < height(1))
  assert.ok(height(0.27, true) > extended)
  assert.ok(Math.abs(height(0.18, true) - extended) < 1e-9)
  assert.ok(height(0.113, true) < rest - 0.5)
  assert.equal(height(0, true), rest)
})

test('rotor stays between the engines and lifts, hinges, then telescopes in reversible stages', () => {
  const { root, pose } = build(new Scene(), () => {})
  const head = root.getObjectByName('rotorHead')
  const base = root.getObjectByName('rotorBase')
  const hinges = root.getObjectsByProperty('name', 'bladeHinge')
  const pods = root.getObjectsByProperty('name', 'turbine')
  const slides = root
    .getObjectsByProperty('name', 'bladeSleeve')
    .filter((b) => b.parent.name === 'bladeSleeve')
  assert.equal(hinges.length, 2)
  const folded = -Math.PI / 2
  const low = head.position.y
  pose(1, 0)
  const high = head.position.y
  assert.ok(high - low > 0.5)
  let lift = false,
    pivot = false,
    extend = false
  for (let frame = 0; frame <= 400; frame++) {
    pose(1 - Math.abs(200 - frame) / 200, 0)
    assert.ok(base.visible && head.visible)
    for (const pod of pods) {
      assert.ok(pod.parent.getObjectByName('rotorBase') === base)
      assert.ok(Math.abs(pod.position.z - base.position.z) > 0.38)
    }
    for (const hinge of hinges) {
      const angle = hinge.rotation.z
      if (head.position.y < high) assert.equal(angle, folded)
      if (angle < 0) assert.ok(slides.every((s) => s.position.x === 0))
      if (angle > folded && angle < 0) pivot = true
    }
    if (head.position.y > low && head.position.y < high) lift = true
    if (slides.some((s) => s.position.x > 0)) extend = true
  }
  assert.ok(lift && pivot && extend)
  assert.equal(head.position.y, low)
})

test('hover varies, the aircraft climbs before unfolding and the main blades fold last', () => {
  const { root, pose } = build(new Scene(), () => {})
  const sleeves = root
    .getObjectsByProperty('name', 'bladeSleeve')
    .filter((b) => b.parent.name === 'bladeSleeve')
  const helmet = root.getObjectByName('helmet')
  const hub = root.getObjectByName('rotorHead')
  pose(1, 0, false, 1, 0)
  const start = root.position.clone()
  pose(1, 0, false, 1, 0.7)
  assert.ok(root.position.distanceTo(start) > 0.05)
  assert.ok(Math.abs(root.rotation.z) > 0.01)
  for (const time of [0.7, 2.1]) {
    let previous = -Infinity
    for (let frame = 100; frame >= 18; frame--) {
      const t = frame / 100
      pose(t, 0, true, 1, time)
      root.updateMatrixWorld(true)
      if (t >= flightTiming.bodyStart) assert.ok(root.position.y > previous)
      else assert.ok(root.position.y < previous)
      previous = root.position.y
      if (t >= flightTiming.bodyEnd) {
        if (t >= flightTiming.retractStart) assert.ok(sleeves.every((b) => b.position.x > 0.519))
        if (t === 0.52) assert.ok(sleeves.some((b) => b.position.x > 0 && b.position.x < 0.52))
        if (t === flightTiming.bodyEnd) assert.ok(sleeves.every((b) => b.position.x === 0))
        const top = new Box3().setFromObject(helmet, true).max.y
        assert.ok(hub.getWorldPosition(new Vector3()).y > top + 0.12)
      }
      if (t === flightTiming.bodyEnd)
        assert.ok(helmet.getWorldPosition(new Vector3()).y - root.position.y > 2.2)
      if (t <= flightTiming.rotorEnd) assert.ok(sleeves.every((b) => b.position.x === 0))
    }
  }
  pose(1, 0, false, flightTiming.spinCatch)
  const bounds = new Box3().setFromObject(root, true)
  assert.ok(bounds.min.y > 1 && bounds.min.y < 1.31)
})

test('rotor cutoff carries downward velocity into an accelerating fall', () => {
  const { root, pose } = build(new Scene(), () => {})
  const { bodyEnd, bodyStart, rotorEnd } = flightTiming
  const y = (t) => {
    pose(t, 0, true)
    return root.position.y
  }
  assert.ok(y(bodyStart) - y(1) > 1)
  const delta = 0.001
  const before = y(bodyEnd + delta) - y(bodyEnd)
  let drop = y(bodyEnd) - y(bodyEnd - delta)
  assert.ok(drop > 0 && Math.abs(drop - before) < 0.0001)
  for (let t = bodyEnd - delta; t > rotorEnd; t -= delta) {
    const next = y(t) - y(t - delta)
    assert.ok(next > drop)
    drop = next
  }
  assert.ok(y(bodyEnd) - y(rotorEnd) > 1.3)
})

test('landing and lift keep gear locked and spool changes only on the pad', () => {
  const cycle = new LandingCycle()
  cycle.start(false)
  assert.equal(cycle.phase, 'airborne')
  cycle.start(true)
  const phases = new Set()
  for (let i = 0; i < 400; i++) {
    cycle.update(0.01)
    phases.add(cycle.phase)
    assert.ok(cycle.locked)
    if (cycle.heightBlend < 1) assert.equal(cycle.spoolFraction, 1)
  }
  assert.equal(cycle.spoolFraction, 0)
  assert.equal(cycle.heightBlend, 1)
  cycle.start(true)
  for (let i = 0; i < 400; i++) {
    cycle.update(0.01)
    phases.add(cycle.phase)
    if (cycle.heightBlend > 0) assert.ok(cycle.locked)
    if (cycle.heightBlend < 1) assert.equal(cycle.spoolFraction, 1)
  }
  assert.deepEqual(
    [...phases],
    ['landing', 'stopping', 'parked', 'starting', 'lifting', 'airborne'],
  )
  assert.ok(!cycle.locked)
})

test('all three tires contact the platform and hover motion stops at touchdown', () => {
  const { root, pose } = build(new Scene(), () => {})
  const tires = root.getObjectsByProperty('name', 'tire')
  assert.equal(tires.length, 3)
  for (let i = 0; i <= 100; i++) {
    pose(1, 1, false, 1, i * 0.21, i / 100)
    root.updateMatrixWorld(true)
    for (const tire of tires) {
      const y = new Box3().setFromObject(tire, true).min.y
      assert.ok(y >= -1e-6)
      if (i === 100) assert.ok(Math.abs(y) < 1e-6)
    }
  }
  const parked = root.position.clone()
  pose(1, 1, false, 1, 4, 1)
  assert.ok(parked.equals(root.position))
})

test('rotor accelerates through the catch and settles at hover after each ascent', () => {
  const cycle = new LandingCycle()
  const rate = (progress) => airborneRate(progress, flightTiming, cycle)
  const { descent, hover, ascent } = rotorRates
  assert.ok(descent < hover && hover < ascent)
  assert.equal(rate(0), extendingRotor(1, flightTiming).speed)
  assert.ok(rate(0.8) < hover)
  assert.equal(rate(flightTiming.spinCatch), descent)
  assert.equal(rate(0.55), ascent)
  assert.equal(rate(1), hover)
  cycle.start(true)
  for (let i = 0; i < 100; i++) cycle.update(0.01)
  assert.equal(rate(1), descent)
  for (let i = 0; i < 210; i++) cycle.update(0.01)
  assert.equal(rate(1), 0)
  cycle.start(true)
  for (let i = 0; i < 150; i++) cycle.update(0.01)
  assert.equal(rate(1), ascent)
  for (let i = 0; i < 160; i++) cycle.update(0.01)
  assert.equal(rate(1), hover)
})

test('return climb and descent change speed before braking to an aligned stop', () => {
  const { bodyEnd, returnSeconds } = flightTiming
  const stop = (1 - bodyEnd) * returnSeconds
  for (let i = 0; i < 100; i++) {
    const angle = returnRotor((i * Math.PI) / 50, flightTiming)
    const rate = (t) => (angle(t + 0.00001) - angle(t)) / 0.00001
    for (const [time, expected] of [
      [0, rotorRates.hover],
      [0.25, rotorRates.ascent],
      [0.7, rotorRates.descent],
      [stop, 0],
    ]) {
      assert.ok(Math.abs(rate(time) - expected) < 0.001)
    }
    const brakeAt = (1 - flightTiming.retractStart) * returnSeconds
    let previous = rate(brakeAt)
    for (let step = 1; step <= 20; step++) {
      const current = rate(brakeAt + ((stop - brakeAt) * step) / 20)
      assert.ok(current >= 0 && current < previous)
      previous = current
    }
    assert.ok(Math.abs(Math.sin(angle(stop))) < 1e-8)
    for (let t = 0; t < stop; t += 0.01) assert.ok(rate(t) >= 0)
  }
})

test('main blades start spinning after pivoting and accelerate while extending', () => {
  const { root, pose, spin } = build(new Scene(), () => {})
  const head = root.getObjectByName('rotorHead')
  const sleeves = root.getObjectsByProperty('name', 'bladeSleeve')
  let prior = 0
  for (const t of [0.7, 0.761, 0.82, 0.91, 0.99, 1]) {
    pose(t, 0)
    const { angle, speed } = extendingRotor(t, flightTiming)
    spin(angle, 0)
    if (t <= flightTiming.extensionStart) assert.equal(angle, 0)
    else {
      assert.ok(head.rotation.y > prior && speed > 0)
      if (t < 1) assert.ok(sleeves.some((s) => s.position.x > 0 && s.position.x < 0.52))
    }
    prior = angle
  }
})

test('climb crosses hover height and settles smoothly after the crest', () => {
  const { root, pose } = build(new Scene(), () => {})
  const height = (c) => {
    pose(1, 0, false, c)
    return root.position.y
  }
  const peak = flightTiming.climbPeak
  const hover = height(1)
  assert.ok(height(peak) > hover + 0.25)
  assert.ok(height(peak - 0.1) > hover)
  assert.ok(height(peak + 0.1) > hover)
  assert.ok(height(peak) > height(peak + 0.1))
  assert.ok(Math.abs(height(0.999) - hover) < 0.0001)
})

test('walk and run load the support leg, brake on either foot and settle without clipping', () => {
  const { root, walker } = build(new Scene(), () => {})
  const boots = root.getObjectsByProperty('name', 'boot')
  for (const gait of [1, 2]) {
    for (const delay of [0.1, 0.7]) {
      const motion = new Gait()
      let loaded = false,
        pushed = false,
        braked = false,
        movingTime = 0
      for (let frame = 0; frame < 360; frame++) {
        const dt = 1 / 120
        if (motion.state === 'moving') movingTime += dt
        motion.update(dt, movingTime < delay / (gait === 1 ? 0.9 : 1.53) ? gait : 0)
        walker(frame * dt, motion.phase, motion.stride, motion.run, motion)
        root.updateMatrixWorld()
        const loading = motion.state === 'starting'
        const braking = motion.state === 'braking' && motion.elapsed >= motion.approach
        for (const boot of boots) {
          const { x, y, z } = boot.getWorldPosition(new Vector3()).sub(root.position)
          const floor = new Box3().setFromObject(boot, true).min.y
          assert.ok(floor >= -1e-6)
          if (loading) {
            assert.ok(x * z <= 1e-6)
            if (!motion.stride && motion.shift > 0.08) {
              assert.ok(floor < 0.002 && motion.pitch > 0 && motion.dip > 0.07)
              loaded = true
            }
            if (z < 0 && y + root.position.y > 0.42) pushed = true
          }
          if (braking) {
            const lead = motion.contact === 0.5 ? -1 : 1
            assert.ok(x * z * lead >= -1e-6)
            if (motion.pitch < -0.1 && motion.shift * lead > 0.07) braked = true
          }
          if (motion.state === 'idle') assert.ok(Math.abs(x) < 1e-6 && floor < 0.002)
        }
        if (motion.state === 'idle') break
      }
      assert.ok(loaded && pushed && braked)
      assert.equal(motion.state, 'idle')
    }
  }
})

test('an idle request during push-off completes the footfall before liftoff', () => {
  const motion = new Gait()
  motion.update(0.08, 2)
  const states = new Set()
  for (let i = 0; i < 200; i++) {
    motion.update(0.01, 0)
    states.add(motion.state)
  }
  assert.deepEqual([...states], ['starting', 'moving', 'braking', 'idle'])
  assert.equal(motion.stride, 0)
})

test('the outward drop and its velocity are 80% of the original through rotor catch', () => {
  const { root, pose } = build(new Scene(), () => {})
  const apex = 5.02
  let previous = apex
  let original = apex
  for (let i = 1; i <= 200; i++) {
    const fall = Math.min(1, i / 100)
    const catchProgress = Math.max(0, (i - 100) / 100)
    pose(0.6 + 0.4 * fall, 0, false, catchProgress * flightTiming.spinCatch)
    const baseline = apex - 3.19 * fall ** 2 - 0.82 * catchProgress * (2 - catchProgress)
    assert.ok(Math.abs(previous - root.position.y - 0.8 * (original - baseline)) < 1e-8)
    previous = root.position.y
    original = baseline
  }
  assert.ok(Math.abs(apex - previous - 4.01 * 0.8) < 1e-8)
})

test('twin jets fire on push-off and return fall, then the smoke dissipates', () => {
  const scene = new Scene()
  const { root, pose } = build(scene, () => {})
  const update = createExhaust(scene, root)
  const pods = root.getObjectsByProperty('name', 'turbine')
  for (const back of [false, true]) {
    assert.equal(thrust(0, back), 0)
    assert.equal(thrust(1, back), 0)
    const t = back ? 0.3 : 0.4
    pose(t, 0, back)
    update(t, back, 0, 0.016)
    for (const pod of pods) {
      const nozzle = pod.children.find((child) => child.children.some((c) => c.isSprite))
      assert.ok(nozzle.visible && nozzle.position.x < -0.55)
    }
    const smoke = () => scene.children.filter((c) => c.isSprite && c.visible)
    assert.equal(smoke().length, 2)
    for (let frame = 1; frame <= 32; frame++) update(back ? 0.18 : 0.7, back, frame / 60, 1 / 60)
    assert.equal(smoke().length, 0)
  }
})

test('short jets stay directly below the moving turbine outlets in both directions', () => {
  const scene = new Scene()
  const { root, pose } = build(scene, () => {})
  const update = createExhaust(scene, root)
  for (const back of [false, true]) {
    for (let i = 0; i <= 60; i++) {
      const t = (back ? 60 - i : i) / 100
      pose(t, 0, back)
      update(t, back, i / 60, 1 / 60)
      if (!thrust(t, back)) continue
      for (const pod of root.getObjectsByProperty('name', 'turbine')) {
        const nozzle = pod.children.find((child) => child.children.some((c) => c.isSprite))
        const origin = nozzle.getWorldPosition(new Vector3())
        const tip = nozzle.children.at(-1).getWorldPosition(new Vector3()).sub(origin)
        assert.ok(tip.y < 0 && tip.y >= -0.85)
        assert.ok(Math.hypot(tip.x, tip.z) < 1e-6)
      }
    }
  }
})
