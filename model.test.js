import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene, Vector3, Box3 } from 'three'
import { build, flightTiming } from './model.js'

test('bearings, helmet, rotor and turbines keep rigid world transforms in both directions',()=>{
 const model=build(new Scene(),()=>{})
 const parts=[]
 model.root.traverse(obj=>{
  if(obj.name)parts.push(obj)
 })
 assert.equal(parts.filter(p=>p.name==='bearing').length,8)
 assert.equal(parts.filter(p=>p.name==='turbine').length,2)
 const helmet=model.root.getObjectByName('helmet')
 const height=()=>helmet.getWorldPosition(new Vector3()).y-model.root.position.y
 const start=height()
 const axes=[new Vector3(),new Vector3(),new Vector3()]
 for(let i=0;i<=240;i++){
  const t=1-Math.abs(i-120)/120
  model.pose(t,0)
  model.root.updateMatrixWorld(true)
  for(const part of parts){
   part.matrixWorld.extractBasis(...axes)
   for(let k=0;k<3;k++){
    const msg=part.name+' at frame '+i
    assert.ok(Math.abs(axes[k].length()-1)<1e-6,msg)
    assert.ok(Math.abs(axes[k].dot(axes[(k+1)%3]))<1e-6,msg)
   }
  }
  if(i===120)assert.ok(height()<.1)
 }
 assert.ok(Math.abs(height()-start)<1e-6)
})

test('tail rotor follows the near ankle while the stabilizer follows the opposite leg',()=>{
 const {root,pose}=build(new Scene(),()=>{})
 const pos=name=>root.getObjectByName(name).getWorldPosition(new Vector3()).sub(root.position)
 const fin=pos('stabilizer'), fan=pos('tailRotor')
 assert.ok(fin.z<0 && fan.z>0)
 assert.ok(fin.y<-2 && fan.y<-2)
 pose(1,0)
 for(const name of ['stabilizer','tailRotor']){
  const point=pos(name)
  assert.ok(point.x<-2.6 && Math.abs(point.y)<.1)
 }
})
test('walk and run alternate planted feet and return to the idle stance',()=>{
 const {root,walker}=build(new Scene(),()=>{})
 const feet=root.getObjectsByProperty('name','boot')
 assert.equal(feet.length,2)
 for(const run of [0,1]){
  for(let i=0;i<100;i++){
   const phase=i/100
   walker(phase,phase,1,run)
   feet.forEach(foot=>{
    const cycle=(phase+(foot.getWorldPosition(new Vector3()).z>0 ? 0 : .5))%1
    const height=foot.getWorldPosition(new Vector3()).y
    if(cycle<(run ? .37 : .58))assert.ok(Math.abs(height-.28)<.001)
    if(cycle===.8)assert.ok(height>.55)
   })
  }
 }
 walker(0,0,0,0)
 for(const foot of feet)assert.ok(Math.abs(foot.getWorldPosition(new Vector3()).y-.28)<.001)
})


test('paired blade sleeves telescope monotonically and collapse along the same path',()=>{
 const {root,pose}=build(new Scene(),()=>{})
 const sleeves=root.getObjectsByProperty('name','bladeSleeve')
 const wings=root.getObjectsByProperty('name','tailplane')
 assert.equal(sleeves.length,12)
 assert.equal(wings.length,2)
 const travel=()=>sleeves.filter(b=>b.parent.name==='bladeSleeve').map(b=>b.position.x)
 const samples=[]
 for(let i=0;i<=100;i++){
  pose(i/100,0)
  const offsets=travel()
  assert.deepEqual(offsets.slice(0,5),offsets.slice(5))
  offsets.forEach((x,k)=>assert.ok(x>=0 && x<=.52 && (!i||x>=samples[i-1][k])))
  samples.push(offsets)
 }
 assert.ok(samples[0].every(x=>x===0))
 assert.ok(samples[100].every(x=>x===.52))
 assert.ok(samples[85][0]>samples[85][4])
 for(const wing of wings)assert.ok(Math.abs(wing.rotation.y)<1e-6)
 for(let i=100;i>=0;i--){
  pose(i/100,0)
  assert.deepEqual(travel(),samples[i])
 }
 for(const wing of wings){
  assert.ok(wing.parent.visible)
  assert.ok(Math.abs(wing.rotation.y)===Math.PI/2)
  assert.ok(Math.abs(wing.parent.position.z)>.29)
 }
})

test('pod shells clear the torso in walker gaits and intakes clear the roof in flight',()=>{
 const {root,walker,pose}=build(new Scene(),()=>{})
 const core=root.children.find(c=>c.userData.torso)
 const pods=root.getObjectsByProperty('name','turbine')
 const pos=new Vector3()
 for(const gait of [0,1,2]){
  for(let i=0;i<24;i++){
   walker(i,i/24,Number(gait>0),Number(gait===2))
   for(const pod of pods){
    pod.localToWorld(pos.set(.355,-.21,0))
    assert.ok(core.worldToLocal(pos).x < -1.04)
   }
  }
 }
 pose(1,0)
 for(const pod of pods){
  pod.localToWorld(pos.set(.444,-.213,0))
  assert.ok(core.worldToLocal(pos).y>.596)
 }
})



