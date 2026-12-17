import { rotorExtensionStart } from './rotor.js'
import { solids, width, roof } from './map.js'
import { GroundGait as Gait } from './ground-gait.js'
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const approach = (v, t, d) => v + clamp(t - v, -d, d)
const ease = (u) => u * u * (3 - 2 * u)
// Moving takeoffs share the 220 ms jump window with standing jumps.
const plantTime = 0.065
const walkRadius = 1.65,
  walkHeight = 5.55,
  rotorRadius = 4.22
// Free flight uses separate acceleration and coast times. Doubling the
// speed with the same horizontal coast time doubles the stopping distance.
const flightSpeed = 20,
  verticalSpeed = 11.1,
  horizontalRamp = 1,
  horizontalCoast = 10 / 14,
  verticalRamp = 0.46,
  verticalCoast = 0.7
// The mechanical pose completes in 1.68 s. Airborne launches skip the
// planted crouch and leg drive, starting at the liftoff pose.
const defaultGravity = 24,
  descentScale = 0.5,
  rotorCatchSeconds = 0.5,
  hoverRecoverySeconds = 0.6,
  liftoff = 0.28,
  launchSeconds = 1.68,
  hipHeight = 2.64
export const safeHeight = 10.8,
  fatalHeight = 16.2
const overlaps = (x, r, p) => x + r > p.left + 1e-6 && x - r < p.right - 1e-6
export function floorAt(x, y, r = 0) {
  return Math.max(
    0,
    ...solids.filter((p) => p.top <= y + 0.00001 && overlaps(x, r, p)).map((p) => p.top),
  )
}
function ceilingAt(x, y, r, margin = 0.001) {
  return Math.min(
    roof,
    ...solids.filter((p) => p.bottom >= y + margin && overlaps(x, r, p)).map((p) => p.bottom),
  )
}
function clear(x, r, low, high) {
  return (
    Math.abs(x) + r <= width &&
    !solids.some((p) => overlaps(x, r, p) && low < p.top - 1e-6 && high > p.bottom + 1e-6)
  )
}

// Walker height is measured from the soles. In flight y is the rotorcraft
// body centre. Convert between them only when the mechanical pose changes.
export const classicPhysics = { floorAt, ceilingAt, clear, obstacles: () => solids }

export class Arena {
  constructor(physics = classicPhysics) {
    this.physics = physics
  }
  gravity = defaultGravity
  friction = 1

  // Game coordinates use the boots in walker mode and the body centre
  // during flight. The kinematic hull follows the active safety envelope.
  get collisionBox() {
    const { x, y, mode } = this
    if (mode === 'walker' || mode === 'climb' || (mode === 'broken' && !this.launchHit))
      return { x, y: y + walkHeight / 2, radius: walkRadius, halfHeight: walkHeight / 2 }
    const below = mode === 'launch'
      ? hipHeight - 2 * ease(clamp((this.launchProgress - 0.36) / 0.34, 0, 1))
      : Math.min(2, Math.max(0.64, y - this.ground))
    return { x, y: y + (2.8 - below) / 2, radius: rotorRadius, halfHeight: (2.8 + below) / 2 }
  }
  x = 0
  y = 0
  vx = 0
  vy = 0
  dir = 1
  mode = 'walker'
  grounded = true
  health = 100
  // Fuel is measured in seconds of full jet thrust.
  fuel = 15
  jet = false
  assisted = false
  alignment = null
  jumpStep = null
  airTime = 0
  get jumpPose() {
    if (!this.jumpStep || this.mode !== 'walker') return null
    const weight = this.windup
      ? ease(clamp(this.windup / plantTime, 0, 1))
      : this.jumping
        ? 1
        : ease(clamp((this.recover - 0.1) / 0.34, 0, 1))
    if (!weight) return null
    // Hold both soles flat through extension. Start the knee drive in flight.
    const lift = this.windup ? 0 : this.jumping ? ease(Math.min(1, this.airTime / 0.16)) : 1
    const tuck = this.jumping ? ease(Math.min(1, this.airTime / 0.32)) : 0
    const land = this.grounded
      ? this.windup
        ? 0
        : 1
      : this.vy >= 0
        ? 0
        : ease(clamp(1 - this.altitude / 3, 0, 1))
    // The hips pass over a fixed pair of boot contacts. Release the
    // offset into the airborne split instead of dragging the soles.
    const offset = this.windup ? this.plantOffset : this.releaseOffset
    return { ...this.jumpStep, offset, weight, lift, tuck, land }
  }
  releaseOffset = 0
  get plantOffset() {
    if (this.jumpStep?.anchor === undefined) return 0
    return (this.jumpStep.anchor - this.x) * this.dir
  }
  wallContact = 0
  overheadContact = false
  wind = 0
  response = 1
  sprintSeconds = 0
  sprintExit = false
  brakeSlide = 0
  gear = 0
  down = false
  rpm = 0
  tilt = 0
  reverse = 0
  turn = 0
  hoverExit = 0
  fullTurns = 0
  // Interpolate the visible heading even when the desired direction has
  // already changed. Pitch and the renderer must use the same heading.
  get hoverWeight() {
    if (this.mode === 'flight') return ease(Math.min(1, this.age / 0.6))
    return this.hoverExit * (1 - ease(Math.min(1, this.age / 0.32)))
  }
  get heading() {
    // Positive yaw takes the nose through -Z on the first half-turn
    // (away from the side camera) and +Z on the return trip.
    const target = 2 * this.fullTurns + (this.dir === 1 ? 0 : 1)
    return Math.PI * (target - ease(this.turn / 0.46))
  }
  kneeling = false
  knee = 0
  queuedAction = null
  get canKneel() {
    return (
      this.mode === 'walker' &&
      this.grounded &&
      !this.alignment &&
      !this.windup &&
      !this.recover &&
      this.gait.state === 'idle' &&
      !this.queuedAction
    )
  }
  dropHeight = 0
  jumping = false
  windup = 0
  initialDip = 0
  takeoffVX = 0
  airFacing = null
  // Rotate around the hips without applying thrust. A late turn can
  // finish during landing, even if the player has released the arrow.
  turnInAir(dt, dx) {
    if (this.airFacing === null && dx === -this.dir) this.airFacing = this.dir
    if (this.airFacing === null) return
    if (dx) this.dir = dx
    this.airFacing = approach(this.airFacing, this.dir, (2 * dt) / 0.28)
    if (this.airFacing === this.dir) this.airFacing = null
  }
  get walkerYaw() {
    if (this.airFacing !== null) return -Math.PI * ease((1 - this.airFacing) / 2)
    return (this.dir === 1 ? 0 : -Math.PI) - this.dir * Math.PI * (this.gait.yaw || 0)
  }
  // A walk-off skips takeoff. Keep its own clock and horizontal momentum.
  walkedOff = false
  get departureLip() {
    if (!this.walkedOff) return null
    const side = Math.sign(this.vx)
    const deck = solids.find(
      (p) => p.top === this.peak && Math.abs(this.x - (side > 0 ? p.right : p.left)) < 2.4,
    )
    if (!deck) return null
    const edge = side > 0 ? deck.right : deck.left
    return { edge, top: deck.top, side }
  }
  reachTime = 0
  rebound = null
  blockedDir = 0

