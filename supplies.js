import { tuning } from './lab-balance.js'
import { lab, labSupplies, halfSpan } from './lab-layout.js'
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { fuelCapacity } from './arena.js'
import { solids, roof } from './map.js'

export const ammoLimits = { bullets: 500, missiles: 50 }
const rewards = { disc: 150, orb: 100, rover: 200, tank: 300 }
const colors = {
  coin: 0xffce3a,
  health: 0x51ff9c,
  fuel: 0x39e9ff,
  bullets: 0xff9c39,
  missiles: 0xe293ff,
}
const steel = new T.MeshStandardMaterial({ color: 0x536980, metalness: 0.64, roughness: 0.33 })
const frame = new T.MeshStandardMaterial({ color: 0x111e2a, metalness: 0.45 })
const gold = new T.MeshStandardMaterial({ color: 0xffac0a, metalness: 0.57, roughness: 0.24 })
const white = new T.MeshBasicMaterial({ color: 0xfff4cb, toneMapped: false })
function build(kind) {
  const pieces = new Map()
  const glow = new T.MeshBasicMaterial({ color: colors[kind], toneMapped: false })
  function add(m, geo, x, y, z, a = 0) {
    geo.rotateZ(a).translate(x, y, z)
    if (!pieces.has(m)) pieces.set(m, [])
    pieces.get(m).push(geo.index ? geo.toNonIndexed() : geo)
  }
  const box = (m, x, y, z, w, h, d, a) =>
    add(m, new RoundedBoxGeometry(w, h, d, 1, 0.034), x, y, z, a)
  if (kind === 'coin') {
    add(gold, new T.CylinderGeometry(0.48, 0.48, 0.13, 24).rotateX(Math.PI / 2), 0, 0, 0)
    for (const side of [-1, 1]) {
      add(glow, new T.TorusGeometry(0.415, 0.048, 6, 24), 0, 0, side * 0.075)
      if (lab) {
        const star = new T.Shape()
        for (let i = 0; i < 10; i++) {
          const a = (Math.PI * 2 * i) / 10,
            r = i % 2 ? 0.145 : 0.32
          star[i ? 'lineTo' : 'moveTo'](Math.sin(a) * r, Math.cos(a) * r)
        }
        star.closePath()
        add(
          white,
          new T.ExtrudeGeometry(star, { depth: 0.025, bevelEnabled: false }),
          0,
          0,
          side * 0.1,
        )
        continue
      }
      box(white, 0, 0.061, side * 0.09, 0.27, 0.27, 0.045, Math.PI / 4)
      box(glow, 0, -0.153, side * 0.09, 0.142, 0.142, 0.045, Math.PI / 4)
    }
  } else {
    box(frame, 0, 0, 0, 1.62, 1.43, 0.71)
    box(steel, 0, 0, 0, 1.38, 1.58, 0.67)
    for (const side of [-1, 1]) {
      box(glow, 0, side * 0.664, 0, 1.3, 0.08, 0.76)
      box(frame, 0, 0, side * 0.363, 1.29, 1.2, 0.082)
      for (const sign of [-1, 1]) {
        box(steel, side * 0.753, sign * 0.48, 0, 0.234, 0.43, 0.83)
        box(glow, side * 0.804, sign * 0.157, 0, 0.062, 0.222, 0.68)
      }
      const z = side * 0.43
      if (kind === 'health') {
        box(glow, 0, 0, z, 0.27, 0.91, 0.06)
        box(glow, 0, 0, z, 0.91, 0.27, 0.06)
      } else if (kind === 'fuel') {
        const bolt = new T.Shape()
        bolt.moveTo(0.09, 0.53)
        for (const [x, y] of [
          [-0.38, -0.065],
          [-0.054, -0.065],
          [-0.17, -0.53],
          [0.38, 0.072],
          [0.05, 0.072],
          [0.24, 0.53],
        ])
          bolt.lineTo(x * side, y)
        bolt.closePath()
        add(glow, new T.ExtrudeGeometry(bolt, { depth: 0.042, bevelEnabled: false }), 0, 0, z)
      } else if (kind === 'bullets') {
        for (const x of [-0.28, 0, 0.28]) {
          box(glow, x, -0.071, z, 0.188, 0.51, 0.06)
          box(glow, x, -0.407, z, 0.21, 0.082, 0.06)
          add(glow, new T.ConeGeometry(0.11, 0.24, 8), x, 0.298, z)
        }
      } else {
        box(glow, 0, 0.02, z, 0.305, 0.596, 0.06)
        add(glow, new T.ConeGeometry(0.162, 0.27, 10), 0, 0.422, z)
        for (const s of [-1, 1]) box(glow, s * 0.195, -0.218, z, 0.147, 0.376, 0.06, s * 0.51)
        box(white, 0, -0.414, z, 0.13, 0.168, 0.045)
      }
    }
  }
  const model = new T.Group()
  for (const [m, parts] of pieces) model.add(new T.Mesh(mergeGeometries(parts), m))
  return model
}