test('boots stay clear of the pad and remain planted through compression and extension',()=>{
 const {root,pose,walker}=build(new Scene(),()=>{})
 const feet=root.getObjectsByProperty('name','boot')
 const bounds=new Box3()
 function check(planted){
  root.updateMatrixWorld(true)
  for(const foot of feet){
   const y=bounds.setFromObject(foot,true).min.y
   assert.ok(y>=0)
   if(planted)assert.ok(y<.002)
  }
 }
 for(let i=0;i<=300;i++){
  const t=i/300
  pose(t,0);check(t<=.28)
  pose(t,0,true);check(t<=.18)
  for(const run of [0,1]){
   walker(t,t,1,run);check(false)
   walker(t,t,1-t,run*(1-t));check(t===1)
  }
 }
})

test('push-off, hover, free fall and landing happen in order',()=>{
 const {root,pose}=build(new Scene(),()=>{})
 const height=(t,back=false,climb=0)=>{pose(t,0,back,climb);return root.position.y}
 const rest=height(0)
 assert.ok(height(.17)<rest-.6)
 const extended=height(.28)
 assert.ok(extended>rest)
 assert.ok(height(.38)>extended+.5)
 const cruise=height(1, false,1)
 assert.ok(cruise>height(1)+.6)
 assert.equal(height(1,true),cruise)
 assert.ok(height(.99,true)>cruise)
 assert.ok(height(.36,true)<height(.52,true))
 assert.ok(height(.60)>5)
 assert.ok(height(.92)>height(1))
 assert.ok(height(1,false,.16)<height(1))
 assert.ok(height(.27,true)>extended)
 assert.ok(Math.abs(height(.18,true)-extended)<1e-9)
 assert.ok(height(.113,true)<rest-.5)
 assert.equal(height(0,true),rest)
})

test('rotor stays between the engines and lifts, hinges, then telescopes in reversible stages',()=>{
 const {root,pose}=build(new Scene(),()=>{})
 const head=root.getObjectByName('rotorHead')
 const base=root.getObjectByName('rotorBase')
 const hinges=root.getObjectsByProperty('name','bladeHinge')
 const pods=root.getObjectsByProperty('name','turbine')
 const slides=root.getObjectsByProperty('name','bladeSleeve').filter(b=>b.parent.name==='bladeSleeve')
 assert.equal(hinges.length,2)
 const folded=-Math.PI/2
 const low=head.position.y
 pose(1,0)
 const high=head.position.y
 assert.ok(high-low>.5)
 let lift=false,pivot=false,extend=false
 for(let frame=0;frame<=400;frame++){
  pose(1-Math.abs(200-frame)/200,0)
  assert.ok(base.visible && head.visible)
  for(const pod of pods){
   assert.ok(pod.parent.getObjectByName("rotorBase")===base)
   assert.ok(Math.abs(pod.position.z-base.position.z)>.38)
  }
  for(const hinge of hinges){
   const angle=hinge.rotation.z
   if(head.position.y<high)assert.equal(angle,folded)
   if(angle<0)assert.ok(slides.every(s=>s.position.x===0))
   if(angle>folded && angle<0)pivot=true
  }
  if(head.position.y>low && head.position.y<high)lift=true
  if(slides.some(s=>s.position.x>0))extend=true
 }
 assert.ok(lift && pivot && extend)
 assert.equal(head.position.y,low)
})


test('hover varies, the aircraft climbs before unfolding and the main blades fold last',()=>{
 const {root,pose}=build(new Scene(),()=>{})
 const sleeves=root.getObjectsByProperty('name','bladeSleeve').filter(b=>b.parent.name==='bladeSleeve')
 const helmet=root.getObjectByName('helmet')
 const hub=root.getObjectByName('rotorHead')
 pose(1,0,false,1,0)
 const start=root.position.clone()
 pose(1,0,false,1,.7)
 assert.ok(root.position.distanceTo(start)>.05)
 assert.ok(Math.abs(root.rotation.z)>.01)
 for(const time of [.7,2.1]){
  let previous=-Infinity
  for(let frame=100;frame>=18;frame--){
   const t=frame/100
   pose(t,0,true,1,time)
   root.updateMatrixWorld(true)
   if(t>=flightTiming.bodyStart)assert.ok(root.position.y>previous)
   else assert.ok(root.position.y<previous)
   previous=root.position.y
   if(t>=flightTiming.bodyEnd){
    assert.ok(sleeves.every(b=>b.position.x>.519))
    const top=new Box3().setFromObject(helmet,true).max.y
    assert.ok(hub.getWorldPosition(new Vector3()).y>top+.12)
   }
   if(t===flightTiming.bodyEnd)assert.ok(helmet.getWorldPosition(new Vector3()).y-root.position.y>2.2)
   if(t<=flightTiming.rotorEnd)assert.ok(sleeves.every(b=>b.position.x===0))
  }
 }
 pose(1,0,false,flightTiming.spinCatch)
 const bounds=new Box3().setFromObject(root,true)
 assert.ok(bounds.min.y>.2 && bounds.min.y<.5)
})


