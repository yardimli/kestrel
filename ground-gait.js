// The lab walks in place. In the hangar each step instead owns a distance:
// the body advances over a planted boot until the other boot touches down.
const smooth = (u) => u * u * (3 - 2 * u)
export class GroundGait {
  state = 'idle'
  phase = 0
  stride = 0
  run = 0
  dip = 0
  pitch = 0
  shift = 0
  side = 1
  progress = 0
  ahead = 0
  behind = 0
  feet = { 1: 0, [-1]: 0 }

  // Turn on two short steps. Keep the current stride through a reversal,
  // then hand the next heel strike directly to the normal walking cycle.
  pivot(dt, run, response) {
    if (!this.startTurn) {
      this.startTurn = {
        side: this.side,
        // Mirror a descending foot into the rise at the same height.
        // This keeps both steps visible even when reversal comes late.
        feet: { ...this.feet },
        step: this.state === 'idle' || this.progress === 1 ? 0 : this.progress,
        stride: this.stride,
        run: this.run,
        endRun: Number(!!run),
        dip: this.dip,
        pitch: this.pitch,
        duration: (run ? 0.35 : 0.48) / Math.sqrt(response),
      }
      this.state = 'turning'
      this.travel = 0
      this.turnTime = 0
    }
    const from = this.startTurn
    this.turnTime += dt
    const u = Math.min(1, this.turnTime / from.duration)
    this.yaw = smooth(u)
    const second = u >= 0.5
    const step = second ? u * 2 - 1 : u * 2
    this.side = second ? -from.side : from.side
    const liftStart = Math.min(from.step, 1 - from.step)
    this.progress = second ? step : liftStart + (1 - liftStart) * step
    const armPhase = second ? step : from.step + (1 - from.step) * step
    this.phase = (this.side === 1 ? 0 : 0.5) + armPhase * 0.5
    this.stride = from.stride + (1 - from.stride) * smooth(Math.min(1, 3 * u))
    this.run = from.run + (from.endRun - from.run) * this.yaw
    this.dip = from.dip * (1 - this.yaw) + 0.13 * Math.sin(Math.PI * u)
    this.pitch = from.pitch * (1 - this.yaw) - 0.08 * Math.sin(Math.PI * u)
    this.shift = this.side * 0.11 * Math.sin(Math.PI * step) ** 2
    const reach = 0.78 + 0.28 * from.endRun
    const outward = second ? step * step : 0
    const travel = reach * outward
    const delta = travel - this.travel
    this.travel = travel
    // Bring the feet close under the hips for the pivot, then split the
    // stance again as the second foot lands in the new direction.
    this.feet[from.side] =
      from.feet[from.side] * (1 - smooth(Math.min(1, u * 2))) +
      (second ? 2 * reach * smooth(step) - travel : 0)
    this.feet[-from.side] = from.feet[-from.side] * (1 - smooth(Math.min(1, u * 2))) - travel
    if (u === 1) {
      this.side = from.side
      this.state = 'moving'
      this.ahead = this.behind = reach
      this.travel = 0
      this.startTurn = null
      this.yaw = 0
    }
    return delta
  }

  begin(target, response) {
    const first = this.state === 'idle'
    this.state = first ? 'starting' : target ? 'moving' : 'braking'
    this.progress = 0
    this.initialRun = this.run
    this.endRun = target ? Number(target === 2) : this.run
    this.nextReach = target ? 0.78 + 0.28 * this.endRun : 0
    this.distance = this.ahead + this.nextReach
    const speed = 3.3 + 5.7 * this.endRun
    // Adjust the duration of the push and brake, never the foot anchor.
    this.duration = (this.distance / speed) * (this.state === 'moving' ? 1 : 2 / response)
  }

  advance(dt, target, response, slide = 0, friction = 1) {
    if (this.state === 'idle' && !target) return 0
    if (this.state === 'idle' || this.progress === 1) {
      // Grip affects push-off. The extra sliding distance already lengthens
      // the braking step, so avoid applying the same penalty twice.
      this.begin(target, this.state === 'idle' ? response * Math.sqrt(friction) : response)
      // Extend deceleration at the same entry speed. Only the final
      // braking step slides, leaving the preceding footfall planted.
      this.slide = this.state === 'braking' ? slide : 0
      this.duration *= 1 + this.slide / this.distance
    }
    const scale = 1 + this.slide / this.distance
    const previous = this.travel || 0
    const u = (this.progress = Math.min(1, this.progress + dt / this.duration))
    const starting = this.state === 'starting',
      stopping = this.state === 'braking'
    const travel = this.distance * (starting ? u * u : stopping ? u * (2 - u) : u)
    const blend = smooth(u)
    this.run = this.initialRun + (this.endRun - this.initialRun) * blend
    this.phase = (this.side === 1 ? 0 : 0.5) + u * 0.5
    this.stride = starting ? blend : stopping ? 1 - blend : 1
    const load = Math.sin(Math.PI * u) ** 2
    this.shift = this.side * load * 0.09
    this.dip = load * (starting ? 0.1 : stopping ? 0.14 + 0.1 * this.run : 0)
    this.pitch = load * (starting ? 0.08 : stopping ? -0.13 - 0.15 * this.run : 0)
    this.feet[this.side] = this.ahead - travel
    this.feet[-this.side] =
      -this.behind + (this.behind + this.distance + this.nextReach) * blend - travel
    this.travel = travel
    if (u === 1) {
      this.travel = 0
      this.side *= -1
      this.behind = this.nextReach
      this.ahead = this.nextReach
      if (stopping) Object.assign(this, new GroundGait())
    }
    return (travel - previous) * scale
  }
}
