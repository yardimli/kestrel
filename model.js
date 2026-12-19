import * as T from 'three'
import { rotorExtensionStart } from './rotor.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

// Model coordinates: +X points toward the nose, +Y is up and the two
// sides sit at opposite Z offsets. Rotations are in radians.
const pi = Math.PI,
  half = pi / 2
const metal = (color, metalness = 0.35, roughness = 0.32) =>
  new T.MeshStandardMaterial({ color, metalness, roughness })
const shell = metal(0xf4f3ed),
  edge = metal(0x9faeb5),
  joint = metal(0x17232d, 0.65),
  rubber = metal(0x0a1017, 0.05, 0.8)
const teal = metal(0x095368, 0.48),
  orange = metal(0xfa4604, 0.28),
  steel = metal(0x708694, 0.8),
  glass = metal(0x05435b, 0.52, 0.18)
const light = new T.MeshStandardMaterial({
  color: 0xaaffff,
  emissive: 0x05eaff,
  emissiveIntensity: 2,
})

// A group acts as a pivot. Moving it carries all attached parts along.
export function group(parent, x = 0, y = 0, z = 0) {
  const g = new T.Group()
  parent.add(g)
  g.position.set(x, y, z)
  return g
}

// Attach a visible part at a position relative to its parent pivot.
export function mesh(p, geo, m, x = 0, y = 0, z = 0) {
  const a = new T.Mesh(geo, m)
  a.position.set(x, y, z)
  p.add(a)
  a.castShadow = a.receiveShadow = true
  return a
}

// Rounded armor block. Dimensions follow the local X, Y and Z axes.
function box(p, m, x, y, z, l, h, w, r = 0.04) {
  return mesh(p, new RoundedBoxGeometry(l, h, w, 2, r), m, x, y, z)
}

// Three.js cylinders start on Y. Rotate onto the requested axle and
// optionally use a different radius at the other end for a tapered part.
function cyl(p, m, x, y, z, r, h, axis = 'z', r2 = r) {
  const a = mesh(p, new T.CylinderGeometry(r, r2, h, 32), m, x, y, z)
  if (axis === 'z') a.rotation.x = half
  if (axis === 'x') a.rotation.z = -half
  return a
}
// Octagonal cross sections along each panel's local length: x, mid-height, half-height, half-width.
function panel(p, m, sections) {
  const verts = [],
    idx = []
  const ring = [
    [1, 0.58],
    [0.66, 1],
    [-0.61, 1],
    [-1, 0.58],
    [-1, -0.58],
    [-0.61, -1],
    [0.66, -1],
    [1, -0.58],
  ]
  for (const [x, y, h, w] of sections)
    for (const [dy, dz] of ring) verts.push(x, y + h * dy, w * dz)
  const end = 8 * (sections.length - 1)
  for (let i = 0; i < end; i++) {
    const j = i % 8 === 7 ? i - 7 : i + 1
    idx.push(i, j, i + 8, j, j + 8, i + 8)
  }
  for (let i = 1; i < 7; i++) idx.push(0, i + 1, i, end, end + i, end + i + 1)
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(verts, 3))
  g.setIndex(idx)
  const geo = g.toNonIndexed()
  geo.computeVertexNormals()
  g.dispose()
  return mesh(p, geo, m)
}

// Layer concentric cylinders on the outside of a joint. The side sign s
// mirrors their offsets without stretching the circular bearing.
function disc(p, s, x, y, z, r) {
  cyl(p, rubber, x, y, s * z, r, 0.13).name = 'bearing'
  cyl(p, steel, x, y, s * (z + 0.07), r * 0.81, 0.04)
  cyl(p, joint, x, y, s * (z + 0.095), r * 0.65, 0.025)
  cyl(p, edge, x, y, s * (z + 0.115), r * 0.33, 0.02)
}

// Draw the shoulder number once per side and face it outwards.
function badge(p, s) {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 160
  const ctx = c.getContext('2d')
  ctx.fillStyle = 'white'
  ctx.font = 'bold 135px Arial'
  ctx.textAlign = 'center'
  ctx.fillText('07', 128, 130)
  const a = mesh(
    p,
    new T.PlaneGeometry(0.46, 0.28),
    new T.MeshBasicMaterial({ map: new T.CanvasTexture(c), transparent: true }),
    0,
    0.035,
    s * 0.377,
  )
  if (s < 0) a.rotation.y = pi
  a.castShadow = false
}

