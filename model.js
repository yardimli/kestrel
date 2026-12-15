import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
const pi=Math.PI, half=pi/2
const metal=(color,metalness=.35,roughness=.32)=>new T.MeshStandardMaterial({color,metalness,roughness})
const shell=metal(0xf4f3ed), edge=metal(0x9faeb5), joint=metal(0x17232d,.65), rubber=metal(0x0a1017,.05,.8)
const teal=metal(0x095368,.48), orange=metal(0xfa4604,.28), steel=metal(0x708694,.8), glass=metal(0x05435b,.52,.18)
const light=new T.MeshStandardMaterial({color:0xaaffff,emissive:0x05eaff,emissiveIntensity:2})
export function group(parent,x=0,y=0,z=0){
 const g=new T.Group();parent.add(g);g.position.set(x,y,z);return g
}
export function mesh(p,geo,m,x=0,y=0,z=0){
 const a=new T.Mesh(geo,m);a.position.set(x,y,z);p.add(a);a.castShadow=a.receiveShadow=true;return a
}
function box(p,m,x,y,z,l,h,w,r=.04){
 return mesh(p,new RoundedBoxGeometry(l,h,w,2,r),m,x,y,z)
}
function cyl(p,m,x,y,z,r,h,axis='z',r2=r){
 const a=mesh(p,new T.CylinderGeometry(r,r2,h,32),m,x,y,z)
 if(axis==='z')a.rotation.x=half
 if(axis==='x')a.rotation.z=-half
 return a
}
// Octagonal cross sections along each panel's local length: x, mid-height, half-height, half-width.
function panel(p,m,sections){
 const verts=[],idx=[]
 const ring=[[1,.58],[.66,1],[-.61,1],[-1,.58],[-1,-.58],[-.61,-1],[.66,-1],[1,-.58]]
 for(const [x,y,h,w] of sections)for(const [dy,dz] of ring)verts.push(x,y+h*dy,w*dz)
 const end=8*(sections.length-1)
 for(let i=0;i<end;i++){
  const j=i%8===7?i-7:i+1
  idx.push(i,j,i+8,j,j+8,i+8)
 }
 for(let i=1;i<7;i++)idx.push(0,i+1,i,end,end+i,end+i+1)
 const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(verts,3));g.setIndex(idx)
 const geo=g.toNonIndexed();geo.computeVertexNormals();g.dispose()
 return mesh(p,geo,m)
}
function disc(p,s,x,y,z,r){
 cyl(p,rubber,x,y,s*z,r,.13).name="bearing"
 cyl(p,steel,x,y,s*(z+.07),r*.81,.04)
 cyl(p,joint,x,y,s*(z+.095),r*.65,.025)
 cyl(p,edge,x,y,s*(z+.115),r*.33,.02)
}
function badge(p,s){
 const c=document.createElement('canvas');c.width=256;c.height=160
 const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.font='bold 135px Arial';ctx.textAlign='center';ctx.fillText('07',128,130)
 const a=mesh(p,new T.PlaneGeometry(.46,.28),new T.MeshBasicMaterial({map:new T.CanvasTexture(c),transparent:true}),0,.035,s*.377)
 if(s<0)a.rotation.y=pi
 a.castShadow=false
}
function wheel(parent,x,y,z,r){
 const bay=group(parent,x,y,z), leg=group(bay)
 cyl(leg,steel,0,-.24,0,.057,.5,'y')
 cyl(leg,edge,0,-.12,0,.088,.26,'y')
 cyl(leg,rubber,0,-.51,0,r,.155).name="tire"
 for(const s of [-1,1]){
  cyl(leg,steel,0,-.51,s*.08,r*.65,.03)
  cyl(leg,edge,0,-.51,s*.1,r*.31,.02)
 }
 const door=box(bay,shell,.14,-.05,-.14,.56,.04,.19)
 return t=>{
  bay.visible=t>0
  leg.rotation.z=(1-t)*half*(x>0?-1:1)
  leg.position.y=(1-t)*.22
  door.rotation.x=1.48*Math.sin(pi*t)
  door.position.y=.02-.13*Math.sin(pi*t)
 }
}
// The rotor and both turbines ride one rigid dorsal rack. Its local Y
// points out of the walker's back and up from the helicopter roof.
function telescopicRotor(rack){
 // Counter-rotate the carrier on descent so the disc stays clear of the helmet.
 const carrier=group(rack)
 const slide=group(carrier)
 const rail=cyl(carrier,steel,0,0,0,.065,1,'y')
 const mast=group(slide,0,-.145,0)
 mast.name='rotorBase'
 box(mast,teal,0,-.05,0,.812,.217,.299,.052)
 for(const s of [-1,1]){
  box(mast,steel,0,.045,s*.144,.8,.059,.026,.01)
  box(mast,rubber,s*.313,.058,0,.115,.017,.253,.006)
 }
 cyl(mast,joint,0,.066,0,.122,.148,'y',.146)
 cyl(mast,orange,0,.145,0,.124,.025,'y')
 cyl(mast,steel,0,.168,0,.107,.028,'y')
 // Nested piston shells overlap throughout travel, including at full lift.
 const outer=group(mast),inner=group(mast)
 cyl(outer,steel,0,0,0,.084,.31,'y')
 cyl(outer,joint,0,.148,0,.094,.034,'y')
 cyl(inner,edge,0,0,0,.061,.31,'y')
 cyl(inner,teal,0,.146,0,.072,.033,'y')
 const hub=group(mast)
 hub.name='rotorHead'
 cyl(hub,edge,0,-.131,0,.043,.261,'y')
 cyl(hub,joint,0,-.21,0,.105,.034,'y')
 cyl(hub,steel,0,0,0,.095,.108,'y')
 box(hub,joint,0,0,0,.66,.067,.132,.015)
 cyl(hub,edge,0,.057,0,.061,.027,'y')
 cyl(hub,teal,0,.075,0,.042,.017,'y')
 const stages=[],hinges=[]
 for(const side of [-1,1]){
  const arm=group(hub)
  arm.rotation.y=side<0?pi:0
  box(arm,steel,.085,-.21,0,.178,.026,.059,.008)
  cyl(arm,steel,.161,-.102,0,.015,.21,'y').rotation.z=-.17
  box(arm,steel,.21,.036,0,.19,.047,.154,.013)
  cyl(arm,joint,.162,.066,0,.03,.034,'y')
  // The axle runs across the blade. Both blades point down when nested.
  const hinge=group(arm,.313)
  hinge.name='bladeHinge'
  hinges.push(hinge)
  cyl(hinge,steel,0,0,0,.053,.31)
  for(const s of [-1,1]){
   cyl(hinge,orange,0,0,s*.155,.039,.016)
   cyl(hinge,joint,0,0,s*.166,.02,.008)
  }
  let parent=hinge
  for(let i=0;i<6;i++){
   const sleeve=group(parent)
   sleeve.name='bladeSleeve'
   const h=.033-i*.0043,w=.134-i*.009
   const end=i===5?.494:.59
   panel(sleeve,i===0?teal:joint,[[0,0,h,w*.79],[.091,0,h,w],[end,0,h,w*.96]])
   if(i<5)box(sleeve,steel,.574,0,0,.023,h*2+.005,w*1.97,.003)
   else panel(sleeve,orange,[[.494,0,h,w*.96],[.59,0,h*.8,w*.75]])
   if(i)stages.push({sleeve,i})
   parent=sleeve
  }
 }
 return {hub,update(t,hold=0){
  carrier.rotation.z=-rack.rotation.z*hold
  const travel=.98*hold*Math.sin(rack.rotation.z)
  rail.visible=travel>.01
  rail.position.y=travel/2
  rail.scale.y=Math.max(.001,travel)
  slide.position.y=travel
  // Use the same pose curve backwards, after spin braking has aligned the yoke.
  const lift=ease((t-.423)/.208)
  const unfold=ease((t-.631)/.13)
  outer.position.y=.006+.21*lift
  inner.position.y=.036+.405*lift
  hub.position.y=.244+.576*lift
  for(const hinge of hinges)hinge.rotation.z=-half*(1-unfold)
  for(const {sleeve,i} of stages){
   const amount=ease((t-.761-(i-1)*.037)/.091)
   sleeve.position.x=.52*amount
   sleeve.visible=amount>0
  }
 }}
}

