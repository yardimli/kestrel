// The register uses the original range elements so a restore follows exactly
// the same update path as dragging a slider, including audio and physics.
export function preferences() {
  const storageKey = 'kestrel.labs.sliders.v1'
  const presetKey = 'kestrel.labs.presets.v1'
  const sliders = new Map()
  function read(key) {
    try {
      const data = JSON.parse(localStorage.getItem(key))
      if (data && typeof data === 'object' && !Array.isArray(data)) return data
    } catch {
      // Storage can be disabled in private windows.
    }
    return {}
  }
  const saved = read(storageKey)
  const presets = new Map(Object.entries(read(presetKey)))
  const snapshot = () => Object.fromEntries([...sliders].map(([id, { input }]) => [id, input.valueAsNumber]))
  function write(key, data) {
    try {
      localStorage.setItem(key, JSON.stringify(data))
      return true
    } catch {
      return false
    }
  }
  const save = () => write(storageKey, snapshot())
  function set(input, value) {
    input.value = value
    input.oninput()
  }
  function register(input, initial, linked = null) {
    sliders.set(input.id, { input, initial, linked })
    if (Number.isFinite(saved[input.id])) set(input, saved[input.id])
    input.addEventListener('input', save)
    input.onpointerup = () => input.blur()
  }
  function reset(parent) {
    for (const { input, initial, linked } of sliders.values()) {
      if (!parent || parent.contains(input) || parent.contains(linked)) set(input, initial)
    }
    save()
  }
  function apply(values) {
    if (!values || typeof values !== 'object' || Array.isArray(values)) throw Error('Expected a settings object.')
    // Ignore retired controls in older saved and imported presets.
    const entries = Object.entries(values).filter(([id]) => id !== 'gravityPct' && id !== 'recenterMs')
    if (!entries.length) throw Error('No settings in this file.')
    for (const [id, value] of entries) {
      const input = sliders.get(id)?.input
      if (!input || !Number.isFinite(value) || value < Number(input.min) || value > Number(input.max))
        throw Error('Invalid setting: ' + id.slice(0, 40))
    }
    for (const [id, value] of entries) set(sliders.get(id).input, value)
    return save()
  }

  const dialog = document.createElement('dialog')
  dialog.id = 'presets'
  dialog.setAttribute('aria-labelledby', 'presetHeading')
  dialog.innerHTML = `
    <form method="dialog"><h2 id="presetHeading">Flight presets</h2><button>Resume</button></form>
    <label>Preset name<input id="presetName" maxlength="48" placeholder="My flight settings"></label>
    <button id="savePreset">Save</button>
    <label>Saved presets<select id="presetList"></select></label>
    <button id="loadPreset">Load</button>
    <div><button id="exportPreset">Export JSON</button><button id="importPreset">Import JSON</button></div>
    <input type="file" hidden id="presetFile" accept=".json,application/json">
    <p role="status">Export captures the current sliders. Import applies them immediately.</p>`
  document.body.append(dialog)
  const $ = id => dialog.querySelector('#' + id)
  const name = $('presetName'), list = $('presetList'), file = $('presetFile')
  const status = message => { dialog.querySelector('p').textContent = message }
  const refresh = () => {
    list.replaceChildren(...[...presets.keys()].map(key => new Option(key, key)))
    $('loadPreset').disabled = !presets.size
  }
  refresh()
  $('savePreset').onclick = () => {
    const key = name.value.trim()
    if (!key) return status('Enter a preset name first.')
    if (presets.has(key) && !confirm('Replace the saved preset “' + key + '”?')) return
    presets.set(key, snapshot())
    refresh()
    list.value = key
    status(write(presetKey, Object.fromEntries(presets)) ? 'Preset saved in this browser.' : 'Storage unavailable. Saved for this session only.')
  }
  function load(values, title) {
    const persisted = apply(values)
    name.value = title
    status(persisted ? 'Settings applied and saved.' : 'Applied for this session only. Storage unavailable.')
  }
  $('loadPreset').onclick = () => {
    try { load(presets.get(list.value), list.value) } catch (error) { status(error.message) }
  }
  $('exportPreset').onclick = () => {
    const data = { version: 1, name: name.value.trim(), settings: snapshot() }
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
    link.download = (data.name.replace(/[^a-z0-9_-]+/gi, '-') || 'kestrel-flight') + '.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  $('importPreset').onclick = () => file.click()
  file.onchange = async () => {
    const selected = file.files[0]
    if (!selected) return
    file.value = ''
    try {
      if (selected.size > 65536) throw Error('Choose a JSON file smaller than 64 KB.')
      const data = JSON.parse(await selected.text())
      if (data?.version !== 1) throw Error('Expected a Kestrel preset, version 1.')
      load(data.settings, typeof data.name === 'string' ? data.name.slice(0, 48) : '')
    } catch (error) {
      status('Import failed. ' + error.message)
    }
  }
  return { register, reset, save, dialog }
}