test('rotor cutoff carries downward velocity into an accelerating fall',()=>{
 const {root,pose}=build(new Scene(),()=>{})
 const {bodyEnd,bodyStart,rotorEnd}=flightTiming
 const y=t=>{pose(t,0,true);return root.position.y}
 assert.ok(y(bodyStart)-y(1)>1)
 const delta=.001
 const before=y(bodyEnd+delta)-y(bodyEnd)
 let drop=y(bodyEnd)-y(bodyEnd-delta)
 assert.ok(drop>0 && Math.abs(drop-before)<.0001)
 for(let t=bodyEnd-delta;t>rotorEnd;t-=delta){
  const next=y(t)-y(t-delta)
  assert.ok(next>drop)
  drop=next
 }
 assert.ok(y(bodyEnd)-y(rotorEnd)>1.3)
})

import { LandingCycle } from './landing.js'

test('landing and lift keep gear locked and spool changes only on the pad',()=>{
 const cycle=new LandingCycle()
 cycle.start(false)
 assert.equal(cycle.phase,'airborne')
 cycle.start(true)
 const phases=new Set()
 for(let i=0;i<400;i++){
  cycle.update(.01)
  phases.add(cycle.phase)
  assert.ok(cycle.locked)
  if(cycle.heightBlend<1)assert.equal(cycle.spoolFraction,1)
 }
 assert.equal(cycle.spoolFraction,0)
 assert.equal(cycle.heightBlend,1)
 cycle.start(true)
 for(let i=0;i<400;i++){
  cycle.update(.01)
  phases.add(cycle.phase)
  if(cycle.heightBlend>0)assert.ok(cycle.locked)
  if(cycle.heightBlend<1)assert.equal(cycle.spoolFraction,1)
 }
 assert.deepEqual([...phases],['landing','stopping','parked','starting','lifting','airborne'])
 assert.ok(!cycle.locked)
})

test('all three tires contact the platform and hover motion stops at touchdown',()=>{
 const {root,pose}=build(new Scene(),()=>{})
 const tires=root.getObjectsByProperty('name','tire')
 assert.equal(tires.length,3)
 for(let i=0;i<=100;i++){
  pose(1,1,false,1,i*.21,i/100)
  root.updateMatrixWorld(true)
  for(const tire of tires){
   const y=new Box3().setFromObject(tire,true).min.y
   assert.ok(y>=-1e-6)
   if(i===100)assert.ok(Math.abs(y)<1e-6)
  }
 }
 const parked=root.position.clone()
 pose(1,1,false,1,4,1)
 assert.ok(parked.equals(root.position))
})
import {airborneRate,returnRotor,rotorRates} from './rotor.js'

test('rotor accelerates through the catch and settles at hover after each ascent',()=>{
 const cycle=new LandingCycle()
 const rate=progress=>airborneRate(progress,flightTiming.spinCatch,cycle)
 const {descent,hover,ascent}=rotorRates
 assert.ok(descent<hover && hover<ascent)
 assert.equal(rate(0),0)
 assert.equal(rate(flightTiming.spinCatch),descent)
 assert.equal(rate(.55),ascent)
 assert.equal(rate(1),hover)
 cycle.start(true)
 for(let i=0;i<100;i++)cycle.update(.01)
 assert.equal(rate(1),descent)
 for(let i=0;i<210;i++)cycle.update(.01)
 assert.equal(rate(1),0)
 cycle.start(true)
 for(let i=0;i<150;i++)cycle.update(.01)
 assert.equal(rate(1),ascent)
 for(let i=0;i<160;i++)cycle.update(.01)
 assert.equal(rate(1),hover)
})

test('return climb and descent change speed before braking to an aligned stop',()=>{
 const {bodyEnd,returnSeconds}=flightTiming
 const stop=(1-bodyEnd)*returnSeconds
 for(let i=0;i<100;i++){
  const angle=returnRotor(i*Math.PI/50,flightTiming)
  const rate=t=>(angle(t+.00001)-angle(t))/.00001
  for(const [time,expected] of [[0,rotorRates.hover],[.25,rotorRates.ascent],[.70,rotorRates.descent],[stop,0]]){
   assert.ok(Math.abs(rate(time)-expected)<.001)
  }
  assert.ok(Math.abs(Math.sin(angle(stop)))<1e-8)
  for(let t=0;t<stop;t+=.01)assert.ok(rate(t)>=0)
 }
})