// The first bay is a safe practice route. A jetpack can reach the lower
// energy stop before the five-second tank runs dry on a vertical climb.
function layout() {
  const list = []
  const put = (kind, x, y) => list.push({ kind, x, y })
  const kinds = ['health', 'fuel', 'bullets', 'missiles']
  if (lab) {
    labSupplies(solids, put, kinds)
    return list
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i++)
      put('coin', side * (7 + i * 3.7), 2.55 + 1.4 * Math.sin((i * Math.PI) / 4))
    for (let i = 0; i < 4; i++) put('coin', side * (24 - i * 2), 9 + i * 2.35)
    put('fuel', side * 9, 37)
    put('bullets', side * 19, 20)
    put(side > 0 ? 'missiles' : 'health', side * 8, 21)
  }
  for (let i = -2; i <= 2; i++) {
    const x = i * 94
    kinds.forEach((kind, j) => put(kind, x + (j - 1.5) * 9, roof - 3.55))
  }
  for (const [i, p] of solids.slice(2).entries()) {
    const mid = (p.left + p.right) / 2
    for (let k = -2; k <= 2; k++) put('coin', mid + k * 4, p.top + 2.5 + 1.1 * Math.cos(k))
    if (p.top < 39) put(kinds[i % 4], mid, p.top + 10)
    if (p.bottom > 0) put(kinds[(i + 2) % 4], mid, p.bottom - 3.5)
  }
  return list
}

export function createSupplies(scene, ammo, onReward = () => {}) {
  const models = new Map()
  let score = 0,
    coins = 0,
    time = 0
  const items = layout().map(({ kind, x, y }, i) => {
    if (!models.has(kind)) models.set(kind, build(kind))
    const mesh = models.get(kind).clone()
    mesh.name = 'pickup-' + kind
    scene.add(mesh)
    mesh.position.set(x, y, 0)
    return { kind, x, y, mesh, phase: i * 0.75, wait: 0 }
  })
  let lastForm,
    lastKill = -10,
    checkpoint = 0,
    lastDamage = 0
  function kill(u, form) {
    const combo =
      lab &&
      ['walker', 'flight'].includes(form) &&
      ['walker', 'flight'].includes(lastForm) &&
      form !== lastForm &&
      time - lastKill <= 5
    lastForm = form
    lastKill = time
    const value = rewards[u.kind] * (combo ? 2 : 1)
    score += value
    onReward(u.x, u.y, (combo ? 'Switch ×2 +' : '+') + value, colors.coin, 'score')
  }
  function collect(item, sim) {
    const { kind, x, y } = item
    let label
    if (kind === 'coin') {
      coins++
      score += 25
      label = '+25'
    } else if (kind === 'health') {
      const gain = Math.min(40, 100 - sim.health)
      if (!gain) return
      sim.health += gain
      label = 'Repair +' + gain + '%'
    } else if (kind === 'fuel') {
      if (sim.fuel >= fuelCapacity - 1e-6) return
      const gain = Math.min(fuelCapacity - sim.fuel, (fuelCapacity * tuning.pickup) / 100)
      sim.fuel = lab ? sim.fuel + gain : fuelCapacity
      label = lab ? 'Energy +' + Math.ceil((100 * gain) / fuelCapacity) + '%' : 'Fuel full'
    } else {
      const gain = Math.min(ammoLimits[kind] - ammo[kind], kind === 'bullets' ? 150 : 15)
      if (!gain) return
      ammo[kind] += gain
      label = '+' + gain + ' ' + kind
    }
    item.wait = kind === 'coin' ? Infinity : 30
    item.mesh.visible = false
    onReward(x, y, label, colors[kind], kind)
  }
  function step(dt, sim) {
    time += dt
    if (lab && sim.health && sim.x + halfSpan >= [240, 601, 878, 1090, 1350, 1599][checkpoint]) {
      if (lastDamage === sim.damageTaken) {
        score += 500
        onReward(sim.x, sim.y + 4, 'Clean sector +500', colors.coin, 'score')
      }
      checkpoint++
      lastDamage = sim.damageTaken
    }
    const walking = sim.mode === 'walker' || sim.mode === 'climb'
    const cy = sim.y + (walking ? 2.6 : 0)
    for (const item of items) {
      if (item.wait > 0) {
        item.wait = Math.max(0, item.wait - dt)
        continue
      }
      // Ignore rotor clearance so neighboring lanes don't collect each
      // other's packs. Test circle against the body in the gameplay plane.
      if (!sim.health) continue
      const dx = Math.max(0, Math.abs(item.x - sim.x) - (walking ? 0.85 : 1.9))
      const dy = Math.max(0, Math.abs(item.y - cy) - (walking ? 2.6 : 0.78))
      const radius = item.kind === 'coin' ? 0.5 : 0.81
      if (dx * dx + dy * dy <= radius * radius) collect(item, sim)
    }
  }
  function render(sim) {
    for (const { x, y, mesh, kind, phase, wait } of items) {
      mesh.visible = !wait && Math.abs(x - sim.x) < 65 && Math.abs(y - sim.y) < 46
      if (!mesh.visible) continue
      mesh.position.y = y + 0.115 * Math.sin(time * 2.7 + phase)
      mesh.rotation.y = kind === 'coin' ? time * 2.36 + phase : 0.27 * Math.sin(time * 1.7 + phase)
    }
  }
  function reset() {
    lastForm = null
    lastKill = -10
    checkpoint = lastDamage = 0
    score = coins = time = 0
    for (const item of items) item.wait = 0
  }
  return {
    items,
    step,
    render,
    kill,
    reset,
    get score() {
      return score
    },
    get coins() {
      return coins
    },
  }
}

