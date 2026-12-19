import { lab, theme } from './lab-layout.js'
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const metal = (color) => new T.MeshStandardMaterial({ color, metalness: 0.49, roughness: 0.36 })
const light = (color) => new T.MeshBasicMaterial({ color, toneMapped: false })
const red = metal(theme?.paint ?? 0xd72a36),
  white = metal(theme?.edge ?? 0xe8dfce),
  dark = metal(theme?.trim ?? 0x17212d),
  gray = metal(0x657885),
  rubber = metal(0x090f19),
  gold = metal(0xffa422),
  lens = light(theme?.enemy ?? 0xff253b),
  hot = light(0xffed9c)
function add(p, o, x = 0, y = 0, z = 0) {
  p.add(o)
  o.position.set(x, y, z)
  return o
}
const group = (p, ...xyz) => add(p, new T.Group(), ...xyz)
const box = (p, m, x, y, z, w, h, d, r = 0.025) =>
  add(p, new T.Mesh(new RoundedBoxGeometry(w, h, d, 1, r), m), x, y, z)
function cyl(p, m, x, y, z, r, len, axis = 'y', end = r) {
  const c = add(p, new T.Mesh(new T.CylinderGeometry(r, end, len, 24), m), x, y, z)
  if (axis === 'x') c.rotation.z = Math.PI / 2
  if (axis === 'z') c.rotation.x = Math.PI / 2
  return c
}
function eye(p, x, y, z, s, size) {
  const hub = group(p, x, y, z)
  hub.scale.setScalar(size)
  for (const [offset, r, m] of [
    [0, 0.29, dark],
    [0.04, 0.23, white],
    [0.075, 0.18, rubber],
    [0.11, 0.128, lens],
    [0.15, 0.066, hot],
  ])
    cyl(hub, m, 0, 0, s * offset, r, 0.045, 'z')
}
// Keep each rotor at the root so batching preserves its own motor pivot.
function quadcopter(root) {
  const frame = group(root)
  box(frame, dark, 0, 0, 0, 1.24, 0.46, 0.84, 0.16)
  box(frame, red, -0.06, 0.19, 0, 1.13, 0.28, 0.9, 0.11)
  box(frame, white, -0.09, 0.34, 0, 0.76, 0.07, 0.5)
  box(frame, rubber, 0.57, 0.07, 0, 0.18, 0.29, 0.74, 0.08)
  box(frame, lens, 0.67, 0.09, 0, 0.04, 0.105, 0.6)
  const camera = group(frame, 0.29, -0.34, 0)
  cyl(camera, gray, 0, 0, 0, 0.24, 0.43, 'z')
  cyl(camera, rubber, 0.14, 0, 0, 0.18, 0.29, 'x')
  cyl(camera, hot, 0.3, 0, 0, 0.105, 0.04, 'x')
  for (const s of [-1, 1]) {
    eye(frame, 0.28, 0.03, s * 0.45, s, 0.72)
    for (let i = 0; i < 3; i++)
      box(frame, rubber, -0.4 + i * 0.13, 0.1, s * 0.45, 0.06, 0.19, 0.035)
    box(frame, dark, -0.06, -0.55, s * 0.43, 1.1, 0.075, 0.085)
    for (const d of [-1, 1]) {
      box(frame, gray, d * 0.35, -0.34, s * 0.41, 0.08, 0.42, 0.09).rotation.z = d * 0.36
      const x = d * 0.99, z = s * 0.79
      box(frame, dark, x * 0.6, 0.12, z * 0.6, 1.07, 0.14, 0.17).rotation.y = -d * s * 0.67
      cyl(frame, rubber, x, 0.18, z, 0.18, 0.34)
      cyl(frame, red, x, 0.22, z, 0.19, 0.16)
      cyl(frame, d > 0 ? lens : hot, x, 0.06, z, 0.184, 0.055)
      cyl(frame, gray, x, 0.37, z, 0.1, 0.13)
      const rotor = group(root, x, 0.45, z)
      rotor.name = 'propeller'
      rotor.userData.spin = d * s
      cyl(rotor, gold, 0, 0, 0, 0.09, 0.1)
      for (const end of [-1, 1]) {
        box(rotor, rubber, end * 0.34, 0, 0, 0.63, 0.036, 0.106).rotation.x = end * 0.17
        box(rotor, white, end * 0.64, 0, 0, 0.09, 0.04, 0.11)
      }
    }
  }
}