// Build one gear bay and return its animation function. As deployment
// goes from 0 to 1 the door opens, clears the strut and closes again.
function wheel(parent, x, y, z, r) {
  const bay = group(parent, x, y, z),
    leg = group(bay)
  cyl(leg, steel, 0, -0.24, 0, 0.057, 0.5, 'y')
  cyl(leg, edge, 0, -0.12, 0, 0.088, 0.26, 'y')
  cyl(leg, rubber, 0, -0.51, 0, r, 0.155).name = 'tire'
  for (const s of [-1, 1]) {
    cyl(leg, steel, 0, -0.51, s * 0.08, r * 0.65, 0.03)
    cyl(leg, edge, 0, -0.51, s * 0.1, r * 0.31, 0.02)
  }
  const door = box(bay, shell, 0.14, -0.05, -0.14, 0.56, 0.04, 0.19)
  return (t) => {
    bay.visible = t > 0
    leg.rotation.z = (1 - t) * half * (x > 0 ? -1 : 1)
    leg.position.y = (1 - t) * 0.22
    door.rotation.x = 1.48 * Math.sin(pi * t)
    door.position.y = 0.02 - 0.13 * Math.sin(pi * t)
  }
}
// The rotor and both turbines ride one rigid dorsal rack. Its local Y
// points out of the walker's back and up from the helicopter roof.
function telescopicRotor(rack) {
  // Counter-rotate the carrier on descent so the disc stays clear of the helmet.
  const carrier = group(rack)
  const slide = group(carrier)
  const rail = cyl(carrier, steel, 0, 0, 0, 0.065, 1, 'y')
  const mast = group(slide, 0, -0.145, 0)
  mast.name = 'rotorBase'
  box(mast, teal, 0, -0.05, 0, 0.812, 0.217, 0.299, 0.052)
  for (const s of [-1, 1]) {
    box(mast, steel, 0, 0.045, s * 0.144, 0.8, 0.059, 0.026, 0.01)
    box(mast, rubber, s * 0.313, 0.058, 0, 0.115, 0.017, 0.253, 0.006)
  }
  cyl(mast, joint, 0, 0.066, 0, 0.122, 0.148, 'y', 0.146)
  cyl(mast, orange, 0, 0.145, 0, 0.124, 0.025, 'y')
  cyl(mast, steel, 0, 0.168, 0, 0.107, 0.028, 'y')
  // Nested piston shells overlap throughout travel, including at full lift.
  const outer = group(mast),
    inner = group(mast)
  cyl(outer, steel, 0, 0, 0, 0.084, 0.31, 'y')
  cyl(outer, joint, 0, 0.148, 0, 0.094, 0.034, 'y')
  cyl(inner, edge, 0, 0, 0, 0.061, 0.31, 'y')
  cyl(inner, teal, 0, 0.146, 0, 0.072, 0.033, 'y')
  const hub = group(mast)
  hub.name = 'rotorHead'
  cyl(hub, edge, 0, -0.131, 0, 0.043, 0.261, 'y')
  cyl(hub, joint, 0, -0.21, 0, 0.105, 0.034, 'y')
  cyl(hub, steel, 0, 0, 0, 0.095, 0.108, 'y')
  box(hub, joint, 0, 0, 0, 0.66, 0.067, 0.132, 0.015)
  cyl(hub, edge, 0, 0.057, 0, 0.061, 0.027, 'y')
  cyl(hub, teal, 0, 0.075, 0, 0.042, 0.017, 'y')
  const stages = [],
    hinges = []
  for (const side of [-1, 1]) {
    const arm = group(hub)
    arm.rotation.y = side < 0 ? pi : 0
    box(arm, steel, 0.085, -0.21, 0, 0.178, 0.026, 0.059, 0.008)
    cyl(arm, steel, 0.161, -0.102, 0, 0.015, 0.21, 'y').rotation.z = -0.17
    box(arm, steel, 0.21, 0.036, 0, 0.19, 0.047, 0.154, 0.013)
    cyl(arm, joint, 0.162, 0.066, 0, 0.03, 0.034, 'y')
    // The axle runs across the blade. Both blades point down when nested.
    const hinge = group(arm, 0.313)
    hinge.name = 'bladeHinge'
    hinges.push(hinge)
    cyl(hinge, steel, 0, 0, 0, 0.053, 0.31)
    for (const s of [-1, 1]) {
      cyl(hinge, orange, 0, 0, s * 0.155, 0.039, 0.016)
      cyl(hinge, joint, 0, 0, s * 0.166, 0.02, 0.008)
    }
    let parent = hinge
    for (let i = 0; i < 6; i++) {
      const sleeve = group(parent)
      sleeve.name = 'bladeSleeve'
      const h = 0.033 - i * 0.0043,
        w = 0.134 - i * 0.009
      const end = i === 5 ? 0.494 : 0.59
      panel(sleeve, i === 0 ? teal : joint, [
        [0, 0, h, w * 0.79],
        [0.091, 0, h, w],
        [end, 0, h, w * 0.96],
      ])
      if (i < 5) box(sleeve, steel, 0.574, 0, 0, 0.023, h * 2 + 0.005, w * 1.97, 0.003)
      else
        panel(sleeve, orange, [
          [0.494, 0, h, w * 0.96],
          [0.59, 0, h * 0.8, w * 0.75],
        ])
      if (i) stages.push({ sleeve, i })
      parent = sleeve
    }
  }
  return {
    hub,
    update(t, hold = 0) {
      carrier.rotation.z = -rack.rotation.z * hold
      const travel = 0.98 * hold * Math.sin(rack.rotation.z)
      rail.visible = travel > 0.01
      rail.position.y = travel / 2
      rail.scale.y = Math.max(0.001, travel)
      slide.position.y = travel

      // Each stage starts when the previous one clears it. The mast rises
      // first, then the hinges swing out and the nested sleeves slide apart.
      const lift = ease((t - 0.423) / 0.208)
      const unfold = ease((t - 0.631) / 0.13)
      outer.position.y = 0.006 + 0.21 * lift
      inner.position.y = 0.036 + 0.405 * lift
      hub.position.y = 0.244 + 0.576 * lift
      for (const hinge of hinges) hinge.rotation.z = -half * (1 - unfold)
      for (const { sleeve, i } of stages) {
        const amount = ease((t - flightTiming.extensionStart - (i - 1) * 0.037) / 0.091)
        sleeve.position.x = 0.52 * amount
        sleeve.visible = amount > 0
      }
    },
  }
}

// The two halves of the tailplane fold flat against the thigh armor.
function tailplane(thigh, s) {
  const length = 0.545
  const hinge = group(thigh, 1.04, -0.015, s * 0.246)
  const wing = group(hinge)
  wing.name = 'tailplane'
  const span = group(wing)
  span.rotation.y = -s * half
  panel(span, teal, [
    [0, 0, 0.048, 0.156],
    [0.23, 0, 0.038, 0.143],
    [length, 0, 0.024, 0.101],
  ])
  const tip = group(wing, 0, 0, s * length)
  // Local +Y on the straightened leg points down in aircraft coordinates.
  panel(tip, joint, [
    [-0.147, 0, 0.019, 0.022],
    [0.068, -0.156, 0.171, 0.022],
    [0.226, -0.156, 0.165, 0.022],
  ])
  panel(tip, shell, [
    [-0.147, 0, 0.018, 0.023],
    [-0.03, 0.108, 0.12, 0.023],
    [0.183, 0.109, 0.118, 0.023],
    [0.226, 0, 0.009, 0.023],
  ])
  box(tip, orange, 0.14, -0.312, 0, 0.17, 0.032, 0.048, 0.006)
  return (t) => {
    const extend = ease((t - 0.657) / 0.175)
    hinge.position.x = 1.04 + 0.2 * extend
    hinge.position.z = s * (0.303 + 0.048 * ease((t - 0.585) / 0.073) - 0.115 * extend)
    wing.rotation.y = -s * half * (1 - extend)
    tip.rotation.y = s * half * (1 - ease((t - 0.715) / 0.14))
    tip.position.x = 0.042 * (1 - extend)
  }
}

