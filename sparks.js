import * as T from 'three'

// Keep fragments in world space. One instanced mesh draws all the streaks,
// including simultaneous impacts on a wall and an overhead deck.
export function createSparks(scene) {
  const pool = Array.from({ length: 96 }, () => ({
    pos: new T.Vector3(),
    velocity: new T.Vector3(),
    life: 0,
    duration: 0,
  }))
  const streaks = new T.InstancedMesh(
    new T.OctahedronGeometry(1),
    new T.MeshBasicMaterial({ toneMapped: false }),
    pool.length,
  )
  streaks.instanceMatrix.setUsage(T.DynamicDrawUsage)
  streaks.frustumCulled = false
  streaks.count = 0
  const flash = new T.PointLight(0xff8822, 0, 4)
  scene.add(streaks, flash)
  const transform = new T.Object3D(),
    axis = new T.Vector3(0, 1, 0),
    direction = new T.Vector3()
  const hot = new T.Color(0xffffdd),
    gold = new T.Color(0xffbd24),
    ember = new T.Color(0xff4807)
  const tint = new T.Color()
  let next = 0
  function burst({ x, y, nx, ny, strength }) {
    // Send particles away from the actual surface, inside the clearance gap.
    const count = Math.round(15 + strength * 21)
    flash.position.set(x + 0.34 * nx, y + 0.34 * ny, 0.42)
    flash.intensity = 15 + strength * 28
    for (let i = 0; i < count; i++) {
      const p = pool[next]
      next = (next + 1) % pool.length
      const angle = (Math.random() - 0.5) * 2.86
      const speed = (4 + Math.random() * 7) * (0.7 + 0.5 * strength)
      const normal = Math.cos(angle) * speed,
        tangent = Math.sin(angle) * speed
      const z = ny === 1 ? (i % 2 ? 0.4 : -0.4) : 0
      p.pos.set(x + 0.07 * nx, y + 0.07 * ny, z)
      p.velocity.set(
        nx * normal - ny * tangent,
        ny * normal + nx * tangent,
        (Math.random() - 0.38) * 5,
      )
      p.life = p.duration = 0.2 + Math.random() * 0.29
    }
  }
  function update(dt) {
    flash.intensity *= Math.exp(-dt * 21)
    let n = 0
    for (const p of pool) {
      if (p.life <= 0) continue
      const u = p.life / p.duration
      const speed = p.velocity.length()
      transform.position.copy(p.pos)
      transform.quaternion.setFromUnitVectors(axis, direction.copy(p.velocity).normalize())
      const radius = 0.012 + 0.024 * u
      transform.scale.set(radius, 0.024 + speed * 0.022 * u, radius)
      transform.updateMatrix()
      streaks.setMatrixAt(n, transform.matrix)
      tint
        .copy(ember)
        .lerp(gold, Math.min(1, u * 1.8))
        .lerp(hot, Math.max(0, (u - 0.65) / 0.35))
      streaks.setColorAt(n++, tint)
      p.pos.addScaledVector(p.velocity, dt)
      p.velocity.y -= 19 * dt
      p.life -= dt
    }
    streaks.count = n
    if (n) {
      streaks.instanceMatrix.needsUpdate = true
      streaks.instanceColor.needsUpdate = true
    }
  }
  function reset() {
    for (const p of pool) p.life = 0
    streaks.count = flash.intensity = 0
  }
  return { burst, update, reset }
}