// The two halves of the tailplane fold flat against the thigh armor.
function tailplane(thigh,s){
 const length=.545
 const hinge=group(thigh,1.04,-.015,s*.246)
 const wing=group(hinge)
 wing.name='tailplane'
 const span=group(wing)
 span.rotation.y=-s*half
 panel(span,teal,[[0,0,.048,.156],[.23,0,.038,.143],[length,0,.024,.101]])
 const tip=group(wing,0,0,s*length)
 // Local +Y on the straightened leg points down in aircraft coordinates.
 panel(tip,joint,[[-.147,0,.019,.022],[.068,-.156,.171,.022],[.226,-.156,.165,.022]])
 panel(tip,shell,[[-.147,0,.018,.023],[-.03,.108,.12,.023],[.183,.109,.118,.023],[.226,0,.009,.023]])
 box(tip,orange,.14,-.312,0,.17,.032,.048,.006)
 return t=>{
  const extend=ease((t-.657)/.175)
  hinge.position.x=1.04+.2*extend
  hinge.position.z=s*(.303+.048*ease((t-.585)/.073)-.115*extend)
  wing.rotation.y=-s*half*(1-extend)
  tip.rotation.y=s*half*(1-ease((t-.715)/.14))
  tip.position.x=.042*(1-extend)
 }
}
export const clamp=x=>Math.min(1,Math.max(0,x))
function ease(x){x=clamp(x);return x*x*(3-2*x)}
const mix=T.MathUtils.lerp
// The left boot carries the stabilizer. The right ankle carries four
// separately hinged blades that nest along the outer face of the calf.
function tailHardware(shin,side){
 if(side<0){
  const fin=group(shin,1.17,0,-.222)
  fin.name="stabilizer"
  panel(fin,shell,[[-.87,.11,.112,.046],[-.47,.058,.168,.069],[0,0,.212,.081],[.156,0,.096,.052]])
  panel(fin,orange,[[-.93,.131,.11,.05],[-.729,.094,.136,.064]])
  panel(fin,teal,[[-.704,.066,.032,.068],[-.32,.013,.047,.081],[.04,-.03,.046,.092]])
  disc(fin,-1,0,0,.07,.123)
  return {update(t){
   const rise=ease((t-.605)/.217)
   fin.rotation.z=1.98*rise
   fin.position.z=-.222+.229*rise
   fin.position.x=1.17+.185*rise
  }}
 }
 const hub=group(shin,1.175,0,.238)
 cyl(hub,steel,0,0,0,.105,.22)
 const carrier=group(hub,0,0,.074)
 carrier.name="tailRotor"
 const leaves=[]
 for(let i=0;i<4;i++){
  const blade=group(carrier,0,0,i*.023)
  panel(blade,joint,[[0,0,.04,.012],[.13,0,.055,.012],[.404,0,.048,.011]])
  panel(blade,orange,[[.404,0,.049,.011],[.511,0,.039,.011]])
  leaves.push(blade)
 }
 disc(carrier,1,0,0,.111,.138)
 cyl(carrier,orange,0,0,.235,.052,.021)
 return {
  spin(angle){carrier.rotation.z=angle*2},
  update(t){
   const slide=ease((t-.61)/.12), spread=ease((t-.73)/.17)
   hub.position.set(1.175+.156*slide,0,.238+.047*slide)
   leaves.forEach((b,i)=>b.rotation.z=pi+(i-1.5)*mix(.082,half,spread))
  }
 }
}

