import * as T from './node_modules/three/build/three.module.js'

// EPO stores origins, not AI paths. Limit travel to a clear rectangle around each
// origin, with extra clearance for the enemy body and a shorter range for groups.
export function planPatrols(stage, models) {
  const walls = []
  for (let i = 0; i < stage.lines.length; i += 4) {
    const [x, y, u, v] = stage.lines.slice(i, i + 4)
    walls.push([Math.min(x, u), Math.min(y, v), Math.max(x, u), Math.max(y, v)])
  }
  for (const [x, y, len] of stage.hazards) walls.push([x - len / 2, y - 3, x + len / 2, y + 3])
  for (const block of stage.blocks)
    for (const {
      shift: [x, y],
    } of block.parts)
      walls.push([x - 4, y - 4, x + 4, y + 4])
  const units = stage.spawns.map(([id, x, y]) => {
    const unit = [id, x, y]
    unit.origin = [x, y]
    unit.motion = 'Stationary'
    if ((!models[id] && id !== 61 && id !== 62) || [8, 35, 41, 58].includes(id)) return unit
    const nearby = walls.filter(
      ([l, b, r, t]) => l < x + 55 && r > x - 55 && b < y + 20 && t > y - 20,
    )
    const floor = nearby.find(([l, b, r, t]) => b === t && y - t === 8 && x >= l && x <= r)
    const ground = floor && ![3, 4, 5, 6, 11, 15, 16, 17, 21, 29, 32, 33, 61, 62].includes(id)
    let left = ground ? Math.max(x - 40, floor[0] + 7) : x - 24
    let right = ground ? Math.min(x + 40, floor[2] - 7) : x + 24
    let low = y - (ground ? 0 : 6),
      high = y + (ground ? 0 : 6)
    for (const [l, b, r, t] of nearby) {
      if (b < y + 7.9 && t > y - 7.9) {
        if (r <= x) left = Math.max(left, r + 8)
        if (l >= x) right = Math.min(right, l - 8)
      }
    }
    for (const [l, b, r, t] of nearby)
      if (l < right + 8 && r > left - 8) {
        if (t <= y) low = Math.max(low, t + 8)
        if (b >= y) high = Math.min(high, b - 8)
      }
    unit.ground = !!ground
    const a = Math.max(0, x - left),
      b = Math.max(0, right - x)
    const up = Math.max(0, high - y),
      down = Math.max(0, y - low)
    unit.travel = [
      [a, b],
      [up, down],
    ]
    return unit
  })
  // Neighbors in a row or column share the narrowest safe travel interval.
  for (const axis of [1, 2]) {
    const sorted = units.filter((u) => u.travel).sort((a, b) => a[axis] - b[axis])
    const groups = new Map()
    for (const unit of sorted) {
      const key = [unit[0], unit[3 - axis]].join()
      const previous = groups.get(key)
      if (previous && unit[axis] - previous[axis] <= 24) {
        const range = previous.travel[axis - 1]
        for (const j of [0, 1]) range[j] = Math.min(range[j], unit.travel[axis - 1][j])
        unit.travel[axis - 1] = range
      }
      groups.set(key, unit)
    }
  }
  for (const unit of units) {
    if (!unit.travel) continue
    const [id, x, y] = unit
    const [[a, b], [up, down]] = unit.travel
    const ground = unit.ground,
      phase = id * 1.73,
      speed = 0.93 + (id % 7) * 0.11
    if (!a && !b && !up && !down) continue
    unit.motion = ground ? 'Ground patrol' : 'Hover'
    unit.move = (time) => {
      const wave = Math.sin(time * speed + phase)
      const bob = Math.sin(time * 2.35 + phase + x * 0.007)
      const ease = T.MathUtils.smoothstep(time, 0, 0.75)
      unit[1] = x + ease * (b - a + (b + a) * wave) * 0.5
      unit[2] = y + ease * (up - down + (up + down) * bob) * 0.5
      unit.lean = ground ? 0 : -0.09 * Math.cos(time * speed + phase) * ease
    }
  }
  return units
}