function drone(root) {
  const core = group(root)
  add(core, new T.Mesh(new T.SphereGeometry(0.77, 28, 18), dark))
  cyl(core, gray, 0, 0, 0, 0.789, 0.15)
  const crown = group(root)
  crown.name = 'crown'
  for (const s of [-1, 1]) {
    cyl(crown, red, 0, s * 0.732, 0, 0.345, 0.092)
    cyl(crown, rubber, 0, s * 0.802, 0, 0.24, 0.067)
    cyl(crown, hot, 0, s * 0.839, 0, 0.158, 0.02)
    for (let i = 0; i < 8; i++) {
      const section = group(crown)
      section.rotation.y = (i * Math.PI) / 4
      const patch = new T.SphereGeometry(
        0.827,
        9,
        7,
        0.033,
        Math.PI / 4 - 0.066,
        s > 0 ? 0.46 : Math.PI - 1.42,
        0.96,
      )
      add(section, new T.Mesh(patch, i % 4 === 0 ? red : white))
      const stud = group(section, 0.66, s * 0.401, 0.274)
      stud.rotation.y = -Math.PI / 8
      stud.rotation.z = s * 0.54
      cyl(stud, dark, 0.042, 0, 0, 0.093, 0.058, 'x')
      cyl(stud, i % 2 ? gold : gray, 0.079, 0, 0, 0.052, 0.023, 'x')
    }
    const optic = group(root, 0, 0, s * 0.74)
    eye(optic, 0, 0, 0, s, 1.24)
    for (let i = -1; i <= 1; i++) box(core, lens, s * 0.79, 0.01, i * 0.13, 0.054, 0.055, 0.082)
  }
}
function disk(root) {
  const base = group(root)
  cyl(base, rubber, 0, -0.31, 0, 1.03, 0.302)
  cyl(base, gray, 0, -0.165, 0, 1.14, 0.155)
  cyl(base, dark, 0, -0.035, 0, 1.17, 0.185)
  cyl(base, red, 0, 0.145, 0, 1.025, 0.204, 'y', 1.16)
  const turret = group(root)
  turret.name = 'crown'
  cyl(turret, white, 0, 0.25, 0, 0.864, 0.112)
  cyl(turret, dark, 0, 0.347, 0, 0.495, 0.117)
  cyl(turret, red, 0, 0.45, 0, 0.405, 0.13)
  cyl(turret, hot, 0, 0.525, 0, 0.26, 0.035)
  for (let i = 0; i < 16; i++) {
    const inset = group(base)
    inset.rotation.y = (i * Math.PI) / 8
    box(inset, i % 4 ? gray : lens, 1.16, -0.04, 0, 0.046, 0.088, 0.245)
    box(inset, dark, 0.981, 0.21, 0, 0.185, 0.11, 0.042).rotation.z = -0.55
  }
  for (const s of [-1, 1]) eye(group(root), 0, 0.041, s * 1.127, s, 0.87)
}
function vehicle(root, tank) {
  const chassis = group(root)
  box(chassis, dark, 0, -0.145, 0, 2.45, 0.55, 1.14, 0.12)
  box(chassis, tank ? red : gold, 0, 0.125, 0, 2.49, 0.45, 1.28, 0.145)
  box(chassis, white, 0.023, 0.322, 0, 2.09, 0.127, 1.1)
  const tower = group(root, 0, 0.365)
  tower.name = 'tower'
  cyl(tower, dark, 0, 0.04, 0, 0.553, 0.119)
  box(tower, tank ? red : dark, 0, 0.254, 0, tank ? 1.42 : 0.93, 0.412, 0.868, 0.11)
  box(tower, gray, 0, 0.463, 0, 0.77, 0.077, 0.66)
  box(tower, rubber, 0.464, 0.27, 0, 0.123, 0.165, 0.621)
  box(tower, lens, 0.53, 0.27, 0, 0.03, 0.062, 0.48)
  if (tank) {
    cyl(tower, dark, 0.98, 0.254, 0, 0.13, 0.83, 'x')
    cyl(tower, gray, 1.416, 0.254, 0, 0.155, 0.278, 'x')
    cyl(tower, gold, 1.521, 0.254, 0, 0.164, 0.061, 'x')
    cyl(tower, rubber, 1.561, 0.254, 0, 0.092, 0.022, 'x')
  } else {
    cyl(tower, gray, -0.29, 0.683, -0.216, 0.028, 0.52)
    cyl(tower, lens, -0.29, 0.964, -0.216, 0.053, 0.104)
  }
  for (const s of [-1, 1]) {
    eye(tower, 0, 0.25, s * 0.444, s, 0.747)
    box(chassis, hot, 1.239, 0.12, s * 0.403, 0.048, 0.095, 0.22)
    for (let i = 0; i < 5; i++)
      box(chassis, dark, -0.97 + i * 0.137, 0.216, s * 0.644, 0.063, 0.17, 0.034).rotation.z = -0.35
    const axle = group(root, 0, -0.42, s * 0.665)
    if (tank) {
      box(axle, rubber, 0, 0, 0, 2.735, 0.784, 0.412, 0.195)
      box(axle, gray, 0, 0, 0.2 * s, 2.45, 0.546, 0.048, 0.08)
      for (let i = -6; i <= 6; i++)
        for (const h of [-1, 1]) box(axle, dark, i * 0.19, 0.384 * h, 0, 0.139, 0.072, 0.433)
      box(axle, red, 0, 0.486, 0, 2.725, 0.115, 0.49)
    }
    for (const x of tank ? [-0.95, -0.32, 0.32, 0.95] : [-0.855, 0.855]) {
      const wheel = group(root, x, tank ? -0.42 : -0.37, s * (tank ? 0.89 : 0.65))
      wheel.name = 'wheel'
      const r = tank ? 0.294 : 0.47
      cyl(wheel, rubber, 0, 0, 0, r, tank ? 0.092 : 0.423, 'z')
      const hub = s * (tank ? 0.06 : 0.224)
      cyl(wheel, gray, 0, 0, hub, r * 0.69, 0.059, 'z')
      cyl(wheel, dark, 0, 0, hub + 0.034 * s, r * 0.47, 0.065, 'z')
      cyl(wheel, tank ? gold : red, 0, 0, hub + 0.057 * s, r * 0.245, 0.081, 'z')
      for (let i = 0; i < 12; i++) {
        const spoke = group(wheel)
        spoke.rotation.z = (i * Math.PI) / 6
        if (!tank) box(spoke, dark, 0, r, 0, 0.145, 0.074, 0.438)
        if (i % 2 === 0) cyl(spoke, white, 0, r * 0.56, hub + s * 0.041, 0.021, 0.025, 'z')
      }
    }
  }
}