  // A direction pressed together with Up works even if no simulation
  // frame ran between key presses. Only the crouch can add momentum.
  jumpDirection(dx) {
    if (this.grab || !this.windup || !dx || Math.abs(this.takeoffVX) > 0.45) return
    this.dir = dx
    this.takeoffVX = dx * 3.3
    this.jumpStep = { lead: -this.gait.side, run: 0 }
    if (this.gait.state === 'turning') this.gait = new Gait()
  }
  get gripBlend() {
    return ease(clamp(this.reachTime / 0.18, 0, 1))
  }
  // Only a stationary jump at a lip reaches overhead. Sweep the
  // hands down to the edge during the last part of the rise.
  get jumpReach() {
    return this.grab && !this.alignment ? (this.windup ? ease(Math.min(1, this.windup / 0.18)) : 1) : 0
  }
  get jumpDip() {
    // A second push-off reverses the recovery from the current pelvis
    // height. Never extend to neutral between landing and compression.
    if (this.windup && this.initialDip > 0) {
      const depth = Math.max(
        this.initialDip,
        this.jumpStep ? 0.63 + 0.13 * this.jumpStep.run : 0.53,
      )
      const t = this.windup
      if (t < 0.15) return this.initialDip + (depth - this.initialDip) * ease(t / 0.15)
      return depth * (1 - ease((t - 0.15) / 0.07))
    }
    if (this.jumpStep && this.windup) {
      // Match the lower running hip height as the last stride settles,
      // then compress with both boots planted before pushing off.
      const t = this.windup
      const settle = 0.2 + 0.2 * this.jumpStep.run
      const depth = 0.63 + 0.13 * this.jumpStep.run
      if (t < plantTime) return settle * ease(t / plantTime)
      if (t < 0.15) return settle + (depth - settle) * ease((t - plantTime) / (0.15 - plantTime))
      return depth * (1 - ease((t - 0.15) / 0.07))
    }
    const u = this.windup / 0.22
    return 0.53 * (u < 0.65 ? ease(u / 0.65) : 1 - ease((u - 0.65) / 0.35))
  }
  // The clip's vertical root track is normalized to the remaining rise.
  // The simulation can still run before assets load or without a renderer.
  get climbPhase() {
    return clamp(this.age / 1.02, 0, 1)
  }
  climbLift(u) {
    return ease(clamp((u - 0.21) / 0.49, 0, 1))
  }
  grab = null
  gait = new Gait()
  age = 0
  impact = 0
  contactDip = 0
  // Keep the airborne knee bend at contact. Absorb the impact quickly,
  // then let the pelvis and torso rise together over a longer interval.
  get landingDip() {
    if (this.jumping) return 0.14 * ease(clamp((13.3 - this.vy) / 5, 0, 1))
    if (!this.recover) return 0
    const elapsed = 0.44 - this.recover
    if (elapsed < 0.13) {
      const u = elapsed / 0.13
      return this.contactDip + (this.impact - this.contactDip) * u * (2 - u)
    }
    return this.impact * ease(this.recover / 0.31)
  }
  peak = 0
  notice = ''
  noticeTime = 0
  recover = 0
  enter(mode) {
    this.wallContact = 0
    this.overheadContact = false
    // Preserve the amount of hover at the moment landing or return starts.
    this.hoverExit = this.mode === 'flight' ? ease(Math.min(1, this.age / 0.6)) : 0
    this.walkedOff = false
    if (mode !== 'broken' && mode !== 'flight') this.launchHit = false
    this.hoverRecovery = null
    this.braking = null
    this.mode = mode
    this.age = 0
    this.vx = this.vy = 0
    this.reverse = 0
    this.noticeTime = 0
  }
  hint(text) {
    this.notice = text
    this.noticeTime = 1.5
  }
  get ground() {
    return this.physics.floorAt(
      this.x,
      this.y,
      this.mode === 'walker' || this.mode === 'climb' ? 0 : rotorRadius,
    )
  }
  // Report the surface the narrower walker would actually land on,
  // even when the outer tip of the rotor overlaps a higher deck.
  get dropDistance() {
    return this.y - this.physics.floorAt(this.x, this.y)
  }
  // Look ahead during knee compression, before the hands can touch the lip.
  ledgeAhead() {
    for (const p of solids) {
      const edge = this.dir > 0 ? p.left : p.right
      const gap = (edge - this.x) * this.dir
      const rise = p.top - this.y
      if (gap < -0.55 || gap > 3.15 || rise < 1 || rise > 8.65) continue
      if (this.physics.clear(edge, 3.9, p.top, p.top + walkHeight)) return { edge, top: p.top }
    }
    return null
  }
  get altitude() {
    return Math.max(0, this.y - this.ground)
  }
  get nearLedge() {
    return this.mode === 'walker' && this.grounded && !!this.ledgeAhead()
  }
  // One-shot actions are delivered on keydown, never polled from held keys.
  action(key, dx = 0) {
    if (key === 'KeyR') {
      const { wind, response, gravity, friction } = this
      Object.assign(this, new Arena(this.physics), { wind, response, gravity, friction })
      return
    }
    if (this.alignment) return
    if (
      ((key === 'KeyT' && this.mode === 'walker') || (key === 'KeyL' && this.mode === 'parked')) &&
      this.fuel <= 0
    )
      return this.hint('Fuel empty · refueling')
    if (key === 'KeyK' && this.canKneel) {
      this.kneeling = !this.kneeling
      return
    }
    if ((key === 'KeyT' || key === 'ArrowUp') && (this.knee > 0 || this.kneeling)) {
      this.kneeling = false
      this.queuedAction = key
      return
    }
    if (this.mode === 'walker' && key === 'ArrowUp' && this.grounded && !this.windup) {
      // Commit once, including the short interval when both boots still touch the floor.
      this.peak = this.y
      this.initialDip = this.landingDip + (this.rebound ? this.gait.dip : 0)
      this.takeoffVX = this.rebound ? 0 : this.vx
      if (this.rebound) this.gait = new Gait()
      this.rebound = null
      this.reachTime = 0
      this.assisted = false
      const moving = Math.abs(this.takeoffVX) > 0.45 || this.gait.stride > 0.1
      // Aim the short two-foot plant near maximum compression.
      this.jumpStep = moving
        ? { lead: -this.gait.side, run: this.gait.run, anchor: this.x + this.takeoffVX * 0.145 }
        : null
      this.releaseOffset = 0
      this.grab = moving ? null : this.ledgeAhead()
      if (this.grab) {
        this.takeoffVX = 0
        const target = this.grab.edge - this.dir * 1.75
        const distance = Math.abs(target - this.x)
        if (distance > 0.12) {
          this.initialDip = 0
          this.alignment = { start: this.x, target, time: 0, duration: 0.16 + distance / 4 }
          this.gait = new Gait()
          this.vx = 0
          return
        }
      }
      this.windup = 0.00001
      this.jumpDirection(dx)
      this.recover = 0
    }
    if (this.mode === 'walker' && key === 'KeyT') {
      const base = this.y
      if (!this.physics.clear(this.x, rotorRadius, base, base + (this.grounded ? 8.1 : walkHeight)))
        return this.hint('Move clear of walls or overhead decks')
      this.windup = 0
      this.dropHeight = 0
      this.grab = null
      this.recover = 0
      this.base = base
      this.fromGround = this.grounded
      this.rebound = null
      this.blockedDir = 0
      this.airFacing = null
      this.jumpStep = null
      this.assisted = false
      this.jet = false
      const velocity = this.vy
      this.launchFloor = this.physics.floorAt(this.x, base, rotorRadius)
      this.launchCeiling = this.physics.ceilingAt(this.x, base, rotorRadius)
      this.enter('launch')
      // Convert from boot height to the body pivot without losing velocity.
      this.y = base + hipHeight
      this.vy = this.fromGround ? 0 : velocity
      this.freeFallSpeed = this.vy
      this.launchTime = 0
      this.launchPeak = Math.min(this.launchFloor + 7.3, this.launchCeiling - 2.8)
      // A lower ceiling leaves less room to fall. Crest a little later.
      this.launchCrest = 0.54 + (this.launchFloor + 7.3 - this.launchPeak) * 0.05
      this.gait = new Gait()
      this.grounded = false
      this.jumping = false
      this.tilt = 0
      return
    }
    if (this.mode === 'parked') {
      if (key === 'KeyL') this.enter('takeoff')
      else this.hint('L  /  Take off first')
      return
    }
    if (this.mode !== 'flight') return
    if (key === 'KeyD') this.down = !this.down
    if (key === 'KeyL') {
      if (!this.down || this.gear < 1) return this.hint('Deploy gear with D before landing')
      const ground = this.ground
      if (
        !solids.some((p) => p.top === ground && this.x - 1.65 >= p.left && this.x + 1.65 <= p.right)
      )
        return this.hint('Center both wheels over a deck')
      if (!this.physics.clear(this.x, rotorRadius, ground, ground + 6.6))
        return this.hint('More overhead clearance needed')
      this.base = ground
      this.startY = this.y
      this.enter('landing')
    }
    if (key === 'KeyT') {
      const floor = this.ground
      const ceiling = this.physics.ceilingAt(this.x, this.y, rotorRadius)
      if (ceiling - floor < 6.5) return this.hint('Move to an open bay')
      this.startY = this.y
      this.dropHeight = this.dropDistance
      this.release = clamp(this.y - 0.62, floor + 3.25, ceiling - 3.25)
      this.crest = clamp(this.y + 0.74, floor + 3.5, ceiling - 3.1)
      this.down = false
      this.enter('return')
    }
  }
  // Axis separation at 120 Hz keeps even a terminal fall shorter than the
  // thinnest deck. Side impacts cancel only the blocked velocity component.
  horizontal(dt, r, low, high) {
    const intended = this.x + this.vx * dt
    let x = clamp(intended, -width + r, width - r)
    let wall = null
    for (const p of this.physics.obstacles(x, r, low, high)) {
      if (low >= p.top - 1e-6 || high <= p.bottom + 1e-6 || !overlaps(x, r, p)) continue
      // A boot can leave a deck before the entire body clears its edge.
      // Allow outward travel and progressively restore the side margin,
      // without snapping the walker a full body width on the next frame.
      wall = p
      const side = this.x <= p.left + 1e-6 ? -1 : 1
      const edge = side < 0 ? p.left : p.right
      const gap = side * (this.x - edge)
      if (gap >= -1e-6 && gap < r && low < p.top && this.mode === 'walker' && !this.grounded) {
        // The back and trailing boot can still overlap the lip. Build
        // outward speed over several frames and leave gravity untouched.
        const outward = Math.max(0, side * this.vx)
        const push = approach(outward, 4.2, 24 * dt)
        x = edge + side * (gap + Math.max(outward, push) * dt)
      } else x = edge + side * r
    }
    if (this.mode === 'flight') {
      // Emit once on contact. The body stops at the buffer, but the sparks
      // originate on the wall itself, including the sides of raised decks.
      const side = Math.sign(intended - x)
      if (side && side !== this.wallContact) {
        this.onImpact?.({
          x: x + side * r,
          y: wall ? clamp(this.y, wall.bottom, wall.top) : this.y,
          nx: -side,
          ny: 0,
          strength: Math.min(1, Math.abs(this.vx) / flightSpeed),
        })
      }
      if (side || this.vx * this.wallContact < 0) this.wallContact = side
    }
    if (Math.abs(x - this.x - this.vx * dt) > 1e-6) this.vx = (x - this.x) / dt
    this.x = x
    return Math.abs(x - intended) > 1e-6
  }

