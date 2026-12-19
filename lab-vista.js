import * as T from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { lab, theme } from './lab-layout.js'

// The sky has no features tied to screen coordinates. A world-space ray
// determines the colour even when the pilot orbits or changes altitude.
function sky(scene) {
  const dome = new T.Mesh(
    new T.SphereGeometry(1, 32, 16),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: {
        horizon: { value: new T.Color(theme.fog) },
        zenith: { value: new T.Color(theme.sky) },
      },
      vertexShader: `
      varying vec3 ray;
      void main(){
        ray = position;
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
        gl_Position = p.xyww;
      }`,
      fragmentShader: `
      varying vec3 ray;
      uniform vec3 horizon, zenith;
      void main(){
        float height = normalize(ray).y;
        gl_FragColor = vec4(mix(horizon, zenith, smoothstep(-0.29, 0.05, height)), 1.);
        #include <colorspace_fragment>
      }`,
    }),
  )
  dome.name = 'Sky dome'
  dome.frustumCulled = false
  dome.renderOrder = -100
  scene.add(dome)
}

// A cloud is a single closed mesh with a shallow base. Broad overlapping
// height profiles sculpt its crown without intersecting separate puff meshes.
function cloudGeometry(rand, shade, light) {
  const source = new T.IcosahedronGeometry(1, 16)
  source.deleteAttribute('uv')
  source.deleteAttribute('normal')
  const shape = mergeVertices(source)
  source.dispose()
  const { position } = shape.attributes
  const colors = new T.BufferAttribute(new Float32Array(position.count * 3), 3)
  const tint = new T.Color()
  const peaks = Array.from({ length: 8 }, (_, i) => ({
    x: -0.88 + 0.25 * i, z: rand() - 0.5,
    height: 0.35 + rand() * 1.15, width: 0.018 + rand() * 0.037,
  }))
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i)
    let crown = 0.28
    for (const p of peaks) {
      const distance = (x - p.x) ** 2 + 0.25 * (z - p.z) ** 2
      crown += p.height * Math.exp(-distance / p.width)
    }
    const base = 0.055 * Math.sin(11 * x + 2 * z) + 0.045 * Math.cos(6 * z)
    const h = base + y * (y > 0 ? crown : 0.26)
    position.setXYZ(i, x, h, z)
    tint.copy(shade).lerp(light, T.MathUtils.smoothstep(h + x * 0.15, -0.25, 0.85))
    colors.setXYZ(i, tint.r, tint.g, tint.b)
  }
  shape.setAttribute('color', colors)
  shape.computeVertexNormals()
  return shape
}

export function vista(scene, width) {
  sky(scene)
  const [shade, light] = [
    [],
    [0x9bc5ed, 0xfffcf5],
    [0x135286, 0x68bfd4],
    [0x152955, 0x435987],
    [0xf3b08a, 0xfff5d4],
  ][lab].map(c => new T.Color(c))
  let seed = lab * 2129
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const clouds = Array.from({ length: 6 }, () => cloudGeometry(rand, shade, light))
  const material = new T.MeshLambertMaterial({ vertexColors: true, emissive: shade.clone().multiplyScalar(0.42) })
  for (let row = 0; row < 2; row++) {
    for (let x = -width - 400 + 56 * row; x < width + 400; x += 112) {
      const cloud = new T.Mesh(clouds[Math.floor(rand() * clouds.length)], material)
      cloud.name = 'Cloud bank'
      cloud.position.set(x + rand() * 12, 43 + row * 27 + rand() * 11, -112 - 46 * row - rand() * 18)
      cloud.scale.set(34 + rand() * 14, 6 + rand() * 5, 12 + rand() * 8)
      cloud.rotation.y = (rand() - 0.5) * 0.45
      scene.add(cloud)
    }
  }
}
