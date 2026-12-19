import { energyRate, tuning, gust, landingLimits } from './lab-balance.js'
import { lab, entry } from './lab-layout.js'
import { rotorExtensionStart } from './rotor.js'
import { solids, width } from './map.js'
import { GroundGait as Gait } from './ground-gait.js'
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const approach = (v, t, d) => v + clamp(t - v, -d, d)
const ease = (u) => u * u * (3 - 2 * u)
// Moving takeoffs share the 220 ms jump window with standing jumps.
const jumpSpeed = 13.3
const plantTime = 0.065
const walkRadius = 1.65,
  walkHeight = 5.55,
  rotorRadius = 4.22
// Free flight uses separate acceleration and coast times. Doubling the
// speed with the same horizontal coast time doubles the stopping distance.
// All lab angular timings describe a full bank to/from level.
const radians = Math.PI / 180
const levelRate = () => tuning.maxBank * radians * 1000 / tuning.levelMs
// With uniform braking, the square root of the remaining angle falls
// linearly. Recompute from the current bank so a moving target stays smooth.
function easeBank(bank, target, span, progress) {
  const gap = bank - target
  const left = Math.max(0, Math.sqrt(Math.abs(gap) / span) - progress)
  return target + Math.sign(gap) * span * left ** 2
}

// Carry the leveling speed through zero, then brake uniformly to rest.
function releaseBank(bank, target, step) {
  const span = Math.abs(target)
  const remaining = Math.abs(target - bank)
  if (!span) return easeBank(bank, 0, tuning.maxBank * radians, step / (tuning.maxBank * radians))
  if (remaining >= span + step || bank * Math.sign(target) > span)
    return approach(bank, target, step)
  // Only the part of a crossing tick past level belongs to the slowdown.
  const travel = step - Math.max(0, remaining - span)
  return easeBank(remaining > span ? 0 : bank, target, span, travel / (2 * span))
}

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
  hoverRecoverySeconds = 0.66,
  liftoff = 0.28,
  launchSeconds = 1.68,
  hipHeight = 2.64,
  crashSettleTime = 0.16,
  hullHeight = 0.64,
  wheelHeight = 1.036
// Match the tire arc and strut translation in model.js. Both wheel sizes
// reach the same height when deployed. Stowed tires sit inside the hull.
function gearClearance(gear) {
  const folded = 1 - gear
  return Math.max(hullHeight, wheelHeight - 0.22 * folded - 0.51 * (1 - Math.cos(folded * Math.PI / 2)))
}

export const fuelCapacity = 15
const launchFuel = fuelCapacity * 0.1
export const safeHeight = 10.8,
  fatalHeight = 16.2
const overlaps = (x, r, p) => x + r > p.left + 1e-6 && x - r < p.right - 1e-6
// Apply drag on the horizontal axis only, without reversing at low speed.
function coast(vx, dt, dragScale = 1) {
  const drag = dragScale * Math.min(30, 0.9 * Math.abs(vx) + 1.2)
  return -Math.sign(vx) * Math.min(drag, Math.abs(vx) / dt)
}
export class Arena {
  // Start and restart on the same deck, with the wheels supporting the hull.
  static spawn(physics) {
    const sim = new Arena(physics)
    if (lab) {
      sim.base = entry.y
      sim.y = sim.base + wheelHeight
      sim.grounded = false // Reserved for walker foot contact.
      sim.down = true
      sim.gear = 1
      sim.rpm = Math.min(tuning.idle, tuning.maxRotor)
      sim.enter('parked')
    }
    return sim
  }

  constructor(physics) {
    this.physics = physics
  }
  gravity = defaultGravity
  friction = 1

  // Game coordinates use the boots in walker mode and the body centre
  // during flight. The dynamic hull includes the active safety margins.
  get collisionBox() {
    const { x, y, mode } = this
    if (mode === 'walker' || mode === 'climb' || (mode === 'broken' && !this.launchHit)) {
      const halfHeight = this.grab && !this.grounded ? 3.25 : walkHeight / 2
      const radius = mode === 'climb' ? 0.8 : walkRadius
      return { x, y: y + halfHeight, radius, halfHeight }
    }
    const below = mode === 'launch'
      ? hipHeight - 2 * ease(clamp((this.launchProgress - 0.36) / 0.34, 0, 1))
      : lab && ['flight', 'landing', 'parked', 'takeoff'].includes(mode) ? gearClearance(this.gear)
      : mode === 'flight' ? 2 : hullHeight
    return { x, y: y + (2.8 - below) / 2, radius: rotorRadius, halfHeight: (2.8 + below) / 2 }
  }
  departingDeck = null
  x = lab ? entry.x : 0
  y = lab ? entry.y : 0
  vx = 0
  vy = 0
  dir = 1
  mode = 'walker'
  grounded = true
  health = 100
  heat=0
  hot=false
  shield=false
  charging=false
  slam=0
  shock=0
  damageTaken=0
  patrolContact = false
  damageTime = 0
  takeDamage(amount) {
    if (!this.health || amount <= 0) return
    this.damageTaken+=amount
    this.health = Math.max(0, this.health - amount)
    this.damageTime = 0.56
  }

  hitPatrol(contact, damage = 10, cap = Infinity) {
    if (!this.health || this.mode === 'broken') return
    if (damage <= 0 || cap <= 0) return
    const projectile = damage !== 10 && !contact.hazard
    if(lab && this.shield && projectile && this.fuel>0){
      const cost=damage*tuning.shield*fuelCapacity/100
      const absorbed=Math.min(1,this.fuel/cost)
      this.fuel=Math.max(0,this.fuel-cost)
      this.onImpact?.({...contact,strength:.4})
      if(absorbed===1)return
      damage=Math.ceil(damage*(1-absorbed))
    }
    if(lab && this.mode==='flight')damage=Math.ceil(damage*tuning.airDamage)
    damage = Math.min(cap, damage)
    this.takeDamage(damage)
    this.onImpact?.({ ...contact, strength: 0.62 })
    this.onWalkerCue?.('crash', 0.48)
    if (this.health) {
      this.hint((contact.hazard || (projectile ? 'Enemy fire' : 'Collision')) + '   -' + damage + '% integrity')
      return
    }

    // Aircraft use the existing downed-aircraft path. Walker coordinates
    // are at the feet, so their collapse can continue falling under gravity.
    this.launchHit = this.mode !== 'walker' && this.mode !== 'climb'
    if (this.launchHit) this.launchFloor = this.ground
    this.rpm = 0
    this.jet = false
    this.grab = null
    this.enter('broken')
  }
  // The original hangar uses fixed fuel rates. Labs tune the same reserve in percent.
  fuel = fuelCapacity
  launchBrake = null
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
  airborneFold = false
  parkedReturn = false
  foldAssist = 0
  poweredTakeoff = false
  takeoffTurnPending = false
  gearDelay = 0
  strikeCooldown = 0
  wallContact = 0
  overheadContact = false
  wind = 0
  response = 1
  sprintSeconds = 0
  sprintExit = false
  brakeSlide = 0
  hardLanding = false
  gear = 0
  down = false
  rpm = 0
  tilt = 0
  bank = 0
  releaseDirection = null
  steeringDirection = 0
  counterDirection = 0
  driveTime = 0
  rotorTime = 0
  rotorStart = tuning.idle
  turnDuration = 0.46
  windPhase = 0
  accelerationX = 0
  reverse = 0
  turnPresses = 0
  turnDeadline = 0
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
    return Math.PI * (target - ease(this.turn / this.turnDuration))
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
  airLean = 0
  jetSteering = false