// For a timed movement, ease((t - start) / duration) holds at zero,
// accelerates and decelerates, then holds at one. mix interpolates endpoints.
export const clamp = (x) => Math.min(1, Math.max(0, x))
function ease(x) {
  x = clamp(x)
  return x * x * (3 - 2 * x)
}
const mix = T.MathUtils.lerp
// The left boot carries the stabilizer. The right ankle carries four
// separately hinged blades that nest along the outer face of the calf.
function tailHardware(shin, side) {
  if (side < 0) {
    const fin = group(shin, 1.17, 0, -0.222)
    fin.name = 'stabilizer'
    panel(fin, shell, [
      [-0.87, 0.11, 0.112, 0.046],
      [-0.47, 0.058, 0.168, 0.069],
      [0, 0, 0.212, 0.081],
      [0.156, 0, 0.096, 0.052],
    ])
    panel(fin, orange, [
      [-0.93, 0.131, 0.11, 0.05],
      [-0.729, 0.094, 0.136, 0.064],
    ])
    panel(fin, teal, [
      [-0.704, 0.066, 0.032, 0.068],
      [-0.32, 0.013, 0.047, 0.081],
      [0.04, -0.03, 0.046, 0.092],
    ])
    disc(fin, -1, 0, 0, 0.07, 0.123)
    return {
      update(t) {
        const rise = ease((t - 0.605) / 0.217)
        fin.rotation.z = 1.98 * rise
        fin.position.z = -0.222 + 0.229 * rise
        fin.position.x = 1.17 + 0.185 * rise
      },
    }
  }
  const hub = group(shin, 1.175, 0, 0.238)
  cyl(hub, steel, 0, 0, 0, 0.105, 0.22)
  const carrier = group(hub, 0, 0, 0.074)
  carrier.name = 'tailRotor'
  const leaves = []
  for (let i = 0; i < 4; i++) {
    const blade = group(carrier, 0, 0, i * 0.023)
    panel(blade, joint, [
      [0, 0, 0.04, 0.012],
      [0.13, 0, 0.055, 0.012],
      [0.404, 0, 0.048, 0.011],
    ])
    panel(blade, orange, [
      [0.404, 0, 0.049, 0.011],
      [0.511, 0, 0.039, 0.011],
    ])
    leaves.push(blade)
  }
  disc(carrier, 1, 0, 0, 0.111, 0.138)
  cyl(carrier, orange, 0, 0, 0.235, 0.052, 0.021)
  return {
    spin(angle) {
      carrier.rotation.z = angle * 2
    },
    update(t) {
      const slide = ease((t - 0.61) / 0.12),
        spread = ease((t - 0.73) / 0.17)
      hub.position.set(1.175 + 0.156 * slide, 0, 0.238 + 0.047 * slide)
      leaves.forEach((b, i) => (b.rotation.z = pi + (i - 1.5) * mix(0.082, half, spread)))
    },
  }
}

// Both engines retain their length, exhaust nozzles and intake fans throughout.
function turbine(rack, s) {
  const pod = group(rack)
  pod.name = 'turbine'
  // Twin mounting saddles connect the pods to the unscaled torso frame.
  const saddle = group(pod)
  box(saddle, joint, 0, -0.201, 0, 0.46, 0.144, 0.16)
  box(saddle, steel, 0, -0.278, 0, 0.278, 0.121, 0.105)
  const carriage = group(saddle)
  box(carriage, teal, 0, -0.34, 0, 0.24, 0.246, 0.102)
  box(carriage, steel, 0, -0.475, 0, 0.32, 0.081, 0.17)
  cyl(pod, joint, 0, 0, 0, 0.17, 0.941, 'x')
  cyl(pod, shell, -0.065, 0, 0, 0.193, 0.571, 'x', 0.169)
  cyl(pod, teal, 0.264, 0, 0, 0.205, 0.192, 'x', 0.19)
  cyl(pod, orange, 0.355, 0, 0, 0.21, 0.039, 'x')
  // Recessed fan, dark intake throat and a raised metal lip.
  cyl(pod, rubber, 0.392, 0, 0, 0.203, 0.071, 'x')
  const rim = mesh(pod, new T.TorusGeometry(0.19, 0.023, 10, 40), steel, 0.444)
  rim.rotation.y = half
  cyl(pod, rubber, 0.473, 0, 0, 0.168, 0.014, 'x')
  for (let i = 0; i < 12; i++) {
    const vane = group(pod, 0.482)
    vane.rotation.x = (i * pi) / 6
    box(vane, steel, 0, 0.093, 0, 0.014, 0.115, 0.019, 0.004).rotation.x = 0.34
  }
  cyl(pod, edge, 0.49, 0, 0, 0.025, 0.068, 'x', 0.063)
  for (const x of [-0.354, -0.415, -0.476]) cyl(pod, steel, x, 0, 0, 0.171, 0.034, 'x', 0.161)
  cyl(pod, rubber, -0.508, 0, 0, 0.146, 0.051, 'x')
  cyl(pod, teal, -0.537, 0, 0, 0.114, 0.016, 'x')
  cyl(pod, light, -0.55, 0, 0, 0.057, 0.013, 'x')
  for (let k = 0; k < 4; k++)
    box(pod, joint, -0.24 + 0.067 * k, 0, s * 0.178, 0.031, 0.102, 0.021, 0.005)
  return (f) => {
    pod.position.z = s * mix(0.389, 0.415, f)
    carriage.position.y = 0.204 * f - 0.113 * Math.sin(pi * f)
  }
}

// World heights refer to the pelvis pivot. Add the boot offset to the
// leg length so a straight leg reaches the pad at full extension.
const ankleHeight = 0.28
const straightHeight = 2.36 + ankleHeight
const restHeight = ankleHeight + 2.36 * Math.cos(0.105)
const liftoff = 0.28,
  touchdown = 0.18,
  hover = 3.87

// Return progress counts down. Finish unfolding the legs before stowing the rotor.
export const flightTiming = {
  extensionStart: rotorExtensionStart,
  retractStart: 0.65,
  climbSeconds: 1.55,
  spinCatch: 0.135,
  climbPeak: 0.72,
  fallSeconds: 2.03,
  bodyStart: 0.82,
  bodyEnd: 0.4,
  rotorEnd: 0.215,
  returnSeconds: 2.46,
}

