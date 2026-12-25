# DYNO — Car Engine & Sound Simulator

A browser-based simulator of car engines and the sound they make. Pick a car, change its engine, intake, exhaust and gearbox parts, drive it with analog pedals, and hear the result live. It is plain JavaScript and WebAssembly with nothing to install.

## Features
- **15 Researched Vehicles & Engines**:
  - **Road & Track**: BMW E46 M3 (`S54B32`), BMW E92 M3 (`S65B40 4.0L V8`), Porsche 992 911 GT3 (`4.0L Flat-6`), Toyota Supra MK4 (`2JZ-GTE`), Ford Mustang GT (`5.0L Coyote Gen 3`), Chevrolet Corvette C6 (`LS3 6.2L V8`), Mazda RX-7 FD3S (`13B-REW`), Ferrari 458 Italia (`F136 4.5L V8`), Lexus LFA (`1LR-GUE 4.8L V10`).
  - **One-make racer**: Porsche 911 GT3 Cup (992, `4.0L Flat-6`, 8,750 RPM) with its dog-box and tooth counts from Porsche, a racing converter and no muffler. Its aerodynamics are an estimate.
  - **Stock car**: NASCAR Cup Next Gen (`5.86L pushrod V8`, 9,100 RPM) on the 750 HP package, with the final drives for Daytona and Martinsville to choose from.
  - **Formula 1**: 1995 Ferrari `3.0L V12` (17k RPM), 2004 `3.0L V10` (19k RPM), 2006–2013 `2.4L V8` (18k RPM), Modern `1.6L V6 Turbo-Hybrid` (15k RPM + 36 PSI MGU-H).
- **Modular Drivetrain & Exhaust Workbench**:
  - Every car starts with its factory parts (the M3 as the US version). Formula 1 cars and the NASCAR start without converters or a muffler, as they raced. The GT3 Cup has a converter and no muffler.
  - The Corvette has a choice of **crankshaft**: the factory's cross-plane, or a flat-plane like the custom ones that a few owners have built. The same engine then fires evenly from side to side, and the V8 rumble goes.
  - Hot-swappable **Intake/Forced Induction** (Stock, Open Cone CAI, Carbon Plenum + ITBs, Twin-Scroll Turbo + BOV, F1 MGU-H Turbo, Roots Supercharger).
  - 3-stage **Exhaust System** (Headers, Midpipe/Cat/X-Pipe, Muffler/Titanium/Straight Pipe) + live **Primary Runner Length (mm)** & **Primary ID (mm)** geometry sliders.
  - Exact factory **Transmissions & Gear Ratios** (Getrag 420G, Porsche 7-Speed PDK, Getrag V160, Ford MT-82-D4, Tremec TR6060, Mazda 5MT, Ferrari 7-Speed DCT, Lexus Aisin 6-Speed ASG, F1 7/8-Speed Seamless, NASCAR 5-Speed Sequential), Final Drive, and Flywheel Weight.
  - **Race gearboxes** with straight-cut gears and dog rings. The NASCAR and the Formula 1 cars have one, the 911 GT3 can have the one from the GT3 Cup race car, and the M3s, Supra, Mustang, Corvette and RX-7 a Quaife 69G.
  - **Dyno Torque & HP Chart**, measured from the simulation for every build.
- **One simulation for the power and the sound**:
  - Each cylinder has a volume, pressure, temperature and gas mass, simulated 96,000 times a second in WebAssembly. Pressure waves run through the headers, X-pipe, cat, muffler and tailpipe and reflect at every joint, and what leaves the tailpipe is the sound.
  - Converters are bricks of narrow channels that resist the flow. Mufflers are either chambers that turn the gas around or a perforated tube packed with fibres, depending on the car, and some open a flap at high revs.
  - Engines that left the factory with a throttle for each cylinder (both M3s, the 911 GT3, the LFA and the older F1 cars) have one here too, fed from an airbox. The others share one throttle.
  - The exhaust gas cools on its way out, and the pipes warm up as you drive. In the M3 it arrives at the tail at about 150 °C when idling and 700 °C at full power. Sound travels faster in hot gas, so the notes shift.
  - The same gas pressure pushes the pistons. That torque turns the crank, and goes through the clutch and gearbox to the tyres, so starting, idling, blips, the rev limiter, gear changes and wheelspin are heard because they happen.
  - Every part, slider and ECU setting changes the simulation, and so both the sound and the measured power curve. Power and torque of the standard cars are within 8% of the figures quoted for the real ones.
  - A recorded echo of a real exhaust system (from engine-sim) is mixed in.
  - Loudness is real as well: a straight pipe, an open airbox or full throttle is louder than stock or idle. Half of the difference is taken out so that speakers can play it.
  - Valves, injectors, pistons and the cam drive each knock on the block at their own moment. The turbo is spun by the exhaust, needs time to build boost, and lets it out when you lift off; the Supra and the RX-7 have a second one that joins at higher revs.
  - Straight-cut gears are simulated tooth by tooth: a mesh that keeps changing stiffness, play between the teeth, and small grinding errors. The whine follows the tooth count, the revs and the torque, gears without load rattle, and dogs bang into gear and across their gap when you lift off. This only makes sound; it does not change how the car drives.