  // Lean in world space even while the walker turns through 180 degrees.
  // Only powered steering changes travel. A vertical boost by itself
  // preserves the horizontal momentum of a walking or running jump.
  steerInAir(dt, dx) {
    const target = this.grab && !this.jet ? 0 : dx
    const lean = approach(this.airLean, target * 0.31, dt * 2.4)
    this.airLean = lean
    // Coast after steering, including when changing from sideways to full lift.
    if (lab && !dx && this.jetSteering) return coast(this.vx, dt)
    if (!this.jet) {
      this.jetSteering = false
      return
    }
    if (dx) this.jetSteering = true
    const rate = dx ? 18 : 24
    if (this.jetSteering) return clamp((dx * 10 - this.vx) / dt, -rate, rate)
  }
  get walkerLean() {
    // Fade out before the boots plant, including on a short fall.
    if (!this.airLean) return 0
    return this.airLean * (this.vy < 0 ? ease(clamp(this.altitude / 1.4, 0, 1)) : 1)
  }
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
    this.accelerationX = 0
    this.wallContact = 0
    this.overheadContact = false
    // Preserve the amount of hover at the moment landing or return starts.
    this.hoverExit = this.mode === 'flight' ? ease(Math.min(1, this.age / 0.6)) : 0
    this.walkedOff = false
    this.departingDeck = null
    this.airLean = 0
    this.jetSteering = false
    if (mode !== 'broken' && mode !== 'flight') this.launchHit = false
    this.hoverRecovery = null
    this.braking = null
    if (mode !== 'flight' || this.mode !== 'takeoff') {
      this.takeoffTurnPending = false
      this.releaseDirection = null
      this.steeringDirection = this.counterDirection = 0
      this.bank = this.driveTime = this.rotorTime = 0
    }
    this.foldAssist = 0
    this.mode = mode
    this.age = 0
    this.vx = this.vy = 0
    this.reverse = this.turnPresses = 0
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
  // The nearest clear centre is just beyond a blocking face. Keep both
  // boots on the current deck and check the entire walk against Rapier.
  stepToFold() {
    const { x, y, physics } = this
    const radius = rotorRadius + 0.12
    const options = [-width + radius, width - radius]
    for (const p of physics.obstacles(x, 3 * radius, y, y + 8.1)) {
      options.push(p.left - radius, p.right + radius)
    }
    options.sort((a, b) => Math.abs(a - x) - Math.abs(b - x))
    for (const target of options) {
      const distance = Math.abs(target - x)
      if (distance > 2 * radius) break
      if (!physics.clear(target, rotorRadius, y, y + 8.1)) continue
      if (!solids.some(p => Math.abs(p.top - y) < 0.01 && x >= p.left && x <= p.right &&
          target - walkRadius >= p.left && target + walkRadius <= p.right)) continue
      if (!physics.clear((x + target) / 2, walkRadius + distance / 2, y, y + walkHeight)) continue
      this.grab = this.rebound = this.jumpStep = null
      this.vx = this.windup = 0
      this.gait = new Gait()
      this.alignment = { start: x, target, time: 0, duration: 0.18 + distance / 4, fold: true }
      return true
    }
    return false
  }