// Separate vertical motion from the mechanical pose. On return, progress
// counts down from 1, but the body waits through the initial climb. The
// remapped t lets the legs unfold in time to absorb the landing.
function jump(progress, returning, climb) {
  let t = progress,
    height = restHeight
  if (returning) {
    const { bodyStart, bodyEnd } = flightTiming
    t =
      liftoff * clamp(progress / bodyEnd) +
      (1 - liftoff) * clamp((progress - bodyEnd) / (bodyStart - bodyEnd))
    // Build height with the aircraft still intact. Bleed off a little
    // altitude during unfolding, then accelerate when the rotor stops.
    const peak = hover + 1.62
    const release = peak - 0.55
    if (progress >= bodyStart) {
      height = mix(hover, peak, ease((1 - progress) / (1 - bodyStart)))
    } else if (progress > bodyEnd) {
      const approach = (bodyStart - progress) / (bodyStart - bodyEnd)
      height = peak - (peak - release) * approach ** 3
    } else if (progress >= touchdown) {
      // Match the approach velocity at rotor cutoff to avoid a pause.
      const fall = (bodyEnd - progress) / (bodyEnd - touchdown)
      const carry = (3 * (peak - release) * (bodyEnd - touchdown)) / (bodyStart - bodyEnd)
      height = release - carry * fall - (release - straightHeight - carry) * fall ** 2
    } else if (progress >= 0.113) {
      const compression = (touchdown - progress) / (touchdown - 0.113)
      height = straightHeight - 0.59 * (2 * compression - compression ** 2)
    } else height = mix(restHeight, straightHeight - 0.59, ease(progress / 0.113))
  } else if (t <= 0.17) {
    height = restHeight - 0.72 * ease(t / 0.17)
  } else if (t <= liftoff) {
    const drive = (t - 0.17) / (liftoff - 0.17)
    height = mix(restHeight - 0.72, straightHeight, drive * drive)
  } else {
    const apex = 5.02
    const rise = clamp((t - liftoff) / 0.32)
    height = mix(straightHeight, apex, 1 - (1 - rise) ** 2)
    // Scaling both parts of the dip without changing their duration
    // reduces the fall distance and vertical speed by the same amount.
    const fallScale = 0.8
    const assemblyDrop = 3.19 * fallScale
    const catchDrop = 0.82 * fallScale
    const lowPoint = apex - assemblyDrop - catchDrop
    height -= assemblyDrop * clamp((t - 0.6) / 0.4) ** 2
    // Keep downward velocity through the last transformation frame. Rotor lift
    // arrests the fall, then raises the craft from just above the platform.
    const arrest = clamp(climb / flightTiming.spinCatch)
    height -= catchDrop * arrest * (2 - arrest)
    // Carry momentum past hover height. Both curves have zero vertical
    // velocity at the crest, so the craft rolls gently into the descent.
    const { spinCatch, climbPeak } = flightTiming
    const overshoot = 0.34
    height += (hover + overshoot - lowPoint) * ease((climb - spinCatch) / (climbPeak - spinCatch))
    height -= overshoot * ease((climb - climbPeak) / (1 - climbPeak))
  }
  const grounded = returning ? progress <= touchdown : t <= liftoff
  const crouch = grounded ? clamp((restHeight - height) / 0.72) : 0
  const launch = ease((t - liftoff) / 0.44)
  return { t, height, crouch, launch, grounded }
}

