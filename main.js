import { airborneRate, returnRotor } from './rotor.js'
import {LandingCycle} from './landing.js'
import * as T from 'three'
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {build,mesh,group,flightTiming} from './model.js'
const $=s=>document.querySelector(s)
const renderer=new T.WebGLRenderer({canvas:$('#stage'),antialias:true,alpha:true})
renderer.shadowMap.enabled=true
renderer.shadowMap.type=T.PCFSoftShadowMap
renderer.toneMapping=T.ACESFilmicToneMapping
renderer.toneMappingExposure=.91
const scene=new T.Scene(),camera=new T.PerspectiveCamera(33,1,.15,100)
const gen=new T.PMREMGenerator(renderer), room=new RoomEnvironment()
scene.environment=gen.fromScene(room,.04).texture
scene.environmentIntensity=1.08
room.dispose();gen.dispose()
const sun=new T.DirectionalLight(0xfff6e9,2.16);scene.add(sun);sun.position.set(5,10,4)
sun.castShadow=true;sun.shadow.mapSize.set(2048,2048)
Object.assign(sun.shadow.camera,{near:.5,far:30,left:-6,right:6,top:6,bottom:-6})
sun.shadow.normalBias=.015;sun.shadow.bias=-.00018
const rim=new T.DirectionalLight(0xc4e4ff,2.6);rim.position.set(-4,5,-6);scene.add(rim)
const model=build(scene)
const platform=group(scene,-.68,0,0)
function ring(radius,thickness,color,y=.006,start=0,len=Math.PI*2){
 const a=mesh(platform,new T.RingGeometry(radius-thickness,radius,192,1,start,len),new T.MeshBasicMaterial({color}),0,y)
 a.rotation.x=-Math.PI/2;a.castShadow=false
}
function disk(r,h,y,color){
 const m=mesh(platform,new T.CylinderGeometry(r,r+.025,h,144),new T.MeshStandardMaterial({color,metalness:.32,roughness:.48}),0,y)
 m.castShadow=false;return m
}
disk(3.62,.16,-.184,0x697886);disk(3.68,.112,-.056,0xc3cdd6)
ring(3.49,.015,0x8998a6);ring(3.23,.019,0x8998a6)
ring(2.7,.013,0x9eacb8);ring(2.67,.009,0xffffff)
for(let i=0;i<12;i++){
 const start=i*Math.PI/6
 ring(3.49,.26,0x94a1ae,.008,start,.004)
 if(i%3===0)ring(3.49,.26,0xff5717,.009,start+.01,.21)
}
const ticks=new T.InstancedMesh(new T.BoxGeometry(.015,.004,1),new T.MeshBasicMaterial({color:0x657a89}),120)
for(let i=0;i<120;i++){
 const a=i*Math.PI/60
 ticks.setMatrixAt(i,new T.Matrix4().makeRotationY(a).scale(new T.Vector3(1,1,i%5===0?.16:.064)).setPosition(3.355*Math.sin(a),.011,3.355*Math.cos(a)))
}
platform.add(ticks)
function shadow(w,h,opacity,y){
 const canvas=document.createElement('canvas');canvas.width=canvas.height=128
 const ctx=canvas.getContext('2d'),g=ctx.createRadialGradient(64,64,0,64,64,64)
 g.addColorStop(0,'#112334');g.addColorStop(.57,'#11233499');g.addColorStop(1,'#11233400')
 ctx.fillStyle=g;ctx.fillRect(0,0,128,128)
 const a=mesh(scene,new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map:new T.CanvasTexture(canvas),transparent:true,opacity,depthWrite:false}),-.68,y)
 a.rotation.x=-Math.PI/2;a.castShadow=false;return a
}
shadow(10,10,.41,-.28)
const contact=shadow(2.9,2.55,.51,.016)
const tireShadows=model.root.getObjectsByProperty('name','tire').map(tire=>({
 tire,patch:shadow(.74,.44,0,.018)
}))
const controls=new OrbitControls(camera,renderer.domElement)
controls.enableDamping=true;controls.enablePan=false;controls.maxPolarAngle=1.56;controls.minPolarAngle=.17
let t=0,gear=0,angle=0,speed=0,flight=false,down=false,active=false,sound=false,audio
let brake=null,climb=0,hoverTime=0,tailAngle=0
const gaitButtons=[...document.querySelectorAll('#gaits button')]
let gait=0, stride=0, sprint=0, phase=0, clock=0, slow=false
$('#slow').onclick=()=>{
 slow=!slow
 $('#slow').setAttribute('aria-pressed',String(slow))
 beep(slow?210:420)
}
function selectGait(index){
 gait=index
 gaitButtons.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)))
}
gaitButtons.forEach((button,index)=>{
 button.onclick=()=>{selectGait(index);beep(250+80*index)}
})
const transform=$('#transform'),wheels=$('#gear'),land=$('#land')
const landing=new LandingCycle()
function beep(freq){
 if(!sound)return
 const osc=audio.createOscillator(),vol=audio.createGain(),now=audio.currentTime
 osc.type='triangle';osc.frequency.value=freq;osc.frequency.exponentialRampToValueAtTime(freq*1.7,now+.13)
 vol.gain.setValueAtTime(.11,now);vol.gain.exponentialRampToValueAtTime(.001,now+.24)
 osc.connect(vol).connect(audio.destination);osc.start();osc.stop(now+.26)
}
function motionStatus(){
 if(flight)return t===0?'Returning to idle':t<.28?'Jumping':t===1?(climb<flightTiming.spinCatch?'Arresting descent':'Climbing'):'Transforming'
 if(t>flightTiming.bodyStart)return 'Climbing'
 if(t>flightTiming.bodyEnd)return 'Transforming'
 return t>.18?'Falling':'Landing'
}
function ui(){
 active=t!==Number(flight)||(flight&&climb<1)||(!flight&&(speed>0||gear>0))
 const takeoff=['parked','starting','lifting'].includes(landing.phase)
 transform.disabled=active||landing.locked
 land.hidden=!flight
 land.disabled=!flight||active||gear!==1||!down||(landing.locked&&!landing.parked)
 land.classList.toggle('takeoff',takeoff)
 $('#land span').textContent=takeoff?'Take off':'Land'
 $('#gaits').hidden=flight
 wheels.hidden=!flight
 for(const b of gaitButtons)b.disabled=active||flight
 wheels.disabled=landing.locked||active||!flight||gear!==Number(down)
 $('#transform span').textContent=active?'Transforming…':flight?'Transform to walker':'Transform to helicopter'
 $('#gear span').textContent=down?'Retract gear':'Deploy gear'
 $('#number').textContent=flight?'02':'01'
 $('h1').textContent=flight?'Flight':'Walker'
 $('main').classList.toggle('busy',active||gear!==Number(down))
 $('#status').textContent=landing.status || (gear!==Number(down)?(down?'Deploying gear':'Retracting gear'):active?motionStatus():flight?(down?'Gear deployed':'Gear retracted'):'Systems online')
}
land.onclick=()=>{
 landing.start(!land.disabled)
 beep(300)
 ui()
}
transform.onclick=()=>{
 flight=!flight
 down=false
 if(flight){
  climb=0
  hoverTime=0
 }else{
  // Stop the tail at the next blade alignment, but keep the main rotor
  // providing lift until the walker has nearly finished unfolding.
  brake={main:returnRotor(angle,flightTiming),start:angle,tailTravel:Math.ceil((angle+3)/Math.PI)*Math.PI-angle}
 }
 selectGait(0)
 beep(340);ui()}
