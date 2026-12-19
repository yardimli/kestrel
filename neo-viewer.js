import * as T from './node_modules/three/build/three.module.js'
import { animateType, planPatrols } from './neo-motion.js'
const $ = (id) => document.getElementById(id),
  host = document.querySelector('main')
const renderer = new T.WebGLRenderer({ antialias: true, alpha: true })
const canvas = renderer.domElement
host.append(canvas)
const camera = new T.OrthographicCamera(-1, 1, 1, -1, 1, 5000)
const scene = new T.Scene(),
  art = new T.Group(),
  collision = new T.Group()
const enemies = new T.Group()
let models
scene.add(art, collision, enemies)
let stages,
  data,
  index = 0,
  x = 0,
  y = 0,
  zoom = 1,
  w,
  h,
  request = 0
const mini = $('mini'),
  ctx = mini.getContext('2d')
const clamp = T.MathUtils.clamp
// Decode vertex tints once per channel. The artwork and vertex colors are both sRGB.
const linear = Array.from(
  { length: 256 },
  (_, i) => new T.Color().setRGB(i / 255, 0, 0, T.SRGBColorSpace).r,
)
// Preview the single-player stage effects separately from the static scenery.
const blocks = new T.Group(),
  doors = new T.Group(),
  hazards = new T.Group(),
  drops = new T.Group()
scene.add(blocks, doors, hazards, drops)
renderer.localClippingEnabled = true
let props,
  playing = true,
  elapsed = 0,
  previous = 0,
  doorOverride = null,
  hitStart
const actions = [],
  fragments = [],
  units = [],
  animators = []
const bossScene = new T.Scene(),
  bossCamera = new T.OrthographicCamera(-1, 1, 1, -1, 1, 4000)
