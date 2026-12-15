// Spool down after contact and finish spooling up before lift-off.
// The flight phase determines the angular rate at full spool.
const descentSeconds=1.55
const spoolSeconds=1.25
const smooth=x=>x*x*(3-2*x)

export class LandingCycle {
 phase='airborne'
 descent=0
 spool=1

 get locked(){return this.phase!=='airborne'}
 get parked(){return this.phase==='parked'}
 get heightBlend(){return smooth(this.descent)}
 get spoolFraction(){return smooth(this.spool)}
 get status(){
  return {
   landing:'Landing',stopping:'Rotors slowing',parked:'Landed',
   starting:'Rotors starting',lifting:'Taking off'
  }[this.phase]
 }
 start(ready){
  if(!ready)return
  if(this.parked)this.phase='starting'
  else if(!this.locked)this.phase='landing'
 }
 update(dt){
  switch(this.phase){
   case 'landing':
    this.descent=Math.min(1,this.descent+dt/descentSeconds)
    if(this.descent===1)this.phase='stopping'
    break
   case 'stopping':
    this.spool=Math.max(0,this.spool-dt/spoolSeconds)
    if(!this.spool)this.phase='parked'
    break
   case 'starting':
    this.spool=Math.min(1,this.spool+dt/spoolSeconds)
    if(this.spool===1)this.phase='lifting'
    break
   case 'lifting':
    this.descent=Math.max(0,this.descent-dt/descentSeconds)
    if(!this.descent)this.phase='airborne'
    break
  }
 }
}
