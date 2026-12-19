import * as T from 'three'

// A small repeating turbulence field shared by every flame, pressure wave
// and smoke cloud. Generate it once, independent of frame rate and zoom.
function turbulence() {
  const size = 256,
    pixels = new Uint8Array(size * size)
  let seed = 43
  for (let cells = 4; cells <= 128; cells *= 2) {
    const field = Float32Array.from({ length: cells * cells }, () => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
      return seed / 4294967296
    })
    const at = (x, y) => field[(y % cells) * cells + (x % cells)]
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const a = (x * cells) / size,
          b = (y * cells) / size,
          i = Math.floor(a),
          j = Math.floor(b)
        const u = T.MathUtils.smoothstep(a - i, 0, 1),
          v = T.MathUtils.smoothstep(b - j, 0, 1)
        const n = T.MathUtils.lerp(
          T.MathUtils.lerp(at(i, j), at(i + 1, j), u),
          T.MathUtils.lerp(at(i, j + 1), at(i + 1, j + 1), u),
          v,
        )
        pixels[y * size + x] += Math.round(94 * Math.pow(4 / cells, 0.6) * n)
      }
  }
  const texture = new T.DataTexture(pixels, size, size, T.RedFormat)
  texture.wrapS = texture.wrapT = T.RepeatWrapping
  texture.magFilter = T.LinearFilter
  texture.minFilter = T.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

const vertexShader = `
attribute vec4 centerSize;
attribute vec4 style;
attribute vec4 heading;
varying vec2 pos;
varying vec4 params;
void main(){
  vec4 center=viewMatrix*vec4(centerSize.xyz,1.);
  vec3 d=mat3(viewMatrix)*heading.xyz;
  float len=length(d.xy);
  vec2 axis= len>.001 ? d.xy/len : vec2(1.,0.);
  vec2 q=position.xy*2.;
  float stretch=mix(1.,heading.w,len);
  center.xy+=centerSize.w*(axis*q.x*stretch+vec2(-axis.y,axis.x)*q.y);
  gl_Position=projectionMatrix*center;
  params=style;
  pos=q;
}`

// Temperature falls from the white core through amber and red to soot.
// Two moving samples of the same field break up the silhouette as it rises.
const fragmentShader = `
uniform sampler2D field;
varying vec2 pos;
varying vec4 params;
vec3 heat(float t){
  vec3 c=mix(vec3(.13,.028,.009),vec3(1.,.09,.004),smoothstep(.01,.39,t));
  c=mix(c,vec3(1.,.56,.038),smoothstep(.36,.68,t));
  return mix(c,vec3(1.,.982,.76),smoothstep(.65,.94,t));
}
void main(){
  float mode=floor(params.x+.5),u=params.y,seed=params.z;
  vec2 p=pos;
  float r=length(p);
  if(r>1.) discard;
  vec3 col;
  float alpha;
  if(mode==3.){ // bloom
    col=vec3(1.,.39,.065);
    alpha=pow(1.-r,2.8);
  }else if(mode==4.){ // hot chips and side jets
    col=mix(vec3(1.,.21,.012),vec3(1.,.99,.71),1.-r);
    alpha=1.-smoothstep(.13,1.,r);
  }else{
    vec2 uv=p*.22+vec2(seed,-u*.23);
    float n=texture2D(field,uv).r*.74+texture2D(field,uv*2.72+u*.19).r*.26;
    float rough=(n-.48);
    if(mode==2.){ // expanding shock front
      float gap=abs(r-.855+rough*.24);
      alpha=exp(-gap*43.)*(.4+n);
      col=vec3(1.,.77,.51);
    }else if(mode==5.){ // irregular muzzle tongue or exhaust
      float x=(p.x+1.)*.5;
      float h=abs(p.y+.28*rough)*(.95+x*2.);
      float t=(1.-x*.79-h+rough*.96);
      col=heat(t*1.4);
      alpha=smoothstep(.12,.57,t)*(1.-smoothstep(.73,1.,r));
    }else{
      float density=1.-r+rough*.98;
      float temp=clamp(density*.92+rough*.82+.48-1.75*u,0.,1.);
      float shade=clamp(.46+rough*1.65+p.y*.24,0.,1.);
      vec3 ash=mix(vec3(.026,.033,.045),vec3(.31,.304,.296),shade);
      col=mode==0.?ash:mix(ash,heat(temp),smoothstep(0.,.17,temp));
      if(mode==6.) col=mix(vec3(.33,.35,.38),vec3(.95,.91,.81),shade);
      alpha=smoothstep(.015+u*.28,.38+u*.28,density)*(1.-smoothstep(.70,.99,r));
    }
  }
  gl_FragColor=vec4(col,alpha*params.w);
  #include <colorspace_fragment>
}`

