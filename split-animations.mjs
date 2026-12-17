// Run with node split-animations.mjs. The game still uses the shared library.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const folder = new URL('./animations/', import.meta.url)
const output = new URL('clips/', folder)
const bytes = fs.readFileSync(new URL('UAL1.glb', folder))
const jsonEnd = 20 + bytes.readUInt32LE(12)
const library = JSON.parse(bytes.toString('utf8', 20, jsonEnd))
const binary = bytes.subarray(jsonEnd + 8)
const rootTrack = JSON.parse(fs.readFileSync(new URL('ClimbLedge_RM.json', folder), 'utf8'))
const loader = new GLTFLoader()
const load = (b) => loader.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), '')
const original = await load(bytes)
fs.mkdirSync(output, { recursive: true })

// Preserve the original binary data and indices for the mesh and skeleton.
// Remap sampler accessors because many clips share time and value buffers.
function split(clip, rm) {
  const animation = structuredClone(clip)
  if (rm) animation.name += '_RM'
  const gltf = {
    ...library,
    animations: [animation],
    meshes: structuredClone(library.meshes),
    skins: structuredClone(library.skins),
    accessors: [],
    bufferViews: [],
    buffers: [{ byteLength: 0 }],
  }
  const indices = new Map(),
    views = new Map(),
    parts = []
  function copy(index) {
    if (indices.has(index)) return indices.get(index)
    const a = { ...library.accessors[index] }
    const id = a.bufferView
    if (!views.has(id)) {
      const v = library.bufferViews[id],
        start = v.byteOffset || 0
      const data = binary.subarray(start, start + v.byteLength)
      const offset = gltf.buffers[0].byteLength
      const pad = (4 - (data.length % 4)) % 4
      parts.push(data, Buffer.alloc(pad))
      gltf.buffers[0].byteLength += data.length + pad
      views.set(id, gltf.bufferViews.push({ ...v, byteOffset: offset }) - 1)
    }
    a.bufferView = views.get(id)
    const mapped = gltf.accessors.push(a) - 1
    indices.set(index, mapped)
    return mapped
  }
  for (const mesh of gltf.meshes)
    for (const p of mesh.primitives) {
      for (const key of Object.keys(p.attributes)) p.attributes[key] = copy(p.attributes[key])
      p.indices = copy(p.indices)
    }
  for (const skin of gltf.skins) skin.inverseBindMatrices = copy(skin.inverseBindMatrices)
  for (const s of animation.samplers) {
    s.input = copy(s.input)
    s.output = copy(s.output)
  }
  const bin = Buffer.concat(parts)
  if (rm) {
    const channel = animation.channels.find(
      (c) => c.target.path === 'translation' && gltf.nodes[c.target.node].name === 'root',
    )
    const sampler = animation.samplers[channel.sampler]
    const a = gltf.accessors[sampler.output]
    assert.equal(animation.samplers.filter((s) => s.output === sampler.output).length, 1)
    assert.equal(a.count * 3, rootTrack.values.length)
    const offset = gltf.bufferViews[a.bufferView].byteOffset + (a.byteOffset || 0)
    rootTrack.values.forEach((v, i) => bin.writeFloatLE(v, offset + 4 * i))
    delete a.min
    delete a.max
  }
  // GLB chunks start on 4-byte boundaries. JSON padding is ASCII space.
  const json = Buffer.from(JSON.stringify(gltf))
  const padded = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 32)])
  const header = Buffer.alloc(20),
    chunk = Buffer.alloc(8)
  header.write('glTF')
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(28 + padded.length + bin.length, 8)
  header.writeUInt32LE(padded.length, 12)
  header.write('JSON', 16)
  chunk.writeUInt32LE(bin.length)
  chunk.write('BIN', 4)
  return Buffer.concat([header, padded, chunk, bin])
}

const durations = {}
let total = 0
for (const [i, clip] of library.animations.entries()) {
  assert.match(clip.name, /^[a-zA-Z0-9_]+$/)
  for (const rm of clip.name === 'ClimbLedge' ? [false, true] : [false]) {
    const name = clip.name + (rm ? '_RM' : '')
    const file = new URL(name + '.glb', output)
    const data = split(clip, rm)
    if (fs.existsSync(file))
      assert.ok(fs.readFileSync(file).equals(data), 'Refusing to overwrite changed file ' + name)
    else fs.writeFileSync(file, data, { flag: 'wx' })
    const result = await load(fs.readFileSync(file))
    const ref = original.animations[i],
      [actual] = result.animations
    assert.equal(result.animations.length, 1)
    assert.equal(actual.name, name)
    assert.equal(actual.duration, ref.duration)
    assert.equal(actual.tracks.length, ref.tracks.length)
    assert.equal(result.scene.getObjectByProperty('isSkinnedMesh', true).skeleton.bones.length, 65)
    for (const [j, t] of actual.tracks.entries()) {
      const expected = ref.tracks[j]
      assert.equal(t.name, expected.name)
      assert.equal(t.getInterpolation(), expected.getInterpolation())
      const changed = rm && t.name === rootTrack.name
      assert.deepEqual(t.times, changed ? Float32Array.from(rootTrack.times) : expected.times)
      assert.deepEqual(t.values, changed ? Float32Array.from(rootTrack.values) : expected.values)
    }
    durations[name] = actual.duration
    total += data.length
  }
}
// The lab can display its menu and timeline before loading the clips.
fs.writeFileSync(
  new URL('catalog.js', folder),
  '// Generated by split-animations.mjs\nexport const durations = ' +
    JSON.stringify(durations, null, 2) +
    '\n',
)
console.log(
  'Verified',
  fs.readdirSync(output).filter((n) => n.endsWith('.glb')).length,
  'GLBs,',
  total,
  'bytes',
)
