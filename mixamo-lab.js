import * as T from 'three'
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js'
import { unzipSync } from 'three/addons/libs/fflate.module.js'
import { packs, singles, urls } from './mixamo-catalog.js'

const loader = new FBXLoader()
const archives = new Map()
const clips = new Map()
const scale = 0.03 // FBX centimetres to lab grid units

async function read(file) {
  const response = await fetch(urls[file])
  if (!response.ok) throw Error(file + ' · HTTP ' + response.status)
  return response.arrayBuffer()
}

function archive(file) {
  if (!archives.has(file)) {
    archives.set(file, read(file).then(bytes => unzipSync(new Uint8Array(bytes))).catch(error => {
      archives.delete(file)
      throw error
    }))
  }
  return archives.get(file)
}

function parse(data) {
  return loader.parse(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), '')
}

// Use the pack's own 22-bone Kestrel mesh. Loose downloads are animation
// only, so borrow the identical original bind rig from Basic Locomotion.
async function actor(pack, file, name) {
  const entries = await archive(file)
  const model = parse(entries[pack.model])
  const reference = name === pack.model
  let clip = model.animations[0]
  if (!reference) {
    const id = entries[name] ? file + '/' + name : name
    if (!clips.has(id)) {
      const source = entries[name] ? parse(entries[name]) : loader.parse(await read(name), '')
      const animation = source.animations[0]
      if (!animation?.duration) throw Error('No animation in ' + name)
      clips.set(id, animation)
    }
    clip = clips.get(id)
  }
  model.traverse(node => {
    if (!node.isSkinnedMesh) return
    node.frustumCulled = false
    // Mixamo keeps the material names but replaces the armor colors with gray.
    for (const mat of node.material) {
      const hex = /^Armor_([0-9a-f]{6})$/i.exec(mat.name)?.[1]
      if (hex) mat.color.set('#' + hex)
    }
  })
  const mixer = new T.AnimationMixer(model)
  if (clip) {
    const action = mixer.clipAction(clip)
    action.clampWhenFinished = true
    action.setLoop(T.LoopOnce, 1).play()
  }
  const pivot = new T.Group()
  pivot.scale.setScalar(scale)
  pivot.add(model)
  const hips = model.getObjectByName('mixamorigHips')
  const position = new T.Vector3()
  return {
    pivot, duration: reference ? 0 : clip.duration,
    sample(time, yaw) {
      pivot.position.set(0, 0, 0)
      pivot.rotation.y = yaw + Math.PI / 2
      if (clip) mixer.setTime(Math.min(time, Math.max(0, clip.duration - 0.00001)))
      return hips.getWorldPosition(position)
    },
    dispose() {
      pivot.removeFromParent()
      mixer.stopAllAction()
      mixer.uncacheRoot(model)
      model.traverse(node => {
        if (!node.isMesh) return
        node.geometry.dispose()
        node.skeleton?.dispose()
        for (const mat of node.material) mat.dispose()
      })
    },
  }
}

export function mixamoOptions(select) {
  const choices = []
  function group(label, names, pack) {
    const group = document.createElement('optgroup')
    group.label = label
    for (const name of names) {
      const text = name === pack?.model ? 'Reference poses' : name.replace(/\.fbx$/i, '')
      group.append(new Option(text, String(choices.length)))
      choices.push({ name, pack, label })
    }
    select.append(group)
  }
  group('Individual FBXs', singles)
  for (const [label, pack] of Object.entries(packs)) group(label, [...pack.clips, pack.model], pack)
  select.value = String(choices.findIndex(c => c.label === 'Locomotion Pack' && c.name === 'walking.fbx'))
  return choices
}

export async function loadMixamo({ name, pack, label }) {
  const source = pack ?? packs['Basic Locomotion Pack']
  const files = pack ? [pack.original, pack.tPose] : [source.original]
  const actors = await Promise.all(files.map(file => actor(source, file, name)))
  const duration = Math.max(...actors.map(a => a.duration))
  return {
    duration,
    status: pack ? label + ' · ' + pack.clips.length + ' pairs' : singles.length + ' individual FBXs',
    mount(scene, labels) {
      labels.replaceChildren()
      labels.style.gridTemplateColumns = '1fr '.repeat(actors.length)
      actors.forEach(({ pivot }, i) => {
        scene.add(pivot)
        const caption = document.createElement('span')
        caption.textContent = pack ? ['ORIGINAL POSE', 'T-POSE'][i] : 'MIXAMO · KESTREL 07'
        caption.title = pack ? files[i] : name
        labels.append(caption)
      })
    },
    frame(time, yaw, spacing, grid) {
      // Track the two characters together. Moving the entire view (including
      // the grid) preserves all source hip travel and differences between takes.
      const positions = actors.map(actor => actor.sample(time, yaw))
      const focus = positions.reduce((sum, p) => sum.add(p), new T.Vector3()).divideScalar(actors.length)
      const lift = Math.max(0, focus.y - 3.45)
      grid.position.set(-focus.x % 1, -lift, -focus.z % 1)
      actors.forEach(({ pivot }, i) => {
        const x = pack ? (i ? spacing : -spacing) : 0
        pivot.position.set(x - focus.x, -lift, -focus.z)
      })
    },
    dispose() { actors.forEach(actor => actor.dispose()) },
  }
}
