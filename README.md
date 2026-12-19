# Kestrel 07

An interactive Three.js transformation lab for a walker that converts into a helicopter. Orbit the model or switch to quarter speed to inspect how the same articulated parts fit together in both modes.

![Kestrel 07 standing on the pad in walker mode](docs/walker.png)

## Mixamo hangar

[Play the Mixamo hangar](http://localhost/kestrel/hangar-mixamo.html) or open it from the Animation Lab. The Running / Sprint selector swaps the run cycle at the same gameplay speed. Use quarter speed to compare the strides. Controls, sound, Rapier movement and mechanical flight are shared with Hangar 01.

`mixamo-motion.js` samples the downloaded FBXs on the original Kestrel rig and transfers bone rotations to the robot. It uses the original Action Adventure Pack (1) ZIP and 16 individual FBXs in `mixamo/`. Keep those local files in place. Run `node index-mixamo.mjs` after changing the downloads. Single steps, small alignment corrections, grip constraints, jet lean and transformation remain game-driven. Run `npm run test:hangar -- --mixamo` with Apache serving the project at /kestrel/.

## Hangar gameplay test

[Enter Hangar 01](http://localhost/kestrel/hangar.html) for side-scrolling movement and flight. The [transformation lab](http://localhost/kestrel/) stays available at the original URL.

| Input | Action |
| --- | --- |
| Left / right | Tap for one walking step, or hold for 150 ms to run. After more than one second of running, releasing the key triggers a sliding stop. In flight, hold the opposite direction to reverse briefly and turn. |
| Shift + left / right | Walk |
| ↑ in walker mode | Tap to jump from standing, walking or running. Stand facing a nearby ledge and tap ↑ to climb. Hold ↑ or press it again in midair for jetpack thrust. Left and right turn and tilt the airborne walker. Hold ↑ with either direction to steer. Release the direction to straighten and brake while powered, or release ↑ to coast. |
| T | Transform when there is clearance. Entering helicopter mode requires at least 10% fuel when you press T. Returning to walker has no fuel minimum. Ground launches jump into rotor lift. In the air, the jets automatically burn fuel to arrest a fall before assembly begins, even if that takes the tank below 10%. Descent then builds gradually at half speed. A deck impact during braking or assembly causes a bounce and a single damage charge of at least 5% integrity, increasing with impact speed. |
| Up / down | Climb or descend in flight |
| D | Deploy or retract landing gear while airborne |
| L | Automatically extend the wheels and land, or take off when parked. In the Mixamo trial, deploy the gear with D first. |
| Space | Tap or hold to fire both forearm guns or deploy the helicopter weapons and fire both guns. |
| Ctrl | Fire a missile from the helicopter. Hold for successive launches. |
| Mouse drag / wheel | Orbit or zoom. The camera starts at twice the previous maximum distance and can pull back to three times that distance. |
| Double-click the scene | Reset the camera angle and zoom |
| K or Kneel / Stand | Kneel while stationary. Moving, jumping or transforming first returns the walker to standing. |
| Slow motion | Toggle quarter-speed simulation |
| R | Restart the trial at full integrity |

### Target practice

The 56 m central bay is free of enemies at every altitude. The original hangar has 40 non-firing patrols beyond the first ledges. Each coin gives 25 points. Destroying an orb, disc, rover or tank earns 100, 150, 200 or 300 points respectively.

Each trial starts with 500 bullets and 50 missiles. A twin volley spends two bullets. Look near ceilings and above decks for green repair packs (+40 integrity), blue lightning packs (full fuel), orange cartridges (+150 bullets) and purple rockets (+15 missiles). Packs wait until needed and return 30 seconds after pickup. Coins return on restart.

 Hold **Space** to sweep the arm guns or helicopter cannons between up to four on-screen targets ahead with a clear line of fire. Yellow brackets show the current lock. Red bars show remaining armor. Without a lock the walker sweeps vertically. Both helicopter mounts retract one second after the last trigger release.

**Ctrl** launches a missile toward the closest unobstructed on-screen target on either side. Zoom out to extend the reach of both weapons. If a target leaves the frame or is destroyed, a missile in flight seeks another on-screen target. Without a target it follows a ballistic arc. Rapier checks each shot against the patrols and hangar surfaces, including deck undersides.

Flying orbs take 4 bullet hits, disc bots 8, rovers 12 and tanks 18. Each gun fires one bullet per volley. A missile destroys a dummy immediately. Ramming costs Kestrel 10% integrity once per contact and leaves the dummy intact. Two light pulses across the armor signal any loss of integrity. Each dummy returns with full armor after 30 simulation seconds. **R** resets the patrols and counter.

`training.js` controls patrol paths, targeting, armor, respawns and debris. `target-models.js` builds and batches the four robot models.

`weapons.js` extends one barrel section in flight and two in walker mode. `weapon-fx.js` draws the muzzle jets, burning gas, smoke, shock waves and hot fragments in a single batch. The illuminated covers slide aside before the guns rise and extend. In flight, the folded forearms point backward, so the barrels extend toward the elbows. Split doors under the fuselage open for the missile pods. The hangar volume slider controls the shot, ricochet, missile launch, motor, strike and explosion sounds. Run `python prepare-sounds.py cannon ricochet launch rocket strike blast` to rebuild only the six Envato weapon effects.

The helicopter reaches 20 m/s horizontally in one second and coasts about 7 m from full speed. When braking, it glides briefly backward and makes a smaller forward correction. Steering interrupts the correction. Climb and descent reach 11.1 m/s and ease back to hover over 0.7 seconds. The wind slider sets horizontal drift in meters per second. Lower gait response gives the walker more time to build speed and brake. Drops up to 10.8 m are safe. Longer drops take integrity from the walker, with a fatal threshold of 16.2 m. The display warns when the current drop would cause damage.

Use the **Articulated / Original** selector in the hangar to compare the two ways of mapping the same clips onto Kestrel. Articulated enables hip rotation, a flexible spine, collarbones and toe hinges. Original uses the simpler side-view leg mapping. Both modes retain mechanical transformations, ledge grabs and kneeling. The [Animation Lab](http://localhost/kestrel/animation-lab.html) previews all clips and the full sequence independently of gameplay.

`motion.js` loads Quaternius Universal Animation Library 1 (CC0) from individual files in `animations/clips/`. The hangar preloads its eight movement clips, ClimbLedge_RM, Death01 and the T-pose. A standing jump near a ledge automatically steps into reach. The climb scales the clip’s vertical movement to the lip, pins both hands during the pull and adds a forward step onto the deck. The lab uses `animations/catalog.js` for its menu, fetches clips on demand and maps poses to the robot. The original license is in `animations/License.txt`. The GLB has root motion disabled. `hangar-motion.js` selects and times the clips from the movement simulation. The hangar uses physical airtime for jumps, while the lab uses a longer arc for inspection.

The geometry, steel textures, light shader and collision rectangles live in `map.js`. The fixed-step movement and damage simulation lives in `arena.js`. The keyboard bindings, camera, HUD and character rendering live in `hangar.js`. Run `npm run test:hangar` with Apache running to play through a climb, a damaging fall, landing, takeoff and restart in Chrome.

## Hangar audio

Press a key or click the hangar to enable sound. **Volume** starts at 60%, remembers the browser setting and mutes at zero. Hidden tabs suspend the audio. Restarting a trial clears all active sounds.

`hangar-audio.js` checks the height of each animated boot after pose blending. Jet audio follows the exhaust envelope. Rotor pitch and loudness follow the simulated rotor speed, with separate spool sounds for transformation, landing and takeoff.

A jump plays at push-off and the arm servo plays at ledge capture. Walker touchdowns use a metal stomp for safe falls and a crash for any integrity loss, including fatal hits. Both use the same contact event after returning from helicopter mode.

The seventeen Envato stock sounds are licensed to Kestrel. Keep the original archives and certificates in the local, Git-ignored `sound-sources/` directory out of deployments. The game uses the processed files in `sounds/`. To rebuild them locally, run `python prepare-sounds.py` with FFmpeg on PATH, NumPy and SoundFile installed. The script reads `sound-sources/<name>/0.wav` for each sound.

- [Footstep Robot Hydraulic Mech Walk Thump Bass Robotic 01](https://app.envato.com/sound-effects/808ee4e1-6bec-40f2-854f-c78885e4fd77) as `walk.wav`
- [Footstep Robot Hydraulic Mech Run Gear Handling Metal Hydraulic Mech 16](https://app.envato.com/sound-effects/232cd0e3-7340-4495-8019-c9c88e1cdca4) as `run.wav`
- [Helicopter Mid Speed Flight loop](https://app.envato.com/sound-effects/d4e87b88-d658-4cd0-848e-76db9631e92d) as `rotor.wav`
- [UH 1 Huey Helicopter Rotor Engine Wind Up](https://app.envato.com/sound-effects/17789b1f-8fb7-460f-896c-6015b9748ac6) as `startup.wav`
- [Aircraft | Airplanes Helicopters, Interior Wind Down With Engine Whine And Blade Whoosh, Good, Huey](https://app.envato.com/sound-effects/98c1f3b7-ebcf-4e0a-a502-a8d5584cecfc) as `shutdown.wav`
- [Jet Pack Ignition Burst](https://app.envato.com/sound-effects/27f40349-665a-4339-9275-9917e1341117) as `ignition.wav`
- [Fire Loop Burning Heavy Intense Magic Thruster 02](https://app.envato.com/sound-effects/108134a7-6f73-4f42-b1f7-0b4768c9e0f7) as `jet.wav`
- [Activating Robotic Boost Jump](https://app.envato.com/sound-effects/3a096c4d-aca9-4e64-b0ba-947a6a4c9c55) as `jump.wav`
- [Robot Arm Servo](https://app.envato.com/sound-effects/1b5b63be-9d9e-4664-b72c-18e84ce92e69) as `climb.wav`
- [Heavy Metal Platform Stomp 1](https://app.envato.com/sound-effects/02c40f3c-b9f4-4f32-8f3d-651b84097a5a) as `land.wav`
- [Heavy Metal Crash and Body Impact](https://app.envato.com/sound-effects/9b47c453-1fa2-4bef-aa2e-fd847985e93f) as `crash.wav`
- [Heavy Machine Gun Single Shot](https://app.envato.com/sound-effects/8de61f76-f72e-45c6-b828-d146bfcd80c1) by Sound-Ideas as `cannon.wav`
- [Bullet Metal Impact](https://app.envato.com/sound-effects/3ec23b04-e2ec-4e0b-8911-dc12c4d2a064) by prosoundfx as `ricochet.wav`
- [Missile Launch](https://app.envato.com/sound-effects/f5daf861-c525-42bb-b7bd-864540435ee1) by urbazon as `launch.wav`
- [Aircraft | Airplanes Rockets, Huge Rocket Blast Loop](https://app.envato.com/sound-effects/606a9d7d-f8a7-428f-8f17-dbcef1d0e45b) by sounddogs as `rocket.wav`
- [Heavy Metal Impact](https://app.envato.com/sound-effects/210cea43-b8c2-471d-a168-9884ef0f2074) by Sound-Ideas as `strike.wav`
- [Missile Explosion](https://app.envato.com/sound-effects/459dcac4-2c58-4a7e-bf03-3d1bb342e15b) by GameChestAudio as `blast.wav`

## Hangar physics

The hangar requires the local Rapier 2D WebAssembly module. **Colliders** draws the Rapier geometry on the gameplay plane. The outlines include movement clearances, so they can extend beyond the visible armor.

| Setting | Default | Effect |
| --- | --- | --- |
| Gravity | 24 m/s² | Adjust from 12 to 36. Changes jump height, falling, and the descent into helicopter mode. Ledge jumps adjust their launch speed to reach the grip. |
| Friction | 1.00 | Adjust from 0.20 to 2.00. Lower values reduce walker grip and increase sprint stopping distance. Helicopter braking uses air resistance independently. |

The sliders work in both vehicle forms and survive a trial restart. Reload the page to restore defaults.

The hangar runs a single Rapier world at 120 Hz. The map and end walls are fixed colliders. Kestrel uses a dynamic body with locked rotation and continuous collision detection. The hull changes shape around the boots or flight pivot as the armor folds. Enable **Colliders** to inspect it.

Rapier integrates jump velocity, gravity, external impulses, jet thrust and helicopter acceleration. Contacts drive wall impacts, touchdowns and transformation rebounds. The controller selects target velocities for planted steps, climbs, landing and takeoff, and keeps animation timing, damage and fuel rules in game code. The friction slider sets contact friction and tunes the gait motor. Airborne surfaces slide freely to prevent sticking to walls.

Run `npm test` for movement and model checks and `npm run test:hangar` for the browser trial on Apache.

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

The 480 m hangar has a 56 m central runway and six raised decks on each side at 6.5, 15, 23, 31, 39 and 47 m. Loss of integrity triggers a backward collapse with sparks before the restart prompt. Walk or run before jumping to carry momentum into a boost. Release ↑ to coast. The shared tank supplies 5 seconds of jetpack thrust or 45 seconds of helicopter flight. It refills in 60 seconds when idle. Flight and held jet thrust pause refueling. Empty jets cut out. An airborne helicopter with an empty tank returns to walker automatically, so watch the drop warning.
