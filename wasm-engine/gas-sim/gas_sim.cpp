// C interface between gas_sim.hpp and JavaScript. See js/audio/gas-sim-spec.js for the other side.
#include "gas_sim.hpp"

#include <memory>

#define EXPORT(name) extern "C" __attribute__((export_name(#name), visibility("default")))

namespace {

constexpr int MAX_CYL = 16, MAX_PIPES = 8, BLOCK = 128;
constexpr int SCALARS = 37;                       // must match SPEC_FIELDS in js/audio/gas-sim-spec.js
constexpr int SPEC_SIZE = SCALARS + 1 + MAX_CYL * 4 + 1 + MAX_PIPES * 4;
constexpr int FADE = static_cast<int>(gas::SR * 0.06);

double specBuf[SPEC_SIZE];                        // scalars, cylinder count, cylinders, pipe count, pipes
double levelBuf[3];                               // calibration result: exhaust, intake, mechanical
double driveBuf[10];
float  out[BLOCK * 2];

std::unique_ptr<gas::Engine> engine, old;
gas::Studio studio;
int fade = 0;

gas::EngineSpec readSpec() {
    gas::EngineSpec s;
    const double* p = specBuf;
    s.rotary = *p++ > 0.5;
    for (double* f : {&s.litres, &s.boreStroke, &s.compression, &s.rodRatio, &s.idle, &s.redline, &s.inertia,
                      &s.breath, &s.evo, &s.evc, &s.ivo, &s.ivc, &s.friction, &s.burnVar, &s.burnDur, &s.headerDia})
        *f = *p++;
    s.crossAfter = static_cast<int>(*p++);
    for (double* f : {&s.crossMix, &s.steep, &s.exNoise, &s.airHz, &s.runnerLen, &s.plenum, &s.ductLen}) *f = *p++;
    s.blown = static_cast<gas::Blown>(static_cast<int>(*p++));
    for (double* f : {&s.boostBar, &s.spool, &s.whistle, &s.crackle, &s.exLevel, &s.inLevel, &s.mechLevel, &s.gearWhine,
                      &s.block[0], &s.block[1], &s.block[2]})
        *f = *p++;
    const int cylinders = std::min(MAX_CYL, static_cast<int>(*p++));
    for (int i = 0; i < cylinders; ++i, p += 4)
        s.cyl.push_back({p[0], static_cast<int>(p[1]), p[2], static_cast<int>(p[3])});
    p = specBuf + SCALARS + 1 + MAX_CYL * 4;
    const int pipes = std::min(MAX_PIPES, static_cast<int>(*p++));
    for (int i = 0; i < pipes; ++i, p += 4) s.exhaust.push_back({p[0], p[1], p[2], p[3]});
    return s;
}

gas::Drive readDrive() {
    gas::Drive d;
    d.rpm = driveBuf[0]; d.throttle = driveBuf[1]; d.boostPa = driveBuf[2]; d.turbo = driveBuf[3];
    d.vel = driveBuf[4]; d.gearHz = driveBuf[5]; d.ignition = driveBuf[6] > 0.5; d.sparkCut = driveBuf[7] > 0.5;
    return d;
}

}  // namespace

EXPORT(spec_ptr)     double* specPtr()  { return specBuf; }
EXPORT(spec_scalars) int specScalars()  { return SCALARS; }
EXPORT(max_cyl)      int maxCyl()       { return MAX_CYL; }
EXPORT(levels_ptr)   double* levelsPtr(){ return levelBuf; }
EXPORT(drive_ptr)    double* drivePtr() { return driveBuf; }

// Measure the levels of the engine in the spec buffer. Slow, so js/audio/gas-sim-calibrator.js does it in a worker.
EXPORT(calibrate) void calibrate() {
    const gas::Levels l = gas::Engine::calibrate(readSpec());
    levelBuf[0] = l.ex; levelBuf[1] = l.in; levelBuf[2] = l.mech;
}

// Swap in the engine described by the spec and level buffers, with a short crossfade from the current one.
EXPORT(load) void load() {
    old = std::move(engine);
    engine = std::make_unique<gas::Engine>(readSpec(), gas::Levels{levelBuf[0], levelBuf[1], levelBuf[2]});
    engine->drive = readDrive();
    engine->settle();
    fade = old ? FADE : 0;
}

// Read the drive buffer: car state, then volume and microphone.
EXPORT(update) void update() {
    if (engine) engine->drive = readDrive();
    if (old) old->drive = readDrive();
    studio.volume = driveBuf[8];
    studio.mic = static_cast<int>(driveBuf[9]);
}

EXPORT(event) void event(int kind, double amount) {
    if (!engine) return;
    switch (kind) {
        case 0: engine->pop(amount); break;
        case 1: engine->flutter(amount); break;
        case 2: engine->cancelFlutter(); break;
        case 3: engine->clunkGear(amount); break;
        case 4: engine->grind(amount); break;
    }
}

// Render up to 128 frames of interleaved stereo at 48 kHz.
EXPORT(render) float* render(int frames) {
    frames = std::min(frames, BLOCK);
    if (!engine) { std::fill(out, out + BLOCK * 2, 0.0f); return out; }
    studio.render(out, frames, [](double* x) {
        engine->step(x[0], x[1], x[2], x[3]); x[4] = engine->road;
        if (fade > 0) {
            double y[5]; old->step(y[0], y[1], y[2], y[3]); y[4] = old->road;
            const double t = 0.5 - 0.5 * std::cos(gas::PI * fade / FADE);  // share of the old engine
            for (int i = 0; i < 5; ++i) x[i] = x[i] * (1 - t) + y[i] * t;
            --fade;
        }
    });
    if (fade == 0) old.reset();
    return out;
}