let boss = null
function draw() {
  if (!boss) return renderer.render(scene, camera)
  const r = boss.radius * Math.max(1, h / w)
  bossCamera.position.z = 1500
  Object.assign(bossCamera, { left: (-r * w) / h, right: (r * w) / h, top: r, bottom: -r })
  bossCamera.updateProjectionMatrix()
  renderer.render(bossScene, bossCamera)
}
function registerMotion(d) {
  for (const { code, target, frames, material, rate } of d.tracks) {
    const meshes = art.children.filter((m) =>
      code === 152 ? m.userData.mat === material : m.name === target,
    )
    const end = frames.at(-1)[0]
    if (!meshes.length || !end) continue
    const keys = frames.map(([, ...v]) =>
      code === 75 ? new T.Quaternion(...v).normalize() : new T.Vector3(...v),
    )
    actions.push((time) => {
      const t = (time * rate) % end
      const i = frames.findIndex((f) => f[0] > t)
      if (i < 1) return
      const f = (t - frames[i - 1][0]) / (frames[i][0] - frames[i - 1][0])
      for (const mesh of meshes) {
        if (code === 75) mesh.quaternion.slerpQuaternions(keys[i - 1], keys[i], f)
        else if (code === 72) mesh.position.lerpVectors(keys[i - 1], keys[i], f)
        else if (mesh.material.map)
          mesh.material.map.offset.set(
            T.MathUtils.lerp(keys[i - 1].x, keys[i].x, f),
            T.MathUtils.lerp(keys[i - 1].y, keys[i].y, f),
          )
      }
    })
  }
}
function dynamics(d) {
  registerMotion(d)
  for (const block of d.blocks) buildMeshes(block, null, blocks)
  for (const m of blocks.children) m.position.z += 50
  const [dx, dy] = d.exit
  buildMeshes(props.door, null, doors)
  // Slide the rigid plate behind its housing. The archive has no shutter keys.
  for (const m of doors.children) {
    m.position.set(dx, dy, 110)
    if (m.name === 'maindoor') {
      m.material.clippingPlanes = [new T.Plane(new T.Vector3(0, -1, 0), dy + 13)]
      actions.push((t) => {
        const openness =
          doorOverride ?? T.MathUtils.smoothstep(Math.sin(t * 1.28 - 1.5), -0.52, 0.52)
        m.position.y = dy + 26 * openness
      })
    } else if (m.name.includes('kasan'))
      actions.push((t) => (m.material.opacity = 0.68 + 0.28 * Math.sin(t * 4)))
  }
  // The type-128 hazard spans also exist on maps with no scenery at all.
  for (const [sx, sy, length] of d.hazards) {
    const material = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: { clock: { value: 0 }, span: { value: length }, strength: { value: 1 } },
      vertexShader:
        'varying vec2 v; void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 v; uniform float clock,span,strength;
 void main(){
 float x=v.x*span;float a=clock*6.;
 float y=abs(v.y-.5+.04*sin(x*.75+a)+.025*sin(x*1.73-a));
 float pulse=.72+.28*sin(x*.32-a);
 float glow=exp(-y*7.)*pulse;
 float core=exp(-y*42.);
 gl_FragColor=vec4(vec3(1.,.14,.025)*glow+vec3(1.,.85,.48)*core,strength);
 }`,
    })
    const m = new T.Mesh(new T.PlaneGeometry(length, 16), material)
    m.position.set(sx, sy, 60)
    hazards.add(m)
    actions.push((t) => {
      material.uniforms.clock.value = t
      material.uniforms.strength.value = art.visible ? 0.46 : 1
    })
  }
}
let lastOverview = 0
function updateUnits(time) {
  const mode = $('patrol').value
  for (const unit of units) unit.move?.(mode === 'patrol' ? time : 0)
  for (const animate of animators) animate(time, mode)
}
$('patrol').onchange = () => {
  updateUnits(elapsed)
  render()
}
function advance(time) {
  const dt = Math.min(0.08, (time - previous) / 1000)
  previous = time
  if (data && playing && !document.hidden) {
    elapsed += dt
    for (const step of actions) step(elapsed)
    if (boss) boss.root.rotation.y = 0.42 * Math.sin(elapsed * 0.84)
    for (const f of fragments) {
      const age = elapsed - f.time
      f.mesh.position.y = f.y + Math.min(1, age * 3) * 7 + Math.sin(age * 3) * 1.6
      f.mesh.scale.setScalar(1 + 0.09 * Math.sin(age * 5))
    }
    draw()
    if (time - lastOverview > 100 && !boss) {
      overview(w / (2 * zoom), h / (2 * zoom))
      lastOverview = time
    }
  }
  requestAnimationFrame(advance)
}
requestAnimationFrame(advance)
function jumpTo([sx, sy]) {
  if (boss) {
    $('boss').value = ''
    $('boss').onchange()
  }
  zoom = Math.max(fit(), Math.min(w / 180, h / 114))
  x = sx
  y = sy
  render()
}
function toggleLayer(id, group) {
  $(id).onclick = () => {
    group.visible = !group.visible
    $(id).setAttribute('aria-pressed', group.visible)
    render()
  }
}
toggleLayer('blocks', blocks)
toggleLayer('hazards', hazards)
toggleLayer('doors', doors)
toggleLayer('drops', drops)
$('pause').onclick = () => {
  playing = !playing
  $('pause').textContent = playing ? 'Pause' : 'Play'
}
$('exit').onclick = () => {
  if (!data) return
  if (!doors.visible) $('doors').click()
  jumpTo(data.exit)
}
let beamIndex = 0,
  blockIndex = 0
$('beam').onclick = () => {
  if (!data?.hazards.length) return
  if (!hazards.visible) $('hazards').click()
  jumpTo(data.hazards[beamIndex++ % data.hazards.length])
}
$('block').onclick = () => {
  if (!data?.blocks.length) return
  if (!blocks.visible) $('blocks').click()
  jumpTo(data.blocks[blockIndex++ % data.blocks.length].parts[0].shift)
}
$('restore').onclick = () => {
  if (!data) return
  clear()
  build(data)
  actions.forEach((fn) => fn(0))
  render()
}
// Drops are an interactive demonstration. The map has no verified per-kill reward table.
function reward(sx, sy) {
  const green = fragments.length % 2 === 0
  const group = new T.Mesh(
    new T.SphereGeometry(3.8, 20, 14),
    new T.MeshBasicMaterial({ color: green ? 0x4affad : 0xff5053 }),
  )
  group.position.set(sx, sy, 660)
  drops.add(group)
  for (const [radius, color, opacity] of [
    [5.7, group.material.color, 0.22],
    [7.4, group.material.color, 0.11],
    [1.65, 0xffffff, 0.93],
  ]) {
    const shell = new T.Mesh(
      new T.SphereGeometry(radius, 16, 12),
      new T.MeshBasicMaterial({ color, opacity, transparent: true, depthWrite: false }),
    )
    if (radius < 2) shell.position.set(-1, 1, 3)
    group.add(shell)
  }
  fragments.push({ mesh: group, time: elapsed, y: sy })
}
canvas.addEventListener('pointerdown', (e) => {
  hitStart = [e.clientX, e.clientY]
})
canvas.addEventListener('click', (e) => {
  if (
    !data ||
    boss ||
    !hitStart ||
    Math.hypot(e.clientX - hitStart[0], e.clientY - hitStart[1]) > 4
  )
    return
  const px = x + (e.offsetX - w / 2) / zoom,
    py = y + (h / 2 - e.offsetY) / zoom
  const [dx, dy] = data.exit
  if (doors.visible && Math.abs(px - dx) < 11 && Math.abs(py - dy) < 25) {
    doorOverride = doorOverride === 1 ? 0 : doorOverride === 0 ? null : 1
    actions.forEach((fn) => fn(elapsed))
    render()
    return
  }
  if (drops.visible) {
    const pickup = fragments.find(
      (f) => f.mesh.visible && Math.hypot(px - f.mesh.position.x, py - f.mesh.position.y) < 7,
    )
    if (pickup) {
      pickup.mesh.visible = false
      render()
      return
    }
  }
  const tile =
    blocks.visible &&
    blocks.children.find(
      (m) => m.visible && Math.abs(m.position.x - px) <= 4.1 && Math.abs(m.position.y - py) <= 4.1,
    )
  if (tile) {
    for (const m of blocks.children) if (m.position.equals(tile.position)) m.visible = false
    if (drops.visible) reward(tile.position.x, tile.position.y)
    render()
    return
  }
  if (!enemies.visible || !drops.visible) return
  const spawn = units
    .filter((s) => models[s[0]] && !s.removed)
    .sort((a, b) => Math.hypot(px - a[1], py - a[2]) - Math.hypot(px - b[1], py - b[2]))[0]
  if (!spawn || Math.hypot(px - spawn[1], py - spawn[2]) > 9) return
  for (const m of enemies.children) {
    const i = m.userData.spawns.indexOf(spawn)
    if (i >= 0) {
      m.setMatrixAt(i, new T.Matrix4().makeScale(0, 0, 0))
      m.instanceMatrix.needsUpdate = true
    }
  }
  spawn.removed = true
  reward(spawn[1], spawn[2])
  render()
})
// Boss positions aren't identified. Display each in a separate inspection view.
$('boss').onchange = () => {
  const key = $('boss').value
  if (boss) {
    disposeGroup(boss.root)
    bossScene.clear()
    boss = null
  }
  if (key && props) {
    const root = new T.Group()
    buildMeshes(props[key], null, root)
    const box = new T.Box3().setFromObject(root)
    const center = box.getCenter(new T.Vector3())
    for (const m of root.children) m.position.sub(center)
    bossScene.add(root)
    boss = { root, radius: box.getSize(new T.Vector3()).length() * 0.56 }
  }
  $('bossLabel').hidden = !boss
  $('status').hidden = !!boss
  render()
}

function buildMeshes(d, placements, group = art) {
  const maps = (d.textures || []).map(([w, h, raw]) => {
    const tex = new T.DataTexture(
      Uint8Array.from(atob(raw), (c) => c.charCodeAt(0)),
      w,
      h,
    )
    tex.colorSpace = T.SRGBColorSpace
    tex.wrapS = tex.wrapT = T.RepeatWrapping
    tex.magFilter = T.LinearFilter
    tex.minFilter = T.LinearMipmapLinearFilter
    tex.generateMipmaps = true
    tex.needsUpdate = true
    return tex
  })
  for (const obj of d.parts || []) {
    const add = /^add_|kasan/i.test(obj.name)
    for (const [buf, mat, indices] of obj.draws) {
      const g = new T.BufferGeometry(),
        attrs = new T.InterleavedBuffer(new Float32Array(obj.arrays[buf]), 9)
      const values = attrs.array
      for (let i = 0; i < values.length; i += 9) {
        for (let j = 5; j <= 7; j++) values[i + j] = linear[values[i + j]]
        values[i + 8] /= 255
      }
      g.setAttribute('position', new T.InterleavedBufferAttribute(attrs, 3, 0))
      g.setAttribute('uv', new T.InterleavedBufferAttribute(attrs, 2, 3))
      g.setAttribute('color', new T.InterleavedBufferAttribute(attrs, 4, 5))
      g.setIndex(indices)
      const material = new T.MeshBasicMaterial({
        map: maps[d.materials[mat]] || null,
        side: T.DoubleSide,
        vertexColors: true,
        alphaTest: 0.05,
        transparent: add || obj.name.startsWith('tra_'),
        depthWrite: !add,
        blending: add ? T.AdditiveBlending : T.NormalBlending,
      })
      if (!placements) {
        const mesh = new T.Mesh(g, material)
        mesh.position.fromArray(obj.shift || [0, 0, 0])
        mesh.name = obj.name
        mesh.userData.mat = mat
        if (obj.chain)
          for (const [tr, rot, size] of [...obj.chain].reverse())
            mesh.applyMatrix4(
              new T.Matrix4().compose(
                new T.Vector3(...tr),
                new T.Quaternion(...rot).normalize(),
                new T.Vector3(...size),
              ),
            )
        group.add(mesh)
        continue
      }
      // Each part shares one draw and one animated pose across its instances.
      const local = new T.Matrix4()
      for (const [translation, rotation, scale] of obj.chain || []) {
        local.multiply(
          new T.Matrix4().compose(
            new T.Vector3(...translation),
            new T.Quaternion(...rotation).normalize(),
            new T.Vector3(...scale),
          ),
        )
      }
      const mesh = place(g, material, placements, local)
      Object.assign(mesh.userData, { node: obj.node, weights: obj.skin?.[buf], mat })
    }
  }
}
function place(g, material, positions, local) {
  const mesh = new T.InstancedMesh(g, material, positions.length)
  positions.forEach(([, sx, sy], i) => {
    // Lift the layer in front of the scenery without changing map coordinates.
    mesh.setMatrixAt(i, new T.Matrix4().makeTranslation(sx, sy, 500).multiply(local))
  })
  mesh.userData.spawns = positions
  enemies.add(mesh)
  return mesh
}
function build(d) {
  buildMeshes(d)
  dynamics(d)
  const byType = new Map(),
    unknown = []
  units.push(...planPatrols(d, models))
  for (const spawn of units) {
    const id = spawn[0]
    if (!models[id]) {
      unknown.push(spawn)
      continue
    }
    if (!byType.has(id)) byType.set(id, [])
    byType.get(id).push(spawn)
  }
  for (const [id, positions] of byType) {
    const start = enemies.children.length
    buildMeshes(models[id], positions)
    animators.push(animateType(models[id], enemies.children.slice(start)))
  }
  if (unknown.length)
    place(
      new T.RingGeometry(2.5, 4, 4),
      new T.MeshBasicMaterial({ color: 0xffbd57 }),
      unknown,
      new T.Matrix4(),
    )
  if (unknown.length) animators.push(animateType(null, enemies.children.slice(-1)))
  actions.push(updateUnits)
  const verts = []
  for (let i = 0; i < d.lines.length; i += 2) verts.push(d.lines[i], d.lines[i + 1], 1000)
  const geom = new T.BufferGeometry()
  geom.setAttribute('position', new T.Float32BufferAttribute(verts, 3))
  collision.add(
    new T.LineSegments(
      geom,
      new T.LineBasicMaterial({ color: 0x58ffff, depthTest: false, transparent: true }),
    ),
  )
}
function clear() {
  for (const group of [art, collision, enemies, blocks, doors, hazards, drops]) disposeGroup(group)
  actions.length = fragments.length = units.length = animators.length = 0
  beamIndex = blockIndex = elapsed = 0
  doorOverride = null
}
function disposeGroup(group) {
  const textures = new Set()
  group.traverse((m) => {
    if (!m.geometry) return
    if (m.isInstancedMesh) m.dispose()
    m.geometry.dispose()
    if (m.material.map) textures.add(m.material.map)
    m.material.dispose()
  })
  textures.forEach((t) => t.dispose())
  group.clear()
}
// Use the same world coordinates for the orthographic view and overview rectangle.
function render() {
  if (!data || !w || !h) return
  const a = w / (2 * zoom),
    b = h / (2 * zoom)
  x = a >= data.width / 2 ? data.width / 2 : clamp(x, a, data.width - a)
  y = b >= 176 ? 0 : clamp(y, b - 176, 176 - b)
  camera.position.set(x, y, 2000)
  Object.assign(camera, { left: -a, right: a, top: b, bottom: -b })
  camera.updateProjectionMatrix()
  for (const m of art.children)
    if (/beam|damage/i.test(m.name) && !m.name.includes('moto')) m.visible = hazards.visible
  $('inspect').hidden = true
  $('enemies').setAttribute('aria-pressed', enemies.visible)
  draw()
  $('scale').value = Math.round(zoom * 100) + '%'
  $('pos').textContent = 'X ' + Math.round(x) + '   Y ' + Math.round(y)
  $('art').setAttribute('aria-pressed', art.visible)
  $('lines').setAttribute('aria-pressed', collision.visible)
  overview(a, b)
}
function overview(a, b) {
  const W = mini.width,
    H = mini.height,
    s = W / data.width,
    t = H / 352
  ctx.clearRect(0, 0, W, H)
  ctx.strokeStyle = '#73afc8'
  ctx.lineWidth = devicePixelRatio
  ctx.beginPath()
  for (let i = 0; i < data.lines.length; i += 4) {
    const l = data.lines
    ctx.moveTo(l[i] * s, H / 2 - l[i + 1] * t)
    ctx.lineTo(l[i + 2] * s, H / 2 - l[i + 3] * t)
  }
  ctx.stroke()
  if (doors.visible) {
    ctx.fillStyle = '#64ffc6'
    ctx.fillRect(data.exit[0] * s - 2, H / 2 - data.exit[1] * t - 5, 4, 10)
  }
  if (hazards.visible) {
    ctx.fillStyle = '#ff542e'
    for (const [hx, hy, len] of data.hazards)
      ctx.fillRect((hx - len / 2) * s, H / 2 - hy * t - 1, len * s, 2)
  }
  if (enemies.visible)
    for (const spawn of units) {
      if (spawn.removed) continue
      const [id, sx, sy] = spawn
      ctx.fillStyle = models[id] ? '#ff7966' : '#ffc164'
      ctx.fillRect(
        sx * s - devicePixelRatio,
        H / 2 - sy * t - devicePixelRatio,
        2.5 * devicePixelRatio,
        2.5 * devicePixelRatio,
      )
    }
  const rect = [
    Math.max(1, (x - a) * s),
    Math.max(1, H / 2 - (y + b) * t),
    Math.min(W - 2, 2 * a * s),
    Math.min(H - 2, 2 * b * t),
  ]
  ctx.fillStyle = '#ff994533'
  ctx.strokeStyle = '#ff9945'
  ctx.lineWidth = 2 * devicePixelRatio
  ctx.fillRect(...rect)
  ctx.strokeRect(...rect)
}
function fit() {
  return Math.min(w / data.width, h / 352)
}
function start() {
  zoom = Math.max(fit(), h / 430)
  x = 0
  y = 0
  render()
}
async function load(i) {
  index = (i + stages.length) % stages.length
  const { num, art: has } = stages[index],
    id = ++request
  $('stage').selectedIndex = index
  $('status').textContent = 'Loading stage ' + num + '…'
  try {
    const d = await (await fetch('./thexder-neo/viewer/' + num + '.json')).json()
    if (id !== request) return
    const matched = d.spawns.filter(([id]) => models[id]).length
    clear()
    build(d)
    data = d
    $('beam').disabled = !d.hazards.length
    $('block').disabled = !d.blocks.length
    if (boss) {
      $('boss').value = ''
      $('boss').onchange()
    }
    actions.forEach((fn) => fn(0))
    art.visible = has
    collision.visible = !has
    $('art').disabled = !has
    $('status').textContent =
      'STAGE ' +
      num +
      '   /   ' +
      (has ? 'Original scenery' : 'Layout') +
      '   /   ' +
      d.lines.length / 4 +
      ' segments   /   ' +
      matched +
      ' models · ' +
      (d.spawns.length - matched) +
      ' unmapped ◇'
    $('lines').disabled = !has
    history.replaceState(null, '', '#' + num)
    start()
  } catch (err) {
    $('status').textContent = 'Cannot read stage ' + num
    console.error(err)
  }
}
function resize() {
  w = host.clientWidth
  h = host.clientHeight
  renderer.setPixelRatio(Math.min(2, devicePixelRatio))
  renderer.setSize(w, h)
  mini.width = mini.clientWidth * devicePixelRatio
  mini.height = mini.clientHeight * devicePixelRatio
  render()
}
new ResizeObserver(resize).observe(host)
resize()
// Keep the map coordinate under the pointer fixed while changing magnification.
function magnify(f, px = 0, py = 0) {
  if (!data) return
  const z = clamp(zoom * f, fit(), Math.max(12, h / 100))
  x += px * (1 / zoom - 1 / z)
  y += py * (1 / zoom - 1 / z)
  zoom = z
  render()
}
canvas.onwheel = (e) => {
  e.preventDefault()
  const r = canvas.getBoundingClientRect()
  magnify(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left - w / 2, h / 2 - e.clientY + r.top)
}
function drag(el, move) {
  let last
  el.onpointerdown = (e) => {
    el.setPointerCapture(e.pointerId)
    last = e
    move(e, 0, 0)
  }
  el.onpointermove = (e) => {
    if (el.hasPointerCapture(e.pointerId)) {
      move(e, e.clientX - last.clientX, e.clientY - last.clientY)
      last = e
    }
  }
}
drag(canvas, (_, dx, dy) => {
  x -= dx / zoom
  y += dy / zoom
  render()
})
drag(mini, (e) => {
  if (!data) return
  const r = mini.getBoundingClientRect()
  x = (data.width * (e.clientX - r.left)) / r.width
  y = 176 - (352 * (e.clientY - r.top)) / r.height
  render()
})
$('enemies').onclick = () => {
  enemies.visible = !enemies.visible
  render()
}
const tip = $('inspect')
canvas.addEventListener('pointerleave', () => (tip.hidden = true))
canvas.addEventListener('pointermove', (e) => {
  tip.hidden = true
  if (!data || boss || e.buttons) return
  const mx = x + (e.offsetX - w / 2) / zoom,
    my = y + (h / 2 - e.offsetY) / zoom
  let closest = null,
    best = Math.max(8, 7 / zoom)
  for (const spawn of units) {
    if (!enemies.visible || spawn.removed) continue
    const distance = Math.hypot(mx - spawn[1], my - spawn[2])
    if (distance < best) {
      closest = spawn
      best = distance
    }
  }
  const tile =
    blocks.visible &&
    blocks.children.find(
      (m) => m.visible && Math.abs(m.position.x - mx) <= 4.1 && Math.abs(m.position.y - my) <= 4.1,
    )
  const beam =
    hazards.visible &&
    data.hazards.find(([bx, by, len]) => Math.abs(mx - bx) <= len / 2 && Math.abs(my - by) < 6)
  const door = doors.visible && Math.abs(mx - data.exit[0]) < 11 && Math.abs(my - data.exit[1]) < 25
  if (door)
    tip.textContent =
      'Exit shutter preview · ' +
      (doorOverride === null ? 'Auto' : doorOverride ? 'Open' : 'Closed')
  else if (tile) tip.textContent = 'Breakable block · Click to remove'
  else if (beam) tip.textContent = 'Damage strip · ' + beam[2] + ' units'
  else {
    if (!closest) return
    const [id, sx, sy] = closest
    tip.textContent =
      (models[id] ? 'en' + String(id).padStart(2, '0') : 'Unmapped ID ' + id) +
      ' · ' +
      ($('patrol').value === 'patrol' ? closest.motion + ' preview · ' : '') +
      (models[id]?.tracks.length ? 'Clip · ' : '') +
      'Spawn ' +
      closest.origin.join(', ')
  }
  tip.hidden = false
  tip.style.left = Math.max(0, Math.min(e.offsetX + 14, w - tip.offsetWidth - 6)) + 'px'
  tip.style.top = Math.max(0, e.offsetY - 38) + 'px'
})
$('art').onclick = () => {
  art.visible = !art.visible
  if (!art.visible) collision.visible = true
  render()
}
$('lines').onclick = () => {
  if (!data?.parts) return
  collision.visible = !collision.visible
  if (!collision.visible) art.visible = true
  render()
}
$('in').onclick = () => magnify(1.35)
$('out').onclick = () => magnify(1 / 1.35)
$('fit').onclick = () => {
  if (data) {
    zoom = fit()
    render()
  }
}
$('reset').onclick = () => {
  if (data) start()
}
$('stage').onchange = (e) => {
  load(e.target.selectedIndex)
  e.target.blur()
}
$('prev').onclick = () => load(index - 1)
$('next').onclick = () => load(index + 1)
window.onkeydown = (e) => {
  if (!data || e.target.tagName === 'SELECT' || !e.key.startsWith('Arrow')) return
  e.preventDefault()
  x += (({ ArrowRight: 1, ArrowLeft: -1 }[e.key] || 0) * 48) / zoom
  y += (({ ArrowUp: 1, ArrowDown: -1 }[e.key] || 0) * 48) / zoom
  render()
}
try {
  props = await (await fetch('./thexder-neo/viewer/props.json')).json()
  models = await (await fetch('./thexder-neo/viewer/enemies.json')).json()
  stages = await (await fetch('./thexder-neo/viewer/index.json')).json()
  for (const s of stages)
    $('stage').add(new Option('Stage ' + s.num + (s.art ? '' : ' · Layout'), s.num))
  await load(
    Math.max(
      0,
      stages.findIndex((s) => s.num === location.hash.slice(1)),
    ),
  )
} catch (e) {
  $('status').textContent = 'Stage files missing. Run python extract-neo.py in Kestrel.'
}
