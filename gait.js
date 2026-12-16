// One phase cycle is two steps. At 0 the +Z boot lands, at 0.5 the -Z boot lands.
// Keep time in simulation seconds so quarter-speed playback covers every pose.
const smooth = (x) => {
  const u = Math.max(0, Math.min(1, x))
  return u * u * (3 - 2 * u)
}
const cadence = (run) => 0.9 + 0.63 * run

export class Gait {
  state = 'idle'
  phase = 0
  stride = 0
  run = 0
  dip = 0
  shift = 0
  pitch = 0
  elapsed = 0

  // Finish a committed footfall before acting on a new request. The caller
  // keeps passing the latest button selection, including idle before a jump.
  update(dt, target) {
    if (this.state === 'idle') {
      if (!target) return
      this.state = 'starting'
      this.elapsed = 0
      this.run = Number(target === 2)
    }
    if (this.state === 'moving') {
      if (target) {
        const change = dt / 0.32
        this.run = Math.max(0, Math.min(1, this.run + (target === 2 ? change : -change)))
        this.phase = (this.phase + dt * cadence(this.run)) % 1
        return
      }
      // Pick the next heel strike instead of fading both legs mid-step.
      this.state = 'braking'
      this.elapsed = 0
      this.contact = Math.ceil(this.phase * 2) / 2
      this.approach = (this.contact - this.phase) / cadence(this.run)
    }

    this.elapsed += dt
    if (this.state === 'starting') this.pushOff()
    else this.brake()
  }

  pushOff() {
    // Load the +Z leg with both boots planted, then let the other boot
    // swing through. Reach normal cadence at the first heel strike.
    const loadTime = 0.17 - 0.04 * this.run
    const load = smooth(this.elapsed / loadTime)
    const u = Math.max(0, Math.min(1, ((this.elapsed - loadTime) * cadence(this.run)) / 0.625))
    this.phase = 0.5 * u * u * (1.75 - 0.75 * u)
    this.stride = smooth(u)
    this.dip = (0.12 + 0.09 * this.run) * load * (1 - smooth(u / 0.52))
    this.shift = 0.115 * load * (1 - smooth(u))
    this.pitch = (0.09 + 0.1 * this.run) * load * (1 - smooth(u))
    if (u === 1) this.state = 'moving'
  }

  brake() {
    const sinceContact = this.elapsed - this.approach
    if (sinceContact < 0) {
      this.phase = this.contact + sinceContact * cadence(this.run)
      return
    }
    // The lead boot absorbs the stop. Give the trailing boot one shorter
    // recovery step, then straighten the knees after both feet are down.
    const u = Math.min(1, (sinceContact * cadence(this.run)) / 0.65)
    const weight = smooth(u / 0.32) * (1 - smooth((u - 0.32) / 0.68))
    this.phase = this.contact + 0.5 * u * (1.3 + u * (0.4 - 0.7 * u))
    this.stride = 1 - smooth((u - 0.12) / 0.76)
    this.shift = (this.contact === 0.5 ? -1 : 1) * 0.12 * weight
    this.dip = (0.095 + 0.12 * this.run) * weight
    this.pitch = -(0.13 + 0.18 * this.run) * weight
    if (u === 1) {
      this.state = 'idle'
      this.phase = this.run = 0
      this.shift = this.pitch = this.dip = 0
    }
  }
}