// Preserve the shapes of individual plates before batching for rendering.
// A shattered drone releases separate curved panels, not its entire shell.
const fragments = new WeakMap()
export function armorFragments(art) {
  const pieces = []
  for (const assembly of art.children) {
    for (const part of assembly.children) {
      // Lab tanks add lights and flak pods after batching. Only registered
      // armor meshes have individual pieces to eject.
      const shards = fragments.get(part.geometry)
      if (!shards) continue
      for (const fragment of shards) {
        pieces.push({ part, ...fragment })
      }
    }
  }
  return pieces.sort((a, b) => b.size - a.size).slice(0, 14)
}

// Batch fixed details within each moving assembly. Keep the wheels,
// optics and armor separate so the same meshes can break away on impact.
// Scene-specific armor and sensors are batched with the breakable parts.
function fitLabKit(root, kind) {
  const kit = group(root)
  const y = kind === 'disc' ? 0.32 : 0.55
  for (const side of [-1, 1]) {
    if (lab === 1) {
      const wing = box(kit, red, side * 0.78, y + 0.17, 0, 0.38, 0.1, 1.28)
      wing.rotation.z = side * 0.23
      box(kit, white, side * 0.91, y + 0.27, 0.52, 0.1, 0.37, 0.28)
      box(kit, lens, side * 0.91, y + 0.44, 0.52, 0.1, 0.05, 0.24)
    } else if (lab === 2) {
      cyl(kit, dark, side * 0.72, y, 0, 0.18, 0.72)
      cyl(kit, gold, side * 0.72, y + 0.13, 0, 0.188, 0.1)
      cyl(kit, lens, side * 0.72, y + 0.36, 0, 0.123, 0.06)
    } else if (lab === 3) {
      box(kit, dark, side * 0.52, y + 0.31, 0.55, 0.32, 0.31, 0.3)
      box(kit, lens, side * 0.52, y + 0.32, 0.71, 0.24, 0.07, 0.04)
      cyl(kit, gray, side * 0.51, y + 0.58, 0, 0.027, 0.56)
      cyl(kit, lens, side * 0.51, y + 0.86, 0, 0.05, 0.08)
    } else {
      box(kit, white, side * 0.68, y + 0.16, 0.38, 0.27, 0.64, 0.45, 0.07).rotation.z = -side * 0.32
      box(kit, lens, side * 0.67, y + 0.15, 0.62, 0.06, 0.4, 0.03).rotation.z = -side * 0.32
    }
  }
}
function make(kind) {
  const root = new T.Group()
  if (kind === 'orb') lab ? quadcopter(root) : drone(root)
  else if (kind === 'disc') disk(root)
  else vehicle(root, kind === 'tank')
  if (lab && kind !== 'orb') fitLabKit(root, kind)
  for (const piece of root.children) {
    const batches = new Map()
    piece.updateMatrixWorld(true)
    const inverse = piece.matrixWorld.clone().invert()
    piece.traverse((o) => {
      if (!o.isMesh) return
      const geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()
      geo.applyMatrix4(new T.Matrix4().multiplyMatrices(inverse, o.matrixWorld))
      if (!batches.has(o.material)) batches.set(o.material, [])
      batches.get(o.material).push(geo)
      o.geometry.dispose()
    })
    piece.clear()
    for (const [material, geos] of batches) {
      const mesh = new T.Mesh(mergeGeometries(geos), material)
      piece.add(mesh)
      const shards = []
      for (const geo of geos) {
        geo.computeBoundingSphere()
        const { center, radius } = geo.boundingSphere
        if (radius < 0.095 || radius > 0.78) {
          geo.dispose()
          continue
        }
        const offset = center.clone()
        geo.translate(-offset.x, -offset.y, -offset.z)
        shards.push({ geometry: geo, offset, size: radius })
      }
      fragments.set(mesh.geometry, shards)
    }
  }
  return root
}
const templates = new Map()
export function targetModel(kind) {
  if (!templates.has(kind)) templates.set(kind, make(kind))
  return templates.get(kind).clone()
}
