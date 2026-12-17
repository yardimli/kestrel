import { MathUtils } from 'three'
import { loadMotion } from './motion.js'

// Clip time is visual only. Arena owns travel, jump height, collisions and fuel.
export async function hangarMotion(model, arena) {
  const motion = await loadMotion(model, model)
  await Promise.all(
    [
      'Idle_Loop',
      'Walk_Loop',
      'Sprint_Enter',
      'Sprint_Loop',
      'Sprint_Exit',
      'Jump_Start',
      'Jump_Loop',
      'Jump_Land',
      'Death01',
      'ClimbLedge_RM',
    ].map(motion.loadClip),
  )
  // Apply the clip's root travel once, in the collision simulation. The
  // last third of the clip is the step over the edge, already at deck height.
  const climb = motion.clips.get('ClimbLedge_RM')
  const root = climb.tracks.find((track) => track.name === 'root.position')
  const travel = root.createInterpolant()
  const rise = travel.evaluate(climb.duration * 0.69)[1]
  arena.climbLift = (u) => Math.min(1, travel.evaluate(u * climb.duration)[1] / rise)
  climb.tracks = climb.tracks.filter((track) => track !== root)
  motion.prepare()
  const length = (name) => motion.clips.get(name).duration
  const stride = length('Sprint_Loop')
  let state = '',
    clock = 0,
    lastRig,
    previousY = 0
  const smooth = MathUtils.smoothstep
  function next(sim, input) {
    if (sim.mode === 'climb') return climb.name
    if (sim.mode === 'broken') return sim.launchHit ? '' : 'Death01'
    if (sim.walkedOff) return 'Jump_Loop'
    const g = sim.gait
    if (
      sim.mode !== 'walker' ||
      sim.alignment ||
      sim.grab ||
      sim.rebound ||
      sim.knee ||
      sim.kneeling ||
      g.state === 'turning'
    )
      return ''
    if (sim.windup) return 'Jump_Start'
    if (sim.jumping || sim.jet) return 'Jump_Loop'
    if (!sim.grounded) return ''
    // Use the planted-foot gait for a single step through its closing footfall.
    if (input.step) return ''
    if (sim.recover && (state === 'Jump_Loop' || state === 'Jump_Land') && sim.recover > 0.14)
      return 'Jump_Land'
    if (sim.recover && !state) return ''
    const moving = input.dx === sim.dir && sim.blockedDir !== sim.dir
    if (moving && input.run) {
      if (state === 'Jump_Land' || state === 'Sprint_Loop') return 'Sprint_Loop'
      if (state === 'Sprint_Enter' && clock >= length('Sprint_Enter')) return 'Sprint_Loop'
      return 'Sprint_Enter'
    }
    if (sim.sprintExit && (state === 'Sprint_Enter' || state === 'Sprint_Loop')) return 'Sprint_Exit'
    if (state === 'Sprint_Exit' && clock < (moving ? 0.57 : 1.05)) return 'Sprint_Exit'
    return moving || g.stride > 0.08 ? 'Walk_Loop' : 'Idle_Loop'
  }
  return (sim, input, dt, useNew) => {
    const target = next(sim, input)
    const changed = target !== state || lastRig !== useNew
    const old = state
    if (changed) {
      if (target !== state) {
        clock = 0
        if (target === 'Sprint_Enter' && old === 'Walk_Loop') clock = 0.24
        if (target === 'Sprint_Loop' && old === 'Jump_Land') clock = stride / 2
        if (target === 'Walk_Loop') clock = 1.19
      }
      state = target
      lastRig = useNew
    }
    const base = previousY
    previousY = sim.y
    const blend =
      changed && old !== 'Death01' && (state || old) && (sim.mode === 'walker' || state === 'Death01' || state === climb.name)
        ? model.captureWalker(base)
        : null
    if (!state) return { state, blend }
    motion.clear()
    const { layer } = motion
    const speed = Math.abs(sim.vx)
    if (state === 'Death01') {
      // Both control styles share the articulated spine for the fall.
      layer(state, sim.age, 1)
      motion.sample(null)
      model.pose(0, 0)
      return {
        state,
        blend,
        duration: 0.22,
        offset: motion.collapse() * sim.dir,
        finished: sim.age >= length(state),
      }
    }
    if (state === climb.name) {
      const u = sim.climbPhase
      const finish = smooth(u, 0.82, 1)
      layer(state, u * climb.duration, 1 - finish)
      layer('Idle_Loop', 0, finish)
      motion.sample(null)
      model.pose(0, 0)
      motion.apply(useNew)
      // While the hands support the body, tucked boots are not a floor
      // reference. Transfer support back to the soles as they clear the lip.
      const support = smooth(u, 0.42, 0.68)
      model.root.position.y = MathUtils.lerp(2.5, model.root.position.y, support)
      return { state, blend, duration: 0.16 }
    }
    if (state === 'Jump_Start') {
      // Load the legs during the existing windup, then start extending.
      layer(state, Math.max(0, sim.windup - 0.145) * 1.65, 1)
    } else if (state === 'Jump_Loop') {
      const t = sim.airTime
      const loop = sim.walkedOff ? 1 : smooth(t, 0.35, 0.67)
      const land = sim.vy < 0 && !sim.jet ? 1 - smooth(sim.altitude, 0, 1.9) : 0
      layer('Jump_Start', Math.min(1.2, 0.125 + t * 1.55), (1 - loop) * (1 - land))
      layer('Jump_Loop', sim.walkedOff ? t : Math.max(0, t - 0.35), loop * (1 - land))
      layer('Jump_Land', 0, land)
    } else if (state === 'Jump_Land') {
      layer(state, (0.44 - sim.recover) * 1.55, 1)
    } else {
      layer(state, clock, 1)
    }
    motion.sample(null)
    // Always clear transformation and previous 3D rotations before solving.
    model.pose(0, 0)
    motion.apply(useNew)
    if (state === 'Walk_Loop') clock += dt * MathUtils.clamp(speed / 3.3, 0.35, 1.3)
    else if (state === 'Sprint_Loop') clock += dt * MathUtils.clamp(speed / 9, 0.5, 1.3)
    else if (state === 'Sprint_Enter') clock += dt * 1.55 * sim.response
    else if (state === 'Sprint_Exit') clock += dt * 1.75 * sim.response
    else clock += dt
    if (sim.walkedOff) return { state, blend, duration: 0.16 }
    const duration =
      state === 'Jump_Start'
        ? 0.145
        : state === 'Jump_Loop' || state === 'Jump_Land'
          ? 0.055
          : state === 'Sprint_Exit'
            ? 0.16
            : 0.14
    return { state, blend, duration }
  }
}
