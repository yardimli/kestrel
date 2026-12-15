// Main rotor angular rates in radians per simulation second.
export const rotorRates=Object.freeze({descent:14,hover:20,ascent:29})
const {descent,hover,ascent}=rotorRates
function ramp(x){
 const u=Math.min(1,Math.max(0,x))
 return u*u*(3-2*u)
}

export function airborneRate(climb,catchPoint,cycle){
 switch(cycle.phase){
  case 'landing': return hover+(descent-hover)*ramp(cycle.descent/.26)
  case 'stopping': return descent*cycle.spoolFraction
  case 'parked': return 0
  case 'starting': return ascent*cycle.spoolFraction
  case 'lifting': return hover+(ascent-hover)*ramp(cycle.descent/.32)
 }
 // The rotor catches the fall, holds climb speed, then eases into hover.
 return descent*ramp(climb/catchPoint)
  +(ascent-descent)*ramp((climb-catchPoint)/.23)
  +(hover-ascent)*ramp((climb-.68)/.32)
}

// Integral of a smooth speed change, including time after the ramp.
function accumulated(time,duration){
 const u=Math.min(1,Math.max(0,time/duration))
 return duration*u**3*(1-u/2)+Math.max(0,time-duration)
}

export function returnRotor(start,timing){
 const peak=(1-timing.bodyStart)*timing.returnSeconds
 const stop=(1-timing.bodyEnd)*timing.returnSeconds
 const coastAngle=time=>start+hover*time
  +(ascent-hover)*accumulated(time,peak*.48)
  +(descent-ascent)*accumulated(time-peak*.72,peak*.64)
 // Choose the braking duration to stop exactly at the nearest aligned half turn.
 const free=coastAngle(stop)
 const aligned=Math.round((free-descent*.44/2)/Math.PI)*Math.PI
 const duration=2*(free-aligned)/descent
 const brakeAt=stop-duration
 return time=>{
  if(time<=brakeAt)return coastAngle(time)
  const left=Math.max(0,stop-time)
  return aligned-descent*left*left/(2*duration)
 }
}