// Both engines retain their length, exhaust nozzles and intake fans throughout.
function turbine(rack,s){
 const pod=group(rack)
 pod.name='turbine'
 // Twin mounting saddles connect the pods to the unscaled torso frame.
 const saddle=group(pod)
 box(saddle,joint,0,-.201,0,.46,.144,.16)
 box(saddle,steel,0,-.278,0,.278,.121,.105)
 const carriage=group(saddle)
 box(carriage,teal,0,-.34,0,.24,.246,.102)
 box(carriage,steel,0,-.475,0,.32,.081,.17)
 cyl(pod,joint,0,0,0,.17,.941,'x')
 cyl(pod,shell,-.065,0,0,.193,.571,'x',.169)
 cyl(pod,teal,.264,0,0,.205,.192,'x',.19)
 cyl(pod,orange,.355,0,0,.21,.039,'x')
 // Recessed fan, dark intake throat and a raised metal lip.
 cyl(pod,rubber,.392,0,0,.203,.071,'x')
 const rim=mesh(pod,new T.TorusGeometry(.19,.023,10,40),steel,.444)
 rim.rotation.y=half
 cyl(pod,rubber,.473,0,0,.168,.014,'x')
 for(let i=0;i<12;i++){
  const vane=group(pod,.482);vane.rotation.x=i*pi/6
  box(vane,steel,0,.093,0,.014,.115,.019,.004).rotation.x=.34
 }
 cyl(pod,edge,.49,0,0,.025,.068,'x',.063)
 for(const x of [-.354,-.415,-.476])cyl(pod,steel,x,0,0,.171,.034,'x',.161)
 cyl(pod,rubber,-.508,0,0,.146,.051,'x')
 cyl(pod,teal,-.537,0,0,.114,.016,'x')
 cyl(pod,light,-.55,0,0,.057,.013,'x')
 for(let k=0;k<4;k++)box(pod,joint,-.24+.067*k,0,s*.178,.031,.102,.021,.005)
 return f=>{
  pod.position.z=s*mix(.389,.415,f)
  carriage.position.y=.204*f-.113*Math.sin(pi*f)
 }
}
const ankleHeight=.28
const straightHeight=2.36+ankleHeight
const restHeight=ankleHeight+2.36*Math.cos(.105)
const liftoff=.28, touchdown=.18, hover=3.87, flightHeight=1.83