  // Take the force through the knees and let the last stride settle
  // while the body moves a short distance away from the wall.
  absorbWall(dt) {
    const hit = this.rebound
    hit.time += dt
    const u = clamp(hit.time / 0.36, 0, 1)
    const weight = 1 - ease(u)
    const bend = Math.sin(Math.PI * u)
    this.x = hit.x - hit.dir * hit.distance * (1 - (1 - u) ** 3)
    this.vx = 0
    for (const side of [-1, 1]) this.gait.feet[side] = hit.feet[side] * weight
    this.gait.stride = hit.stride * weight
    this.gait.pitch = hit.pitch * weight - 0.13 * bend
    this.gait.dip = hit.dip * weight + 0.18 * bend
    this.gait.shift = hit.shift * weight
    if (u === 1) {
      this.gait = new Gait()
      this.rebound = null
    }
  }
  step(dt, input = {}) {
    this.simulate(dt, input)
    this.physics.step?.(dt, this)
  }
  simulate(dt, input) {
    this.age += dt
    this.turn = Math.max(0, this.turn - dt)
    this.noticeTime -= dt
    this.recover = Math.max(0, this.recover - dt)
    const dx = input.dx || 0,
      dy = input.dy || 0
    this.gear = approach(this.gear, Number(this.down), dt * 1.65)
    const helicopter = ['flight', 'landing', 'takeoff'].includes(this.mode)
    const thrust = this.mode === 'walker' && !this.grounded && dy > 0
    this.jet = !!thrust && this.fuel > 0
    const rate = helicopter
      ? -1 / 3
      : this.jet
        ? -1
        : thrust || ['launch', 'return', 'broken'].includes(this.mode)
          ? 0
          : 0.25
    this.fuel = clamp(this.fuel + rate * dt, 0, 15)
    if (this.fuel < 1e-9) this.fuel = 0
    if (this.mode === 'flight' && !this.fuel) this.action('KeyT')
    // Use simulation time so slow motion and gait speed cannot change the
    // one-second threshold. Interruptions clear the run without a slide.
    const walking = this.mode === 'walker' && this.grounded && !this.windup &&
      !this.alignment && !this.rebound && !this.knee && !this.kneeling &&
      this.gait.state !== 'turning' && this.blockedDir !== this.dir && dx !== -this.dir
    if (!walking || (dx && input.run)) {
      this.sprintExit = false
      this.brakeSlide = 0
      this.sprintSeconds = walking ? this.sprintSeconds + dt : 0
    } else if (this.sprintSeconds) {
      this.sprintExit = this.sprintSeconds > 1 + 1e-9
      this.sprintSeconds = 0
      if (this.sprintExit && !dx) {
        // Include the unfinished stride so the stop is 30% longer at any phase.
        const g = this.gait
        const remaining = g.progress === 1 ? 0 : g.distance - g.travel
        this.brakeSlide = (0.3 * (remaining + g.nextReach)) / this.friction
      }
    }
    if (dx || this.gait.state === 'idle') this.brakeSlide = 0
    switch (this.mode) {
      case 'walker':
        this.walk(dt, dx, input.run)
        break
      case 'climb': {
        const u = this.climbPhase
        const lift = this.climbLift(u)
        // Draw the shoulders in over the hands, then step onto the deck.
        // Cross the lip only once the boots have cleared its top surface.
        const pull = ease(clamp((u - 0.16) / 0.36, 0, 1))
        const step = ease(clamp((u - 0.55) / 0.45, 0, 1))
        const gap = (this.grab.edge - this.startX) * this.dir
        this.x = this.startX + this.dir * ((gap - 1.16) * pull + 3.05 * step)
        this.y = this.startY + (this.base - this.startY) * lift + 0.24 * Math.sin(Math.PI * step)
        if (u === 1) {
          this.y = this.base
          this.grab = null
          this.grounded = true
          this.enter('walker')
          this.recover = 0
        }
        break
      }
      case 'launch':
        this.launch(dt)
        break
      case 'return': {
        const u = Math.min(1, this.age / 1.52)
        // Ease up with rotor lift, then descend continuously into free fall.
        this.y =
          u < 0.26
            ? this.startY + (this.crest - this.startY) * ease(u / 0.26)
            : this.crest + (this.release - this.crest) * ((u - 0.26) / 0.74) ** 2
        this.tilt = approach(this.tilt, 0, dt * 1.2)
        this.rpm = approach(this.rpm, 0, dt * 38)
        if (u === 1) {
          this.y = this.release - 2.64
          this.enter('walker')
          this.peak = this.y
          this.jumping = false
          this.grounded = false
          this.vy = (-2 * (this.crest - this.release)) / (0.74 * 1.52)
        }
        break
      }
      case 'flight':
        this.fly(dt, dx, dy)
        break
      case 'landing': {
        const u = Math.min(1, this.age / (0.85 + (this.startY - this.base) / 8))
        this.y = this.startY + (this.base + 1.036 - this.startY) * ease(u)
        this.tilt = approach(this.tilt, -0.09 * Math.sin(Math.PI * u) ** 2, dt * 1.25)
        if (u === 1) {
          this.tilt = 0
          this.enter('parked')
        }
        break
      }
      case 'parked':
        this.rpm = approach(this.rpm, 0, dt * 14)
        break
      case 'takeoff': {
        const u = clamp((this.age - 1) / 1.1, 0, 1)
        this.y = this.base + 1.036 + 3.414 * ease(u)
        this.tilt = -0.085 * Math.sin(Math.PI * u) ** 2
        if (u === 1) this.enter('flight')
        break
      }
    }
    if (['flight', 'landing', 'takeoff'].includes(this.mode)) {
      const rate =
        this.mode === 'takeoff' || this.vy > 0.12
          ? 29
          : this.mode === 'landing' || this.vy < -0.12
            ? 14
            : 20
      this.rpm = approach(this.rpm, rate, dt * 30)
    }
  }
  launchHit = false
  get launchProgress() {
    return Math.min(1, (this.fromGround ? 0 : liftoff) + this.launchTime / launchSeconds)
  }
  launch(dt) {
    // Slow only the descent. Advance the pose and the ballistic trajectory
    // together so the blades catch at the same height as before.
    const descending = this.fromGround
      ? this.launchProgress >= this.launchCrest
      : this.freeFallSpeed <= 0
    const scale = descending ? descentScale : 1
    const elapsed = dt * scale
    this.launchTime += elapsed
    const u = this.launchProgress
    const floor = this.launchFloor
    // Ramp lift from zero as the blades extend. Keep integrating gravity
    // beneath that ramp so the first spinning frame still falls freely.
    const spinTime = (u - rotorExtensionStart) * launchSeconds
    const lift = ease(clamp(spinTime / rotorCatchSeconds, 0, 1))
    this.rpm = 29 * lift
    if (this.fromGround) {
      const peak = this.launchPeak
      const crest = this.launchCrest
      if (u <= crest) {
        const rise = clamp((u - liftoff) / (crest - liftoff), 0, 1)
        const previous = this.y
        this.y = peak - (peak - floor - hipHeight) * (1 - rise) ** 2
        this.vy = (this.y - previous) / dt
      } else {
        this.vy = -this.gravity * (u - crest) * launchSeconds * (1 - lift) * scale
        // Keep a planned ground launch inside the rotor buffer even at high gravity.
        this.y = Math.max(floor + 2, this.y + this.vy * dt)
        if (this.y === floor + 2) this.vy = 0
      }
    } else {
      // The lowest part changes from boot to belly as the legs retract.
      const clearance = hipHeight - 2 * ease(clamp((u - 0.36) / 0.34, 0, 1))
      if (!this.launchHit) {
        this.freeFallSpeed -= this.gravity * elapsed
        // Ease an existing fall into the slower rate without a speed cut.
        const carry = ease(clamp(this.age / 0.12, 0, 1))
        this.vy = this.freeFallSpeed * (1 - lift) * (1 - (1 - scale) * carry)
        this.y += this.vy * dt
        if (this.y > this.launchCeiling - 2.8) {
          this.y = this.launchCeiling - 2.8
          this.freeFallSpeed = this.vy = Math.min(0, this.vy)
        }
        if (this.y <= floor + clearance) {
          // Charge once, even when the remaining assembly takes many frames.
          this.launchHit = true
          const severity = clamp(this.vy ** 2 / (48 * fatalHeight), 0, 1)
          const damage = Math.max(5, Math.ceil(100 * severity))
          this.health = Math.max(0, this.health - damage)
          this.onImpact?.({ x: this.x, y: floor, nx: 0, ny: 1, strength: Math.max(0.35, severity) })
          this.hint('Transformation impact   -' + damage + '% integrity')
          this.vy = 0
        }
      }
      if (this.launchHit) this.y = floor + clearance
    }
    if (u < 1) return
    if (!this.health) {
      this.rpm = 0
      this.enter('broken')
      return
    }
    // Assembly is complete before the rotor has fully arrested the fall.
    // Preserve descent across the mode change instead of resetting velocity.
    const descent = this.vy
    this.enter('flight')
    this.vy = descent
    if (this.fromGround) this.hoverRecovery = { start: this.y, speed: descent, target: floor + 4.45 }
    if (this.launchHit) this.noticeTime = 1.2
  }
  walk(dt, dx, run) {
    if (this.grounded) {
      // Take two small steps to put the shoulders within reach of the lip.
      if (this.alignment) {
        const a = this.alignment
        const u = Math.min(1, (a.time += dt) / a.duration)
        this.x = a.start + (a.target - a.start) * ease(u)
        const g = this.gait
        g.phase = u
        g.side = u < 0.5 ? 1 : -1
        g.progress = (u * 2) % 1
        g.stride = Math.sin(Math.PI * u) * 0.8
        const step = Math.sin(2 * Math.PI * u) * 0.38 * Math.sign(a.target - a.start) * this.dir
        g.feet = { 1: -step, [-1]: step }
        if (u === 1) {
          this.alignment = null
          this.gait = new Gait()
          this.initialDip = this.landingDip
          this.recover = 0
          this.windup = 0.00001
        }
        return
      }
      if (this.airFacing !== null) {
        this.turnInAir(dt, 0)
        return
      }
      // Finish standing before allowing a step, jump or transformation.
      if (dx) this.kneeling = false
      this.knee = approach(this.knee, Number(this.kneeling), dt / (this.kneeling ? 0.5 : 0.34))
      if (this.knee > 0) return
      if (this.queuedAction) {
        const action = this.queuedAction
        this.queuedAction = null
        this.action(action)
        return
      }
      if (dx !== this.blockedDir) this.blockedDir = 0
      if (this.rebound) {
        this.absorbWall(dt)
        return
      }
      if (this.windup) this.jumpDirection(dx)
      if (dx === this.blockedDir || this.windup) dx = 0
      const turning = this.gait.state === 'turning' || (dx === -this.dir && !this.windup)
      const target = dx === this.dir ? (run ? 2 : 1) : 0
      const distance = turning
        ? this.gait.pivot(dt, run, this.response)
        : this.gait.advance(dt, target, this.response, this.brakeSlide, this.friction)
      this.vx = ((turning ? -this.dir : this.dir) * distance) / dt
      if (this.windup && !turning && this.jumpStep?.anchor !== undefined) this.vx = this.takeoffVX
      if (turning && this.gait.state !== 'turning') this.dir *= -1
      const speed = Math.abs(this.vx)
      const hit = this.horizontal(dt, walkRadius, this.y, this.y + walkHeight)
      if (hit && this.gait.state !== 'turning') {
        this.blockedDir = this.dir
        this.vx = 0
        if (!this.windup) {
          this.rebound = {
            ...this.gait,
            feet: { ...this.gait.feet },
            x: this.x,
            dir: this.dir,
            distance: clamp(0.08 + 0.025 * speed, 0.1, 0.3),
            time: 0,
          }
          return
        }
        if (this.jumpStep?.anchor !== undefined) this.jumpStep.anchor = this.x
        this.takeoffVX = 0
      }
      if (this.windup && this.gait.state !== 'turning') {
        // Retire the stride animation only. Translation continues through the crouch.
        if (this.jumpStep && this.windup < plantTime && this.windup + dt >= plantTime) {
          this.gait = new Gait()
        }
        this.windup += dt
        // Push off early if the last step reaches the end of the deck.
        if (this.windup >= 0.22 || this.y > this.ground + 0.001) {
          this.releaseOffset = this.plantOffset
          this.windup = 0
          this.jumping = true
          this.grounded = false
          this.peak = this.y
          this.vx = this.takeoffVX
          this.airTime = 0
          this.vy = this.grab ? Math.sqrt(2 * this.gravity * (this.grab.top - this.y - 3.55)) : 13.3
          this.gait = new Gait()
        }
      }
    } else {
      // Finish a pivot without continuing the ground stride.
      if (this.gait.state === 'turning') {
        this.gait.pivot(dt, run, this.response)
        if (this.gait.state !== 'turning') this.dir *= -1
      } else {
        if (!this.grab) this.turnInAir(dt, dx)
      }
      this.horizontal(dt, walkRadius, this.y, this.y + (this.grab ? 6.5 : walkHeight))
    }
    const floor = this.ground
    if (this.grounded && this.y > floor + 0.001) {
      this.windup = 0
      this.grab = null
      this.grounded = false
      this.walkedOff = true
      this.airTime = 0
      this.peak = this.y
      this.jumping = false
    }
    if (this.grounded) return
    this.airTime += dt
    if (this.jet) {
      this.assisted = true
      if (this.grab) {
        this.grab = null
        this.reachTime = 0
      }
      this.vy = approach(this.vy, 9, dt * 32)
    } else this.vy -= this.gravity * dt
    // Only an upward crossing can hit an underside. During a walk-off
    // the boots pass below the deck while the torso is still beside it.
    const headroom = this.grab ? 6.5 : walkHeight
    const previousHead = this.y + headroom
    this.y += this.vy * dt
    if (this.vy > 0) {
      const ceiling = this.physics.ceilingAt(this.x, previousHead, walkRadius, -1e-6)
      if (this.y + headroom > ceiling) {
        this.y = ceiling - headroom
        this.vy = 0
      }
    }
    this.peak = Math.max(this.y, this.peak)
    if (this.y <= floor) {
      this.y = floor
      this.grab = null
      this.gait = new Gait()
      this.contactDip = this.landingDip
      this.walkedOff = false
      this.grounded = true
      this.jumping = false
      // Braking with the pack reduces the effective fall distance.
      const drop = this.assisted
        ? this.vy ** 2 / (2 * this.gravity)
        : Math.max(this.peak - floor, this.dropHeight || 0)
      this.assisted = false
      this.jet = false
      this.dropHeight = 0
      this.impact = 0.2 + 0.52 * Math.sqrt(Math.min(1, drop / fatalHeight))
      this.recover = 0.44
      this.vx = this.vy = 0
      if (drop > safeHeight) {
        const damage =
          drop >= fatalHeight
            ? 100
            : Math.min(99, Math.ceil((100 * (drop - safeHeight)) / (fatalHeight - safeHeight)))
        this.onImpact?.({ x: this.x, y: floor, nx: 0, ny: 1, strength: Math.min(1, damage / 55) })
        this.health = Math.max(0, this.health - damage)
        if (!this.health) this.enter('broken')
        else this.hint('Hard landing   -' + damage + '% integrity')
      }
      return
    }
    if (!this.jumping || !this.grab) return
    if (this.vy < Math.max(5, this.gravity * 0.19)) this.reachTime = Math.min(0.18, this.reachTime + dt)
    if (this.vy > 0 || this.gripBlend < 1) return
    this.startX = this.x
    this.startY = this.y
    this.base = this.grab.top
    this.jumping = false
    this.gait = new Gait()
    this.enter('climb')
  }
  // Brake relative to the air, then rock back once and settle forward.
  // A held direction replaces any remaining correction immediately.
  horizontalFlight(dt, dx) {
    const speed = this.vx - this.wind
    if (dx) {
      this.vx = approach(this.vx, dx * flightSpeed + this.wind, dt * flightSpeed / horizontalRamp)
      this.braking ??= { speed: 0, time: 0 }
      this.braking.speed = this.vx - this.wind
      this.braking.time = 0
      return
    }
    const brake = this.braking
    if (!brake || (brake.time === 0 && Math.abs(speed) > 1e-6)) {
      this.vx = approach(this.vx, this.wind, dt * flightSpeed / horizontalCoast)
      return
    }
    brake.time += dt
    const reverse = brake.time < 0.5
    const phase = reverse ? brake.time / 0.5 : (brake.time - 0.5) / 0.4
    const pulse = Math.sin(Math.PI * Math.min(1, phase))
    this.vx = this.wind + brake.speed * (reverse ? -0.18 : 0.08) * pulse
    if (brake.time >= 0.9) {
      this.vx = this.wind
      this.braking = null
    }
  }
  fly(dt, dx, dy) {
    if (dx === -this.dir && !this.turn) {
      this.reverse += dt
      if (this.reverse > 0.78) {
        this.dir = dx
        if (dx === 1) this.fullTurns++
        this.turn = 0.46
        this.reverse = 0
      }
    } else this.reverse = 0
    // Released controls settle toward wind drift and level hover.
    const verticalRate = verticalSpeed / (dy ? verticalRamp : verticalCoast)
    this.horizontalFlight(dt, dx)
    // Blend the remaining ground-launch descent into the rise to hover.
    // Match the incoming velocity and arrive at hover with zero velocity.
    if (dy) this.hoverRecovery = null
    if (this.hoverRecovery) {
      const { start, speed, target } = this.hoverRecovery
      const duration = hoverRecoverySeconds
      const t = Math.min(1, this.age / duration)
      const height = start + (target - start) * ease(t) + speed * duration * t * (1 - t) ** 2
      this.vy = (height - this.y) / dt
    } else this.vy = approach(this.vy, dy * verticalSpeed, dt * verticalRate)
    // During recovery the floor can still be inside the hover buffer.
    // Keep it as support instead of treating its side as a wall.
    if (this.horizontal(dt, rotorRadius, Math.max(this.ground, this.y - 2), this.y + 2.8))
      this.braking = null
    const floor = this.ground,
      ceiling = this.physics.ceilingAt(this.x, this.y, rotorRadius)
    const y = this.y + this.vy * dt
    // A low rotor catch restores the normal hover buffer gradually.
    const minimum = Math.min(floor + 2, this.y + dt * 4)
    this.y = clamp(y, minimum, ceiling - 2.8)
    if (y > this.y && !this.overheadContact) {
      const deck = solids.find((p) => p.bottom === ceiling && overlaps(this.x, rotorRadius, p))
      this.onImpact?.({
        x: clamp(this.x, deck.left, deck.right),
        y: ceiling,
        nx: 0,
        ny: -1,
        strength: Math.min(1, this.vy / verticalSpeed),
      })
      this.overheadContact = true
    }
    if (this.y < ceiling - 2.81) this.overheadContact = false
    if (this.y !== y || (this.hoverRecovery && this.age >= hoverRecoverySeconds)) {
      this.hoverRecovery = null
      this.vy = 0
    }
    const brakePitch = !dx && this.braking && !this.braking.time
      ? 0.12 * (this.braking.speed / flightSpeed)
      : 0
    const pitch = clamp(
      (brakePitch - (this.vx / flightSpeed) * 0.13) * Math.cos(this.heading) -
        Math.max(0, this.vy / verticalSpeed) * 0.089,
      -0.18,
      0.17,
    )
    this.tilt = approach(this.tilt, pitch, dt * 0.6)
  }
}
