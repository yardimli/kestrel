import * as T from 'three'
import { halfSpan } from './lab-layout.js'
import { stations, fans, liveFloors, presses, shafts } from './lab-balance.js'

// Static paint goes through the lab's existing geometry batches. Moving
// parts and warning lights have their own transforms.
export function equipment(scene, { box, brace, sign, halo, flush, metal, glow, dark, edge }) {
  const cyan = glow(0x4cfff3),
    amber = glow(0xffc23e),
    red = glow(0xff4029)
  const steel = metal(0x425677)
  for (const [at, y] of stations) {
    const x = at - halfSpan
    box(dark, x, y + 0.045, 0, 6.4, 0.09, 4.5)
    for (const s of [-1, 1]) {
      box(cyan, x, y + 0.106, s * 2, 6, 0.042, 0.11)
      box(steel, x + s * 2.86, y + 1, -2, 0.34, 2, 0.4, 0.08)
      box(cyan, x + s * 2.86, y + 1.65, -1.78, 0.16, 0.48, 0.06)
    }
    sign('⚡ CHARGE', x, y + 1.3, '#59ffe0', 5.2)
    halo(x, y + 0.3, -1.8, 7, 2, 0x14ffd2, 0.58)
    flush()
  }
  for (const pos of shafts) {
    const x = pos - halfSpan
    sign('JET ←+→', x, 23, '#ffd468', 5.5)
    for (let y = 9; y < 21; y += 3)
      for (const s of [-1, 1]) brace(amber, x + s * 1.38, y, -2, x, y + 0.92, 0.16)
    flush()
  }
  const blades = []
  function piece(parent, mat, x, y, z, w, h, d) {
    const mesh = new T.Mesh(new T.BoxGeometry(w, h, d), mat)
    mesh.position.set(x, y, z)
    parent.add(mesh)
    return mesh
  }
  for (const [a, b, low, high] of fans) {
    const x = b - halfSpan - 2,
      y = (low + high) / 2
    const hub = new T.Group()
    hub.position.set(x, y, -4.2)
    const ring = new T.Mesh(new T.TorusGeometry(3.4, 0.32, 8, 48), steel)
    ring.position.copy(hub.position)
    scene.add(hub, ring)
    for (let k = 0; k < 6; k++) {
      const arm = new T.Group()
      arm.rotation.z = (k * Math.PI) / 3
      hub.add(arm)
      piece(arm, dark, 1.7, 0, 0, 2.8, 0.74, 0.2).rotation.x = 0.36
      piece(arm, amber, 2.88, 0, 0.12, 0.18, 0.68, 0.1)
    }
    blades.push(hub)
    sign('« WIND', x - 6, y, '#ffe66a', 6)
    for (let i = 0; i < 6; i++)
      box(cyan, x - 6 - i * 2, y + Math.sin(i * 4) * 3, -3.6, 2, 0.045, 0.08)
    flush()
  }
  // Signs, rails and electrical contact all use the same world-space bounds.
  const arcs = []
  const arcMaterial = new T.LineBasicMaterial({ color: 0xfff3ac, toneMapped: false })
  for (const { left, right, y } of liveFloors) {
    const x = (left + right) / 2
    box(red, x, y + 0.035, 0, right - left, 0.07, 3.6)
    for (let at = left; at < right - 1; at += 2)
      box(amber, at + 0.7, y + 0.1, 0, 0.63, 0.05, 3.6)
    for (let at = left; at < right; at += 12)
      halo(Math.min(at + 6, right - 2), y + 0.3, 0, 13, 2, 0xff3919, 0.8)
    sign('HIGH VOLTAGE', x, y + 1.6, '#ff8748', 9)
    flush()

    const count = Math.ceil((right - left) / 3)
    const geometry = new T.BufferGeometry()
    const points = new T.BufferAttribute(new Float32Array((count * 8 + 1) * 3), 3)
    geometry.setAttribute('position', points.setUsage(T.DynamicDrawUsage))
    const line = new T.Line(geometry, arcMaterial)
    line.position.set(left, y + 0.14, 1.1)
    geometry.boundingSphere = new T.Sphere(new T.Vector3(x - left, 0, 0), x - left + 1)
    scene.add(line)
    arcs.push({ points, length: right - left })
  }
  const gate = new T.Group()
  gate.position.x = 714 - halfSpan
  scene.add(gate)
  piece(gate, dark, 0, 7.5, 0, 1.9, 15, 4)
  for (let i = 0; i < 10; i++) {
    piece(gate, steel, 0, i * 1.5 + 0.72, 2.05, 1.82, 1.38, 0.2)
    piece(gate, amber, 0, i * 1.5 + 0.72, 2.16, 1.5, 0.26, 0.05).rotation.z = -0.4
  }
  sign('BREACH »', gate.position.x - 5, 7, '#ffd468', 6)
  const hammers = presses.map(([at, top]) => {
    const x = at - halfSpan,
      base = at === 64 ? 19 : at === 752 ? 6 : 0
    const head = new T.Group()
    head.position.set(x, top, 0)
    scene.add(head)
    piece(head, dark, 0, 0.54, 0, 4.5, 1.08, 3.6)
    const bar = piece(head, red, 0, 0.25, 1.82, 4.4, 0.19, 0.08)
    for (let i = -2; i <= 2; i++)
      piece(head, amber, i * 0.82, 0.7, 1.82, 0.48, 0.22, 0.06).rotation.z = -0.5
    const shaft = piece(scene, steel, x, top, 0, 1, 1, 1)
    return { x, top, base, head, bar, shaft }
  })
  const shield = new T.Mesh(
    new T.SphereGeometry(3.18, 48, 32),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { tick: { value: 0 } },
      vertexShader:
        'varying vec3 n; varying vec3 v;void main(){vec4 p=modelViewMatrix*vec4(position,1.);v=-p.xyz;n=normalMatrix*normal;gl_Position=projectionMatrix*p;}',
      fragmentShader:
        'varying vec3 n;varying vec3 v;uniform float tick;void main(){float f=pow(1.-abs(dot(normalize(n),normalize(v))),2.);float scan=pow(.5+.5*cos(n.y*95.+tick*5.),8.);gl_FragColor=vec4(.12+f*.55,.96,1.,.09+.82*f+.12*scan);}',
    }),
  )
  const wave = new T.Mesh(
    new T.RingGeometry(0.91, 1, 64),
    new T.MeshBasicMaterial({
      color: 0xffcc57,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
    }),
  )
  wave.rotation.x = -Math.PI / 2
  scene.add(wave, shield)
  let pulse = -1
  let clock = 0,
    delay = 0
  return {
    reset() {
      clock = delay = 0
    },
    step(sim, dt) {
      clock += dt
      delay -= dt
      sim.shock = Math.max(0, sim.shock - dt)
      function harm(name, damage = 14, interval = 0.85) {
        if (delay > 0) return
        delay = interval
        sim.hitPatrol({ x: sim.x, y: sim.y, nx: 0, ny: 1, hazard: name }, damage)
      }
      const p = sim.collisionBox
      // Check feet or landed hull, never the helicopter navigation buffer.
      const tolerance = sim.mode === 'parked' ? 1.2 : sim.mode === 'walker' ? 0.16 : 0
      if (tolerance) {
        const floor = liveFloors.find(({ left, right, y }) =>
          sim.x >= left && sim.x <= right && Math.abs(sim.y - y) < tolerance)
        if (floor) harm('Live floor', floor.damage, floor.interval)
      }
      for (const { x, head, bar, base, top, shaft } of hammers) {
        const phase = (clock + x + halfSpan) % 4
        const u =
          T.MathUtils.smoothstep(phase, 1.8, 2.45) * (1 - T.MathUtils.smoothstep(phase, 2.7, 3.5))
        // Recess the raised ram into its housing in low headroom passages.
        const raised = top - Math.min(1.1, top - base - 5.8)
        let y = raised - u * (raised - base)
        bar.material = phase > 1 && phase < 3 ? red : cyan
        if (Math.abs(sim.x - x) < 2.25 + p.radius && p.y < top && p.y + p.halfHeight > y) {
          harm('Hydraulic press')
          y = Math.min(raised, p.y + p.halfHeight)
        }
        head.position.y = y
        shaft.position.y = (y + top) / 2
        shaft.scale.y = top - y
      }
    },
    render(sim, physics) {
      // Regenerate short arcs at 12 Hz, keeping the ends pinned to the rails.
      const frame = Math.floor(clock * 12)
      if (pulse !== frame) {
        pulse = frame
        for (const { points, length } of arcs) {
          for (let i = 0; i < points.count; i++) {
            const arch = Math.sin((i % 8) * Math.PI / 8)
            const h = arch * (0.45 + 0.25 * Math.sin(i * 45.7 + pulse * 13.3 + length))
            points.setXYZ(i, length * i / (points.count - 1), h, 0)
          }
          points.needsUpdate = true
        }
      }
      gate.visible = physics.gateHP > 0
      gate.scale.y = Math.max(0.05, physics.gateHP / 36) * 0.08 + 0.92
      for (const fan of blades) fan.rotation.z = clock * 4
      shield.visible = sim.shield && sim.mode === 'walker'
      shield.position.set(sim.x, sim.y + 2.65, 0)
      shield.material.uniforms.tick.value = clock
      wave.visible = sim.shock > 0
      if (wave.visible) {
        wave.position.set(sim.x, sim.y + 0.25, 0)
        wave.scale.setScalar(8 * (1 - sim.shock / 0.5))
        wave.material.opacity = sim.shock * 2
      }
    },
  }
}
