# Kestrel 07

An interactive Three.js transformation lab for a walker that converts into a helicopter. Orbit the model or switch to quarter speed to inspect how the same articulated parts fit together in both modes.

![Kestrel 07 standing on the pad in walker mode](docs/walker.png)

## Hangar gameplay test

[Enter Hangar 01](http://localhost/kestrel/hangar.html) for side-scrolling movement and flight. The [transformation lab](http://localhost/kestrel/) stays available at the original URL.

| Input | Action |
| --- | --- |
| Left / right | Walk or fly. Hold the opposite direction to reverse briefly and turn. |
| Shift + left / right | Run |
| Space | Tap to jump. Only a standing jump facing a nearby lip aligns and pulls up. Walking and running jumps carry the stride. Hold Space or press it again in midair for vertical thrust. Arrows turn the walker in the air without steering. |
| T | Transform when there is clearance. In flight, check the height before dropping. |
| Up / down | Climb or descend in flight |
| D | Deploy or retract landing gear while airborne |
| L | Land with gear down, or take off before transforming |
| Mouse drag / wheel | Orbit around the character or zoom in and out |
| Double-click the scene | Reset the camera angle and zoom |
| K or Kneel / Stand | Kneel while stationary. Moving, jumping or transforming first returns the walker to standing. |
| Slow motion | Toggle quarter-speed simulation |
| R | Restart the trial at full integrity |

The wind slider sets horizontal drift in meters per second. Lower gait response gives the walker more time to build speed and brake. Drops up to 10.8 m are safe. Longer drops take integrity from the walker, with a fatal threshold of 16.2 m. The display warns when the current drop would cause damage.

The geometry, steel textures, light shader and collision rectangles live in `map.js`. The fixed-step movement and damage simulation lives in `arena.js`. The keyboard bindings, camera, HUD and character rendering live in `hangar.js`. Run `npm run test:hangar` with Apache running to play through a climb, a damaging fall, landing, takeoff and restart in Chrome.

## Run locally with Apache

1. Place the checkout in the `kestrel` directory under the Apache document root, or map `/kestrel/` to the checkout.
2. Run `npm ci` in the checkout with Node.js 22.12+ and npm.
3. Open [http://localhost/kestrel/](http://localhost/kestrel/) in a WebGL 2 browser.

Apache serves the source directly. The import map in `index.html` resolves Three.js and its addons, and the stylesheet loads local fonts from `node_modules/`. Refresh after edits. No Node server or build step is required for local use.

For public hosting, run `npm run build` and publish only the contents of `dist/`. The bundle uses relative asset paths so it can live under a subdirectory.

## Try a flight

1. Select **Idle**, **Walk**, or **Run**. Click **Transform to helicopter** from any gait. The walker settles into stance, bends its knees, pushes off and pitches forward.
2. Watch the head retract, the legs form the tail and the stabilizers unfold. The mast rises between the turbines, the blade roots pivot 90 degrees and the blades telescope outward. The rotor catches the fall and accelerates into a climb.
3. In hover, select **Deploy gear** and then **Land**. The wheels touch down before the rotors spin down. Gear retraction and transformation stay locked on the pad.
4. Select **Take off**. The rotors spin up before liftoff. Once airborne, select **Transform to walker**. Extended gear retracts automatically. The helicopter climbs for clearance, unfolds and drops into a knee-bent landing. The main rotor aligns and folds last.

![Helicopter hovering with the landing gear retracted](docs/flight.png)

![Helicopter resting on three wheels with Take off enabled](docs/landed.png)

Drag to orbit, scroll to zoom and select **Reset view** to restore framing. The top controls toggle **Slow motion** (¼ speed), interface sounds and fullscreen.

## How it works

| File | Responsibility |
| --- | --- |
| `model.js` | Procedural geometry, joint poses, walker gaits, jump and landing trajectories, hover motion and gear articulation |
| `main.js` | Three.js scene, lighting, camera, controls, animation loop and mode transitions |
| `rotor.js` | Main rotor speed ramps and braking to an aligned blade position before folding |
| `landing.js` | Descent, rotor shutdown, parked state, restart, lift and control locks |
| `index.html`, `style.css` | Responsive controls, mode indicators and local asset loading |

The main rotor targets 14 rad/s during descent, 20 rad/s in hover and 29 rad/s during ascent. These are visual animation settings. The prototype currently covers the walker and helicopter. Maze gameplay, combat, tank and boat modes are future work.

## Verification

| Command | Coverage |
| --- | --- |
| `npm test` | Model geometry, ground contact, transformation timing, rotor alignment, speed changes and landing states |
| `npm run test:apache` | Drives installed Chrome through a round trip at [the local Apache URL](http://localhost/kestrel/), including landing locks and takeoff |
| `npm run test:apache -- --screenshots` | Runs the same browser test and refreshes the three README images in `docs/` |
| `npm run build` | Creates the optional static bundle |

The browser test uses Playwright Core with an existing Chrome installation. Set `CHROME_CHANNEL=msedge` to use installed Microsoft Edge instead.

### Hangar fuel and movement

The 264 m hangar has a 56 m central runway. Walk or run before jumping to carry momentum into a boost. Release Space to coast. The shared tank supplies 15 seconds of vertical thrust or 45 seconds of helicopter flight. It refills in 60 seconds when idle. Flight and held jet thrust pause refueling. Empty jets cut out. An airborne helicopter with an empty tank returns to walker automatically, so watch the drop warning.
