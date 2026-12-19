# Kestrel 07 • Sector trials

[Skyborne](./hangar-lab-1.html) · [Abyssal](./hangar-lab-2.html) · [Nightfall](./hangar-lab-3.html) · [Helios](./hangar-lab-4.html)

All four labs use the same collision layout and enemy placements so that you can compare the four visual treatments. The original hangar and Mixamo hangar keep their training rules.

## Flying the route

**WASD** mirrors the arrow keys in every lab. Use A and D to steer or move, W to jump as a walker, and S to dive in flight. Hold A+D for lift or jetpack thrust. Double-tap the opposite direction to turn the helicopter. You can mix arrows and letters.

**Auto fire** starts on. Helicopter guns fire at visible enemies within the forward targeting arc and gun range, with a clear line of sight. Toggle it in the top bar. Automatic guns reach 30 m and guided missiles seek the nearest visible enemy within 40 m. Only automatic missiles have a three-second cooldown. Hold Space for manual guns or tap Ctrl once per manual missile. Both manual weapons reach 30 m.

- Each run starts parked with wheels down and rotors idling. Press either horizontal arrow to rise about 10.24 m above the parked position, limited by overhead clearance, or **T** to stand up. A drop from takeoff height can damage the helicopter.
- Transform with **T**. Near a wall the walker automatically steps forward or backward to a clear spot on the same deck. At twice normal jump height or higher (about 7.4 m with default gravity), the rotors spin up during the fold and the helicopter enters flight. Lower transformations settle onto the wheels. Hold either horizontal arrow through the transformation to start flying. To climb while flying, release both directions and press them together within 90 ms. Adding the other direction while already steering keeps the original steering direction. Release both arrows to coast upward until gravity reverses the climb. Keep one arrow held to ease into level flight. After the crest, rotor drag builds toward a 14 m/s descent limit. Holding both arrows through takeoff keeps the climb accelerating as the wheels retract. Release one arrow during this initial climb to face the direction still held automatically. Releasing both ends this shortcut. Hold **↓** to dive. From rest in calm air, three seconds of held thrust brings the rotor to full speed and reaches 40 m/s horizontally or 22.2 m/s vertically. The helicopter leans up to 50 degrees when accelerating and eases back to 30 degrees at cruise.
- Hold **←** or **→** alone to travel at constant altitude and change tilt. At low speed in open air, the default tilt reaches 50 degrees in 750 ms. The helicopter banks quickly at first, then slows as it approaches the target. The same curve eases it into cruise tilt and the opposite bank after a reversal. Banking into thrust boosts early acceleration while keeping the same top speed. Release to glide. From full tilt the hull returns to level in two seconds. Takeoff alone levels the helicopter. In flight, let go of both steering keys at or above **Cruise tilt** (30° by default) to swing past level and hold the overshoot angle (10° by default). Reversing with a key held follows your steering directly. Smaller steering releases stop at level. Tap the arrow opposite the tilt to straighten up in small steps. Press both arrows together to hold the current angle and climb along it. A bigger tilt sends more of the climb sideways. Reverse thrust brakes at 13 m/s². Counter-steering from full bank reaches level in two seconds and full opposite bank in another two at low speed. Hold reverse to fly backward without turning. To face the other way, double-tap that arrow with at most 350 ms between presses. Hold the second press to keep flying.
- A fully deployed undercarriage tolerates up to 8 m/s down, 7 m/s sideways and 15 degrees of tilt. The wheels start lowering within 11 m of a deck when descending at up to 10 m/s with no more than 12 m/s sideways speed. Allow 0.61 seconds for full extension before touchdown. The wheels make contact as they extend. With the gear stowed, the helicopter keeps gliding until the hull reaches the ground. Gear retracts during liftoff. Fast touchdowns still cause damage with the gear down. A fall from a low hover can be safe. Faster drops cost up to 50 integrity points per touchdown, even with the flight damage multiplier. An already damaged aircraft can still be destroyed. Surviving a hard or tilted touchdown leaves you parked. Incomplete gear retracts and the helicopter rests on its hull. Once parked, press either horizontal arrow to lift off. Steering during touchdown does not queue a takeoff.
- The four labs span 1,620 metres with a 96 metre ceiling. Follow the airborne stars through the gaps and descend to the green exit at metre 1,600. The dashed orange line marks the flight limit.
- The high route passes anti-air batteries above the industrial maze. Drop into the covered lanes at metres 1,130–1,270 and 1,380–1,510 for a walker bypass. The five cyan tunnels have 9 m of headroom and electrified floors. Walkers and parked helicopters lose 25 integrity on contact and every 0.35 seconds thereafter. Fly through or jetpack above the live strips.
- Yellow marks the new walker shafts near metres 630 and 931. Transform back in the bay before each shaft. Stand under the chevrons, hold **← + →** to lift directly or jump first with **↑** to save energy. Release **←** once your boots clear the rim to move right. A full, cool jetpack gives you the most margin.
- Beyond the first shaft, choose the upper air route through wind and anti-aircraft fire or the lower press hall. Shoot through the striped bulkhead in the lower hall. Missiles open it with one hit. The presses retract on a cycle and deal contact damage.
- Fly over the live floor or cross on the raised stepping stones. Watch for the final flight passage at metre 878 and the second walker shaft before the green exit.
- Star trails, health, ammunition and energy packs continue through the extension. Twelve cyan charging stations provide rapid recovery while standing on them.

