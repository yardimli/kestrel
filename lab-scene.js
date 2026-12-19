import { equipment } from './lab-equipment.js'
import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { lab, theme as pal, exit, passages, passageHeight } from './lab-layout.js'
import { solids, width, roof } from './map.js'
import { landscape } from './lab-terrain.js'
import { vista } from './lab-vista.js'

export function createLab(scene, key, rim) {
  scene.background.set(pal.sky)
  scene.fog.color.set(pal.fog)
  vista(scene, width)
  landscape(scene, width)
  const night = lab === 3,
    sea = lab === 2,
    sky = lab === 1,
    day = lab === 4
  key.color.set(sea ? 0x86e7ff : night ? 0x95c6ff : 0xfff7ee)
  key.intensity = night ? 1.2 : sea ? 1.6 : 2.7
  rim.color.set(sea ? 0x18efff : night ? 0x269aff : 0xa9e3ff)
  rim.intensity = night ? 4.6 : 3.1
  scene.environmentIntensity = night ? 0.31 : sea ? 0.39 : 0.72
  const hemi = scene.children.find((c) => c.isHemisphereLight)
  hemi.groundColor.set(night ? 0x201f58 : sea ? 0x002e51 : 0x555f83)
  hemi.intensity = night ? 0.4 : sea ? 0.58 : 1.1
  const metal = (color) => new T.MeshStandardMaterial({ color, roughness: 0.48, metalness: 0.37 })
  const glow = (color) => new T.MeshBasicMaterial({ color, toneMapped: false })
  const panel = metal(pal.metal),
    edge = metal(pal.edge),
    dark = metal(pal.trim),
    black = metal(0x070e1b),
    accent = metal(pal.paint)
  const neon = glow(pal.light),
    white = glow(0xeaffff),
    warn = glow(night ? 0xff5079 : sea ? 0xffb449 : 0xff6532)
  const batches = new Map()
  // Static scenery is merged by surface and neighborhood to keep draw calls bounded.
  function put(m, g, x, y, z, rz = 0) {
    if (g.index) {
      const flat = g.toNonIndexed()
      g.dispose()
      g = flat
    }
    if (rz) g.rotateZ(rz)
    g.translate(x, y, z)
    if (!batches.has(m)) batches.set(m, [])
    batches.get(m).push(g)
  }
  function box(m, x, y, z, a, b, d, r = 0, angle = 0) {
    put(m, r ? new RoundedBoxGeometry(a, b, d, 1, r) : new T.BoxGeometry(a, b, d), x, y, z, angle)
  }
  function rod(m, x, y, z, r, len, axis = 'y') {
    const g = new T.CylinderGeometry(r, r, len, 16)
    if (axis === 'x') g.rotateZ(Math.PI / 2)
    if (axis === 'z') g.rotateX(Math.PI / 2)
    put(m, g, x, y, z)
  }
  function brace(m, x, y, z, x2, y2, size) {
    box(
      m,
      (x + x2) / 2,
      (y + y2) / 2,
      z,
      Math.hypot(x2 - x, y2 - y),
      size,
      size,
      0,
      Math.atan2(y2 - y, x2 - x),
    )
  }
  function flush() {
    for (const [m, all] of batches) {
      const mesh = new T.Mesh(mergeGeometries(all), m)
      mesh.receiveShadow = m.isMeshStandardMaterial
      scene.add(mesh)
      all.forEach((g) => g.dispose())
    }
    batches.clear()
  }
  const halos = []
  const sprite = document.createElement('canvas')
  sprite.width = sprite.height = 128
  const ctx = sprite.getContext('2d'),
    grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  grad.addColorStop(0, '#fff')
  grad.addColorStop(0.16, '#ffffff99')
  grad.addColorStop(0.46, '#ffffff30')
  grad.addColorStop(1, '#ffffff00')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 128, 128)
  const disc = new T.CanvasTexture(sprite)
  function halo(x, y, z, w, h, color = pal.light, opacity = 0.52) {
    const s = new T.Sprite(
      new T.SpriteMaterial({
        map: disc,
        color,
        opacity,
        blending: T.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        fog: false,
      }),
    )
    s.scale.set(w, h, 1)
    s.position.set(x, y, z)
    scene.add(s)
    halos.push(s)
  }
  // Paint one repeating bay. Mipmaps filter narrow seams and stripes at shallow angles.
  const deckMaterials = new Map()
  function deckMaterial(step, depth) {
    const id = step + '-' + depth
    if (deckMaterials.has(id)) return deckMaterials.get(id)
    const tile = document.createElement('canvas')
    tile.width = tile.height = 512
    const paint = tile.getContext('2d')
    paint.translate(256, 256)
    paint.scale(512 / step, 512 / depth)
    function stripe(color, x, z, w, h) {
      paint.fillStyle = '#' + color.toString(16).padStart(6, '0')
      paint.fillRect(x - w / 2, z - h / 2, w, h)
    }
    stripe(night ? pal.metal : pal.edge, 0, 0, step, depth)
    // Runway centreline and expansion joints across the deeper platforms.
    stripe(pal.metal, 0, depth * 0.3, step * 0.63, 0.17)
    for (const row of [-0.25, 0, 0.25]) stripe(pal.trim, 0, depth * row, step, 0.04)
    stripe(pal.trim, 0, 0, 0.045, depth - 0.21)
    for (const side of [-1, 1]) {
      const rail = side * (depth / 2 - 0.355)
      stripe(pal.trim, 0, rail, step - 0.08, 0.13)
      stripe(day ? pal.paint : night ? pal.light : 0xff6532, 0, rail, step * 0.5, 0.052)
      stripe(pal.metal, 0, rail - side * 0.58, step - 0.58, 0.034)
      stripe(pal.edge, 0, rail - side * 0.7, 0.56, 0.096)
      for (const k of [-1, 1])
        stripe(pal.trim, k * (step / 2 - 0.28), rail - side * 0.34, 0.09, 0.09)
    }
    const map = new T.CanvasTexture(tile)
    map.colorSpace = T.SRGBColorSpace
    map.wrapS = T.RepeatWrapping
    map.anisotropy = 8
    const material = metal(0xffffff)
    material.map = map
    deckMaterials.set(id, material)
    return material
  }

  // Deck lips, exposed trusses and magnetic lift housings.
  function deck({ left, right, top, bottom }, floor = false) {
    const length = right - left,
      mid = (left + right) / 2,
      h = top - bottom,
      solid = h > 2
    const depth = floor ? 20 : 14
    const z = depth * 0.2
    const center = z - depth / 2
    const modules = Math.ceil(length / 5),
      step = length / modules
    // Only the cap reaches the collision plane. Stack the lip and backing beneath it.
    const capHeight = 0.17,
      lipBottom = 0.56,
      capDepth = depth + 0.05
    const cap = new RoundedBoxGeometry(length, capHeight, capDepth, 1, 0.04)
    const { position, uv } = cap.attributes
    for (let i = 0; i < position.count; i++)
      uv.setXY(i, (position.getX(i) + length / 2) / step, 0.5 - position.getZ(i) / capDepth)
    put(deckMaterial(step, capDepth), cap, mid, top - capHeight / 2, center)
    box(
      dark,
      mid,
      top - (capHeight + lipBottom) / 2,
      center,
      length,
      lipBottom - capHeight,
      depth,
      0.08,
    )
    box(night ? neon : white, mid, top - 0.092, z + 0.033, length - 0.12, 0.038, 0.025)
    for (let j = 0; j < modules; j++) {
      const cx = left + (j + 0.5) * step
      box(panel, cx, top - 0.37, z + 0.035, step - 0.076, 0.31, 0.12, 0.05)
      box(dark, cx, top - 0.37, z + 0.101, step * 0.56, 0.083, 0.02)
      for (const side of [-1, 1]) {
        box(black, cx + side * (step / 2 - 0.18), top - 0.35, z + 0.1, 0.064, 0.064, 0.03)
        box(neon, cx + side * step * 0.35, top - 0.36, z + 0.1, 0.2, 0.08, 0.038)
      }
      if (!floor && j === 0) box(warn, cx, top - 0.365, z + 0.125, step * 0.46, 0.055, 0.023)
    }
    // All solid decks use the same themed panel backing.
    if (floor || solid) {
      box(
        dark,
        mid,
        (top + bottom - lipBottom) / 2,
        center - 0.2,
        length,
        h - lipBottom,
        depth - 0.44,
      )
      for (let j = 0; j < modules; j++) {
        const cx = left + (j + 0.5) * step
        box(panel, cx, top - h * 0.5 - 0.38, z - 0.14, step - 0.08, h - 0.84, 0.22, 0.085)
        box(dark, cx, top - h * 0.5 - 0.48, z - 0.015, step - 0.53, h - 1.43, 0.074, 0.032)
        box(panel, cx, top - h * 0.5 - 0.5, z + 0.028, step - 0.73, h - 1.7, 0.048)
        box(edge, cx - step * 0.5 + 0.19, top - h * 0.5 - 0.24, z + 0.06, 0.15, h - 0.64, 0.1)
        box(black, cx, top - 1.13, z + 0.065, 1.55, 0.31, 0.05)
        for (let k = -3; k <= 3; k++)
          box(edge, cx + k * 0.19, top - 1.12, z + 0.101, 0.079, 0.23, 0.04, 0, -0.32)
        box(neon, cx, top - 1.7, z + 0.068, 0.92, 0.054, 0.05)
        if (solid)
          for (let k = 0; k < 3; k++)
            box(accent, cx - 1 + k * 0.35, bottom + 0.86, z + 0.08, 0.18, 0.58, 0.04, 0, -0.52)
      }
    } else if (sky || night) {
      box(dark, mid, bottom + 0.18, center, length - 0.28, 0.36, depth - 0.6, 0.07)
      for (let j = 0; j < modules; j++) {
        const cx = left + (j + 0.5) * step
        for (let k = -2; k < 2; k++)
          brace(
            panel,
            cx + (k * step) / 4,
            k % 2 ? bottom + 0.22 : top - 0.47,
            z - 0.25,
            cx + ((k + 1) * step) / 4,
            k % 2 ? top - 0.47 : bottom + 0.22,
            0.2,
          )
        box(neon, cx, bottom + 0.105, z - 0.29, step * 0.48, 0.066, 0.1)
      }
    } else {
      box(day ? edge : panel, mid, top - 1, center, length - 0.28, 1.08, depth - 0.25, 0.15)
      for (let j = 0; j < modules; j++) {
        const cx = left + (j + 0.5) * step
        box(dark, cx, top - 1.03, z - 0.1, step - 0.19, 0.65, 0.14, 0.065)
        box(panel, cx, top - 1.02, z - 0.01, step - 0.55, 0.53, 0.088)
        box(neon, cx, top - 1.19, z + 0.04, step * 0.64, 0.078, 0.032)
      }
    }
  }
  // Recessed yellow helipad markings on the launch and recovery terraces.
  for (const [x, y] of [
    [14, 36],
    [950, 19],
    [1100, 19],
    [1365, 19],
    [1580, 19],
  ]) {
    const ring = new T.RingGeometry(4.1, 4.55, 48)
    ring.rotateX(-Math.PI / 2)
    const pad = glow(0xffbc32)
    put(pad, ring, x - width, y + 0.024, -4)
    for (const s of [-1, 1]) box(pad, x - width + s * 1.48, y + 0.025, -4, 0.65, 0.02, 5)
    box(pad, x - width, y + 0.025, -4, 2.32, 0.02, 0.64)
    flush()
  }
  for (const p of solids.slice(2)) {
    deck(p)
    flush()
  }
  for (let start = -width; start < width; start += 30) {
    deck({ left: start, right: start + 30, top: 0, bottom: -3 }, true)
    // A sparse warning line marks the airspace limit without enclosing the sky.
    for (let j = 0; j < 5; j++) {
      box(warn, start + 3 + j * 6, roof - 0.15, -1, 2.2, 0.19, 0.14)
    }
    flush()
  }
  for (const s of [-1, 1]) {
    for (let j = 0; j < roof; j += 4) box(warn, s * width, j + 1, -1, 0.22, 1.6, 0.15)
  }
  flush()
  // Structures sit behind the movement plane. Supports line up with the
  // matching decks without introducing false walls on walkable routes.
  function tower(x, y, z, w = 1.4) {
    for (const side of [-1, 1]) box(panel, x + side * w * 0.5, y / 2, z, 0.26, y, 0.7)
    for (let j = 0; j < y - 1.5; j += 1.9) {
      brace(dark, x - w * 0.5, j, z, x + w * 0.5, j + 1.9, 0.18)
      brace(dark, x + w * 0.5, j, z - 0.18, x - w * 0.5, j + 1.9, 0.18)
      box(edge, x, j, z, w + 0.3, 0.13, 0.68)
    }
  }
  function conduit(x, y, z, w, h) {
    box(dark, x, y, z, w, h, 2, 0.16)
    box(panel, x, y, z + 1, w - 0.36, h - 0.56, 0.24, 0.11)
    for (const side of [-1, 1]) {
      box(edge, x, y + side * (h / 2 - 0.42), z + 1, w + 0.12, 0.25, 0.49, 0.06)
      box(black, x + side * (w / 2 - 0.52), y, z + 1.17, 0.13, h - 1.32, 0.11)
    }
    box(black, x, y, z + 1.16, w * 0.55, h * 0.39, 0.24, 0.075)
    for (let j = -3; j <= 3; j++)
      box(panel, x + w * 0.064 * j, y, z + 1.31, w * 0.031, h * 0.32, 0.18)
    box(neon, x, y - h * 0.3, z + 1.14, w * 0.42, 0.07, 0.13)
  }
  for (const d of solids.slice(2)) {
    const mid = (d.left + d.right) / 2
    if (d.top >= roof || d.bottom === 0) continue
    if (sky || night) {
      for (const x of [d.left + 1.5, d.right - 1.5]) tower(x, d.top - 0.25, -3.3)
      if (sky && d.right - d.left > 22) {
        for (const x of [mid - 1.52, mid + 1.52]) {
          box(dark, x, d.top + 1.02, -3.5, 2.84, 2.1, 2, 0.18)
          box(accent, x, d.top + 1.09, -2.53, 2.65, 1.83, 0.31, 0.12)
          box(panel, x, d.top + 0.95, -2.3, 2.67, 0.33, 0.18)
          rod(edge, x, d.top + 0.98, -2.13, 0.42, 0.16, 'z')
          rod(warn, x, d.top + 0.98, -2.03, 0.28, 0.11, 'z')
        }
      }
    }
    if (sea) {
      rod(dark, mid, 6, -8, 2.67, 25)
      for (let n = 0; n < 4; n++) conduit(mid, n * 7.7 + 2.5, -6.5, 6.5, 6.6)
      for (const side of [-1, 1]) rod(panel, mid + side * 3.38, 11, -8, 0.28, 32)
    }
    flush()
  }
  if (night || day)
    for (let i = -20; i <= 20; i++) {
      const x = i * 27 + (night ? 9 : 9.5)
      if (night) {
        const y = 10.4 + (Math.abs(i) % 3) * 3
        tower(x, y, -7, 1.2)
        box(dark, x, -0.5, -6.025, 27, 1, 4.95)
        box(dark, x, y, -7, 4.8, 2.76, 0.8, 0.12)
        for (let n = -2; n <= 2; n++)
          for (let row = -1; row <= 1; row++) {
            rod(edge, x + n * 0.82, y + row * 0.78, -6.5, 0.37, 0.3, 'z')
            rod(white, x + n * 0.82, y + row * 0.78, -6.32, 0.29, 0.1, 'z')
          }
        halo(x, y, -6.13, 13, 9, 0x309cff, 1)
        halo(x, y, -6.07, 30, 2.7, 0x4daeff, 0.67)
        halo(x, y, -6.04, 7.3, 4.6, 0x92eaff, 0.92)
        // Give the floodlight beam a circular cross section in orbit view.
        const fan = new T.Mesh(
          new T.CylinderGeometry(1.7, 7, y, 16, 1, true),
          new T.MeshBasicMaterial({
            transparent: true,
            opacity: 0.12,
            color: 0x428aff,
            depthWrite: false,
            blending: T.AdditiveBlending,
          }),
        )
        fan.position.set(x, y / 2, -6.18)
        scene.add(fan)
        conduit(x - 14, 6.7, -9.4, 7, 12)
        for (let k = 0; k < 3; k++) rod(panel, x, 2 + k * 1.25, -10, 0.54, 27, 'x')
        halo(x, 0.4, 1.9, 6, 1.7, 0x36aaff, 0.55)
        for (let j = 0; j < 2; j++) {
          const cx = x + 3.7 + j * 4.9
          box(dark, cx, 1.66, -4.7, 4.76, 2.4, 2, 0.2)
          box(edge, cx, 2.93, -4.7, 3.8, 0.13, 1.7, 0.045)
          box(dark, cx, 1.91, -3.41, 2.11, 0.51, 0.08, 0.04)
          for (let l = -2; l <= 2; l++)
            box(edge, cx + l * 0.36, 1.91, -3.34, 0.14, 0.39, 0.09, 0, -0.3)
          box(panel, cx, 1.77, -3.6, 4.56, 1.92, 0.31, 0.13)
          for (const s of [-1, 1]) {
            rod(black, cx + 1.42 * s, 0.71, -3.6, 0.7, 0.68, 'z')
            rod(edge, cx + 1.42 * s, 0.71, -3.23, 0.36, 0.1, 'z')
            box(edge, cx + 1.72 * s, 1.89, -3.42, 0.24, 1.72, 0.14)
          }
          box(warn, cx, 2.43, -3.4, 0.66, 0.07, 0.12)
        }
      } else {
        box(panel, x, 14, -10, 4.5, 42, 4, 0.28)
        box(edge, x, 14, -7.9, 3.9, 42, 0.36, 0.16)
        for (const s of [-1, 1]) {
          box(dark, x + 1.64 * s, 14, -7.6, 0.24, 42, 0.24)
          box(neon, x + 1.65 * s, 14, -7.45, 0.11, 42, 0.06)
        }
        for (let j = 0; j <= 4; j++) {
          box(dark, x, j * 9, -8.1, 5.3, 1.87, 2, 0.14)
          box(edge, x, j * 9, -7, 4.9, 1.5, 0.34, 0.16)
          box(accent, x, j * 9, -6.74, 1.4, 0.37, 0.19)
        }
        for (let n = 0; n < 2; n++) {
          const y = 3 + n * 13
          box(edge, x + 13.5, y, -13, 27, 1.72, 2.4, 0.15)
          box(dark, x + 13.5, y, -11.68, 27, 0.72, 0.23)
          box(neon, x + 13.5, y, -11.51, 26.6, 0.12, 0.09)
        }
        box(accent, x - 8, 14, -12, 0.43, 46, 0.76)
        box(white, x - 8, 14, -11.54, 0.11, 46, 0.1)
        for (let a = 0; a < 6; a++) box(panel, x - 8, 2 + 6 * a, -11.42, 1.2, 0.35, 1.1, 0.08)
        for (let j = 0; j < 3; j++) {
          const cx = x + 5 + j * 3.6
          box(dark, cx, -0.44, -5.64, 3.6, 0.88, 3.7)
          box(edge, cx, 1.45, -5.9, 3.3, 2.9, 2.8, 0.26)
          box(dark, cx, 1.42, -4.5, 2.9, 2.4, 0.24, 0.12)
          box(panel, cx, 1.42, -4.34, 2.64, 2.11, 0.21, 0.09)
          for (const side of [-1, 1]) box(edge, cx + side * 0.94, 1.4, -4.18, 0.22, 2.1, 0.23, 0.07)
          box(accent, cx, 1.46, -4.19, 1.1, 0.37, 0.16)
          box(neon, cx, 1.42, -4.08, 0.85, 0.09, 0.1)
        }
        halo(x - 8, 9, -11.5, 6, 34, 0xff579a, 0.77)
      }
      flush()
    }
  if (sea)
    for (let i = -23; i <= 23; i++) {
      const x = i * 23 + 3
      for (let j = 0; j < 2; j++) rod(panel, x, 1.1 + j * 1.45, -9, 0.58, 23, 'x')
      for (let j = 0; j < 5; j++) rod(dark, x - 10 + 5 * j, 1.1, -9, 0.74, 0.26, 'x')
      halo(x, 21, -11, 22, 43, 0x1ab9ff, 0.26)
      flush()
    }
  // Backlit transit signs are behind the play plane. The threshold marks
  // the same x coordinate that triggers completion in the HUD.
  const signMaterials = new Map()
  function signMaterial(text, color) {
    const id = text + color
    if (signMaterials.has(id)) return signMaterials.get(id)
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 96
    const c = canvas.getContext('2d')
    c.fillStyle = '#09182c'
    c.fillRect(0, 0, 512, 96)
    c.fillStyle = color
    c.fillRect(0, 0, 9, 96)
    c.fillRect(503, 0, 9, 96)
    c.font = 'bold italic 65px sans-serif'
    c.textAlign = 'center'
    c.fillText(text, 256, 71, 455)
    const map = new T.CanvasTexture(canvas)
    map.colorSpace = T.SRGBColorSpace
    const material = new T.MeshBasicMaterial({ map, toneMapped: false })
    signMaterials.set(id, material)
    return material
  }
  function sign(text, x, y, color, w) {
    const plate = new T.Mesh(new T.BoxGeometry(w, (w * 96) / 512, 0.18), [
      dark,
      dark,
      dark,
      dark,
      signMaterial(text, color),
      dark,
    ])
    plate.position.set(x, y, -2.9)
    scene.add(plate)
  }
  for (const p of passages) {
    const ceiling = p.y + passageHeight
    sign('FLY  »', (p.left + p.right) / 2, ceiling - 2.05, '#6ceeff', 6)
    for (let x = p.left + 1; x < p.right; x += 4) {
      box(neon, x, ceiling - 0.26, -2.35, 2.9, 0.09, 0.12)
    }
    flush()
  }
  for (const x of [462, 870, 1376])
    sign('▲ AA  /  WALK BELOW', x - width, x === 1376 ? 29 : 58, '#ffb862', 18)
  const gear = equipment(scene, { box, brace, sign, halo, flush, metal, glow, dark, edge })
  const green = glow(0x52ffb5)
  for (const s of [-1, 1]) {
    const x = exit.x + s * 3.8
    box(dark, x, exit.y + 1.5, -2.6, 0.94, 9, 0.6)
    box(green, x, exit.y + 1.5, -2.23, 0.18, 9, 0.12)
    halo(x, exit.y + 1.5, -2.1, 2, 11, 0x39ffa3, 0.8)
  }
  sign('EXIT  »', exit.x, exit.y + 4.4, '#69ffba', 6.6)
  for (const s of [-1, 1]) box(green, exit.x, exit.y - 2.95, s * 1.9, 7.6, 0.08, 0.12)
  flush()
  // One local moving particle field follows the camera, wrapping at its edges.
  const count = night ? 1650 : sea ? 730 : 200
  const dust = new T.BufferGeometry(),
    xyz = new Float32Array(count * 3)
  for (let i = 0; i < xyz.length; i++) xyz[i] = Math.random()
  dust.setAttribute('position', new T.BufferAttribute(xyz, 3))
  const uniforms = { tick: { value: 0 }, focus: { value: new T.Vector2() }, wind: { value: 0 } }
  const motes = new T.Points(
    dust,
    new T.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: `uniform float tick,wind;uniform vec2 focus;varying float alpha;
 void main(){vec3 p=position;float t=tick*(.68+p.z*.6);
 vec2 v=p.xy*vec2(80.,48.)+vec2(t*(${night ? '-6.' : sky ? '2.4' : '0.38'}+wind*.22)+.24*sin(t*2.+p.x*7.),t*${night ? '-38.' : sea ? '1.25' : '0.32'});
 vec2 pos=mod(v-focus+vec2(40.,24.),vec2(80.,48.))-vec2(40.,24.)+focus;
 vec4 mv=modelViewMatrix*vec4(pos,p.z*14.-9.,1.);
 gl_Position=projectionMatrix*mv;
 gl_PointSize=clamp(${night ? '820.' : sea ? '240.' : '90.'}/(-mv.z)*(.25+p.z),1.,35.);
 alpha=.15+.4*p.z;}`,
      fragmentShader: `varying float alpha;void main(){vec2 p=gl_PointCoord-.5;float d=length(p);
 float a=${night ? '(1.-smoothstep(.01,.05,abs(p.x+.15*p.y)))*(1.-abs(p.y)*2.)' : sea ? '(1.-smoothstep(.02,.11,abs(d-.36)))*(.5-p.y*.85)' : '1.-smoothstep(.0,.48,d)'};
 gl_FragColor=vec4(.73,.93,1.,a*alpha);}`,
    }),
  )
  motes.frustumCulled = false
  scene.add(motes)
  // Fold a stepped fill and a view-dependent rim into the existing armor
  // shader. Keep the hangar's damage pulse and emissive details intact.
  function armor(root) {
    const finishes = new Set()
    root.traverse((part) => {
      const m = part.material
      if (!m?.isMeshStandardMaterial || finishes.has(m)) return
      finishes.add(m)
      const original = m.onBeforeCompile
      m.onBeforeCompile = function (shader, renderer) {
        original.call(this, shader, renderer)
        shader.uniforms.labRim = { value: new T.Color(pal.light) }
        shader.uniforms.labFill = {
          value: new T.Vector3(
            ...[null, [0.9, 0.95, 1.06], [0.36, 0.72, 0.96], [0.52, 0.7, 1.03], [0.91, 0.92, 1.04]][
              lab
            ],
          ),
        }
        shader.fragmentShader =
          'uniform vec3 labRim; uniform vec3 labFill;\n' +
          shader.fragmentShader.replace(
            '#include <opaque_fragment>',
            `
 float edgeF=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),3.);
 float face=dot(normal,normalize(vec3(.33,.85,.53)));
 float bands=.74+.14*smoothstep(-.1,.02,face)+.2*smoothstep(.42,.48,face);
 outgoingLight=outgoingLight*bands*labFill+labRim*edgeF*.46;
 #include <opaque_fragment>`,
          )
      }
    })
  }
  return {
    armor,
    initTextures(renderer) {
      renderer.initTexture(disc)
      for (const material of deckMaterials.values()) renderer.initTexture(material.map)
      for (const material of signMaterials.values()) renderer.initTexture(material.map)
    },
    step: gear.step,
    reset: gear.reset,
    update(focus, time, distance, sim, physics) {
      gear.render(sim, physics)
      scene.fog.near = distance + 1
      scene.fog.far = distance + (night ? 205 : sea ? 215 : 245)
      uniforms.tick.value = time
      uniforms.focus.value.set(focus.x, focus.y)
      uniforms.wind.value = sim.wind || 0
      for (const s of halos) s.visible = Math.abs(s.position.x - focus.x) < distance * 1.45
    },
  }
}
