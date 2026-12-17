// The blades can start generating lift when telescoping begins.
export const rotorExtensionStart = 0.761

// Main rotor angular rates in radians per simulation second.
export const rotorRates = Object.freeze({ descent: 14, hover: 20, ascent: 29 })
const { descent, hover, ascent } = rotorRates

// Smooth a speed change with zero slope at both ends of the interval.
function ramp(x) {
  const u = Math.min(1, Math.max(0, x))
  return u * u * (3 - 2 * u)
}

// Return radians per second. climb runs from 0 to 1 after assembly and
// catchPoint marks the bottom of the dip. Landing and takeoff override
// this curve using the gear cycle, where descent is 1 on the ground.
export function airborneRate(climb, timing, cycle) {
  const { spinCatch: catchPoint, climbPeak } = timing
  switch (cycle.phase) {
    case 'landing':
      return hover + (descent - hover) * ramp(cycle.descent / 0.26)
    case 'stopping':
      return descent * cycle.spoolFraction
    case 'parked':
      return 0
    case 'starting':
      return ascent * cycle.spoolFraction
    case 'lifting':
      return hover + (ascent - hover) * ramp(cycle.descent / 0.32)
  }
  // Enter the catch at the speed reached during telescoping. Ease off
  // near the crest, then recover hover speed as the descent ends.
  return (
    extensionRate +
    (descent - extensionRate) * ramp(climb / catchPoint) +
    (ascent - descent) * ramp((climb - catchPoint) / 0.23) +
    (descent - ascent) * ramp((climb - (climbPeak - 0.17)) / 0.24) +
    (hover - descent) * ramp((climb - climbPeak - 0.07) / (1 - climbPeak - 0.07))
  )
}

const extensionRate = 12

// The hinges are horizontal at extensionStart. From here the head can
// spin safely. Integrating the ramp gives the exact angle at any frame.
export function extendingRotor(progress, timing) {
  const elapsed = (progress - timing.extensionStart) * timing.fallSeconds
  const duration = (1 - timing.extensionStart) * timing.fallSeconds
  return {
    angle: extensionRate * accumulated(elapsed, duration),
    speed: extensionRate * ramp(elapsed / duration),
  }
}

// Integral of a smooth speed change, including time after the ramp.
function accumulated(time, duration) {
  const u = Math.min(1, Math.max(0, time / duration))
  return duration * u ** 3 * (1 - u / 2) + Math.max(0, time - duration)
}

// Create an angle function for one return to walker mode. Evaluate it
// at elapsed seconds instead of adding frame increments so the final
// blade alignment is independent of frame rate.
export function returnRotor(start, timing) {
  const peak = (1 - timing.bodyStart) * timing.returnSeconds
  const stop = (1 - timing.bodyEnd) * timing.returnSeconds
  const coastAngle = (time) =>
    start +
    hover * time +
    (ascent - hover) * accumulated(time, peak * 0.48) +
    (descent - ascent) * accumulated(time - peak * 0.72, peak * 0.64)
  // Match the telescoping window exactly. Choose the nearest half turn
  // to a linear stop, then shape the deceleration to reach that angle
  // without a jump in speed at either end.
  const brakeAt = (1 - timing.retractStart) * timing.returnSeconds
  const duration = stop - brakeAt
  const initial = coastAngle(brakeAt)
  const aligned = Math.round((initial + (descent * duration) / 2) / Math.PI) * Math.PI
  const travel = aligned - initial
  const power = (descent * duration) / travel
  return (time) => {
    if (time <= brakeAt) return coastAngle(time)
    const remaining = Math.max(0, (stop - time) / duration)
    return aligned - travel * remaining ** power
  }
}