// Keep bursts in world space while the score text tracks its origin on
// screen. Both follow simulation time, including quarter-speed playback.
export function rewardEffects(scene, camera) {
  const active = []
  const circle = new T.RingGeometry(0.941, 1, 36)
  const glint = new T.OctahedronGeometry(1)
  const point = new T.Vector3()
  const layer = document.getElementById('rewards')
  function show(x, y, text, color, kind) {
    const label = document.createElement('span')
    label.textContent = text
    label.style.color = '#' + color.toString(16).padStart(6, '0')
    layer.append(label)
    const burst = new T.Group()
    burst.position.set(x, y, 1.4)
    scene.add(burst)
    const material = new T.MeshBasicMaterial({
      color,
      toneMapped: false,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
    })
    const ring = new T.Mesh(circle, material)
    burst.add(ring)
    for (let i = 0; i < 12; i++) {
      const star = new T.Mesh(glint, material)
      star.rotation.z = (i * Math.PI) / 6
      burst.add(star)
    }
    active.push({ burst, label, material, age: 0, large: kind !== 'coin' })
    const id = { coin: 'score', health: 'hp', missiles: 'missilesLeft' }[kind] ?? kind
    document.getElementById(id).animate(
      [
        { filter: 'brightness(3)', transform: 'scale(1.25)' },
        { filter: 'none', transform: 'scale(1)' },
      ],
      340,
    )
  }
  function remove(i) {
    const e = active.splice(i, 1)[0]
    e.material.dispose()
    scene.remove(e.burst)
    e.label.remove()
  }
  function render(dt) {
    for (let i = active.length - 1; i >= 0; i--) {
      const e = active[i],
        u = (e.age += dt) / (e.large ? 1.12 : 0.8)
      if (u >= 1) {
        remove(i)
        continue
      }
      const t = 1 - (1 - u) ** 4
      e.burst.quaternion.copy(camera.quaternion)
      e.material.opacity = (1 - u) ** 2
      e.burst.children[0].scale.setScalar(t * (e.large ? 2.65 : 1.54))
      e.burst.children.forEach((star, j) => {
        if (!j) return
        const r = t * (j % 2 ? 1.66 : 2.27) * (e.large ? 1.4 : 1)
        star.position.set(r * Math.cos(star.rotation.z), r * Math.sin(star.rotation.z), 0)
        star.scale.set(0.31 * (1 - u), 0.061, 0.061)
      })
      point.copy(e.burst.position).project(camera)
      const x = ((point.x + 1) * innerWidth) / 2,
        y = ((1 - point.y) * innerHeight) / 2
      e.label.style.transform =
        'translate(' +
        x +
        'px,' +
        (y - 19 - 54 * t) +
        'px) translate(-50%,-50%) scale(' +
        (1 + 0.34 * Math.sin(t * Math.PI)) +
        ')'
      e.label.style.opacity = String(Math.min(1, (1 - u) * 4))
    }
  }
  return {
    show,
    render,
    reset() {
      while (active.length) remove(0)
    },
  }
}