## Combat changes

| Control | Walker | Helicopter |
| --- | --- | --- |
| Hold Space | Two independent arms with 360° automatic targeting | Forward guns with a 40° half-angle |
| Ctrl | Hold for projectile shield | Tap to launch a guided missile |
| ↑ | Jump | — |
| ← or → | Walk or run on the ground, steer with partial lift in the air | Take off, travel and maintain altitude |
| ← + → | Lift off or climb with the jetpack | Take off or climb |
| ↓ | — | Dive |
| T | Spend energy to launch | Return to walker |
| K | Kneel to charge faster | — |

- Arm cannons deal twice the base bullet damage. Sustained fire produces a triple-damage piercing volley about every 0.8 seconds. Kneeling accelerates charging by 1.8×. Standing still and kneeling eliminate movement spread.
- The shield spends one percent energy per point of incoming projectile damage. Partial energy absorbs a proportional amount. Collisions, falls and machinery still hurt.
- Enemy fire and collisions inflict 1.5× damage in flight. The first 101 m of the upper route are clear. Quadcopters approach one at a time early on and in groups later. They bank, coast through turns and accelerate into pursuit. Defeated units stay destroyed until restart. Rapid-fire turrets alternate two seven-round bursts with a guided missile. Mobile patrols also mix guns and missiles. The **Enemy range** slider scales detection, firing distance and projectile range from 50% to 150%. At the 100% midpoint enemies open fire within 17 m at most. Missiles launch within 13 m and lose power after 13 m of travel. Drones can approach before firing. Dedicated anti-air launchers engage aircraft and launching walkers. Inverted ceiling sentries fire downward plasma fans.
- Tank frontal armor reduces ordinary bullet damage. The cyan frontal guards on anti-air launchers block ordinary rounds. Use a charged volley, flank them, attack from above or use missiles.
- Return from flight for a safe 3–10.8 metre drop to trigger an eight-metre shockwave on landing. Walls block the wave. Longer falls still risk structural damage.
- Alternate walker and helicopter kills within five seconds for double points on the next kill. Each damage-free sector earns 500 points. Repairs do not erase previous damage for this bonus.

## Energy and camera defaults

- Jet heat caps continuous thrust at two seconds. After overheating, cool to 25% before re-engaging. Cooling is three times faster on the ground. Direct lift uses fuel and builds heat from the first tick. A jump with no horizontal input costs no energy. A single arrow fires the jets to steer and offsets 40% of gravity. Release both to fall freely.
- The jetpack uses 10% per second. Flying and taking off from a parked helicopter use no energy. Launch requires at least 10% reserve and spends 5%. Returning is free.
- Ground recovery is 4% per second, rising to 24% on a charging pad. Energy packs restore up to 25%. The HUD warns below 30% and 10%.
- In **Camera**, **Zoom at landing** sets the parked view relative to **Base distance**. At 100% the view is unchanged. Higher values zoom in and lower values zoom out. **Time to zoom** sets the same duration for touchdown and takeoff (default 1 second, zero for instant). The camera returns to base distance on takeoff and opens out over the first 23 m of flight, framing the helicopter above center so the terrain stays visible. Above 10 m/s the camera rotates into the direction of travel and widens further. The walker keeps a fixed wide view. Use **Mouse camera** for wheel zoom and drag orbit. Toggle it off to restore automatic framing.

## Tuning and presets

- **Flight tuning** under the minimap groups all controls and live telemetry on the left. Expand individual sections or click the heading to collapse the slider list. Each section has a **Reset** button. **Defaults** resets all sliders, including those in **Balance**, and keeps named presets.
- **Overshoot** sets how far the helicopter tilts past level when both steering keys are up after releasing at or above **Cruise tilt**. Zero stops it at level. **Release to level** sets the initial swing speed. Once the helicopter passes level, it slows smoothly to a stop at the selected angle. **Lift loss** is greatest at maximum tilt. **Lift while steering** below 100% lets the helicopter sink in horizontal flight. Hold both arrows to climb. The fall limit applies to passive descent. A deliberate dive can exceed it.
- **Gravity** in **World & audio** sets the shared Rapier world gravity for the walker and helicopter. Rotor lift and air resistance still affect helicopter descent. Older presets use their world gravity and ignore the retired flight multiplier.
- Rotor controls use radians per second. The maximum limits idle and descent speeds. Gust frequency controls turbulence, which starts at zero. Air resistance acts relative to wind. The camera follows speed as a fraction of the current maximum. **Mouse camera** overrides automatic framing.
- Open **Live telemetry** to compare horizontal and vertical speed, horizontal acceleration, tilt, rotor speed as a percentage of maximum, altitude, coasting distance and touchdown limits. Coast distance estimates a glide in calm air with no obstacles. Touchdown checks speed, tilt and gear, not hazards or support under the wheels.
- **Presets** pauses play. Enter a name and choose **Save**, or select an existing preset and choose **Load**. **Export JSON** downloads the active slider values. **Import JSON** validates and applies a version 1 file. Save it by name to keep a separate copy. Sliders and named presets persist across all four labs in the same browser using localStorage. These files contain tuning values only, not run progress or toggle states.

Run `npm test` for the simulation and targeting checks and `npm run build` for the production bundle.