  action(key, dx = 0) {
    if (key === 'KeyR') {
      const { wind, response, gravity, friction } = this
      Object.assign(this, Arena.spawn(this.physics), { wind, response, gravity, friction })
      return
    }
    if (this.alignment || this.launchBrake) return
    // Check the reserve once, before committing to the automatic burn.
    if (key === 'KeyT' && this.mode === 'walker' && this.fuel < (lab ? Math.max(launchFuel, tuning.launch*fuelCapacity/100) : launchFuel) - 1e-9)
      return this.hint(lab?'Need 10% energy to transform':'Need 10% fuel to transform')
    if (!lab && key === 'KeyL' && this.mode === 'parked' && this.fuel <= 0)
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
      if (!this.physics.clear(this.x, rotorRadius, base, base + (this.grounded ? 8.1 : walkHeight))) {
        if (lab && this.grounded && this.stepToFold()) return
        return this.hint('Move clear of walls or overhead decks')
      }
      // Twice the ballistic jump height, measured at the instant T is pressed.
      const clearance = base - this.physics.floorAt(this.x, base, rotorRadius)
      this.airborneFold = lab && !this.grounded && clearance >= jumpSpeed ** 2 / this.gravity
      if(lab)this.fuel=Math.max(0,this.fuel-fuelCapacity*tuning.launch/100)
      if (this.grounded) this.beginLaunch()
      else {
        // Keep the walker pose and jets until the fall is arrested. Cap
        // burn time so even a minimum-reserve launch can finish braking.
        const catchRate = this.airborneFold ? this.vy ** 2 / clearance : 0
        this.launchBrake = { time: 0, rate: Math.max(32, -this.vy / 1.2, catchRate) }
        this.grab = null
        this.jet = true
        this.vx = 0
      }
      return
    }
    // A last steering correction during touchdown must never queue a liftoff.
    if (this.mode === 'parked') {
      if (key === (lab ? 'Lift' : 'KeyL')) {
        this.startY = this.y
        this.poweredTakeoff = false
        this.enter('takeoff')
      } else if (lab && key === 'KeyT') {
        if (!this.physics.clear(this.x, walkRadius, this.base, this.base + walkHeight))
          return this.hint('More room needed to stand')
        this.parkedReturn = true
        this.startY = this.y
        this.down = false
        this.enter('return')
      } else if (!lab) this.hint('L  /  Take off first')
      return
    }
    if (this.mode !== 'flight') return
    if (!lab && key === 'KeyD') this.down = !this.down
    if (!lab && key === 'KeyL') {
      const ground = this.ground
      if (
        !solids.some((p) => p.top === ground && this.x - 1.65 >= p.left && this.x + 1.65 <= p.right)
      )
        return this.hint('Center both wheels over a deck')
      if (!this.physics.clear(this.x, rotorRadius, ground, ground + 6.6))
        return this.hint('More overhead clearance needed')
      this.beginLanding(ground)
    }
    if (key === 'KeyT') {
      const floor = this.ground
      const ceiling = this.physics.ceilingAt(this.x, this.y, rotorRadius)
      if (ceiling - floor < 6.5) return this.hint('Move to an open bay')
      this.startY = this.y
      this.parkedReturn = false
      this.dropHeight = this.dropDistance
      this.release = clamp(this.y - 0.62, floor + 3.25, ceiling - 3.25)
      this.crest = clamp(this.y + 0.74, floor + 3.5, ceiling - 3.1)
      this.down = false
      this.enter('return')
    }
  }
  // Lab landings start on contact. The original hangar also supports a manual flare.
  beginLanding(ground, damaged = false, sink = -this.vy) {
    this.settleSpeed = Math.max(0, sink)
    this.hardLanding = damaged
    this.down = !damaged || this.gear === 1
    this.base = ground
    this.startY = this.y
    this.enter('landing')
  }
  // One dynamic step per tick. Unpowered jumps use full world gravity.
  // Motors supply forces in m/s², or a target velocity for authored moves.
  move(dt, gravity = 0, ax = 0, ay = 0) {
    this.stepped = true
    return this.physics.step(dt, this, gravity, ax, ay)
  }

  guide(dt, x, y) {
    this.vx = (x - this.x) / dt
    this.vy = (y - this.y) / dt
    this.move(dt)
  }

  // Take the force through the knees and let the last stride settle
  // while the body moves a short distance away from the wall.
  absorbWall(dt) {
    const hit = this.rebound
    hit.time += dt
    const u = clamp(hit.time / 0.36, 0, 1)
    const weight = 1 - ease(u)
    const bend = Math.sin(Math.PI * u)
    this.guide(dt, hit.x - hit.dir * hit.distance * (1 - (1 - u) ** 3), this.y)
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
    this.physics.begin(this)
    this.stepped = false
    this.simulate(dt, input)
    if (!this.stepped) this.move(dt)
    // A mode change can re-anchor the model or apply a takeoff impulse.
    this.physics.sync(this)
  }
  simulate(dt, input) {
    this.age += dt
    this.damageTime = Math.max(0, this.damageTime - dt)
    this.turn = Math.max(0, this.turn - dt)
    this.noticeTime -= dt
    this.recover = Math.max(0, this.recover - dt)
    const dx = input.dx || 0,
      dy = input.dy || 0
    // Only the first release from a two-key takeoff selects the facing.
    // Releasing both keys leaves later steering free to fly backward.
    if (this.takeoffTurnPending && dy <= 0) {
      this.takeoffTurnPending = false
      if (dx === -this.dir && !this.turn) this.startTurn(dx)
    }
    this.gearDelay = Math.max(0, this.gearDelay - dt)
    this.strikeCooldown = Math.max(0, this.strikeCooldown - dt)
    if (lab && this.mode === 'flight') {
      // A late flare cannot instantly
      // produce wheels. Keep them down through a dive until we climb away.
      const height = this.altitude
      if (height > tuning.gearHeight + 2 || this.vy > 2) this.down = false
      else if (!this.gearDelay && height <= tuning.gearHeight && this.vy <= 0 && this.vy >= -Math.max(10, landingLimits.sink) && Math.abs(this.vx) <= Math.max(12, landingLimits.slide))
        this.down = true
    }
    const gearRate = this.hardLanding ? 1 / crashSettleTime : lab && this.down ? 1000 / tuning.gearMs : 1.65
    this.gear = approach(this.gear, Number(this.down), dt * gearRate)
    const helicopter = ['flight', 'landing', 'takeoff'].includes(this.mode)
    const jetInput = dy > 0 || (lab && dx !== 0)
    // Both arrows can start a burn on the deck. A single arrow still walks.
    const liftOff = lab && this.mode === 'walker' && this.grounded && dy > 0 &&
      !this.windup && !this.alignment && !this.queuedAction && !this.rebound
    if (liftOff) this.kneeling = false
    const thrust = (liftOff && !this.knee) ||
      (this.mode === 'walker' && !this.grounded && (jetInput || !!this.launchBrake))
    this.jet = !!thrust && this.fuel > 0
    const rate = lab ? energyRate(this,dt,input,thrust)*fuelCapacity/100 : helicopter
      ? -1 / 3
      : this.jet
        ? -3
        : thrust || ['launch', 'return', 'broken'].includes(this.mode)
          ? 0
          : 0.25
    // Only leave the ground if energy and heat permit. Rapier supplies
    // all acceleration from the jets, without a free jump impulse.
    if (liftOff && this.jet) {
      this.grounded = false
      this.peak = this.y
      this.airTime = this.recover = 0
      this.jumpStep = this.departingDeck = null
      this.walkedOff = this.jumping = false
      this.blockedDir = 0
      this.gait = new Gait()
    }
    this.fuel = clamp(this.fuel + rate * dt, 0, fuelCapacity)
    if (this.fuel < 1e-9) this.fuel = 0
    if (!lab && this.mode === 'flight' && !this.fuel) this.action('KeyT')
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
        if (this.launchBrake) this.brakeForLaunch(dt)
        else this.walk(dt, dx, input.run)
        break
      case 'climb': {
        const u = this.climbPhase
        const lift = this.climbLift(u)
        // Draw the shoulders in over the hands, then step onto the deck.
        // Cross the lip only once the boots have cleared its top surface.
        const pull = ease(clamp((u - 0.16) / 0.36, 0, 1))
        const step = ease(clamp((u - 0.55) / 0.45, 0, 1))
        const gap = (this.grab.edge - this.startX) * this.dir
        this.guide(dt,
          this.startX + this.dir * ((gap - 1.16) * pull + 3.05 * step),
          this.startY + (this.base - this.startY) * lift + 0.24 * Math.sin(Math.PI * step))
        if (u === 1) {
          this.y = this.base
          this.grab = null
          this.grounded = true
          this.enter('walker')
          this.recover = 0
        }
        break
      }
      case 'broken':
        if (lab && this.launchHit) this.move(dt)
        else if (this.launchHit) this.reboundLaunch(dt, this.launchFloor, 0.64)
        else if (!this.grounded) this.grounded = this.move(dt, 1).floor
        break
      case 'launch':
        this.launch(dt, lab && (dy > 0 || dx))
        break
      case 'return': {
        const u = Math.min(1, this.age / 1.52)
        if (this.parkedReturn) {
          // Unfold in place. Transfer support from wheels to boots.
          this.rpm = approach(this.rpm, 0, dt * 38)
          this.guide(dt, this.x, this.startY + (this.base + hipHeight - this.startY) * ease(clamp((u - 0.23) / 0.49, 0, 1)))
          if (u === 1) {
            this.y = this.peak = this.base
            this.grounded = true
            this.jumping = this.parkedReturn = false
            this.enter('walker')
          }
          break
        }
        // Ease up with rotor lift, then descend continuously into free fall.
        const target =
          u < 0.26
            ? this.startY + (this.crest - this.startY) * ease(u / 0.26)
            : this.crest + (this.release - this.crest) * ((u - 0.26) / 0.74) ** 2
        this.guide(dt, this.x, target)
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
        // Incomplete wheels fold away as the hull settles after contact.
        const rest = this.base + (this.down ? wheelHeight : hullHeight)
        // Flare through the remaining clearance at the incoming sink rate.
        const flare = clamp(2 * (this.startY - rest) / Math.max(1, this.settleSpeed), 0.22, 0.6)
        const duration = lab ? (this.hardLanding ? crashSettleTime : flare) : 0.85 + (this.startY - this.base) / 8
        const u = Math.min(1, this.age / duration)
        this.guide(dt, this.x, this.startY + (rest - this.startY) * (lab ? u * (2 - u) : ease(u)))
        if (lab) this.tilt = approach(this.tilt, 0, dt * levelRate())
        else if (!this.hardLanding) this.tilt = approach(this.tilt, -0.09 * Math.sin(Math.PI * u) ** 2, dt * 1.25)
        if (u === 1) {
          this.tilt = 0
          this.hardLanding = false
          this.enter('parked')
        }
        break
      }
      case 'parked':
        this.rpm = approach(this.rpm, lab ? Math.min(tuning.idle, tuning.maxRotor) : 0, dt * (lab ? 8.4 / tuning.spinDown : 14))
        break
      case 'takeoff': {
        const u = clamp(lab ? this.age / tuning.liftTime : (this.age - 1) / 1.1, 0, 1)
        // Idle lift starts immediately. A warm rotor gives a quicker second takeoff.
        if (lab && (dy > 0 || this.poweredTakeoff)) {
          // A staggered chord starts on the faster single-arrow takeoff curve.
          // Carry only the speed the climb ramp could have built so far.
          if (!this.poweredTakeoff) {
            this.takeoffTurnPending = true
            const rampSpeed = tuning.climb * Math.min(1, (this.age - dt) / tuning.climbRamp)
            this.vy = Math.min(this.vy, rampSpeed)
          }
          this.poweredTakeoff = true
          const accel = Math.min(tuning.climb / tuning.climbRamp, Math.max(0, (tuning.climb - this.vy) / dt))
          const contact = this.move(dt, 1, 0, this.gravity + accel)
          this.bank = approach(this.bank, 0, levelRate() * dt)
          this.tilt = -this.bank * Math.cos(this.heading)
          if (this.y >= this.base + 2.05 || contact.ceiling) {
            const climb = this.vy
            this.down = false
            this.gearDelay = 0
            this.enter('flight')
            this.vy = climb
          }
          break
        }
        // Clear the deck before folding the wheels into the hull.
        if (lab && u >= 0.25) this.down = false
        // A single-arrow takeoff follows the configured rise unless the roof intervenes.
        const rise = this.base + 4.45 - this.startY
        const targetY = this.startY + (lab ? tuning.rise : rise) * ease(u)
        if (lab) {
          // Start building travel speed while the wheels are still folding.
          const roof = this.physics.ceilingAt(this.x, this.y, rotorRadius) - 2.8
          this.vy = clamp((Math.min(roof, targetY) - this.y) / dt, 0, Math.max(tuning.climb, 1.5 * tuning.rise / tuning.liftTime))
          this.move(dt, 0, this.horizontalMotor(dt, dx))
        } else {
          this.guide(dt, this.x, targetY)
          this.tilt = -0.085 * Math.sin(Math.PI * u) ** 2
        }
        if (u === 1) {
          const vx = this.vx
          this.gearDelay = lab ? 0.025 : 0.4
          this.enter('flight')
          this.vx = vx
        }
        break
      }
    }
    if (['flight', 'landing', 'takeoff'].includes(this.mode)) {
      if (lab && (this.mode === 'flight' || this.mode === 'takeoff') && (dx || dy > 0)) {
        // Continue the same spool across liftoff, including a warm restart.
        if (!this.rotorTime) this.rotorStart = this.rpm
        this.rotorTime = Math.min(tuning.spool, this.rotorTime + dt)
        this.rpm = this.rotorStart + (tuning.maxRotor - this.rotorStart) * this.rotorTime / tuning.spool
        return
      }
      this.rotorTime = 0
      const rate =
        !lab && (this.mode === 'takeoff' || this.vy > 0.12)
          ? 29
          : this.mode === 'landing' || this.vy < -0.12
            ? (lab ? Math.min(tuning.descending, tuning.maxRotor) : 14)
            : (lab ? Math.min(23, tuning.maxRotor) : 20)
      this.rpm = approach(this.rpm, rate, dt * (lab && this.rpm > rate ? 18 / tuning.spinDown : 30))
    }
  }
  brakeForLaunch(dt) {
    const burn = this.launchBrake
    burn.time += dt
    this.airTime += dt
    this.airLean = approach(this.airLean, 0, dt * 2.4)
    const floor = this.physics.floorAt(this.x, this.y, rotorRadius)
    const incoming = this.vy
    const thrust = clamp(-incoming / dt, 0, burn.rate)
    const contact = this.move(dt, 1, 0, this.gravity + thrust)
    if (contact.floor && incoming < 0) {
      this.vy = incoming
      // Not enough room to brake. Start the fold at contact.
      this.y = contact.top ?? floor
      this.beginLaunch()
      this.impactLaunch(contact.top ?? floor, hipHeight)
    } else if (this.vy >= -0.00001 && burn.time >= 0.15) {
      this.vy = Math.max(0, this.vy)
      this.beginLaunch()
    }
  }

  beginLaunch() {
    const base = this.y
    this.launchBrake = null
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
    this.launchTime = 0
    this.launched = false
    this.launchPeak = Math.min(this.launchFloor + 7.3, this.launchCeiling - 2.8)
    // A lower ceiling leaves less room to fall. Crest a little later.
    this.launchCrest = 0.54 + (this.launchFloor + 7.3 - this.launchPeak) * 0.05
    this.gait = new Gait()
    this.grounded = false
    this.jumping = false
    this.tilt = 0
  }

  launchHit = false
  impactLaunch(floor, clearance) {
    const speed = Math.max(0, -this.vy)
    const severity = clamp(speed ** 2 / (2 * defaultGravity * fatalHeight), 0, 1)
    const damage = Math.max(5, Math.ceil(100 * severity))
    this.takeDamage(damage)
    this.onImpact?.({ x: this.x, y: floor, nx: 0, ny: 1, strength: Math.max(0.35, severity) })
    this.hint('Transformation impact   -' + damage + '% integrity')
    this.launchHit = true
    this.y = floor + clearance
    this.vy = lab ? 0 : clamp(speed * 0.75, 6, 11)
  }

  // A single kick, then damp toward rotor clearance as the legs fold.
  // Secondary contact during the same conversion never charges damage twice.
  reboundLaunch(dt, floor, clearance) {
    const target = floor + (this.health ? 2.45 : clearance)
    this.move(dt, 0, 0, 28 * (target - this.y) - 6 * this.vy)
  }

  get launchProgress() {
    return Math.min(1, (this.fromGround ? 0 : liftoff) + this.launchTime / launchSeconds)
  }
  launch(dt, rotorRequested) {
    // Slow only the descent. Advance the pose and the ballistic trajectory
    // together so the blades catch at the same height as before.
    const descending = this.fromGround
      ? this.launchProgress >= this.launchCrest
      : this.vy <= 0
    if (this.fromGround && descending && this.launched) {
      this.vy = 0
      this.launched = false
    }
    const scale = descending ? descentScale : 1
    const elapsed = dt * scale
    this.launchTime += elapsed
    const u = this.launchProgress
    const floor = this.physics.floorAt(this.x, this.y, rotorRadius)
    // Ramp lift from zero as the blades extend. Keep integrating gravity
    // beneath that ramp so the first spinning frame still falls freely.
    const spinTime = (u - rotorExtensionStart) * launchSeconds
    const lift = ease(clamp(spinTime / rotorCatchSeconds, 0, 1))
    const foldToDeck = lab && !this.airborneFold
    this.rpm = (foldToDeck ? Math.min(tuning.idle, tuning.maxRotor) : lab ? tuning.maxRotor : 29) * lift
    if (foldToDeck && !this.launchHit && u >= 0.74) this.down = true
    const clearance = hipHeight - 2 * ease(clamp((u - 0.36) / 0.34, 0, 1))
    if (lab && this.launchHit) {
      // Maintain ground contact as the legs retract after a failed air brake.
      this.down = false
      this.guide(dt, this.x, floor + clearance)
      if (u === 1 && this.health) {
        this.base = floor
        this.enter('parked')
        return
      }
    } else if (this.launchHit) this.reboundLaunch(dt, floor, clearance)
    else if (this.fromGround && u <= this.launchCrest) {
      // Time the initial impulse to the leg drive. The effective gravity
      // brings the craft to its crest as the rotor mast emerges.
      const duration = (this.launchCrest - liftoff) * launchSeconds
      const speed = 2 * (this.launchPeak - floor - hipHeight) / duration
      if (u < liftoff) this.move(dt)
      else {
        if (!this.launched) {
          this.vy = speed
          this.launched = true
        }
        this.move(dt, speed / (duration * this.gravity))
      }
    } else {
      if (foldToDeck) {
        // Finish folding with the rotor stopped. Keep falling after the
        // final pose for midair transformations high above a landing site.
        const fallScale = u < 1 ? scale * scale : 1
        this.move(dt, fallScale)
        // Read held controls at handoff, even if keydown happened mid-fold.
        if (u === 1 && rotorRequested && this.y > floor + 2 && !this.launchHit) {
          const vy = this.vy
          this.enter('flight')
          this.down = false
          this.gearDelay = 1
          this.vy = vy
          return
        }
        if (this.y <= floor + wheelHeight) {
          this.y = floor + wheelHeight
          this.vy = 0
          if (u === 1 && this.gear === 1) {
            this.base = floor
            this.enter('parked')
            if (rotorRequested) this.action('Lift')
          }
        }
        return
      }
      // Half-time descent scales gravity by the square of the time ratio.
      // Rotor thrust progressively cancels gravity and brakes the fall.
      const incoming = this.vy
      const g = scale * scale
      const brake = lift * (this.gravity * g + Math.max(0, -incoming) * 8)
      // A planned takeoff has enough thrust to keep its nominal descent
      // envelope at high gravity. Late airborne folds have no such reserve.
      const assist = this.fromGround ? Math.max(0, this.gravity - defaultGravity) * g * (1 - lift) : 0
      // Retain jet braking until the rotor can support the airframe.
      const catchForce = this.airborneFold ? clamp((-1.5 - incoming) / dt + this.gravity * g, 0, 32) : 0
      const contact = this.move(dt, g, 0, Math.max(catchForce, brake + assist))
      if (contact.floor) {
        this.vy = incoming
        this.impactLaunch(contact.top ?? floor, clearance)
      }
    }
    if (u < 1) return
    if (!this.health) {
      this.rpm = 0
      const velocity = this.vy
      this.enter('broken')
      this.vy = velocity
      return
    }
    // Assembly is complete before the rotor has fully arrested the fall.
    // Preserve descent across the mode change instead of resetting velocity.
    const descent = this.vy
    this.enter('flight')
    if (this.airborneFold) {
      this.gearDelay = 1
      this.foldAssist = 1
    }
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
        this.guide(dt, a.start + (a.target - a.start) * ease(u), this.y)
        const g = this.gait
        const phase = a.fold ? u * Math.ceil(Math.abs(a.target - a.start) / 2.4) : u
        g.phase = phase % 1
        g.side = g.phase < 0.5 ? 1 : -1
        g.progress = (phase * 2) % 1
        g.stride = Math.sin(Math.PI * u) * 0.8
        const step = Math.sin(2 * Math.PI * phase) * 0.38 * Math.sign(a.target - a.start) * this.dir
        g.feet = { 1: -step, [-1]: step }
        if (u === 1) {
          this.vx = 0
          this.alignment = null
          this.gait = new Gait()
          if (a.fold) {
            if (Math.abs(this.x - a.target) > 0.05) return this.hint('Path blocked')
            this.action('KeyT')
            return
          }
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
      const strideSpeed = ((turning ? -this.dir : this.dir) * distance) / dt
      // Rebuild traction after a shove instead of overwriting the solver's
      // outgoing velocity with the full stride speed on the very next tick.
      this.vx = this.patrolContact ? approach(this.vx, strideSpeed, 32 * dt) : strideSpeed
      if (this.windup && !turning && this.jumpStep?.anchor !== undefined) this.vx = this.takeoffVX
      if (turning && this.gait.state !== 'turning') this.dir *= -1
      const speed = Math.abs(this.vx)
      // The centre of support leaves the deck before the backpack.
      // Tuck the trailing boot in until the walker clears the lip.
      const leaving = this.physics.floorAt(this.x + this.vx * dt, this.y) < this.y - 0.001
      this.departingDeck = leaving ? this.y : null
      this.vy = 0
      const pushingOff = this.windup && !turning && (this.windup + dt >= 0.22 || leaving)
      if (pushingOff) this.vy = this.grab ? Math.sqrt(2 * this.gravity * (this.grab.top - this.y - 3.55)) : jumpSpeed
      // Planted steps use the gait motor. At rest, let the contact solver
      // dissipate any residual motion using the configured surface friction.
      const hit = this.move(dt, leaving || pushingOff || !speed ? 1 : 0).side
      // Remove sub-millimetre solver drift at a planted foot.
      if (!leaving && !pushingOff) {
        const support = this.physics.floorAt(this.x, this.y + 0.001)
        if (Math.abs(this.y - support) < 0.001) {
          this.y = support
          this.vy = 0
        }
      }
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
        if (pushingOff) {
          this.releaseOffset = this.plantOffset
          this.windup = 0
          this.jumping = true
          this.onWalkerCue?.('jump')
          this.grounded = false
          this.peak = this.y
          this.vx = this.takeoffVX
          this.airTime = 0
          this.departingDeck = null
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
      this.airThrust = this.steerInAir(dt, dx) || 0
    }
    if (this.grounded && this.departingDeck !== null) {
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
    }
    if (this.stepped) return
    if (this.departingDeck !== null) {
      const sides = this.physics.obstacles(this.x, walkRadius, this.y - 0.01, this.y + walkHeight)
      const lip = sides.find(p => p.top === this.departingDeck)
      if (!lip) this.departingDeck = null
      else {
        const sign = this.x < lip.left ? -1 : 1
        if (this.vx * sign < 4.2) this.airThrust = sign * 24
      }
    }
    const incoming = this.vy
    // One nozzle offsets 40% of gravity. Both together sustain a climb.
    let lift = 0
    if (this.jet) {
      lift = lab && dx ? this.gravity * 0.4 : this.gravity + clamp((9 - this.vy) / dt, -32, 32)
    }
    const contact = this.move(dt, 1, this.airThrust, lift)
    this.peak = Math.max(this.y, this.peak)
    if (contact.floor && incoming <= 0 && this.vy <= 0) {
      const floor = contact.top
      this.y = floor
      this.departingDeck = null
      this.grab = null
      this.gait = new Gait()
      this.contactDip = this.landingDip
      this.walkedOff = false
      this.airLean = 0
      this.jetSteering = false
      this.grounded = true
      this.jumping = false
      // Braking with the pack reduces the effective fall distance.
      const drop = this.assisted
        ? incoming ** 2 / (2 * this.gravity)
        : Math.max(this.peak - floor, this.dropHeight || 0)
      if(lab && this.dropHeight && drop>=3 && drop<=safeHeight)this.slam=1
      this.assisted = false
      this.jet = false
      this.dropHeight = 0
      this.impact = 0.2 + 0.52 * Math.sqrt(Math.min(1, drop / fatalHeight))
      this.recover = 0.44
      this.vx = this.vy = 0
      // All boot contacts, including the post-transform fall, share the
      // same damage decision. Emit one cue even on a fatal impact.
      let damage = 0
      if (drop > safeHeight) {
        damage =
          drop >= fatalHeight
            ? 100
            : Math.min(99, Math.ceil((100 * (drop - safeHeight)) / (fatalHeight - safeHeight)))
        this.onImpact?.({ x: this.x, y: floor, nx: 0, ny: 1, strength: Math.min(1, damage / 55) })
        this.takeDamage(damage)
        if (!this.health) this.enter('broken')
        else this.hint('Hard landing   -' + damage + '% integrity')
      }
      this.onWalkerCue?.(damage ? 'crash' : 'land', this.impact)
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
    this.onWalkerCue?.('climb')
  }
  // Brake relative to the air, then rock back once and settle forward.
  // A held direction replaces any remaining correction immediately.
  horizontalFlight(dt, dx) {
    const wind=this.wind+(lab?gust(this):0)
    const speed = this.vx - wind
    if (dx) {
      this.vx = approach(this.vx, dx * flightSpeed + wind, dt * flightSpeed / horizontalRamp)
      this.braking ??= { speed: 0, time: 0 }
      this.braking.speed = this.vx - wind
      this.braking.time = 0
      return
    }
    const brake = this.braking
    if (!brake || (brake.time === 0 && Math.abs(speed) > 1e-6)) {
      this.vx = approach(this.vx, wind, dt * flightSpeed / horizontalCoast)
      return
    }
    brake.time += dt
    const reverse = brake.time < 0.5
    const phase = reverse ? brake.time / 0.5 : (brake.time - 0.5) / 0.4
    const pulse = Math.sin(Math.PI * Math.min(1, phase))
    this.vx = wind + brake.speed * (reverse ? -0.18 : 0.08) * pulse
    if (brake.time >= 0.9) {
      this.vx = wind
      this.braking = null
    }
  }
  horizontalMotor(dt, dx, dy = 0) {
    const labFlightSpeed = tuning.speed * (dx === -this.dir ? tuning.backward / 100 : 1)
    const spoolSeconds = tuning.ramp
    const launchBank = tuning.maxBank * radians
    const fraction = clamp(dx * this.vx / labFlightSpeed, 0, 1)
    if (!dx) {
      this.counterDirection = 0
      if (dy) {
        // Both arrows held means climb, not release. Keep the current bank
        // until the last key comes up or the pilot takes over steering.
        this.releaseDirection = null
        this.steeringDirection = dy > 0 && Math.abs(this.bank) + 1e-10 >= tuning.cruiseBank * radians
          ? Math.sign(this.bank) : 0
      } else if (this.steeringDirection) {
        // Sample once with both keys up. A partial counter-steering tap
        // trims the held bank without starting another swing.
        const tilt = this.steeringDirection * this.bank
        const atCruise = tilt + 1e-10 >= tuning.cruiseBank * radians
        this.releaseDirection = tilt <= 0 ? null : atCruise ? -this.steeringDirection : 0
        this.steeringDirection = 0
      }
      if (this.releaseDirection !== null) {
        const target = this.releaseDirection * tuning.overshoot * radians
        this.bank = releaseBank(this.bank, target, dt * levelRate())
        if (Math.abs(this.bank - target) < 1e-10) this.releaseDirection = null
      }
    } else {
      const trim = tuning.trimAt / 100
      const cruise = clamp((fraction - trim) / (1 - trim), 0, 1)
      const clearance = ease(clamp((this.altitude - 1.2) / 3, 0, 1))
      const cruiseBank = Math.min(tuning.cruiseBank * radians, launchBank)
      const target = (launchBank + (cruiseBank - launchBank) * cruise) * clearance
      // Separate the two halves of counter-steering. Spend any time left
      // in the tick after reaching level on the new bank.
      let remaining = dt
      if (dx * this.bank < 0) {
        this.counterDirection = dx
        const rate = launchBank * 1000 / tuning.counterMs
        remaining = Math.max(0, dt - Math.abs(this.bank) / rate)
        this.bank = approach(this.bank, 0, dt * rate)
      }
      const reversing = dx === this.counterDirection
      const duration = reversing ? tuning.oppositeMs : tuning.tiltMs
      const trimming = cruise > 0 && dx * this.bank > target
      const progress = remaining * 1000 / duration * (trimming ? 1.5 : 1)
      if (progress > 0) this.bank = easeBank(this.bank, dx * target, launchBank, progress)
      // Takeoff alone can level the hull but cannot arm a release swing.
      this.steeringDirection = this.mode === 'flight' ? dx : 0
      this.releaseDirection = this.mode === 'flight' ? null : 0
    }
    if (Math.abs(this.bank) < 1e-10) this.bank = 0
    this.tilt = -this.bank * Math.cos(this.heading)

    if (!dx || dx * this.vx < 0) this.driveTime = 0
    // Helicopter drag is independent of jetpack drag and powered braking.
    if (!dx && dy > 0 && this.bank) {
      // Split climb speed along the tilted rotor axis. Shed leftover travel
      // with the braking rate, then build sideways speed on the climb ramp.
      const lateral = tuning.climb * Math.sin(this.bank)
      const speed = this.vx - this.wind
      const braking = speed * lateral < 0 || Math.abs(speed) > Math.abs(lateral)
      const rate = braking ? tuning.brake : Math.abs(lateral) / tuning.climbRamp
      return clamp((lateral - speed) / dt, -rate, rate)
    }
    if (!dx) return coast(this.vx - this.wind, dt, 0.125 * tuning.airResistance / 100)
    const target = clamp(this.wind + gust(this) + labFlightSpeed * dx, -labFlightSpeed, labFlightSpeed)
    // Only a bank aligned with thrust adds acceleration. Keep the same
    // passive glide and brake normally until reverse travel begins.
    let limit = tuning.brake
    if (dx * this.vx >= 0) {
      const t = Math.min(1, (this.driveTime + dt / 2) / spoolSeconds)
      const lean = Math.max(0, dx * this.bank / launchBank)
      const boost = tuning.boost * lean * (1 - t)
      const initial = tuning.initial / 100
      limit = labFlightSpeed / spoolSeconds * (initial + 2 * (1 - initial) * t) + boost
      // Spread the remaining acceleration over the rest of the spool-up.
      // Reapplying thrust during a glide starts partway through that ramp.
      const remaining = Math.min(spoolSeconds * (1 - fraction), spoolSeconds - this.driveTime)
      if (remaining > dt) limit = Math.min(limit, (labFlightSpeed - Math.abs(this.vx)) / remaining)
      this.driveTime += dt
    }
    return clamp((target - this.vx) / dt, -limit, limit)
  }

  pilot(dt, dx, dy) {
    this.windPhase += dt * 2 * Math.PI * tuning.frequency
    const gustForce = tuning.turbulence * (0.7 * Math.sin(this.windPhase) + 0.3 * Math.sin(2.37 * this.windPhase))
    const ax = this.horizontalMotor(dt, dx, dy) + gustForce
    const gravity = this.gravity
    // Rapier carries a released climb through its apex under gravity.
    let thrust = 0
    if (dx || dy) this.foldAssist = 0
    if (dy > 0) {
      const vertical = tuning.climb * Math.cos(this.bank)
      const ramp = vertical / tuning.climbRamp
      // Spend only the falling part of this tick at the recovery rate.
      const recoveryTime = clamp(-this.vy / tuning.recovery, 0, dt)
      const acceleration = Math.min(
        (tuning.recovery * recoveryTime + ramp * (dt - recoveryTime)) / dt,
        Math.max(0, (vertical - this.vy) / dt),
      )
      thrust = gravity + acceleration
    } else if (dy < 0) thrust = -10
    else if (dx || this.foldAssist > 0) {
      const lift = dx ? tuning.steerLift / 100 : 1
      thrust = gravity * lift - clamp(6 * this.vy, -tuning.recovery, tuning.recovery)
    } else if (this.vy <= 0) {
      // Change the drag curve while keeping the selected terminal speed.
      const ratio = -this.vy / tuning.fall
      const drag = tuning.verticalDrag ? Math.min(2, ratio ** (200 / tuning.verticalDrag)) : 0
      // Idle blades still support part of the aircraft during descent.
      // Preserve the previous sink curve and wheel deployment window under full gravity.
      const idleLift = 0.475
      thrust = gravity * (idleLift + (1 - idleLift) * drag)
    }
    if (thrust > 0) thrust *= 1 - tuning.liftLoss / 100 * Math.min(1, Math.abs(this.bank) / (tuning.maxBank * radians))
    // Limit passive descent with lift, leaving velocity integration to Rapier.
    // A deliberate dive can still exceed the unpowered fall speed.
    if (!dy) thrust = Math.max(thrust, gravity + Math.min(tuning.recovery, (-tuning.fall - this.vy) / dt))
    // Preserve a safe wheels-down approach over the last metre without
    // taking control away from the pilot or starting the landing early.
    if (!dy && this.gear === 1 && this.altitude <= 2 && this.vy >= -landingLimits.sink)
      thrust = Math.max(thrust, gravity + (-landingLimits.sink - this.vy) / dt)
    this.foldAssist = Math.max(0, this.foldAssist - dt)
    // Predict incoming speed only for impact damage.
    const vx = this.vx + ax * dt
    const vy = this.vy + (thrust - gravity) * dt
    const before = this.vx
    const contact = this.move(dt, 1, ax, thrust)
    this.accelerationX = dt > 0 ? (this.vx - before) / dt : 0
    // Rapier has already resolved contact, so use the incoming velocities
    // above for severity. At corners handle the wall before accepting a landing.
    if (contact.ceiling || contact.side) {
      const ceiling = !!contact.ceiling && (!contact.side || Math.abs(vy) > Math.abs(vx))
      const speed = Math.abs(ceiling ? vy : vx)
      if (!this.strikeCooldown || speed > 6) {
        this.hitPatrol({
          x: this.x + contact.side * rotorRadius, y: ceiling ? contact.ceiling.bottom : this.y,
          nx: -contact.side, ny: ceiling ? -1 : 0, hazard: ceiling ? 'Rotor strike' : 'Wall strike',
        }, Math.ceil((3 + speed ** 2 / 22) * tuning.wallDamage / 100))
        this.strikeCooldown = 0.45
        if (!this.health) return
      }
      if (ceiling) this.vy = -Math.max(2, speed * 0.32)
      else {
        this.vx = -contact.side * Math.max(2, speed * 0.32)
        this.steeringDirection = 0
        this.releaseDirection = null
        this.bank = this.tilt = 0
      }
    }
    // At high speed the solver can register the supporting impulse one
    // tick after crossing the deck. Resolve that crossing before rendering.
    if (vy <= 0 && !contact.side && !contact.ceiling) {
      const top = contact.top ?? this.ground
      const rest = top + gearClearance(this.gear)
      if (this.y <= rest) {
        this.y = rest
        contact.floor = true
        contact.top = top
      }
    }
    if (contact.floor && contact.top != null) {
      // Both wheels need support. Overhead clutter does not make a touchdown a crash.
      if (!contact.side && this.gear === 1 && Math.abs(this.bank) <= landingLimits.bank &&
          Math.abs(vx) <= landingLimits.slide && vy >= -landingLimits.sink &&
          solids.some(p => p.top === contact.top && this.x - 1.65 >= p.left && this.x + 1.65 <= p.right)) {
        this.beginLanding(contact.top, false, -vy)
        return
      }
      this.crash(contact.top, Math.max(0, -vy), Math.abs(vx))
    }
  }
  crash(top, speed, sideways) {
    const tilted = Math.abs(this.bank) > landingLimits.bank
    this.bank = this.tilt = 0
    // Wheels protect a controlled arrival. Both sinking and skidding
    // contribute to structural damage even with the wheels locked down.
    const excess = Math.max(0, speed ** 2 - landingLimits.sink ** 2)
    const damage = 2 + excess / 6 + sideways ** 2 / 32 +
      (this.gear < 1 ? 6 : 0) + (tilted ? 8 : 0)
    this.hitPatrol({
      x: this.x, y: top, nx: 0, ny: 1,
      hazard: tilted ? 'Tilted touchdown' : this.gear < 1 ? 'Gear incomplete' : 'Hard landing',
    }, Math.ceil(damage * tuning.landingDamage / 100), tuning.damageCap)
    if (!this.health) return
    const notice = this.notice
    this.beginLanding(top, true)
    this.hint(notice)
  }
  startTurn(dir) {
    this.dir = dir
    if (dir === 1) this.fullTurns++
    this.turn = this.turnDuration = lab ? tuning.turnMs / 1000 : 0.46
    this.reverse = this.turnPresses = 0
  }
  // Count physical presses in real time, independent of slow motion and
  // simulation ticks. A lift chord, another direction or blur breaks the sequence.
  flightPress(dir, now) {
    if (!lab || this.mode !== 'flight' || this.turn || dir !== -this.dir) {
      this.turnPresses = 0
      return
    }
    if (now > this.turnDeadline) this.turnPresses = 0
    this.turnDeadline = now + tuning.tapMs
    if (++this.turnPresses === 2) this.startTurn(dir)
  }
  fly(dt, dx, dy) {
    const initialX = this.vx
    const initialY = this.vy
    if (!lab && dx === -this.dir && !this.turn) {
      this.reverse += dt
      if (this.reverse > 0.78) this.startTurn(dx)
    } else this.reverse = 0
    if (lab && (!this.hoverRecovery || dy || dx)) {
      this.hoverRecovery = null
      return this.pilot(dt, dx, dy)
    }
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
    const vx = this.vx, vy = this.vy
    // The flight controller commands acceleration. Lift balances gravity
    // at hover. Rapier integrates both axes and resolves rotor contacts.
    this.vx = initialX
    // The catch follows the same timed velocity motor as landing.
    this.vy = this.hoverRecovery ? vy : initialY
    const lift = this.gravity + (vy - this.vy) / dt
    const contact = this.move(dt, 1, (vx - initialX) / dt, lift)
    if (Math.abs(this.vx) < 0.00001) this.vx = 0
    if (Math.abs(this.vy) < 0.0001) this.vy = 0
    const { side, wall } = contact
    if (side) {
      if (side !== this.wallContact) this.onImpact?.({
        x: wall ? (side > 0 ? wall.left : wall.right) : side * width,
        y: wall ? clamp(this.y, wall.bottom, wall.top) : this.y,
        nx: -side, ny: 0, strength: Math.min(1, Math.abs(vx) / flightSpeed),
      })
      this.braking = null
      this.wallContact = side
    } else if (vx * this.wallContact < 0) this.wallContact = 0
    if (contact.ceiling && !this.overheadContact) {
      const deck = contact.ceiling
      this.onImpact?.({
        x: clamp(this.x, deck.left, deck.right), y: deck.bottom, nx: 0, ny: -1,
        strength: Math.min(1, vy / verticalSpeed),
      })
      this.overheadContact = true
    }
    if (vy < 0) this.overheadContact = false
    if (contact.floor) this.y = contact.top + 2
    if (contact.ceiling) this.y = contact.ceiling.bottom - 2.8
    if (contact.floor || contact.ceiling || (this.hoverRecovery && this.age >= hoverRecoverySeconds)) {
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