wheels.onclick=()=>{down=!down;beep(240);ui()}
$('#sound').onclick=()=>{
 audio??=new AudioContext();audio.resume();sound=!sound
 $('#waves').setAttribute('d',sound?'M16 8q4 4 0 8m3-11q7 7 0 14':'m16 10 5 5m0-5-5 5')
 $('#sound').ariaLabel=sound?'Mute sound':'Enable sound';beep(460)
}
$('#full').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()
let distance
function view(){
 const aspect=innerWidth/innerHeight
 distance=Math.max(13.65,7.5/aspect)
 camera.aspect=aspect;camera.updateProjectionMatrix()
 renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setSize(innerWidth,innerHeight,false)
 controls.minDistance=distance*.51;controls.maxDistance=distance*1.6
 reset()
}
function returnFraming(){
 const p=Math.min(1,t/.20,(1-t)/.36)
 return p*p*(3-2*p)
}
function focusPoint(){
 // Keep the pad in view so the rise and fall read against a steady reference.
 const {position,userData}=model.root
 const tracking=flight ? .31 : .31-.21*Math.min(1,(1-t)*4)
 return {x:-.68+.72*(position.x+.68),y:2.39+tracking*userData.clearance+(flight ? -.43*landing.heightBlend : .95*returnFraming())}
}
function reset(){
 const focus=focusPoint()
 controls.target.set(focus.x,focus.y,0)
 camera.position.copy(controls.target).add(new T.Vector3(.58,.184,.82).normalize().multiplyScalar(distance))
 controls.update()
}
$('#reset').onclick=reset;window.addEventListener('resize',view);view()
const move=(value,target,delta)=>value<target?Math.min(target,value+delta):Math.max(target,value-delta)
let last=performance.now()
renderer.setAnimationLoop(now=>{
 const dt=Math.max(0,Math.min(.1,(now-last)/1000))*(slow ? .25 : 1)
 last=now
 clock+=dt
 stride=move(stride,Number(gait>0),dt/.24)
 sprint=move(sprint,Number(gait===2),dt/.3)
 phase=(phase+dt*(.9+.63*sprint))%1
 const wasActive=active,movingGear=gear!==Number(down),wasLanding=landing.locked&&!landing.parked
 landing.update(dt)
 gear=move(gear,Number(down),dt/(flight ? .72 : .42))
 if(flight){
  if(t===1){
   climb=move(climb,1,dt/1.1)
   const nextRate=airborneRate(climb,flightTiming.spinCatch,landing)
   angle=(angle+(speed+nextRate)*.5*dt)%(Math.PI*2)
   speed=nextRate
   tailAngle=angle
   hoverTime+=dt
  }else if(!stride&&!sprint)t=move(t,1,dt/(t<.60?1.5:flightTiming.fallSeconds))
 }else if(brake){
  const {returnSeconds,bodyEnd}=flightTiming
  t=move(t,0,dt/returnSeconds)
  const seconds=(1-t)*returnSeconds
  const tailStop=Math.min(1,seconds/(brake.tailTravel/10))
  tailAngle=brake.start+brake.tailTravel*tailStop*(2-tailStop)
  angle=brake.main(seconds)
  if(t<=bodyEnd){speed=0;angle=0;tailAngle=0}
  if(!t)brake=null
 }
 if(t===0)model.walker(clock,phase,stride,sprint)
 else model.pose(t,gear*gear*(3-2*gear),!flight,climb,hoverTime,landing.heightBlend)
 if(wasActive||movingGear||wasLanding){
  ui()
  if(wasActive!==active||movingGear&&gear===Number(down))beep(560)
  const clearance=model.root.userData.clearance
  contact.material.opacity=.48*Math.max(0,1-clearance*3)*(1-Math.min(1,t/.42)**5)
  for(const {tire,patch} of tireShadows){
   tire.getWorldPosition(patch.position)
   patch.position.y=.018
   patch.material.opacity=.72*landing.heightBlend**12
  }
  contact.position.x=landing.locked?model.root.position.x:-.68
  contact.material.opacity+=.32*landing.heightBlend**3
  const focus=focusPoint()
  const shift=focus.x-controls.target.x
  const lift=focus.y-controls.target.y
  camera.position.x+=shift;controls.target.x+=shift
  camera.position.y+=lift;controls.target.y+=lift
 }
 model.spin(angle,tailAngle)
 const portrait=camera.aspect<=1.2||innerWidth<=900
  const wide=Math.max(1,15.4/(distance*camera.aspect))
 // Keep framing steady while the blades collapse so the drop stays visible.
 const framing=returnFraming()
 const room=flight ? .18*Math.sin(Math.PI*t)**4 : .43*framing
 camera.zoom=1/(1+room+(wide-1)*t*t*(3-2*t))
 camera.setViewOffset(innerWidth,innerHeight,portrait?0:-innerWidth*(.038+.056*t),portrait?innerHeight*.002:innerHeight*.027,innerWidth,innerHeight)
 controls.update()
 renderer.render(scene,camera)
})
