// Treat near-simultaneous presses as one gesture. Once steering is established,
// overlapping keys cannot start a climb until both directions have been released.
export function flightInput() {
  let first = 0
  let initialBank
  let deadline = -Infinity
  return {
    press(dir, now, inFlight, bank) {
      if (!first) {
        initialBank = inFlight ? bank : undefined
        first = dir
        deadline = now + 90
      } else if (!inFlight || now <= deadline) {
        first = 0
        // Discard incidental tilt from the first key of a staggered climb.
        if (inFlight) return initialBank
      }
    },
    release(remaining) {
      first = remaining
      deadline = -Infinity
    },
    get steering() { return first },
  }
}
