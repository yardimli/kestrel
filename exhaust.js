import * as T from 'three'

// Progress runs backwards on return. Cut the flames at touchdown and
// let the exhaust already in the air disperse on its own.
export function thrust(progress, returning) {
  const fade = T.MathUtils.smoothstep
  return returning
    ? fade(progress, 0.18, 0.24) * (1 - fade(progress, 0.36, 0.42))
    : fade(progress, 0.2, 0.28) * (1 - fade(progress, 0.42, 0.55))
}

// A single soft-edged texture works from any camera angle, including
// looking directly into a nozzle. Use normal blending against the pale sky.
function plumeTexture() {
  const size = 64
  const pixels = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const radius = Math.hypot(x - 31.5, y - 31.5) / 32
      const alpha = 1 - T.MathUtils.smoothstep(radius, 0.08, 1)
      pixels.set([255, 255, 255, Math.round(255 * alpha)], (y * size + x) * 4)
    }
  }
  const map = new T.DataTexture(pixels, size, size)
  map.magFilter = map.minFilter = T.LinearFilter
  map.needsUpdate = true
  return map
}

export function createExhaust(scene, root) {
  const map = plumeTexture()
  function sprite(parent, color, order) {
    const part = new T.Sprite(
      new T.SpriteMaterial({ map, color, depthWrite: false, toneMapped: false }),
    )
    part.renderOrder = order
    parent.add(part)
    return part
  }

  const engines = root.getObjectsByProperty('name', 'turbine').map((pod, side) => {
    // Local -X follows the back of the turbine as the whole rack pitches.
    const nozzle = new T.Group()
    pod.add(nozzle)
    nozzle.position.x = -0.557
    const downward = new T.Quaternion()
    const axis = new T.Vector3(0, 0, 1)
    const glow = sprite(nozzle, 0xff690a, 2)
    const flame = Array.from({ length: 14 }, (_, i) => ({
      outer: sprite(nozzle, i < 6 ? 0xff990e : 0xff4b08, 3),
      core: sprite(nozzle, i < 3 ? 0xe3ffff : 0xffed91, 4),
    }))

    // Smoke lives in world space, so it trails behind instead of rotating
    // with the walker. Reuse a small pool even in quarter-speed playback.
    const smoke = Array.from({ length: 20 }, () => {
      const puff = sprite(scene, 0x626d78, 1)
      puff.visible = false
      return { puff, age: 1, strength: 0 }
    })
    let next = 0
    let interval = 0
    const lifetime = 0.32
    return (power, time, dt, lean) => {
      nozzle.visible = power > 0
      if (power > 0) {
        // Cancel the animated rack rotation. Only powered steering
        // angles the jet opposite the requested direction of travel.
        downward.setFromAxisAngle(axis, Math.PI / 2 - lean)
        pod.getWorldQuaternion(nozzle.quaternion).invert().multiply(downward)
        const pulse = time * 38 + side * 2.7
        const length = power * (0.82 + 0.025 * Math.sin(pulse))
        glow.scale.setScalar(0.43 * power)
        glow.material.opacity = 0.28 * power
        flame.forEach(({ outer, core }, i) => {
          const u = i / (flame.length - 1)
          const wave = pulse - 10 * u
          outer.position.set(-u * length, 0, 0)
          core.position.copy(outer.position)
          const width = (0.31 - 0.14 * u) * (1 + 0.04 * Math.sin(wave)) * Math.sqrt(power)
          outer.scale.setScalar(width)
          core.scale.setScalar(width * 0.63)
          outer.material.opacity = power * (1 - u ** 2) * 0.58
          core.material.opacity = power * (1 - T.MathUtils.smoothstep(u, 0.12, 0.8))
        })
        interval -= dt
        if (interval <= 0) {
          interval = 0.025
          const particle = smoke[next]
          next = (next + 1) % smoke.length
          particle.age = 0
          particle.strength = power
          particle.puff.position.set(-length * 0.75, 0, 0)
          nozzle.localToWorld(particle.puff.position)
        }
      } else interval = 0

      for (const particle of smoke) {
        if (particle.age >= lifetime) continue
        particle.age += dt
        const u = particle.age / lifetime
        const { puff, strength } = particle
        puff.visible = u < 1
        puff.position.y -= dt * 2.6 * (1 - u)
        puff.scale.setScalar(0.35 + 0.52 * u)
        puff.material.opacity = 0.16 * strength * Math.max(0, 1 - u) ** 2
      }
    }
  })
  return (progress, returning, time, dt, jet = false, lean = 0) => {
    const power = jet ? 1.55 : thrust(progress, returning)
    for (const update of engines) update(power, time, dt, jet ? lean : 0)
  }
}
