import * as T from 'three'
import { lab } from './lab-layout.js'

const { sin, cos } = Math
const { smoothstep } = T.MathUtils

// One continuous height field from the foreground to the horizon. The
// valley, river and banks share triangles, so no layered caps can z-fight.
export function landscape(scene, width) {
  const [valley, slope, summit, water, shore] = [
    [],
    [0x83ab79, 0x548688, 0xcee3db, 0x3db9d3, 0xe7c891],
    [0x217384, 0x265579, 0x55b7bc, 0x123e69, 0x3f999a],
    [0x31455f, 0x23345b, 0x516b99, 0x1a5684, 0x436687],
    [0xe6a15f, 0xb96b54, 0xffdb92, 0x48b5d3, 0xffd99b],
  ][lab].map(c => new T.Color(c))
  const material = new T.MeshLambertMaterial({ vertexColors: true })
  const tint = new T.Color()
  const normal = new T.Vector3()
  const river = x => -39 + 8 * sin(x / 29) + 3 * cos(x / 13)
  function height(x, z) {
    // Stay below the playable floor across its full depth.
    const floor = -4.6 + 0.75 * sin(x / 12 + z / 7) + 0.55 * cos(x / 8 - z / 8)
    if (z >= -16) return floor
    const distance = Math.abs(z - river(x))
    const rise = smoothstep(-z, 36, 212)
    const u = x + 13 * sin(z / 26) + 6 * sin(x / 22)
    const v = z + 9 * cos(x / 37)
    const swell = 0.5 + 0.25 * sin(u / 31 + v / 21) + 0.25 * cos(u / 19 - v / 28)
    const folds = 0.5 + 0.25 * sin(u / 10 + v / 11) + 0.25 * cos(u / 13 - v / 8)
    const hills = (11 + rise * 71) * (0.14 + 0.86 * swell ** 1.55) + (3 + 8 * rise) * folds
    const ripples = sin(u / 5 + v / 8) * cos(v / 5 - u / 7)
    const bank = -1.5 + (hills + (1 + 2 * rise) * ripples) * smoothstep(distance, 4, 20)
    return floor + (bank - floor) * smoothstep(-z, 16, 28)
  }

  // World-space samples on both sides of each edge give adjacent strips
  // identical heights, colours and normals, even when culled independently.
  const spacing = 2, span = 96, front = 20, depth = 300
  for (let start = -width - 480; start < width + 480; start += span) {
    const grid = new T.PlaneGeometry(span, depth, span / spacing, depth / spacing)
    const { position, normal: normals } = grid.attributes
    const colors = new T.BufferAttribute(new Float32Array(position.count * 3), 3)
    for (let i = 0; i < position.count; i++) {
      const x = start + span / 2 + position.getX(i)
      const z = front - depth / 2 - position.getY(i)
      const y = height(x, z)
      position.setXYZ(i, x, y, z)
      normal.set(height(x - 1, z) - height(x + 1, z), 2, height(x, z - 1) - height(x, z + 1)).normalize()
      normals.setXYZ(i, normal.x, normal.y, normal.z)
      const distance = Math.abs(z - river(x))
      tint.copy(valley).lerp(slope, smoothstep(y, 4, 35) * 0.72 + 0.28 * (1 - normal.y))
      tint.lerp(summit, smoothstep(y + 4 * sin(x / 8), 39, 64))
      tint.lerp(shore, 1 - smoothstep(distance, 5, 10))
      tint.lerp(water, 1 - smoothstep(distance, 3, 5))
      // Shade folds in the same world-space direction across the full valley.
      const light = 0.72 * normal.y - 0.58 * normal.x + 0.38 * normal.z
      tint.multiplyScalar(0.48 + 0.54 * smoothstep(light, -0.25, 0.92) + 0.07 * cos(x / 6 + z / 4))
      colors.setXYZ(i, tint.r, tint.g, tint.b)
    }
    grid.setAttribute('color', colors)
    const strip = new T.Mesh(grid, material)
    strip.name = 'Valley ' + start
    scene.add(strip)
  }
}
