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
export function airborneRate(climb, catchPoint, cycle) {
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
  // The rotor catches the fall, holds climb speed, then eases into hover.
  return (
    descent * ramp(climb / catchPoint) +
    (ascent - descent) * ramp((climb - catchPoint) / 0.23) +
    (hover - ascent) * ramp((climb - 0.68) / 0.32)
  )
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
  // Choose the braking duration to stop exactly at the nearest aligned half turn.
  const free = coastAngle(stop)

  // The two blades are interchangeable after a half turn. Estimate the
  // stop angle for 0.44 seconds of linear braking, then solve for the
  // duration that actually lands on that alignment.
  const aligned = Math.round((free - (descent * 0.44) / 2) / Math.PI) * Math.PI
  const duration = (2 * (free - aligned)) / descent
  const brakeAt = stop - duration
  return (time) => {
    if (time <= brakeAt) return coastAngle(time)
    const left = Math.max(0, stop - time)
    return aligned - (descent * left * left) / (2 * duration)
  }
}