- **Seven listening positions**: engine bay, driver's seat, right behind the exhaust, far behind trackside, and standing 3 m behind, beside or in front of the car.
- **Inside the Engine**:
  - A moving cutaway that replays the simulation's own engine cycles in slow motion: air and fuel drawn in, spark, flame, and burnt gas leaving through the headers, converter and muffler. Pick any cylinder. The RX-7 is drawn as a rotary.
  - The dots move at the simulated speed of the gas and are as dense as the gas is, so a closed throttle visibly starves the engine. The pipes and the orange line show the pressure waves that make the sound.
  - Fuel mixture and spark timing (Auto ECU or Manual), with knock and misfires.
- **Trackside flyby**: the chosen car, with the parts that are fitted, passes 8 m in front of you at full throttle. The sound takes as long to reach you as in reality, and that is what makes the pitch drop. It swings from the nose of the car to the tailpipes, bounces off the asphalt, and loses its highs with distance. It fades by a fifth less in decibels than in reality, so that speakers can play it.
- **Phone screen**: gauge, shifters and pedals share one screen, upright or sideways, with tabs for the car, the parts, the inside of the engine and the measurements.
- **Driving**: tactile analog pedals (drag, scroll wheel, Hold Gas lock, keyboard, Gamepad API), an automated Dyno Pull, and a measured 0–60 MPH / 0–100 KM/H / 1/4-mile timer.

## Live Demo (GitHub Pages)
https://protoyuya.github.io/sim/

## How it fits together
- `wasm-engine/gas-sim/`: the simulation, adapted from [Firing Order](https://github.com/Meenic/firing-order). `gas_sim.hpp` is the engine and the microphones, `drivetrain.hpp` the clutch, gearbox, tyres and car, `gearbox.hpp` the sound of straight-cut gears and dog rings. The tooth counts are in `js/presets.js`: the GT3 Cup's are Porsche's, the others are estimates that fit the ratios. Rebuild `wasm-engine/pkg/gas_sim.wasm` with `pip install ziglang==0.17.1 && wasm-engine/gas-sim/build.sh`.
- `js/audio/sim-spec.js`: turns a car and its parts into the simulation's numbers. Tune the cars there. Cam timing, pipe sizes and friction are estimates, fitted to the quoted power and torque.
- `js/audio/sound-engine.js` runs the simulation on the sound thread (`sim-worklet.js`) and measures each new build in the background (`dyno-worker.js`).
- The engine view: `recorder.hpp` copies one engine cycle out of the simulation without touching it, `js/audio/engine-cycle.js` reads that recording, `js/ui/engine-layout.js` places the parts to scale, `js/ui/gas-flow.js` moves the dots and `js/ui/engine-cutaway.js` draws. Pipes are drawn at half the scale of the cylinder, and gas is coloured by temperature although most of it would not glow.
- `wasm-engine/gas-sim/flyby.hpp` is the listener beside the track, and `js/flyby.js` picks each car's speed and gear for it. Where the engine and tailpipes sit in each car is an estimate.
- `js/physics.js` holds the pedals, the chosen parts, and what the simulation reports back to the page.
- Render the sound to a file without a browser (Node 22 or later):
  ```bash
  node tools/render_audio.mjs --engine s54 --out s54.wav
  node tools/render_audio.mjs --engine gt3_cup --listener driver_seat --out cup.wav
  node tools/render_audio.mjs --engine nascar_cup --flyby --out flyby.wav
  node tools/render_audio.mjs --engine coyote_v8 --muffler straight --listener driver_seat --echo 0
  ```

## Running Locally
```bash
python3 -m http.server 8080 --bind 127.0.0.1
```
Then open `http://127.0.0.1:8080` in your browser and click **START ENGINE**.

## Tests
```bash
npm test
```
Needs Node 20 or newer and no install. It starts and drives every car, compares its power with the real one, and checks the gearbox, the ECU settings, the engine view and the driving keys. It takes about a minute.

```bash
npm run test:page
```
Opens the page in Chromium and checks touch, failed loads, the start button and scrolling. It needs [Playwright](https://playwright.dev/docs/intro) (`npm install --no-save playwright && npx playwright install chromium`).

## Open-Source Asset Credits & Licenses
- `wasm-engine/gas-sim/`: adapted from [Firing Order](https://github.com/Meenic/firing-order) by Meenic (**MIT License**, see `wasm-engine/gas-sim/LICENSE.firing-order`).
- `assets/audio/exhaust-echo.wav`: from `minimal_muffling_01.wav` in [engine-sim](https://github.com/ange-yaghi/engine-sim) by Ange Yaghi, trimmed and resampled (**MIT License**, see `assets/audio/LICENSE.engine-sim`).