// Return progress counts down. Finish unfolding the legs before stowing the rotor.
export const flightTiming={spinCatch:.19,fallSeconds:2.03,bodyStart:.82,bodyEnd:.40,rotorEnd:.215,returnSeconds:2.46}
function jump(progress,returning,climb){
 let t=progress,height=restHeight
 if(returning){
  const {bodyStart,bodyEnd}=flightTiming
  t=liftoff*clamp(progress/bodyEnd)+(1-liftoff)*clamp((progress-bodyEnd)/(bodyStart-bodyEnd))
  // Build height with the aircraft still intact. Bleed off a little
  // altitude during unfolding, then accelerate when the rotor stops.
  const peak=hover+1.62
  const release=peak-.55
  if(progress>=bodyStart){
   height=mix(hover,peak,ease((1-progress)/(1-bodyStart)))
  }else if(progress>bodyEnd){
   const approach=(bodyStart-progress)/(bodyStart-bodyEnd)
   height=peak-(peak-release)*approach**3
  }else if(progress>=touchdown){
   // Match the approach velocity at rotor cutoff to avoid a pause.
   const fall=(bodyEnd-progress)/(bodyEnd-touchdown)
   const carry=3*(peak-release)*(bodyEnd-touchdown)/(bodyStart-bodyEnd)
   height=release-carry*fall-(release-straightHeight-carry)*fall**2
  }else if(progress>=.113){
   const compression=(touchdown-progress)/(touchdown-.113)
   height=straightHeight-.59*(2*compression-compression**2)
  }else height=mix(restHeight,straightHeight-.59,ease(progress/.113))
 }else if(t<=.17){
  height=restHeight-.72*ease(t/.17)
 }else if(t<=liftoff){
  const drive=(t-.17)/(liftoff-.17)
  height=mix(restHeight-.72,straightHeight,drive*drive)
 }else{
  const apex=5.02
  const rise=clamp((t-liftoff)/.32)
  height=mix(straightHeight,apex,1-(1-rise)**2)
  height-=(apex-flightHeight)*clamp((t-.60)/.40)**2
  // Keep downward velocity through the last transformation frame. Rotor lift
  // arrests the fall, then raises the craft from just above the platform.
  const arrest=clamp(climb/flightTiming.spinCatch)
  height-=.82*arrest*(2-arrest)
  height+=(hover-flightHeight+.82)*ease((climb-flightTiming.spinCatch)/(1-flightTiming.spinCatch))
 }
 const grounded=returning?progress<=touchdown:t<=liftoff
 const crouch=grounded?clamp((restHeight-height)/.72):0
 const launch=ease((t-liftoff)/.44)
 return {t,height,crouch,launch,grounded}
}
export function build(scene,paintBadge=badge){
 const root=group(scene), core=group(root), cabin=group(core)
 core.userData.torso=true
 const pelvis=group(root)
 panel(pelvis,joint,[[-.4,0,.18,.32],[0,0,.32,.58],[.39,0,.17,.35]])
 panel(pelvis,shell,[[.15,.04,.31,.47],[.38,0,.22,.35],[.48,0,.14,.17]])
 const spine=group(root)
 cyl(spine,joint,0,0,0,.36,.8,'y')
 for(let i=0;i<3;i++)cyl(spine,steel,0,i*.16-.19,0,.395,.07,'y')
 for(const side of [-1,1]){
  const wall=group(core,0,0,.524*side)
  panel(wall,shell,[[-1.04,0,.134,.067],[-.65,.01,.52,.103],[.09,0,.596,.169],[.61,-.05,.46,.104]])
 }
 panel(core,edge,[[-1.15,-.05,.165,.373],[-.61,-.294,.218,.564],[.07,-.39,.24,.544],[.55,-.29,.16,.45]])
 // Cockpit glass, armored chin and transverse windshield frames
 panel(cabin,joint,[[-.28,0,.49,.51],[.36,0,.53,.62],[.98,-.11,.38,.46],[1.58,-.29,.11,.08]])
 panel(cabin,glass,[[-.2,.15,.39,.52],[.29,.145,.46,.634],[.75,.06,.39,.57],[1.18,-.065,.275,.4],[1.58,-.24,.067,.09]])
 panel(cabin,shell,[[-.25,-.28,.26,.55],[.35,-.32,.25,.635],[1.15,-.34,.17,.447],[1.64,-.305,.052,.07]])
 panel(cabin,teal,[[.22,-.51,.07,.4],[.85,-.49,.06,.42],[1.5,-.37,.04,.11]])
 panel(cabin,joint,[[.685,.08,.405,.591],[.73,.068,.4,.583]])
 for(const s of [-1,1]){
  box(cabin,light,.62,-.272,s*.593,.34,.035,.03).rotation.y=s*.19
  box(core,teal,-.38,.09,s*.583,.51,.24,.14)
 }
 const neck=group(root)
 const head=group(neck)
 head.name="helmet"
 cyl(head,steel,0,-.421,0,.16,.32,'y')
 cyl(head,joint,0,-.35,0,.207,.083,'y')
 const shutters=[]
 for(const s of [-1,1]){
  const lid=group(neck)
  box(lid,shell,0,0,-s*.206,.786,.075,.407,.028)
  box(lid,teal,0,.041,-s*.066,.46,.012,.051)
  cyl(lid,steel,0,0,0,.056,.696,'x')
  shutters.push({lid,s})
 }
 // Split shell surrounding the neck well; the helmet travels inside at full size.
 box(neck,joint,0,-.387,0,.83,.25,.91)
 box(neck,joint,-.398,.128,0,.089,.95,.858)
 for(const s of [-1,1]){
  box(neck,joint,0,.101,s*.469,.84,.95,.127)
 }

 // Helmet
 box(head,joint,0,0,0,.62,.69,.61,.19)
 panel(head,shell,[[-.37,.07,.22,.23],[-.17,.105,.31,.335],[.19,.13,.26,.32],[.39,.16,.09,.24]])
 box(head,rubber,.29,.03,0,.2,.23,.59,.075)
 box(head,light,.395,.036,0,.039,.083,.49,.018)
 panel(head,teal,[[.15,-.16,.16,.27],[.31,-.17,.16,.195],[.39,-.131,.088,.133]])
 for(const s of [-1,1]){
  cyl(head,joint,-.1,0,s*.318,.155,.096)
  cyl(head,edge,-.1,0,s*.37,.1,.018)
  box(head,shell,.13,-.117,s*.265,.16,.31,.095).rotation.z=.32
 }
 const rack=group(neck)
 const main=telescopicRotor(rack)
 let spinTail
 const gears=[wheel(root,1.4,-.37,0,.156)]
 const limbs=[],steps=[]

 for(const s of [-1,1]){
  const shoulder=group(root), upper=group(shoulder),arm=group(upper),hand=group(arm)
  const cap=group(shoulder)
  cyl(cap,joint,0,-.055,0,.295,.49)
  panel(cap,orange,[[-.48,.05,.18,.15],[-.28,.068,.326,.374],[.2,.06,.336,.374],[.43,-.003,.26,.26],[.47,-.07,.138,.21]])
  paintBadge(cap,s)
  box(cap,teal,-.13,.4,0,.32,.018,.22)
  for(const x of [-.23,-.12,-.01])box(cap,joint,x,.412,0,.05,.02,.18)
  cyl(upper,steel,.58,0,0,.166,1,'x')
  panel(upper,shell,[[.28,0,.21,.23],[.47,0,.235,.24],[.87,0,.164,.185]])
  const elbow=group(upper,.99)
  disc(elbow,s,0,0,.168,.2)
  arm.position.x=.99
  panel(arm,joint,[[.1,0,.165,.15],[.58,0,.238,.21],[1.01,0,.169,.16]])
  panel(arm,shell,[[.11,.02,.142,.16],[.38,.041,.288,.28],[.78,.05,.263,.237],[1,.02,.173,.18]])
  panel(arm,teal,[[.22,.051,.11,.186],[.42,.08,.186,.303],[.75,.07,.158,.268],[.94,.038,.073,.21]])
  box(arm,light,.57,.073,s*.294,.353,.043,.036,.015).rotation.y=s*.097
  box(hand,joint,.117,0,0,.35,.27,.337,.079)
  for(let j=0;j<4;j++)box(hand,steel,.223,.066,(j-1.5)*.08,.17,.184,.063,.024)
  box(hand,rubber,.055,.167,-s*.113,.2,.114,.14)
  const thigh=group(root),shin=group(thigh,1.19),foot=group(shin,1.17)
  const hardware=tailHardware(shin,s)
  if(hardware.spin)spinTail=hardware.spin
  const engine=turbine(rack,s)
  const deployWing=tailplane(thigh,s)
  cyl(thigh,joint,.5,0,0,.182,1.06,'x')
  panel(thigh,shell,[[.025,0,.24,.177],[.33,0,.331,.199],[.8,.004,.284,.187],[1,0,.172,.152]])
  const hipPlate=group(thigh,0,0,s*.19)
  panel(hipPlate,s===1?edge:teal,[[.119,0,.14,.04],[.327,0,.228,.098],[.8,0,.123,.052]])
  disc(thigh,s,1.19,0,.139,.203)
  // The knee and ankle slide along telescoping rails. Neither leg changes scale.
  cyl(thigh,steel,1.17,0,0,.129,.56,'x')
  cyl(shin,steel,.674,0,0,.141,1.37,'x')
  panel(shin,shell,[[.008,.03,.159,.138],[.284,.005,.307,.199],[.614,0,.25,.184],[1.19,0,.152,.147]])
  const guard=group(shin)
  panel(guard,teal,[[.096,.19,.09,.123],[.29,.239,.11,.163],[.731,.185,.089,.128],[1.083,.129,.071,.1]])
  box(guard,light,.57,.316,0,.346,.033,.054).rotation.z=-.14
  const calf=group(shin,0,0,s*.2)
  if(s>0){
   panel(calf,teal,[[.09,0,.122,.032],[.36,0,.217,.083],[.95,.025,.141,.037],[1.165,0,.098,.016]])
   for(let k=0;k<3;k++)box(calf,edge,.25+.09*k,0,.079,.037,.205,.022).rotation.z=.21
  }else{
   panel(calf,joint,[[.092,0,.13,.032],[.36,0,.22,.056],[1.168,0,.151,.03]])
   box(shin,orange,.312,.188,0,.11,.13,.395)
  }
  disc(shin,s,1.165,0,.119,.145)
  panel(foot,rubber,[[-.26,-.195,.084,.146],[.44,-.195,.084,.193],[.543,-.205,.069,.156]])
  panel(foot,shell,[[-.244,-.046,.154,.159],[.06,-.04,.185,.19],[.32,-.077,.105,.192]])
  panel(foot,orange,[[.095,-.046,.125,.185],[.37,-.078,.106,.199],[.543,-.136,.055,.157]])
  const kneePlate=group(shin)
  panel(kneePlate,joint,[[-.161,.151,.068,.12],[0,.169,.113,.149],[.18,.176,.079,.149]])
  panel(kneePlate,shell,[[-.145,.205,.059,.118],[.017,.255,.074,.152],[.13,.26,.054,.124]])

  const bayCover=group(root)
  panel(bayCover,shell,[[-.93,-.11,.095,.15],[-.62,-.13,.216,.288],[.14,-.1,.26,.29],[.52,-.03,.17,.165]])
  panel(bayCover,teal,[[-.8,-.169,.036,.23],[-.5,-.19,.058,.301],[.08,-.181,.055,.306]])

  gears.push(wheel(root,-.46,-.326,s*.48,.2))
  foot.name='boot'
  steps.push((phase,stride,run,lean,breath)=>{
   // Each boot has a grounded stroke and a shorter recovery arc.
   const cycle=(phase+(s>0?0:.5))%1
   const contact=mix(.58,.37,run)
   const swing=clamp((cycle-contact)/(1-contact))
   const lift=Math.sin(pi*swing)**2
   const reach=mix(.69,.99,run)*stride
   const x=reach*(cycle<contact?1-2*cycle/contact:-Math.cos(pi*swing))
   const y=.28+stride*lift*mix(.32,.86,run)
   const drop=root.position.y-y
   // Two-link inverse kinematics keeps both leg segments rigid.
   const bend=Math.acos(T.MathUtils.clamp((x*x+drop*drop-1.19**2-1.17**2)/(2*1.19*1.17),-1,1))
   thigh.rotation.z=Math.atan2(-drop,x)+Math.atan2(1.17*Math.sin(bend),1.19+1.17*Math.cos(bend))
   shin.rotation.z=-bend
   foot.rotation.z=bend-thigh.rotation.z-lift*stride*(.3+.62*run)*(1-swing)
   const armSwing=-Math.cos(2*pi*cycle)*stride
   shoulder.position.x+=lean*1.4+armSwing*.103
   shoulder.position.y+=breath
   upper.rotation.z+=armSwing*mix(.53,.91,run)-stride*(.13+.28*run)+breath
   arm.rotation.z+=stride*(.13+.65*run)+Math.max(0,armSwing)*.14
   cap.rotation.z+=armSwing*.22

  })
  limbs.push((t,crouch,fold,f)=>{
   const u=ease((t-liftoff)/.42), lock=ease((t-.55)/.27)
   const drop=Math.min(2.36,root.position.y-ankleHeight)
   const bend=Math.acos(T.MathUtils.clamp((drop**2-1.19**2-1.17**2)/(2*1.19*1.17),-1,1))
   const hip=Math.atan2(1.17*Math.sin(bend),1.19+1.17*Math.cos(bend))
   thigh.position.set(0,0,s*mix(.399,.202,lock))
   thigh.rotation.z=mix(-half+hip,-pi,u)
   shin.rotation.z=-bend*(1-u)
   const latch=ease((t-.48)/.27)
   shin.position.x=1.19+.216*lock
   foot.position.x=1.17+.156*ease((t-.61)/.12)
   // Orange toes form upper and lower tail caps.
   foot.rotation.z=mix(-thigh.rotation.z-shin.rotation.z,s<0?-1.25:1.969,latch)
   kneePlate.position.y=-.16*lock
   guard.position.y=-.132*lock
   hardware.update(t)
   deployWing(t)
   bayCover.position.set(0,0,s*.5);bayCover.scale.setScalar(.001+f)
   shoulder.position.set(mix(.04+crouch*.41,1.22,f),mix(1.46-.36*crouch,.166,f),s*mix(.905,.716,f))
   cap.rotation.z=mix(.095,-.159,f)
   upper.rotation.z=mix(-half-.31,-pi,ease((t-.25)/.32))-.81*crouch
   arm.rotation.z=mix(.69,0,ease((t-.25)/.26))
   // Retract the upper arm along its own axis, without scaling the bearings.
   elbow.position.x=.99-.415*fold
   arm.position.set(.99-.415*fold,.126*fold,0)
   hand.position.x=1-fold*.45;hand.scale.setScalar(1-.998*fold)
   engine(f)
  })
 }
 function pose(progress,gear,returning=false,climb=0,hoverTime=0,landing=0){
  const {t,height,crouch,launch,grounded}=jump(progress,returning,climb)
  const f=ease((t-liftoff)/.45), fold=ease((t-.39)/.23)
  root.position.set(mix(-.68,.36,launch)-.75*landing,mix(height,1.036,landing),0)
  const drift=returning?ease((progress-flightTiming.bodyStart)/(1-flightTiming.bodyStart)):ease((climb-.78)/.22)*(1-landing)
  root.position.y+=.076*Math.sin(hoverTime*2.3)*drift
  root.position.z=.047*Math.sin(hoverTime*1.6)*drift
  root.rotation.x=.024*Math.sin(hoverTime*1.58)*drift
  root.rotation.z=(returning?0:-.14*Math.sin(pi*launch))+.021*Math.sin(hoverTime*1.98)*drift
  root.userData.clearance=grounded?0:Math.max(0,height-straightHeight)*(1-landing)
  pelvis.scale.setScalar(1-.43*f)
  spine.rotation.z=0
  spine.position.set(.25*crouch,.52-.115*crouch,0);spine.scale.setScalar(1-.9*f)
  core.position.set(mix(.33*crouch,.61,f),mix(1.19-.27*crouch,0,f),0)
  core.rotation.z=-.45*crouch
  core.scale.set(.69+.64*f,1.21-.22*f,1)
  cabin.position.set(.29+.12*f,.061,0)
  cabin.rotation.z=-.26*(1-f);cabin.scale.set(.46+.44*f,.92,1)
  neck.position.copy(core.position)
  neck.rotation.z=core.rotation.z
  const open=ease((t-.28)/.085), drop=ease((t-.367)/.205), seal=ease((t-.575)/.09)
  head.position.set(.05-.088*open,1.097-.128*open-.946*drop,0)
  head.rotation.z=-.34*open*(1-drop)
  for(const {lid,s} of shutters){
   lid.position.set(-.036,.698-.115*f,s*(.414+.142*(1-seal)))
   lid.rotation.x=-s*(.36*(1-open)+1.51*(open-seal))
  }
  const arc=f*half
  rack.position.set(-.51-.456*Math.cos(arc)-.26*Math.sin(2*arc),.055+.772*Math.sin(arc)+.19*Math.sin(2*arc),0)
  rack.rotation.z=half-arc
  const {bodyEnd,rotorEnd}=flightTiming
  const stow=clamp((progress-rotorEnd)/(bodyEnd-rotorEnd))
  if(returning)main.update(.423+.577*stow,ease(stow/.38))
  else main.update(t)
  for(const update of limbs)update(t,crouch,fold,f)
  for(const update of gears)update(gear)
 }
 function walker(time,phase,stride,run){
  pose(0,0)
  const breath=Math.sin(time*2.35)*.028*(1-stride)
  const lean=stride*mix(.076,.245,run)
  const bounce=Math.cos(4*pi*(phase-mix(.29,.185,run)))
  root.position.y=mix(root.position.y,mix(2.45+.05*bounce,2.23-.128*bounce,run),stride)
  core.position.x+=lean*1.15
  core.position.y+=breath
  core.rotation.z-=lean
  neck.position.copy(core.position)
  neck.rotation.z=core.rotation.z
  head.rotation.z+=lean*.78
  spine.rotation.z=-lean
  spine.position.x+=lean*.55
  for(const step of steps)step(phase,stride,run,lean,breath)
 }

 function spin(angle,tailAngle=angle){main.hub.rotation.y=angle;spinTail(tailAngle)}
 pose(0,0)
 return {root,pose,spin,walker}
}
