import { flightDefaults } from './flight-settings.js'
import { halfSpan, passages } from './lab-layout.js'

// Percentage rates are per simulation second. Heat is a separate 0–1 meter.
export const defaults = {
  burn: 2,
  cooling: 5,
  jet: 10,
  regen: 4,
  launch: 5,
  pickup: 25,
  shield: 1,
  walkerDamage: 2,
  airDamage: 1.5,
  arc: 40,
  detection: 1,
  ...flightDefaults,
}
export const tuning = { ...defaults }
// Read the live thresholds in collision handling and the HUD.
export const landingLimits = {
  get sink() { return tuning.safeSink },
  get slide() { return tuning.safeSlide },
  get bank() { return tuning.safeBank * Math.PI / 180 },
}
// Integrate v / drag(v) for the same two drag regimes used by Arena.coast.
// This estimates the free glide, ignoring walls, gusts and landing.
export function coastDistance(vx) {
  const speed = Math.abs(vx)
  if (!speed) return 0
  const scale = 0.125 * tuning.airResistance / 100
  if (!scale) return Infinity
  const v = Math.min(speed, 32)
  return ((speed ** 2 - v ** 2) / 60 + v / 0.9 - 1.2 / 0.81 * Math.log1p(0.75 * v)) / scale
}
export const stations = [
  [27, 36],
  [164, 39],
  [217, 0],
  [283, 31],
  [402, 0],
  [553, 6],
  [614, 6],
  [644, 19],
  [733, 0],
  [865, 0],
  [915, 6],
  [952, 19],
]
export const shafts = [629.5, 930.5]
export const fans = [
  [208, 233, 31, 53],
  [684, 730, 24, 43],
  [837, 861, 7, 30],
]
export const liveFloors = [
  ...[ [116, 157], [779, 858] ].map(([a, b]) => ({
    left: a - halfSpan, right: b - halfSpan, y: 0, damage: 14, interval: 0.85,
  })),
  ...passages.map(p => ({ ...p, damage: 25, interval: 0.35 })),
]
export const presses = [
  [64, 25],
  [693, 15],
  [752, 15],
]
export function onStation(sim) {
  return (
    sim.mode === 'walker' &&
    sim.grounded &&
    stations.some(([x, y]) => Math.abs(sim.x + halfSpan - x) < 3 && Math.abs(sim.y - y) < 0.1)
  )
}
export function gust(sim) {
  const px = sim.x + halfSpan
  return fans.some(([a, b, y, top]) => px > a && px < b && sim.y > y && sim.y < top) ? -11 : 0
}
export function energyRate(sim, dt, input, thrust) {
  const flight = ['flight', 'landing', 'takeoff'].includes(sim.mode)
  const control = sim.mode === 'walker' && !sim.launchBrake
  sim.jet = !!thrust && sim.fuel > 0 && (!sim.hot || !!sim.launchBrake)
  if (sim.jet && !sim.launchBrake) {
    sim.heat = Math.min(1, sim.heat + dt / tuning.burn)
    if (sim.heat >= 1 - 1e-6) {
      sim.hot = true
      sim.hint('Jetpack hot · release ← / → to cool')
    }
  } else {
    sim.heat = Math.max(
      0,
      sim.heat - (dt * (sim.grounded || sim.mode === 'parked' ? 3 : 1)) / tuning.cooling,
    )
    if (sim.heat <= 0.25) sim.hot = false
  }
  sim.shield = !!(control && input.shield && sim.fuel > 0)
  sim.charging = onStation(sim)
  if (flight) return 0
  if (sim.jet) return sim.launchBrake ? 0 : -tuning.jet
  if (sim.charging) return 24
  if ((control && sim.grounded && !sim.shield) || sim.mode === 'parked') return tuning.regen
  return 0
}
