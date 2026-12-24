# DYNO — Car Engine & Sound Simulator

A browser-based simulator of car engines and the sound they make. Pick a car, change its engine, intake, exhaust and gearbox parts, drive it with analog pedals, and hear the result live. It is plain JavaScript and WebAssembly with nothing to install.

## Features
- **12 Researched Vehicles & Engines**:
  - **Road & Track**: BMW E46 M3 (`S54B32`), BMW E92 M3 (`S65B40 4.0L V8`), Porsche 992 911 GT3 (`4.0L Flat-6`), Toyota Supra MK4 (`2JZ-GTE`), Ford Mustang GT (`5.0L Coyote Gen 3`), Mazda RX-7 FD3S (`13B-REW`), Ferrari 458 Italia (`F136 4.5L V8`), Lexus LFA (`1LR-GUE 4.8L V10`).
  - **Formula 1**: 1995 Ferrari `3.0L V12` (17k RPM), 2004 `3.0L V10` (19k RPM), 2006–2013 `2.4L V8` (18k RPM), Modern `1.6L V6 Turbo-Hybrid` (15k RPM + 36 PSI MGU-H).
- **Modular Drivetrain & Exhaust Workbench**:
  - Hot-swappable **Intake/Forced Induction** (Stock, Open Cone CAI, Carbon Plenum + ITBs, Twin-Scroll Turbo + BOV, F1 MGU-H Turbo, Roots Supercharger).
  - 3-stage **Exhaust System** (Headers, Midpipe/Cat/X-Pipe, Muffler/Titanium/Straight Pipe) + live **Primary Runner Length (mm)** & **Primary ID (mm)** geometry sliders.
  - Exact factory **Transmissions & Gear Ratios** (Getrag 420G, Porsche 7-Speed PDK, Getrag V160, Ford MT-82-D4, Mazda 5MT, Ferrari 7-Speed DCT, Lexus Aisin 6-Speed ASG, F1 7/8-Speed Seamless, 5-Speed Straight-Cut Dog-Box), Final Drive, and Flywheel Weight.
  - **Live Dyno Torque & HP Chart**.
- **Gas Simulation Audio Engine** (default):
  - Each cylinder has a volume, pressure, temperature and gas mass, simulated 96,000 times a second in WebAssembly. Pressure waves run through the headers, X-pipe, cat, muffler and tailpipe and reflect at every joint, and what leaves the tailpipe is the sound.
  - Firing order, bank layout, header length and diameter, cat, muffler, intake and boost all change the sound because they change the simulation.
- **Older audio modes** (audio button in the top bar):
  - Toggle live between **Real Samples (Hybrid)** (6-band CC0 `.wav` loops with On-Throttle/Coast crossfade + custom `.wav` drop-in loader) and **Pure Physics Synth** (custom `AudioWorkletProcessor` with multi-runner waveguide exhaust, asymmetric blowdown impulses, turbo shaft spool/flutter, straight-cut gear whine, and overrun pops).
- **Four listening positions**: engine bay, driver's seat, right behind the exhaust, and far behind trackside.
- **Live 4-Stroke Combustion View**:
  - Real-time Ideal Gas Law air intake, AFR fuel injection, spark timing advance (Auto ECU or Manual), knock/misfire physics, and animated Cylinder #1 cutaway + $P\text{–}\theta$ pressure trace.
- **Driving**: tactile analog pedals (drag, scroll wheel, Hold Gas lock, keyboard, Gamepad API), an automated Dyno Pull, and a measured 0–60 MPH / 0–100 KM/H / 1/4-mile timer.

## Live Demo (GitHub Pages)
https://protoyuya.github.io/sim/

## Acoustic & WebAssembly Tools
- **Python FFT Acoustic Analyzer & Loop Slicer** (`tools/analyze_engine.py`):
  ```bash
  python3 tools/analyze_engine.py --dir assets/audio --out assets/audio/spectral_profiles.json
  ```
- **Gas simulation** (`wasm-engine/gas-sim/`):
  - `gas_sim.hpp` is the model, adapted from [Firing Order](https://github.com/Meenic/firing-order). `js/audio/gas-sim-spec.js` turns a car and its parts into the model's numbers, so tune the sound there.
  - Rebuild `wasm-engine/pkg/gas_sim.wasm` with `pip install ziglang==0.17.1 && wasm-engine/gas-sim/build.sh`.
- **Render the sound to a file** without a browser (Node 22 or later):
  ```bash
  node tools/render_audio.mjs --engine s54 --out s54.wav
  node tools/render_audio.mjs --engine coyote_v8 --rpm 4000 --throttle 1 --listener driver_seat
  ```
- **Rust / WebAssembly 1D FDTD Gas-Dynamics Exhaust Solver** (`wasm-engine/`):
  - Source in `wasm-engine/src/lib.rs`, compiled binary in `wasm-engine/pkg/gas_dynamics.wasm` (rebuilt via `python3 wasm-engine/build_wasm.py` or `wasm-pack build`).
  - Select **`Audio: WASM 1D Gas`** in the top bar to run the 32-cell 1D acoustic wave-equation solver directly inside the Web Audio `AudioWorklet`.

## Running Locally
```bash
python3 -m http.server 8080 --bind 127.0.0.1
```
Then open `http://127.0.0.1:8080` in your browser and click **START ENGINE**.

## Tests
```bash
npm test
```
Needs Node 20 or newer and no install. It checks that every car performs the same at 30, 60 and 144 fps, and that the driving keys work while a control has focus.

## Open-Source Asset Credits & Licenses
- `wasm-engine/gas-sim/gas_sim.hpp`: adapted from [Firing Order](https://github.com/Meenic/firing-order) by Meenic (**MIT License**, see `wasm-engine/gas-sim/LICENSE.firing-order`).
- `assets/audio/loop_0..5.wav`: Racing car engine loops by `domasx2` (OpenGameArt.org, **CC0 1.0 Public Domain**).
- `assets/audio/sr_engine0/1/3/7.wav`: Engine audio loops from [Stunt Rally](https://github.com/stuntrally/stuntrally) (**GPLv3**).