const V = T.Vector3,
  xAxis = new V(1, 0, 0)
const random = Math.random
export function weaponEffects(scene) {
  const geometry = new T.InstancedBufferGeometry()
  const quad = new T.PlaneGeometry(2, 2)
  geometry.index = quad.index
  geometry.setAttribute('position', quad.attributes.position)
  const limit = 768
  function stream(name) {
    const attr = new T.InstancedBufferAttribute(new Float32Array(limit * 4), 4)
    geometry.setAttribute(name, attr.setUsage(T.DynamicDrawUsage))
    return attr
  }
  const xyz = stream('centerSize'),
    params = stream('style'),
    heading = stream('heading')
  const mesh = new T.Mesh(
    geometry,
    new T.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: { field: { value: turbulence() } },
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    }),
  )
  geometry.instanceCount = 0
  mesh.frustumCulled = false
  mesh.renderOrder = 2
  scene.add(mesh)
  const light = new T.PointLight(0xff7a25, 0, 8)
  scene.add(light)
  const particles = []
  const colors = { smoke: 0, fire: 1, wave: 2, glow: 3, spark: 4, jet: 5, steam: 6 }
  function puff(type, at, radius, life, speed, delay = 0, opacity = 1) {
    const p = {
      mode: colors[type],
      at: at.clone(),
      radius,
      life,
      speed,
      age: -delay,
      opacity,
      seed: random() * 5,
    }
    particles.push(p)
  }
  function impact(hit, z, big, scale = 1) {
    const p = new V(hit.x, hit.y, z)
    const size = big ? 1.12 * scale : 0.235
    if (big) {
      light.position.copy(p)
      light.position.z += 1.4
      light.intensity = 110
      puff('wave', p, 3.55 * scale, 0.32, null, 0, 0.9)
    }
    puff('glow', p, 4.8 * size, big ? 0.32 : 0.11, null, 0, 1.2)
    if (big) puff('fire', p, 2.35 * scale, 0.52, null)
    for (let i = 0; i < (big ? 13 : 4); i++) {
      const a = i * 2.4 + random() * 0.4
      const v = new V(Math.cos(a), Math.sin(a), random() - 0.42)
      if (!hit.target) v.add(new V(hit.nx || 0, hit.ny || 0, 0).multiplyScalar(0.84))
      v.multiplyScalar(size * (0.56 + random() * 1.42))
      const delay = i * 0.008 * size
      puff(
        'fire',
        p,
        size * (1 + random() * 0.96),
        big ? 0.54 + random() * 0.49 : 0.18 + random() * 0.13,
        v,
        delay,
      )
      if (i % 2 === 0)
        puff(
          'smoke',
          p,
          size * (1.2 + random() * 1.18),
          big ? 1.38 + random() * 0.52 : 0.44,
          v,
          delay + 0.055,
          0.82,
        )
    }
    if (big)
      for (let i = 0; i < 54; i++) {
        const a = random() * Math.PI * 2
        const v = new V(Math.cos(a), Math.sin(a), random() - 0.35).multiplyScalar(5 + random() * 15)
        puff('spark', p, 0.02 + random() * 0.032, 0.36 + random() * 0.77, v, random() * 0.08)
      }
  }
  function discharge(tip, heavy, hostile = false) {
    const p = tip.getWorldPosition(new V())
    const dir = xAxis.clone().applyQuaternion(tip.getWorldQuaternion(new T.Quaternion()))
    if (hostile) {
      // Keep a brief, directional muzzle bloom even on slow render frames.
      puff('glow', p, heavy ? 1.8 : 1.1, 0.12, null)
      puff('wave', p, heavy ? 1.15 : 0.54, 0.16, null, 0, 0.72)
      puff('fire', p, heavy ? 0.61 : 0.33, 0.15, dir.clone().multiplyScalar(0.48))
    }
    if (!heavy && light.intensity < 15) {
      light.position.copy(p).addScaledVector(dir, 0.19)
      light.intensity = 5
    }
    for (let i = 0; i < (heavy ? 4 : 2); i++) {
      const v = dir.clone().multiplyScalar(0.24 + random() * 0.48)
      v.y += random() * 0.22
      puff('steam', p, heavy ? 0.62 : 0.27, 0.27 + random() * 0.25, v, i * 0.023, 0.42)
    }
    if (!heavy)
      for (let i = 0; i < 7; i++) {
        const v = dir.clone().multiplyScalar(5 + random() * 10)
        v.y += (random() - 0.5) * 8
        v.z += (random() - 0.5) * 6
        puff('spark', p, 0.016 + random() * 0.021, 0.052 + random() * 0.086, v)
      }
  }
  function trail(at) {
    puff(
      'steam',
      at,
      0.31 + random() * 0.15,
      0.51 + random() * 0.25,
      new V((random() - 0.5) * 0.13, random() * 0.13, (random() - 0.5) * 0.12),
      0,
      0.27,
    )
  }
  function step(dt) {
    light.intensity *= Math.exp(-dt * 19)
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i]
      if ((p.age += dt) >= p.life) particles.splice(i, 1)
    }
  }
  let count = 0
  function stamp(mode, p, r, u, seed, alpha, dir = xAxis, aspect = 1) {
    if (count >= limit || r <= 0) return
    xyz.setXYZW(count, p.x, p.y, p.z, r)
    params.setXYZW(count, mode, u, seed, alpha)
    heading.setXYZW(count, dir.x, dir.y, dir.z, aspect)
    count++
  }
  const pos = new V(),
    dir = new V(),
    side = new V()
  function render(guns, rounds, age) {
    count = 0
    // Smoke first, then hot gas, thin shock waves and sparks.
    for (const p of particles) {
      if (p.age < 0) continue
      const u = p.age / p.life,
        growth = 1 - (1 - u) ** 4
      pos.copy(p.at)
      let scale = 0.19 + 0.81 * growth,
        alpha = p.opacity * (1 - u * u)
      if (p.mode === 4) {
        pos.addScaledVector(p.speed, p.age / (1 + p.age * 3))
        pos.y -= 4.3 * p.age * p.age
        dir.copy(p.speed).normalize()
        stamp(4, pos, p.radius * (1 - u * 0.55), u, p.seed, 1 - u, dir, 1 + 5 * (1 - u) ** 3)
        continue
      }
      if (p.speed) pos.addScaledVector(p.speed, growth)
      if (p.mode === 2) scale = 0.18 + 0.82 * (1 - (1 - u) ** 2)
      if (p.mode === 0 || p.mode === 1 || p.mode === 6) {
        pos.y += p.radius * u * (p.mode === 1 ? 0.61 : 1.09)
        if (p.mode !== 1) alpha *= Math.min(1, u * 9) * (1 - u)
      }
      stamp(p.mode, pos, p.radius * scale, u, p.seed, alpha)
    }
    for (const shot of rounds) {
      if (shot.spent || shot.plasma) continue
      const { mesh, heavy, age: t } = shot
      dir.copy(xAxis).applyQuaternion(mesh.quaternion)
      pos.copy(mesh.position).addScaledVector(dir, heavy ? -0.56 : -0.35)
      stamp(3, pos, heavy ? 0.52 : 0.19, 0, 0, heavy ? 0.86 : 0.55)
      if (heavy) {
        dir.negate()
        pos.addScaledVector(dir, 0.258)
        stamp(5, pos, 0.141, 0, t * 3, 0.98, dir, 2.51 + 0.32 * Math.sin(t * 91))
        stamp(4, pos, 0.063, 0, 0, 1, dir, 4)
      }
    }
    if (age < 0.083)
      for (const { flash } of guns) {
        if (!flash.visible) continue
        const u = age / 0.083,
          strength = 1 - u * u
        flash.getWorldPosition(pos)
        flash.getWorldQuaternion(q)
        dir.copy(xAxis).applyQuaternion(q)
        const seed = flash.id * 0.19 + u
        stamp(3, pos, 0.84, u, seed, 0.8 * strength)
        pos.addScaledVector(dir, 0.29 * strength)
        stamp(5, pos, 0.21 * strength, u, seed, 1, dir, 2.45)
        stamp(4, pos, 0.078 * strength, u, seed, 1, dir, 4.6)
        pos.addScaledVector(dir, -0.25 * strength)
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3 + seed
          side.set(0.3, Math.cos(a), Math.sin(a)).normalize().applyQuaternion(q)
          pos.addScaledVector(side, 0.124)
          stamp(5, pos, 0.053, u, seed + i, strength, side, 3.4)
          pos.addScaledVector(side, -0.124)
        }
      }
    geometry.instanceCount = count
    xyz.needsUpdate = params.needsUpdate = heading.needsUpdate = true
  }
  const q = new T.Quaternion()
  function reset() {
    particles.length = geometry.instanceCount = light.intensity = 0
  }
  return { step, render, reset, impact, discharge, trail }
}
