import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
const q = new T.Quaternion(),
  inverseParent = new T.Quaternion(),
  axisZ = new T.Vector3(0, 0, 1)
const down = new T.Quaternion().setFromAxisAngle(axisZ, -Math.PI / 2)
const solePoint = new T.Vector3()

// Measure heel, ball and toe in their own local frames after all of the
// hips, knees and boot hinges have moved. Include both sides of the sole.
export function groundHeight({ foot, toePivot }) {
  let y = Infinity
  for (const side of [-1, 1]) {
    for (const x of [-0.26, 0.207])
      y = Math.min(y, solePoint.set(x, -0.279, side * 0.09).applyMatrix4(foot.matrixWorld).y)
    for (const x of [0, 0.23, 0.333])
      y = Math.min(
        y,
        solePoint
          .set(x, x === 0.333 ? -0.094 : -0.099, side * 0.1)
          .applyMatrix4(toePivot.matrixWorld).y,
      )
  }
  return y
}

// Vite resolves the individual assets at build time. Native modules on
// Apache resolve each URL relative to this module.
const clipUrl = (name) => new URL(`./animations/clips/${name}.glb`, import.meta.url).href

// The lab displays the source skeleton. Gameplay uses the same mixer offscreen.
export async function loadMotion(rig, articulated, stage = new T.Group()) {
  const limbs = rig.joints
  stage.scale.setScalar(3.15)
  const loader = new GLTFLoader()
  const {
    scene: source,
    animations: [bind],
  } = await loader.loadAsync(clipUrl('A_TPose'))
  // All exports share the same skeleton. Keep one mannequin and retain
  // only the animation tracks from subsequent files.
  const clips = new Map([[bind.name, bind]])
  const pending = new Map()
  function loadClip(name) {
    if (clips.has(name)) return Promise.resolve(clips.get(name))
    if (!pending.has(name)) {
      const request = loader
        .loadAsync(clipUrl(name))
        .then(({ animations: [clip] }) => {
          if (clip?.name !== name) throw new Error('Unexpected animation in ' + name)
          clips.set(name, clip)
          return clip
        })
        .finally(() => pending.delete(name))
      pending.set(name, request)
    }
    return pending.get(name)
  }
  stage.add(source)
  const mixer = new T.AnimationMixer(source)
  const bones = {}
  source.traverse((n) => {
    if (n.isBone) bones[n.name] = { node: n, p: new T.Vector3() }
  })
  const pos = (n) => bones[n].p
  const angle = (a, b) => Math.atan2(pos(b).y - pos(a).y, pos(b).x - pos(a).x)
  const delta = (a) => Math.atan2(Math.sin(a), Math.cos(a))
  const limit = T.MathUtils.clamp
  function sample(time) {
    // Evaluate in the same coordinate system regardless of inspection angle.
    stage.rotation.y = Math.PI / 2
    stage.position.y = 0
    if (time === null) mixer.update(0)
    else mixer.setTime(time)
    source.updateWorldMatrix(true, true)
    for (const { node, p } of Object.values(bones)) p.setFromMatrixPosition(node.matrixWorld)
  }
  // Record the source bind directions in scene space. Subtracting this
  // reference avoids copying Blender bone axes onto the robot's local +X links.
  const reference = mixer.clipAction(bind).play()
  sample(0)
  for (const bone of Object.values(bones)) {
    bone.bind = bone.node.getWorldQuaternion(new T.Quaternion()).invert()
  }
  reference.stop()
  function rotation(name) {
    const bone = bones[name]
    return bone.node.getWorldQuaternion(q).multiply(bone.bind)
  }
  function local(part, world) {
    part.parent.getWorldQuaternion(inverseParent).invert()
    part.quaternion.copy(world).premultiply(inverseParent)
  }
  function torso() {
    const { root, pelvis, vertebrae, head } = articulated
    root.position.set(0, 0, 0)
    root.rotation.set(0, 0, 0)
    pelvis.position.z = limit(pos('pelvis').z, -0.23, 0.23)
    pelvis.quaternion.identity().slerp(rotation('pelvis'), 0.8)
    // Drive each section by its absolute source rotation, removing its
    // parent's rotation so twist and forward lean are not counted twice.
    vertebrae[0].position.z = pelvis.position.z
    // Limit the swing of the rigid cockpit and engine rack.
    vertebrae.forEach((part, i) => {
      local(part, rotation('spine_0' + (i + 1)))
      part.quaternion.slerp(identity, 0.23)
    })
    local(head, rotation('Head'))
  }
  function articulate(j, leg) {
    const { suffix, collar, thigh, shin, foot, toePivot } = j
    local(collar, rotation('clavicle' + suffix))
    // Retain hip abduction and twist. Apply the smoothed side-view
    // angle about world Z while keeping the mechanical knee single-axis.
    const hip = rotation('thigh' + suffix).multiply(down)
    projected.copy(axis).applyQuaternion(hip)
    const correction = delta(leg.thigh - Math.atan2(projected.y, projected.x))
    hip.premultiply(adjust.setFromAxisAngle(axisZ, correction))
    local(thigh, hip)
    shin.rotation.z = -leg.bend
    const ankle = rotation('foot' + suffix)
    projected.copy(axis).applyQuaternion(ankle)
    ankle.premultiply(
      adjust.setFromAxisAngle(axisZ, delta(leg.sole - Math.atan2(projected.y, projected.x))),
    )
    local(foot, ankle)
    const toe = angle('ball' + suffix, 'ball_leaf' + suffix)
    toePivot.rotation.z = limit(delta(toe - leg.sole), -0.28, 1.15)
    foot.updateWorldMatrix(true, true)
    return groundHeight(j)
  }
  const adjust = new T.Quaternion(),
    identity = new T.Quaternion(),
    projected = new T.Vector3()
  function readLeg(suffix) {
    const direction = (a, b) => angle(a + suffix, b + suffix)
    const thigh = direction('thigh', 'calf')
    const bend = limit(delta(thigh - direction('calf', 'foot')), 0, 2.65)
    const sole = limit(direction('foot', 'ball') + 0.54, -1.2, 0.55)
    return { thigh, bend, sole }
  }
  // Average both sides of each source frame, wrapping across the loop seam.
  // Bake once per clip so seeking and quarter-speed playback give identical poses.
  const softened = new Set(['Walk_Loop', 'Walk_Formal_Loop', 'Sprint_Loop'])
  const cache = new Map()
  function legTrack(clip) {
    if (!softened.has(clip.name)) return null
    if (cache.has(clip.name)) return cache.get(clip.name)
    const count = Math.round(clip.duration * 30)
    const frames = Array.from({ length: count }, (_, i) => {
      sample((i * clip.duration) / count)
      return limbs.map((l) => readLeg(l.suffix))
    })
    const track = frames.map((pair, i) =>
      pair.map((_, side) => {
        let thigh = 0,
          bend = 0,
          sole = 0
        const weights = [1, 4, 6, 4, 1]
        for (let k = -2; k <= 2; k++) {
          const leg = frames[(i + k + count) % count][side]
          const w = weights[k + 2] / 16
          thigh += w * leg.thigh
          bend += w * leg.bend
          sole += w * leg.sole
        }
        // Ease into extension instead of locking the knee. Split the extra
        // flex between both links to preserve the hip-to-ankle direction.
        const flex = Math.hypot(bend, 0.25 * Math.exp(-bend * bend * 2))
        return { thigh: thigh + (flex - bend) / 2, bend: flex, sole }
      }),
    )
    cache.set(clip.name, track)
    return track
  }
  function interpolate(track, phase, side) {
    const t = phase * track.length
    const i = Math.floor(t),
      u = t - i
    const value = (key) => {
      const at = (k) => track[(i + k + track.length) % track.length][side][key]
      const a = at(-1),
        b = at(0),
        c = at(1),
        d = at(2)
      return b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)))
    }
    return { thigh: value('thigh'), bend: value('bend'), sole: value('sole') }
  }

  let layers = []
  function prepare() {
    for (const name of ['Walk_Loop', 'Sprint_Loop']) {
      if (!clips.has(name) || cache.has(name)) continue
      mixer.clipAction(clips.get(name)).setEffectiveWeight(1).play()
      legTrack(clips.get(name))
      mixer.stopAllAction()
    }
  }
  function clear() {
    for (const { action } of layers) action.setEffectiveWeight(0)
    layers = []
  }
  function layer(name, time, weight) {
    if (weight <= 0) return
    const c = clips.get(name)
    const action = mixer.clipAction(c).play()
    // A one-shot must never wrap to its first pose during a crossfade.
    action.time = name.endsWith('_Loop')
      ? ((time % c.duration) + c.duration) % c.duration
      : limit(time, 0, c.duration - 0.00001)
    action.setEffectiveWeight(weight)
    layers.push({ action, weight, phase: action.time / c.duration, track: cache.get(name) })
  }
  function currentLeg(side, suffix, track, phase) {
    if (track) return interpolate(track, phase, side)
    const raw = readLeg(suffix)
    for (const layer of layers) {
      if (!layer.track) continue
      const target = interpolate(layer.track, layer.phase, side)
      const w = layer.weight ** 2
      for (const key of ['thigh', 'bend', 'sole']) raw[key] += w * (target[key] - raw[key])
    }
    return raw
  }
  const axis = new T.Vector3(1, 0, 0)
  const humerus = new T.Vector3()
  const forearm = new T.Vector3()
  const inverse = new T.Quaternion()

  function apply(useNew, lift = 0, track = null, phase = 0) {
    const lean = limit(Math.PI / 2 - angle('pelvis', 'neck_01'), -0.25, 0.65)
    const active = useNew ? articulated : rig
    if (useNew) torso()
    else rig.walker(0, 0, 0, 0, { pitch: lean })
    let lowest = Infinity
    for (const [side, { foot, shin, thigh, upper, arm, suffix }] of active.joints.entries()) {
      const leg = currentLeg(side, suffix, track, phase)
      if (useNew) lowest = Math.min(lowest, articulate(active.joints[side], leg))
      else {
        thigh.rotation.z = leg.thigh
        shin.rotation.z = -leg.bend
        const sole = leg.sole
        foot.rotation.z = sole - thigh.rotation.z - shin.rotation.z
        const ankle =
          1.19 * Math.sin(thigh.rotation.z) + 1.17 * Math.sin(thigh.rotation.z + shin.rotation.z)
        lowest = Math.min(
          lowest,
          ankle - 0.28 * Math.cos(sole) + Math.min(-0.32 * Math.sin(sole), 0.54 * Math.sin(sole)),
        )
      }
      // Preserve lateral reaches. Both links point along local +X, and
      // the elbow inherits the shoulder rotation.
      humerus.subVectors(pos('lowerarm' + suffix), pos('upperarm' + suffix)).normalize()
      forearm.subVectors(pos('hand' + suffix), pos('lowerarm' + suffix)).normalize()
      if (useNew) {
        upper.parent.getWorldQuaternion(inverseParent).invert()
        humerus.applyQuaternion(inverseParent)
        forearm.applyQuaternion(inverseParent)
      }
      upper.quaternion.setFromUnitVectors(axis, humerus)
      forearm.applyQuaternion(inverse.copy(upper.quaternion).invert())
      arm.quaternion.setFromUnitVectors(axis, forearm)
    }
    // Transfer airborne clearance separately from the different leg lengths.
    const clearance = Math.max(
      0,
      Math.min(
        ...['_l', '_r'].flatMap((s) => [pos('foot' + s).y - 0.31, pos('ball' + s).y - 0.05]),
      ),
    )
    active.root.position.y = clearance - lowest + lift
  }
  // A collapse transfers support from the soles to the back and engine rack.
  // Keep the source pelvis travel, but ground the robot's own armor.
  const bounds = new T.Box3()
  function collapse() {
    apply(true)
    const { root } = articulated
    root.position.y = 0
    root.updateMatrixWorld(true)
    let bottom = Infinity
    root.traverseVisible((part) => {
      if (!part.isMesh) return
      const geometry = part.geometry
      if (!geometry.boundingBox) geometry.computeBoundingBox()
      bounds.copy(geometry.boundingBox).applyMatrix4(part.matrixWorld)
      bottom = Math.min(bottom, bounds.min.y)
    })
    root.position.y = -bottom
    return pos('pelvis').x + 0.3
  }
  return { loadClip, clips, mixer, prepare, clear, layer, sample, legTrack, apply, collapse }
}
