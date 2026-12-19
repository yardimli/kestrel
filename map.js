import {lab,labDecks,halfSpan,stageHeight} from './lab-layout.js'
import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// Coordinates are in the player's XY plane. The visible deck and the
// collision face are built from the same rectangle, including its underside.
export const width = lab ? halfSpan : 240,
  roof = lab ? stageHeight : 56
export const solids = [
  { left: -width, right: width, top: 0, bottom: -3 },
  { left: -width, right: width, top: roof + 3, bottom: roof },
  ...(lab ? labDecks() : [-1, 1].flatMap((s) =>
    [
      [28, 60, 6.5, 0],
      [60, 96, 15, 13.6],
      [96, 132, 23, 21.6],
      [132, 168, 31, 29.6],
      [168, 204, 39, 37.6],
      [204, width, 47, 45.6],
    ].map(([a, b, top, bottom]) => ({
      left: s > 0 ? a : -b,
      right: s > 0 ? b : -a,
      top,
      bottom,
    })),
  )),
]

// A painted steel panel atlas, repeated across each recessed bay.
function texture(w, h, paint) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  paint(ctx, w, h)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  // Trilinear mip filtering keeps narrow channels stable at grazing angles.
  map.generateMipmaps = true
  map.minFilter = T.LinearMipmapLinearFilter
  map.anisotropy = 8
  return map
}
function paintWall(c, w, h) {
  const fill = (color, x, y, a, b) => {
    c.fillStyle = color
    c.fillRect(x, y, a, b)
  }
  const gradient = c.createLinearGradient(0, 0, 0, h)
  gradient.addColorStop(0, '#3e596b')
  gradient.addColorStop(0.5, '#69818c')
  gradient.addColorStop(1, '#263c50')
  fill(gradient, 0, 0, w, h)
  for (let x = 0; x < w; x += 128)
    for (let y = 0; y < h; y += 256) {
      fill('#152c3966', x, y, 3, 256)
      fill('#dbf5ff33', x + 3, y, 2, 256)
      fill('#152c3999', x, y, 128, 4)
      for (let i of [9, 114]) for (let j of [10, 244]) fill('#172f40', x + i, y + j, 4, 4)
      if ((x + y) % 384 === 0)
        for (let j = 0; j < 6; j++) fill('#152d3e', x + 24, y + 30 + j * 8, 80, 4)
    }
  for (let i = 0; i < 12000; i++)
    fill(
      i % 2 ? '#000e191a' : '#ffffff10',
      Math.random() * w,
      Math.random() * h,
      1,
      Math.random() * 7,
    )
}
export function drawHangar(scene) {
  const materials = new Map(),
    batches = new Map()
  function steel(color) {
    if (!materials.has(color))
      materials.set(color, new T.MeshStandardMaterial({ color, roughness: 0.61, metalness: 0.34 }))
    return materials.get(color)
  }
  const light = (color) => new T.MeshBasicMaterial({ color })
  const dark = steel(0x162935),
    blue = steel(0x304b5c),
    metal = steel(0x718996),
    white = steel(0xbac9ca),
    orange = steel(0xf26019)
  const ice = light(0xb4f5ff),
    amber = light(0xff923d),
    black = steel(0x0c1a25)
  const lightWindow = new T.MeshBasicMaterial({
    map: texture(32, 128, (c, w, h) => {
      const g = c.createLinearGradient(0, 0, 0, h)
      g.addColorStop(0, '#d5fcff')
      g.addColorStop(0.35, '#85c6dc')
      g.addColorStop(1, '#38657d')
      c.fillStyle = g
      c.fillRect(0, 0, w, h)
    }),
  })
  // Paint the grille slats together so their edges filter together as the camera moves.
  const grille = new T.MeshStandardMaterial({
    roughness: 0.85,
    metalness: 0.25,
    map: texture(256, 192, (c, w, h) => {
      c.fillStyle = '#102331'
      c.fillRect(0, 0, w, h)
      for (let y = 0; y < h; y += 32) {
        c.fillStyle = '#476374'
        c.fillRect(0, y, w, 12)
        c.fillStyle = '#597481'
        c.fillRect(0, y, w, 3)
        c.fillStyle = '#203847'
        c.fillRect(0, y + 12, w, 5)
      }
    }),
  })
  const deck = new T.MeshStandardMaterial({
    roughness: 0.5,
    metalness: 0.55,
    map: texture(256, 768, (c, w, h) => {
      c.fillStyle = '#869ca8'
      c.fillRect(0, 0, w, h)
      for (let y = 0; y < h; y += 192) {
        c.fillStyle = '#304558'
        c.fillRect(0, y, w, 3)
        for (let a of [9, 239]) for (let b of [9, 178]) c.fillRect(a, y + b, 5, 5)
      }
      // Split the seam across adjoining tiles instead of leaving a subpixel hole.
      c.fillStyle = '#364f61'
      c.fillRect(0, 0, 2, h)
      c.fillRect(w - 2, 0, 2, h)
      for (let i = 0; i < 2600; i++) {
        c.fillStyle = '#27344217'
        c.fillRect(Math.random() * w, Math.random() * h, Math.random() * 15, 1)
      }
    }),
  })
  const wall = new T.MeshStandardMaterial({ map: texture(1024, 1024, paintWall), roughness: 0.8 })
  const stripe = new T.MeshBasicMaterial({
    map: texture(256, 64, (c) => {
      c.fillStyle = '#172634'
      c.fillRect(0, 0, 256, 64)
      c.fillStyle = '#ff762d'
      for (let i = -64; i < 256; i += 64) {
        c.beginPath()
        c.moveTo(i, 64)
        c.lineTo(i + 40, 0)
        c.lineTo(i + 72, 0)
        c.lineTo(i + 32, 64)
        c.fill()
      }
    }),
  })
  // Merge stationary details by material within each bay so the camera can
  // discard whole bays as it scrolls. Keep luminous trim independent of lights.
  function box(m, x, y, z, w, h, d, angle = 0) {
    const geo = new T.BoxGeometry(w, h, d).rotateZ(angle).translate(x, y, z)
    if (!batches.has(m)) batches.set(m, [])
    batches.get(m).push(geo)
  }
  function flush() {
    for (const [mat, geos] of batches) {
      const obj = new T.Mesh(mergeGeometries(geos), mat)
      obj.receiveShadow = true
      scene.add(obj)
      geos.forEach((g) => g.dispose())
    }
    batches.clear()
  }
  function sign(text, x, y, z, w, h, color = '#d2e1e4') {
    const map = texture(512, 256, (c) => {
      c.fillStyle = color
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.font = '900 240px Arial'
      c.fillText(text, 256, 139, 500)
    })
    const plane = new T.Mesh(
      new T.PlaneGeometry(w, h),
      new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
    )
    plane.position.set(x, y, z)
    scene.add(plane)
  }
  // Soft pools below the door lights fade across the steel panels.
  const beam = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: `varying vec2 vUv;
 void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 vUv;
 void main(){
 float edge=abs(vUv.x-.5)*2.;
 float spread=1.-smoothstep(.23,.96,edge*(.8+.65*vUv.y));
 gl_FragColor=vec4(.48,.83,1.,.19*spread*vUv.y*vUv.y);
 }`,
  })
  const endBay = Math.ceil(width / 18 - 0.5)
  for (let bay = -endBay; bay <= endBay; bay++) {
    const x = bay * 18
    for (let y = 0; y < roof; y += 16) {
      box(wall, x, y + 8, -10, 18, 16, 0.45)
      // Deep sliding blast doors with inset service panels and overhead windows.
      box(black, x, y + 5.3, -9.525, 14, 10.6, 0.5)
      for (const s of [-1, 1]) {
        const a = x + s * 3.12
        box(wall, a, y + 4.95, -9.11, 6.15, 9.9, 0.33)
        box(blue, a, y + 1.3, -8.7975, 6.08, 2.6, 0.295)
        box(dark, a, y + 2.61, -8.62, 6.1, 0.13, 0.18)
        box(orange, a, y + 2.81, -8.61, 6.1, 0.15, 0.16)
        box(grille, a + s * 1.8, y + 1.025, -8.62, 1.4, 1.14, 0.08)
        box(metal, x + s * 6.54, y + 5, -8.85, 0.58, 10, 0.85)
        box(orange, x + s * 6.54, y + 2, -8.3275, 0.58, 4, 0.195)
        box(ice, x + s * 6.54, y + 7.9, -8.35, 0.09, 2.8, 0.19)
        // The right post is also the next bay's left post. Draw it once.
        if (s > 0 || bay === -endBay) {
          box(dark, x + s * 9, y + 8, -8.5875, 0.9, 16, 2.375)
          box(metal, x + s * 9, y + 8, -7.27, 0.51, 16, 0.26)
        }
        for (let k = 0; k < 3; k++)
          box(blue, x + s * (7.28 + k * 0.36), y + 8, -8.65, 0.22, 16, 0.29)
        for (let k = 0; k < 5; k++) box(dark, x + s * 7.8, y + 1 + k * 3.1, -8.32, 1.45, 0.14, 0.25)
        box(blue, x + s * 7.06, y + 13.4, -6.65, 0.46, 6.4, 0.68, s * -0.56)
      }
      box(dark, x, y + 10.25, -8.7, 14.5, 0.7, 1)
      const wash = new T.Mesh(new T.PlaneGeometry(11, 7), beam)
      wash.position.set(x, y + 6.36, -8.48)
      scene.add(wash)
      box(ice, x, y + 9.87, -8.13, 5.8, 0.095, 0.15)
      for (const s of [-1, 1]) {
        box(dark, x + 4.6 * s, y + 9.92, -8.08, 2.3, 0.25, 0.5)
        box(amber, x + 4.6 * s, y + 9.79, -7.81, 1.8, 0.065, 0.1)
      }
      box(stripe, x, y + 1.37, -8.54, 3.9, 0.34, 0.1)
      for (let k = -4; k <= 4; k++) {
        box(lightWindow, x + k * 1.73, y + 13.47, -9.5, 1.61, 2.85, 0.18)
        box(blue, x + k * 1.73, y + 13.72, -9.25, 1.65, 0.08, 0.15)
      }
      box(black, x, y + 11.05, -7.78, 18, 0.52, 3.4)
      box(orange, x, y + 11.16, -6.0175, 18, 0.28, 0.125)
      for (let j = -8; j <= 8; j += 2) box(metal, x + j, y + 11.84, -6.2, 0.065, 1.17, 0.12)
      for (let h of [11.8, 12.4]) box(metal, x, y + h, -6.2, 18, 0.06, 0.08)
      sign(String(endBay + bay + (y / 16) * (2 * endBay + 1)).padStart(2, '0'), x, y + 6.05, -8.83, 6.8, 4.8, '#abbec5')
      box(dark, x, y + 15.75, -7.375, 18, 0.44, 4.75)
      for (const a of [-5, 5]) box(ice, x + a, y + 15.5, -5.25, 5.6, 0.11, 0.2)
    }
    flush()
  }
  for (const s of [-1, 1]) {
    box(wall, s * (width + 0.6), roof / 2, 0, 1.2, roof + 0.2, 18)
    for (let y = 1; y < roof; y += 3) box(orange, s * width, y, 0, 0.04, 0.25, 16)
  }
  for (const p of solids) {
    const w = p.right - p.left,
      x = (p.left + p.right) / 2,
      y = p.top
    const z = 3.6
    // Tile the cross-section from back to front. Even a small overlap puts
    // two end caps in the same plane when looking along a ledge.
    const base = p.bottom
    const underside = y - 0.12
    box(blue, x, (underside + base) / 2, -3, w, underside - base, 13)
    box(dark, x, y - 0.06, -6.5, w, 0.12, 6)
    if (y > roof) continue
    // Deck ends at Z 3.50. The beam spans 3.50–3.76 and the trim starts there.
    box(dark, x, y - 0.48, z + 0.03, w, 0.96, 0.26)
    box(metal, x, y - 0.115, z + 0.195, w, 0.23, 0.07)
    box(black, x, y - 0.77, z + 0.19, w, 0.22, 0.06)
    box(orange, x, y - 0.27, z + 0.19, w, 0.08, 0.06)
    for (let a = p.left; a < p.right - 0.01; a += 2) {
      const b = Math.min(2, p.right - a)
      box(deck, a + b / 2, y - 0.06, 0, b, 0.12, 7)
      // Reserve a clear bay on either side of the height label.
      const label = y > 0 && Math.abs(a + b / 2 - x) < 2
      if (!label) box(dark, a + b / 2, y - 0.41, z + 0.2, b - 0.06, 0.12, 0.05)
      // Leave the end tiles clear for the orange cross-stripes.
      const covered = y === 0 && solids.some((s) => s.bottom === 0 && a >= s.left && a < s.right)
      if (!covered && a > p.left && a + b < p.right)
        for (const side of [-1, 1])
          box(white, a + b / 2, y + 0.006, side * 2.36, b * 0.74, 0.012, 0.075)
      if (!label && a > p.left && a + b < p.right && (a - p.left) % 6 === 0)
        box(ice, a + b / 2, y - 0.54, z + 0.24, b * 0.53, 0.08, 0.06)
    }
    for (const side of [-1, 1]) {
      const edge = x + side * (w / 2 - 1.04)
      box(stripe, edge, y - 0.52, z + 0.26, 2, 0.32, 0.03)
      box(amber, edge, y - 0.08, z + 0.26, 1.94, 0.07, 0.04)
      box(orange, edge, y + 0.009, 0, 0.14, 0.018, 7.2)
      if (p.bottom === 0 && y > 0) {
        const face = x + (side * w) / 2
        for (let i = -8; i <= 3; i += 2) {
          box(dark, face + side * 0.0125, y / 2, i, 0.025, y, 1.93)
          box(blue, face + side * 0.04, y / 2, i, 0.07, y - 0.48, 1.74)
          box(orange, face + side * 0.09, y - 0.37, i, 0.025, 0.33, 1.78)
          box(metal, face + side * 0.09, 0.45, i, 0.03, 0.66, 1.8)
          box(ice, face + side * 0.1, y - 1.04, i, 0.03, 0.09, 1.25)
        }
        box(dark, edge, y / 2 - 0.48, z + 0.07, 1.6, y - 0.96, 0.34)
        box(orange, edge, y / 2 - 0.5, z + 0.26, 0.32, y - 1.1, 0.13)
      }
    }
    if (y > 0) {
      box(black, x, y - 0.58, z + 0.25, 2.6, 0.5, 0.06)
      sign('+' + y.toFixed(1), x, y - 0.58, z + 0.29, 2.05, 0.39)
    }
    flush()
  }
  // Painted landing strip on the main floor.
  for (let i = -5; i <= 5; i++) {
    box(orange, i * 2.2, 0.009, 3, 0.97, 0.018, 0.13)
    box(white, i * 2.2, 0.009, -3, 0.97, 0.018, 0.13)
  }
  flush()
}
