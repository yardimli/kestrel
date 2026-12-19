// Use a single uniform across Kestrel's armor, glazing, lights and decals.
// Clone each shared finish once so the hangar, targets and rounds stay unlit.
export function damageFeedback(...roots) {
  const pulse = { value: 0 }
  const finishes = new Map()
  for (const root of roots)
    root?.traverse((part) => {
      if (!part.isMesh) return
      const original = part.material
      if (!finishes.has(original)) {
        const material = original.clone()
        material.onBeforeCompile = (shader) => {
          shader.uniforms.damagePulse = pulse
          shader.fragmentShader =
            'uniform float damagePulse;\n' +
            shader.fragmentShader.replace(
              '#include <colorspace_fragment>',
              `#include <colorspace_fragment>
           gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.0, 0.88, 0.75), damagePulse);`,
            )
        }
        finishes.set(original, material)
      }
      part.material = finishes.get(original)
    })
  return (remaining) => {
    // Two smooth pulses in simulation time. The second fades more gently.
    const u = 1 - remaining / 0.56
    pulse.value = remaining > 0 ? (0.4 - 0.19 * u) * Math.sin(2 * Math.PI * u) ** 2 : 0
  }
}
