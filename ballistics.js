// Distances are measured along the actual XY path, including homing turns.
// Zoom gates new locks, but never changes how far a round already in flight goes.
export const reach = { gun: 26, labGun: 30, missile: 30, autoMissile: 40, rover: 20, disc: 16, tank: 24 }

// Clip the final bullet sweep at the exact range boundary. Spent rockets
// keep their velocity and collision sweep, but lose all thrust and steering.
export function travel(shot, p) {
  if (shot.spent) return p
  const prev = shot.mesh.position
  const dx = p.x - prev.x,
    dy = p.y - prev.y
  const distance = Math.hypot(dx, dy)
  if (distance < shot.remaining) {
    shot.remaining -= distance
    return p
  }
  const t = distance ? shot.remaining / distance : 0
  shot.remaining = 0
  shot.spent = true
  if (!shot.heavy) return { x: prev.x + t * dx, y: prev.y + t * dy }
  shot.target = null
  shot.body.setGravityScale(1, true)
  const motor = shot.mesh.getObjectByName('motor')
  if (motor) motor.visible = false
  return p
}