// Sample GMO translation, rotation, scale and material keyframes at their own frame rate.
function channel(track, nodes, meshes) {
  const { code, target, frames, step } = track
  const material = code >= 128
  const parts = material ? meshes.filter((m) => m.userData.mat === target) : []
  const keys = frames.map(([, ...v]) =>
    code === 75 ? new T.Quaternion(...v).normalize() : new T.Vector4(...v),
  )
  const value = new T.Vector4()
  return (frame) => {
    let i = 0
    while (i + 1 < frames.length && frames[i + 1][0] <= frame) i++
    const j = Math.min(i + 1, frames.length - 1)
    const t =
      step || j === i ? 0 : Math.max(0, (frame - frames[i][0]) / (frames[j][0] - frames[i][0]))
    if (code === 75) {
      nodes[target].rot.slerpQuaternions(keys[i], keys[j], t)
      return
    }
    value.lerpVectors(keys[i], keys[j], t)
    if (code === 72) nodes[target].pos.copy(value)
    if (code === 76) nodes[target].scale.copy(value)
    for (const { material: m } of parts) {
      if (code === 152 && m.map) {
        m.map.offset.set(value.x, value.y)
        m.map.repeat.set(value.z, value.w)
      }
      if (code === 130 || code === 132) {
        // Combine diffuse and glow keys on the unlit preview material.
        const tint = (m.userData.tint ??= new T.Color(1, 1, 1))
        const glow = (m.userData.glow ??= new T.Color(0, 0, 0))
        ;(code === 130 ? tint : glow).setRGB(value.x, value.y, value.z)
        m.color.copy(tint).add(glow)
      }
    }
  }
}

// Skin once per shared geometry, then instance that pose at every active location.
function skinMesh(mesh, node) {
  const { weights } = mesh.userData
  const attr = mesh.geometry.attributes.position,
    original = attr.data.array.slice()
  const point = new T.Vector3(),
    sum = new T.Vector3()
  return () => {
    for (let i = 0; i < weights.length; i++) {
      sum.set(0, 0, 0)
      for (const [index, w] of weights[i]) {
        point.fromArray(original, i * 9).applyMatrix4(node.palette[index])
        sum.addScaledVector(point, w)
      }
      attr.setXYZ(i, sum.x, sum.y, sum.z)
    }
    attr.data.needsUpdate = true
  }
}
export function animateType(model, meshes) {
  const nodes = (model?.nodes || []).map((n) => ({
    parent: n.parent,
    pos: new T.Vector3(...n.pos),
    rot: new T.Quaternion(...n.rot).normalize(),
    scale: new T.Vector3(...n.scale),
    matrix: new T.Matrix4(),
    bones: n.bones,
    inverse: n.inverse?.map((v) => new T.Matrix4().fromArray(v)),
    palette: n.inverse?.map(() => new T.Matrix4()),
  }))
  const tracks = (model?.tracks || []).map((t) => channel(t, nodes, meshes))
  const matrix = new T.Matrix4(),
    hidden = new T.Matrix4().makeScale(0, 0, 0)
  for (const mesh of meshes) {
    mesh.frustumCulled = false
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    const state = mesh.userData
    if (state.weights?.length) state.deform = skinMesh(mesh, nodes[state.node])
  }
  return (time, mode) => {
    const frame = tracks.length ? (mode === 'static' ? 0 : (time * model.rate) % model.duration) : 0
    for (const sample of tracks) sample(frame)
    for (const node of nodes) {
      node.matrix.compose(node.pos, node.rot, node.scale)
      if (node.parent >= 0) node.matrix.premultiply(nodes[node.parent].matrix)
    }
    for (const node of nodes)
      node.bones?.forEach((bone, i) =>
        node.palette[i].multiplyMatrices(nodes[bone].matrix, node.inverse[i]),
      )
    for (const mesh of meshes) {
      const state = mesh.userData
      state.deform?.()
      state.spawns.forEach((unit, i) => {
        if (unit.removed) {
          mesh.setMatrixAt(i, hidden)
          return
        }
        matrix.makeRotationZ(unit.lean || 0).setPosition(unit[1], unit[2], 500)
        if (!state.deform && nodes[state.node]) matrix.multiply(nodes[state.node].matrix)
        mesh.setMatrixAt(i, matrix)
      })
      mesh.instanceMatrix.needsUpdate = true
    }
  }
}
