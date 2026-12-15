// Spool down after contact and finish spooling up before lift-off.
// The flight phase determines the angular rate at full spool.
const descentSeconds = 1.55
const spoolSeconds = 1.25
const smooth = (x) => x * x * (3 - 2 * x)

// Follow one sequence from airborne through landing, stopping, parked,
// starting and lifting. Only airborne allows gear changes or transformation.
export class LandingCycle {
  phase = 'airborne'
  descent = 0
  spool = 1

  get locked() {
    return this.phase !== 'airborne'
  }
  get parked() {
    return this.phase === 'parked'
  }

  // Both values are normalized. A height blend of 1 means wheel contact,
  // while a spool fraction of 1 means full speed for the current flight phase.
  get heightBlend() {
    return smooth(this.descent)
  }
  get spoolFraction() {
    return smooth(this.spool)
  }
  get status() {
    return {
      landing: 'Landing',
      stopping: 'Rotors slowing',
      parked: 'Landed',
      starting: 'Rotors starting',
      lifting: 'Taking off',
    }[this.phase]
  }

  // The same button requests landing in flight and takeoff when parked.
  // The caller checks gear deployment and transformation state first.
  start(ready) {
    if (!ready) return
    if (this.parked) this.phase = 'starting'
    else if (!this.locked) this.phase = 'landing'
  }

  // Advance the current phase by dt seconds. Clamping the endpoints makes
  // wheel contact and rotor shutdown exact even with variable frame times.
  update(dt) {
    switch (this.phase) {
      case 'landing':
        this.descent = Math.min(1, this.descent + dt / descentSeconds)
        if (this.descent === 1) this.phase = 'stopping'
        break
      case 'stopping':
        this.spool = Math.max(0, this.spool - dt / spoolSeconds)
        if (!this.spool) this.phase = 'parked'
        break
      case 'starting':
        this.spool = Math.min(1, this.spool + dt / spoolSeconds)
        if (this.spool === 1) this.phase = 'lifting'
        break
      case 'lifting':
        this.descent = Math.max(0, this.descent - dt / descentSeconds)
        if (!this.descent) this.phase = 'airborne'
        break
    }
  }
}