// Build the rig once. The returned pose, walker and spin functions keep
// references to its pivots and update them in place on subsequent frames.
// Tests can supply a no-op badge painter to run without a browser canvas.
export function build(scene, paintBadge = badge, articulated = false) {
  const joints = []
  const root = group(scene),
    core = group(root),
    cabin = group(core)
  core.userData.torso = true
  const hipPivot = articulated ? group(root) : root
  const pelvis = group(hipPivot)
  panel(pelvis, joint, [
    [-0.4, 0, 0.18, 0.32],
    [0, 0, 0.32, 0.58],
    [0.39, 0, 0.17, 0.35],
  ])
  panel(pelvis, shell, [
    [0.15, 0.04, 0.31, 0.47],
    [0.38, 0, 0.22, 0.35],
    [0.48, 0, 0.14, 0.17],
  ])
  const spine = group(root)
  const vertebrae = [],
    waistParts = []
  if (articulated) {
    // Overlapping cylindrical sections keep the waist closed as it flexes.
    for (let i = 0; i < 3; i++) {
      const section = group(vertebrae[i - 1] || root, 0, i ? 0.25 : 0.16)
      waistParts.push(cyl(section, joint, 0, 0.12, 0, 0.36, 0.31, 'y'))
      waistParts.push(cyl(section, steel, 0, 0.13, 0, 0.395, 0.07, 'y'))
      vertebrae.push(section)
    }
  }
  cyl(spine, joint, 0, 0, 0, 0.36, 0.8, 'y')
  for (let i = 0; i < 3; i++) cyl(spine, steel, 0, i * 0.16 - 0.19, 0, 0.395, 0.07, 'y')
  for (const side of [-1, 1]) {
    const wall = group(core, 0, 0, 0.524 * side)
    panel(wall, shell, [
      [-1.04, 0, 0.134, 0.067],
      [-0.65, 0.01, 0.52, 0.103],
      [0.09, 0, 0.596, 0.169],
      [0.61, -0.05, 0.46, 0.104],
    ])
  }
  panel(core, edge, [
    [-1.15, -0.05, 0.165, 0.373],
    [-0.61, -0.294, 0.218, 0.564],
    [0.07, -0.39, 0.24, 0.544],
    [0.55, -0.29, 0.16, 0.45],
  ])
  // Cockpit glass, armored chin and transverse windshield frames
  panel(cabin, joint, [
    [-0.28, 0, 0.49, 0.51],
    [0.36, 0, 0.53, 0.62],
    [0.98, -0.11, 0.38, 0.46],
    [1.58, -0.29, 0.11, 0.08],
  ])
  panel(cabin, glass, [
    [-0.2, 0.15, 0.39, 0.52],
    [0.29, 0.145, 0.46, 0.634],
    [0.75, 0.06, 0.39, 0.57],
    [1.18, -0.065, 0.275, 0.4],
    [1.58, -0.24, 0.067, 0.09],
  ])
  panel(cabin, shell, [
    [-0.25, -0.28, 0.26, 0.55],
    [0.35, -0.32, 0.25, 0.635],
    [1.15, -0.34, 0.17, 0.447],
    [1.64, -0.305, 0.052, 0.07],
  ])
  panel(cabin, teal, [
    [0.22, -0.51, 0.07, 0.4],
    [0.85, -0.49, 0.06, 0.42],
    [1.5, -0.37, 0.04, 0.11],
  ])
  panel(cabin, joint, [
    [0.685, 0.08, 0.405, 0.591],
    [0.73, 0.068, 0.4, 0.583],
  ])
  for (const s of [-1, 1]) {
    box(cabin, light, 0.62, -0.272, s * 0.593, 0.34, 0.035, 0.03).rotation.y = s * 0.19
    box(core, teal, -0.38, 0.09, s * 0.583, 0.51, 0.24, 0.14)
  }
  const neck = group(root)
  const head = group(neck)
  head.name = 'helmet'
  cyl(head, steel, 0, -0.421, 0, 0.16, 0.32, 'y')
  cyl(head, joint, 0, -0.35, 0, 0.207, 0.083, 'y')
  const shutters = []
  for (const s of [-1, 1]) {
    const lid = group(neck)
    box(lid, shell, 0, 0, -s * 0.206, 0.786, 0.075, 0.407, 0.028)
    box(lid, teal, 0, 0.041, -s * 0.066, 0.46, 0.012, 0.051)
    cyl(lid, steel, 0, 0, 0, 0.056, 0.696, 'x')
    shutters.push({ lid, s })
  }
  // Split shell surrounding the neck well; the helmet travels inside at full size.
  box(neck, joint, 0, -0.387, 0, 0.83, 0.25, 0.91)
  box(neck, joint, -0.398, 0.128, 0, 0.089, 0.95, 0.858)
  for (const s of [-1, 1]) {
    box(neck, joint, 0, 0.101, s * 0.469, 0.84, 0.95, 0.127)
  }

  // Helmet
  box(head, joint, 0, 0, 0, 0.62, 0.69, 0.61, 0.19)
  panel(head, shell, [
    [-0.37, 0.07, 0.22, 0.23],
    [-0.17, 0.105, 0.31, 0.335],
    [0.19, 0.13, 0.26, 0.32],
    [0.39, 0.16, 0.09, 0.24],
  ])
  box(head, rubber, 0.29, 0.03, 0, 0.2, 0.23, 0.59, 0.075)
  box(head, light, 0.395, 0.036, 0, 0.039, 0.083, 0.49, 0.018)
  panel(head, teal, [
    [0.15, -0.16, 0.16, 0.27],
    [0.31, -0.17, 0.16, 0.195],
    [0.39, -0.131, 0.088, 0.133],
  ])
  for (const s of [-1, 1]) {
    cyl(head, joint, -0.1, 0, s * 0.318, 0.155, 0.096)
    cyl(head, edge, -0.1, 0, s * 0.37, 0.1, 0.018)
    box(head, shell, 0.13, -0.117, s * 0.265, 0.16, 0.31, 0.095).rotation.z = 0.32
  }
  const rack = group(neck)
  const main = telescopicRotor(rack)
  let spinTail
  const gears = [wheel(root, 1.4, -0.37, 0, 0.156)]

  // Each side registers two animation functions that share its joints.
  // steps drives the gait and limbs drives the transformation.
  const limbs = [],
    steps = []

  for (const s of [-1, 1]) {
    const shoulder = group(root),
      upper = group(shoulder),
      arm = group(upper),
      hand = group(arm)
    const cap = group(shoulder)
    cyl(cap, joint, 0, -0.055, 0, 0.295, 0.49)
    panel(cap, orange, [
      [-0.48, 0.05, 0.18, 0.15],
      [-0.28, 0.068, 0.326, 0.374],
      [0.2, 0.06, 0.336, 0.374],
      [0.43, -0.003, 0.26, 0.26],
      [0.47, -0.07, 0.138, 0.21],
    ])
    paintBadge(cap, s)
    box(cap, teal, -0.13, 0.4, 0, 0.32, 0.018, 0.22)
    for (const x of [-0.23, -0.12, -0.01]) box(cap, joint, x, 0.412, 0, 0.05, 0.02, 0.18)
    cyl(upper, steel, 0.58, 0, 0, 0.166, 1, 'x')
    panel(upper, shell, [
      [0.28, 0, 0.21, 0.23],
      [0.47, 0, 0.235, 0.24],
      [0.87, 0, 0.164, 0.185],
    ])
    const elbow = group(upper, 0.99)
    disc(elbow, s, 0, 0, 0.168, 0.2)
    arm.position.x = 0.99
    panel(arm, joint, [
      [0.1, 0, 0.165, 0.15],
      [0.58, 0, 0.238, 0.21],
      [1.01, 0, 0.169, 0.16],
    ])
    panel(arm, shell, [
      [0.11, 0.02, 0.142, 0.16],
      [0.38, 0.041, 0.288, 0.28],
      [0.78, 0.05, 0.263, 0.237],
      [1, 0.02, 0.173, 0.18],
    ])
    panel(arm, teal, [
      [0.22, 0.051, 0.11, 0.186],
      [0.42, 0.08, 0.186, 0.303],
      [0.75, 0.07, 0.158, 0.268],
      [0.94, 0.038, 0.073, 0.21],
    ])
    const armLight = box(arm, light, 0.57, 0.073, s * 0.294, 0.353, 0.043, 0.036, 0.015)
    armLight.rotation.y = s * 0.097
    box(hand, joint, 0.117, 0, 0, 0.35, 0.27, 0.337, 0.079)
    for (let j = 0; j < 4; j++)
      box(hand, steel, 0.223, 0.066, (j - 1.5) * 0.08, 0.17, 0.184, 0.063, 0.024)
    box(hand, rubber, 0.055, 0.167, -s * 0.113, 0.2, 0.114, 0.14)
    const thigh = group(root),
      shin = group(thigh, 1.19),
      foot = group(shin, 1.17)
    const hardware = tailHardware(shin, s)
    if (hardware.spin) spinTail = hardware.spin
    const engine = turbine(rack, s)
    const deployWing = tailplane(thigh, s)
    cyl(thigh, joint, 0.5, 0, 0, 0.182, 1.06, 'x')
    panel(thigh, shell, [
      [0.025, 0, 0.24, 0.177],
      [0.33, 0, 0.331, 0.199],
      [0.8, 0.004, 0.284, 0.187],
      [1, 0, 0.172, 0.152],
    ])
    const hipPlate = group(thigh, 0, 0, s * 0.19)
    panel(hipPlate, s === 1 ? edge : teal, [
      [0.119, 0, 0.14, 0.04],
      [0.327, 0, 0.228, 0.098],
      [0.8, 0, 0.123, 0.052],
    ])
    disc(thigh, s, 1.19, 0, 0.139, 0.203)
    // The knee and ankle slide along telescoping rails. Neither leg changes scale.
    cyl(thigh, steel, 1.17, 0, 0, 0.129, 0.56, 'x')
    cyl(shin, steel, 0.674, 0, 0, 0.141, 1.37, 'x')
    panel(shin, shell, [
      [0.008, 0.03, 0.159, 0.138],
      [0.284, 0.005, 0.307, 0.199],
      [0.614, 0, 0.25, 0.184],
      [1.19, 0, 0.152, 0.147],
    ])
    const guard = group(shin)
    panel(guard, teal, [
      [0.096, 0.19, 0.09, 0.123],
      [0.29, 0.239, 0.11, 0.163],
      [0.731, 0.185, 0.089, 0.128],
      [1.083, 0.129, 0.071, 0.1],
    ])
    box(guard, light, 0.57, 0.316, 0, 0.346, 0.033, 0.054).rotation.z = -0.14
    const calf = group(shin, 0, 0, s * 0.2)
    if (s > 0) {
      panel(calf, teal, [
        [0.09, 0, 0.122, 0.032],
        [0.36, 0, 0.217, 0.083],
        [0.95, 0.025, 0.141, 0.037],
        [1.165, 0, 0.098, 0.016],
      ])
      for (let k = 0; k < 3; k++)
        box(calf, edge, 0.25 + 0.09 * k, 0, 0.079, 0.037, 0.205, 0.022).rotation.z = 0.21
    } else {
      panel(calf, joint, [
        [0.092, 0, 0.13, 0.032],
        [0.36, 0, 0.22, 0.056],
        [1.168, 0, 0.151, 0.03],
      ])
      box(shin, orange, 0.312, 0.188, 0, 0.11, 0.13, 0.395)
    }
    disc(shin, s, 1.165, 0, 0.119, 0.145)
    // The articulated rig splits the sole at the ball of the foot. The flight rig
    // retains its single-piece boot for folding into the tail.
    const toePivot = articulated ? group(foot, 0.21, -0.18, 0) : null
    if (articulated) {
      panel(foot, rubber, [
        [-0.26, -0.195, 0.084, 0.146],
        [0.207, -0.195, 0.084, 0.193],
      ])
      panel(foot, shell, [
        [-0.244, -0.046, 0.154, 0.159],
        [0.06, -0.04, 0.185, 0.19],
        [0.208, -0.074, 0.115, 0.191],
      ])
      cyl(toePivot, joint, 0, 0, 0, 0.078, 0.385)
      panel(toePivot, rubber, [
        [0.003, -0.015, 0.084, 0.193],
        [0.23, -0.015, 0.084, 0.193],
        [0.333, -0.025, 0.069, 0.156],
      ])
      panel(toePivot, orange, [
        [0.004, 0.108, 0.108, 0.19],
        [0.16, 0.102, 0.106, 0.199],
        [0.333, 0.044, 0.055, 0.157],
      ])
    } else {
      panel(foot, rubber, [
        [-0.26, -0.195, 0.084, 0.146],
        [0.44, -0.195, 0.084, 0.193],
        [0.543, -0.205, 0.069, 0.156],
      ])
      panel(foot, shell, [
        [-0.244, -0.046, 0.154, 0.159],
        [0.06, -0.04, 0.185, 0.19],
        [0.32, -0.077, 0.105, 0.192],
      ])
      panel(foot, orange, [
        [0.095, -0.046, 0.125, 0.185],
        [0.37, -0.078, 0.106, 0.199],
        [0.543, -0.136, 0.055, 0.157],
      ])
    }
    joints.push({
      s,
      thigh,
      shin,
      foot,
      toePivot,
      shoulder,
      armLight,
      hand,
      upper,
      arm,
      suffix: s > 0 ? '_r' : '_l',
    })
    const kneePlate = group(shin)
    panel(kneePlate, joint, [
      [-0.161, 0.151, 0.068, 0.12],
      [0, 0.169, 0.113, 0.149],
      [0.18, 0.176, 0.079, 0.149],
    ])
    panel(kneePlate, shell, [
      [-0.145, 0.205, 0.059, 0.118],
      [0.017, 0.255, 0.074, 0.152],
      [0.13, 0.26, 0.054, 0.124],
    ])

    const bayCover = group(root)
    panel(bayCover, shell, [
      [-0.93, -0.11, 0.095, 0.15],
      [-0.62, -0.13, 0.216, 0.288],
      [0.14, -0.1, 0.26, 0.29],
      [0.52, -0.03, 0.17, 0.165],
    ])
    panel(bayCover, teal, [
      [-0.8, -0.169, 0.036, 0.23],
      [-0.5, -0.19, 0.058, 0.301],
      [0.08, -0.181, 0.055, 0.306],
    ])

    gears.push(wheel(root, -0.46, -0.326, s * 0.48, 0.2))
    foot.name = 'boot'
    steps.push((phase, stride, run, lean, breath, shift, motion) => {
      // Each boot has a grounded stroke and a shorter recovery arc.
      const cycle = (phase + (s > 0 ? 0 : 0.5)) % 1
      const contact = mix(0.58, 0.37, run)
      const swing = motion.feet
        ? s === motion.side
          ? 0
          : motion.progress
        : clamp((cycle - contact) / (1 - contact))
      const lift = Math.sin(pi * swing) ** 2
      const reach = mix(0.69, 0.99, run) * stride
      let x = reach * (cycle < contact ? 1 - (2 * cycle) / contact : -Math.cos(pi * swing))
      // On the first step, push back from neutral with the supporting
      // boot. On the last step, meet the planted boot without overshooting.
      if (motion.feet) x = motion.feet[s]
      else if (motion.state === 'starting') {
        x = s > 0 ? Math.min(0, x) : Math.max(0, x)
      } else if (motion.state === 'braking' && motion.elapsed >= motion.approach) {
        const lead = motion.contact === 0.5 ? -1 : 1
        x = s === lead ? Math.max(0, x) : Math.min(0, x)
      }
      // Swing the legs back under the grip and tuck the leading knee.
      const tuck = motion.tuck || 0
      x += tuck * (s > 0 ? 0.24 : -0.57)
      // Step one boot forward and roll the trailing boot onto its toe.
      // Keep the ankle high enough for the toe to stay on the floor.
      const knee = motion.kneel || 0
      const toe = s > 0 ? knee * 1.04 : 0
      x += (s > 0 ? -1.23 : 0.97) * knee
      const toeLift = 0.543 * Math.sin(toe) + 0.274 * Math.cos(toe) - 0.274
      let y = 0.28 + toeLift + stride * lift * mix(0.32, 0.86, run) + tuck * (s > 0 ? 0.58 : 0.23)
      // Preserve the lead boot from the last stride. Drive its knee up,
      // fold the opposite heel back, then reach for the floor one foot first.
      const jump = motion.jump
      if (jump) {
        const { lead, weight, run: pace, lift: drive, tuck: fold, land } = jump
        const front = s === lead
        const split = front ? 0.5 + 0.36 * pace : -0.48 - 0.42 * pace
        const height = front
          ? drive * (0.67 + 0.41 * pace + 0.28 * fold) * (1 - land)
          : fold * (0.32 + 0.61 * pace) * (1 - land) + land * (0.18 + 0.4 * pace)
        x = mix(x, mix((jump.offset ?? 0) + (front ? 0.19 : -0.19), split, drive), weight)
        y = mix(y, ankleHeight + height, weight)
      }
      const drop = root.position.y - y
      // Two-link inverse kinematics keeps both leg segments rigid.
      solveLeg(foot, x, drop, -toe - lift * stride * (0.3 + 0.62 * run) * (1 - swing))
      if (jump && s !== jump.lead) foot.rotation.z -= jump.weight * jump.tuck * 0.52
      const armSwing = -Math.cos(2 * pi * cycle) * stride
      shoulder.position.x += lean * 1.4 + armSwing * 0.103
      shoulder.position.y += breath
      shoulder.position.z += shift
      upper.rotation.z += armSwing * mix(0.53, 0.91, run) - stride * (0.13 + 0.28 * run) + breath
      arm.rotation.z += stride * (0.13 + 0.65 * run) + Math.max(0, armSwing) * 0.14
      cap.rotation.z += armSwing * 0.22
      upper.rotation.z += knee * (s > 0 ? -0.11 : 0.45)
      arm.rotation.z += knee * (s > 0 ? 0.68 : 0.36)
      if (jump) {
        const swing = jump.weight * (s === jump.lead ? -1 : 1)
        upper.rotation.z += swing * (0.32 + 0.27 * jump.run)
        arm.rotation.z += jump.weight * (0.26 + 0.43 * jump.run)
      }
      // During a ledge pull, solve the shoulder and elbow toward the
      // deck lip. Blend back into the normal arm pose as the feet clear it.
      if (motion.reach) {
        const dx = motion.handX - shoulder.position.x
        const dy = motion.handY - root.position.y - shoulder.position.y
        const elbowBend = Math.acos(
          T.MathUtils.clamp((dx * dx + dy * dy - 0.99 ** 2 - 1.22 ** 2) / (2 * 0.99 * 1.22), -1, 1),
        )
        const target =
          Math.atan2(dy, dx) -
          Math.atan2(1.22 * Math.sin(elbowBend), 0.99 + 1.22 * Math.cos(elbowBend))
        upper.rotation.z = mix(upper.rotation.z, target, motion.reach)
        arm.rotation.z = mix(arm.rotation.z, elbowBend, motion.reach)
      }
    })

    // Solve the knee bend from the distance to the floor. Once airborne,
    // swing the legs aft and bring them together to form the tail boom.
    limbs.push((t, crouch, fold, f) => {
      const u = ease((t - liftoff) / 0.42),
        lock = ease((t - 0.55) / 0.27)
      const drop = Math.min(2.36, root.position.y - ankleHeight)
      const bend = Math.acos(
        T.MathUtils.clamp((drop ** 2 - 1.19 ** 2 - 1.17 ** 2) / (2 * 1.19 * 1.17), -1, 1),
      )
      const hip = Math.atan2(1.17 * Math.sin(bend), 1.19 + 1.17 * Math.cos(bend))
      thigh.position.set(0, 0, s * mix(0.399, 0.202, lock))
      thigh.rotation.z = mix(-half + hip, -pi, u)
      shin.rotation.z = -bend * (1 - u)
      const latch = ease((t - 0.48) / 0.27)
      shin.position.x = 1.19 + 0.216 * lock
      foot.position.x = 1.17 + 0.156 * ease((t - 0.61) / 0.12)
      // Orange toes form upper and lower tail caps.
      foot.rotation.z = mix(-thigh.rotation.z - shin.rotation.z, s < 0 ? -1.25 : 1.969, latch)
      kneePlate.position.y = -0.16 * lock
      guard.position.y = -0.132 * lock
      hardware.update(t)
      deployWing(t)
      bayCover.position.set(0, 0, s * 0.5)
      bayCover.scale.setScalar(0.001 + f)
      shoulder.position.set(
        mix(0.04 + crouch * 0.41, 1.22, f),
        mix(1.46 - 0.36 * crouch, 0.166, f),
        s * mix(0.905, 0.716, f),
      )
      cap.rotation.z = mix(0.095, -0.159, f)
      upper.rotation.z = mix(-half - 0.31, -pi, ease((t - 0.25) / 0.32)) - 0.81 * crouch
      arm.rotation.z = mix(0.69, 0, ease((t - 0.25) / 0.26))
      // Retract the upper arm along its own axis, without scaling the bearings.
      elbow.position.x = 0.99 - 0.415 * fold
      arm.position.set(0.99 - 0.415 * fold, 0.126 * fold, 0)
      hand.position.x = 1 - fold * 0.45
      hand.scale.setScalar(1 - 0.998 * fold)
      engine(f)
    })
  }

  // Apply the full transformation pose. f turns the torso into the fuselage,
  // fold controls the arm movement, and landing blends hover into wheel contact.
  function pose(progress, gear, returning = false, climb = 0, hoverTime = 0, landing = 0) {
    // Return the optional motion pivots to their bind pose before the
    // mechanical rig takes over. Only the armor scales during conversion.
    if (articulated) {
      hipPivot.position.z = 0
      hipPivot.quaternion.identity()
      vertebrae[0].position.z = 0
      for (const segment of vertebrae) segment.quaternion.identity()
      for (const piece of waistParts) piece.visible = progress === 0
      spine.visible = progress !== 0
      head.quaternion.identity()
      for (const j of joints) {
        j.collar?.quaternion.identity()
        for (const part of [j.thigh, j.shin, j.foot, j.toePivot, j.upper, j.arm])
          part.quaternion.identity()
      }
    }
    const { t, height, crouch, launch, grounded } = jump(progress, returning, climb)
    const f = ease((t - liftoff) / 0.45),
      fold = ease((t - 0.39) / 0.23)
    root.position.set(mix(-0.68, 0.36, launch) - 0.75 * landing, mix(height, 1.036, landing), 0)

    // Fade the hover movement out on approach so all three wheels rest still.
    const drift = returning
      ? ease((progress - flightTiming.bodyStart) / (1 - flightTiming.bodyStart))
      : ease((climb - 0.78) / 0.22) * (1 - landing)
    root.position.y += 0.076 * Math.sin(hoverTime * 2.3) * drift
    root.position.z = 0.047 * Math.sin(hoverTime * 1.6) * drift
    root.rotation.x = 0.024 * Math.sin(hoverTime * 1.58) * drift
    root.rotation.z =
      (returning ? 0 : -0.14 * Math.sin(pi * launch)) + 0.021 * Math.sin(hoverTime * 1.98) * drift
    root.userData.clearance = grounded ? 0 : Math.max(0, height - straightHeight) * (1 - landing)
    pelvis.scale.setScalar(1 - 0.43 * f)
    spine.rotation.z = 0
    spine.position.set(0.25 * crouch, 0.52 - 0.115 * crouch, 0)
    spine.scale.setScalar(1 - 0.9 * f)
    core.position.set(mix(0.33 * crouch, 0.61, f), mix(1.19 - 0.27 * crouch, 0, f), 0)
    core.rotation.z = -0.45 * crouch
    core.scale.set(0.69 + 0.64 * f, 1.21 - 0.22 * f, 1)
    cabin.position.set(0.29 + 0.12 * f, 0.061, 0)
    cabin.rotation.z = -0.26 * (1 - f)
    cabin.scale.set(0.46 + 0.44 * f, 0.92, 1)
    neck.position.copy(core.position)
    neck.rotation.z = core.rotation.z

    // Open the neck shutters, lower the rigid helmet, then close the panels.
    const open = ease((t - 0.28) / 0.085),
      drop = ease((t - 0.367) / 0.205),
      seal = ease((t - 0.575) / 0.09)
    head.position.set(0.05 - 0.088 * open, 1.097 - 0.128 * open - 0.946 * drop, 0)
    head.rotation.z = -0.34 * open * (1 - drop)
    for (const { lid, s } of shutters) {
      lid.position.set(-0.036, 0.698 - 0.115 * f, s * (0.414 + 0.142 * (1 - seal)))
      lid.rotation.x = -s * (0.36 * (1 - open) + 1.51 * (open - seal))
    }

    // Swing the engine rack around the torso from the back to the roof.
    const arc = f * half
    rack.position.set(
      -0.51 - 0.456 * Math.cos(arc) - 0.26 * Math.sin(2 * arc),
      0.055 + 0.772 * Math.sin(arc) + 0.19 * Math.sin(2 * arc),
      0,
    )
    rack.rotation.z = half - arc
    if (returning) {
      // Pull the sleeves in while braking. Keep the hub above the helmet
      // until the blades align, then fold the hinges and lower the mast.
      const { retractStart, bodyEnd, rotorEnd, extensionStart } = flightTiming
      const span = clamp((progress - bodyEnd) / (retractStart - bodyEnd))
      const stow = clamp((progress - rotorEnd) / (bodyEnd - rotorEnd))
      const deployment = span > 0 ? mix(extensionStart, 1, span) : mix(0.423, extensionStart, stow)
      main.update(deployment, ease(stow / 0.38))
    } else main.update(t)
    for (const update of limbs) update(t, crouch, fold, f)
    for (const update of gears) update(gear)
  }

  // Capture only articulated pivots. Blend from the last displayed pose
  // when an action interrupts a stride, a landing or a turn. Re-solve the
  // legs at interpolated ankle targets so planted soles stay on the deck.
  function captureWalker(base) {
    const pivots = []
    root.traverse((part) => {
      if (part.isGroup) pivots.push([part, part.position.clone(), part.quaternion.clone()])
    })
    const height = root.position.y - base
    const boots = root.getObjectsByProperty('name', 'boot')
    function ankle(boot, h) {
      const shin = boot.parent,
        thigh = shin.parent
      const a = thigh.rotation.z,
        b = a + shin.rotation.z
      return {
        x: 1.19 * Math.cos(a) + 1.17 * Math.cos(b),
        y: h + 1.19 * Math.sin(a) + 1.17 * Math.sin(b),
        angle: b + boot.rotation.z,
      }
    }
    const starts = boots.map((boot) => ankle(boot, height))
    return (u, grounded) => {
      const targetHeight = root.position.y - base
      const ends = boots.map((boot) => ankle(boot, targetHeight))
      for (const [part, pos, q] of pivots) {
        if (part !== root) part.position.lerp(pos, 1 - u)
        part.quaternion.slerp(q, 1 - u)
      }
      root.position.y = base + mix(height, targetHeight, u)
      if (grounded)
        boots.forEach((boot, i) => {
          const start = starts[i],
            end = ends[i]
          solveLeg(
            boot,
            mix(start.x, end.x, u),
            root.position.y - base - mix(start.y, end.y, u),
            mix(start.angle, end.angle, u),
          )
        })
    }
  }

  function solveLeg(boot, x, drop, angle) {
    const shin = boot.parent,
      thigh = shin.parent
    const bend = Math.acos(
      T.MathUtils.clamp((x * x + drop * drop - 1.19 ** 2 - 1.17 ** 2) / (2 * 1.19 * 1.17), -1, 1),
    )
    thigh.rotation.z =
      Math.atan2(-drop, x) + Math.atan2(1.17 * Math.sin(bend), 1.19 + 1.17 * Math.cos(bend))
    shin.rotation.z = -bend
    boot.rotation.z = bend - thigh.rotation.z + angle
  }

  // Reset the joints to a standing pose before adding gait offsets each
  // frame. This prevents small breathing and leaning offsets accumulating.
  function walker(time, phase, stride, run, motion = {}) {
    const { dip = 0, shift = 0, pitch = 0 } = motion
    pose(0, 0)
    const breath = Math.sin(time * 2.35) * 0.028 * (1 - stride)
    // Fade the walking cycle out as the boots settle into the launch stance.
    if (motion.jump && !motion.jump.lift) stride *= 1 - motion.jump.weight
    const jumpLean = motion.jump ? motion.jump.weight * (0.08 + 0.28 * motion.jump.run) : 0
    const lean =
      stride * mix(0.076, 0.245, run) + pitch + 0.14 * (motion.kneel || 0) + jumpLean * (1 - stride)
    const bounce = Math.cos(4 * pi * (phase - mix(0.29, 0.185, run)))
    root.position.y = mix(
      root.position.y,
      mix(2.45 + 0.05 * bounce, 2.23 - 0.128 * bounce, run),
      stride,
    )
    // Lower the pelvis before solving the knees. Shift the upper body
    // toward the supporting leg without moving either boot sideways.
    root.position.y -= dip + 1.06 * (motion.kneel || 0)
    // Stay within the rigid leg's reach even on a long running step.
    if (motion.jump) {
      const j = motion.jump
      const extension = j.weight * mix(Math.abs(j.offset ?? 0) + 0.19, 0.48 + 0.42 * j.run, j.lift)
      root.position.y = Math.min(
        root.position.y,
        ankleHeight + Math.sqrt(2.36 ** 2 - extension ** 2),
      )
    }
    if (motion.feet) {
      const support = motion.feet[motion.side]
      root.position.y = Math.min(root.position.y, ankleHeight + Math.sqrt(2.36 ** 2 - support ** 2))
    }
    core.position.z += shift
    spine.position.z += shift * 0.5
    core.position.x += lean * 1.15
    core.position.y += breath
    core.rotation.z -= lean
    neck.position.copy(core.position)
    neck.rotation.z = core.rotation.z
    head.rotation.z += lean * 0.78
    spine.rotation.z = -lean
    spine.position.x += lean * 0.55
    for (const step of steps) step(phase, stride, run, lean, breath, shift, motion)
  }

  // Keep axle rotation independent from blade deployment. During braking
  // the tail can stop while the main rotor still provides lift.
  function spin(angle, tailAngle = angle) {
    main.hub.rotation.y = angle
    spinTail(tailAngle)
  }
  pose(0, 0)
  // Offset the extra pivots back to the original origin at rest. This
  // lets the same model play clips and transform with the existing solver.
  if (articulated) {
    const chest = vertebrae[2]
    const torsoMount = group(chest, 0, -0.66, 0)
    torsoMount.add(core, neck)
    for (const j of joints) {
      hipPivot.add(j.thigh)
      j.collar = group(chest, 0, 0.8, j.s * 0.43)
      const link = cyl(j.collar, joint, 0, 0, j.s * 0.23, 0.119, 0.49)
      waistParts.push(link)
      group(j.collar, 0, -1.46, -j.s * 0.43).add(j.shoulder)
    }
  }
  return {
    root,
    pose,
    spin,
    walker,
    captureWalker,
    joints,
    pelvis: articulated ? hipPivot : pelvis,
    vertebrae,
    head,
  }
}
