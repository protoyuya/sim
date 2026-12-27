// C interface between the simulation and JavaScript. js/audio/sim-core.js is the other side.
#include "recorder.hpp"

#include <memory>

#define EXPORT(name) extern "C" __attribute__((export_name(#name), visibility("default")))

namespace {

constexpr int MAX_CYL = 16, MAX_PIPES = 12, PIPE_FIELDS = 8, BLOCK = 128;
constexpr int SCALARS = 102;                       // must match SPEC_FIELDS in js/audio/sim-spec.js
constexpr int SPEC_SIZE = SCALARS + 1 + MAX_CYL * 4 + 1 + MAX_PIPES * PIPE_FIELDS;
constexpr int FADE = static_cast<int>(gas::SR * 0.06);

double specBuf[SPEC_SIZE];                        // scalars, cylinder count, cylinders, pipe count, pipes
double levelBuf[3];                               // loudness correction: exhaust, intake, mechanical
double controlBuf[10];
double telemetryBuf[32];
float  out[BLOCK * 2];

std::unique_ptr<gas::Engine> engine, old;
gas::Studio studio;
gas::Recorder recorder;
int fade = 0;
double passAt = 0;                                // where the flyby listener stands, on the car's own distance
double clockS = 0;

struct Spec { gas::EngineSpec engine; gas::CarSpec car; };

Spec readSpec() {
    Spec spec;
    gas::EngineSpec& s = spec.engine;
    gas::CarSpec& c = spec.car;
    const double* p = specBuf;
    s.rotary = *p++ > 0.5;
    for (double* f : {&s.litres, &s.boreStroke, &s.compression, &s.rodRatio, &s.idle, &s.redline, &s.inertia,
                      &s.breath, &s.evo, &s.evc, &s.ivo, &s.ivc, &s.camPhase, &s.friction, &s.heat, &s.fuelCooling, &s.burnVar, &s.burnDur, &s.headerDia})
        *f = *p++;
    s.crossAfter = static_cast<int>(*p++);
    for (double* f : {&s.valveRpm, &s.crossMix, &s.steep, &s.exNoise, &s.rumble, &s.popRich, &s.airHz, &s.runnerLen, &s.plenum, &s.ductLen}) *f = *p++;
    s.itb = *p++ > 0.5;
    s.boxLeak = *p++;
    s.blown = static_cast<gas::Blown>(static_cast<int>(*p++));
    s.electric = *p++ > 0.5;
    s.turbos = *p++ > 1.5 ? 2 : 1;
    s.switchRpm = *p++;
    s.shaftHz = *p++;
    s.vented = *p++ > 0.5;
    s.direct = *p++ > 0.5;
    s.timingTeeth = *p++;
    for (double* f : {&s.boostBar, &s.spool, &s.whistle, &s.motorW, &s.crackle, &s.exLevel, &s.inLevel, &s.mechLevel, &s.bustle,
                      &s.gearWhine, &s.block[0], &s.block[1], &s.block[2]})
        *f = *p++;
    for (double* f : {&c.mass, &c.grip, &c.driven, &c.cdA, &c.clA, &c.efficiency, &c.shiftTime, &c.wheelR}) *f = *p++;
    c.manual = *p++ > 0.5;
    c.gears = std::min(gas::MAX_GEARS, static_cast<int>(*p++));
    for (double& r : c.ratio) r = *p++;           // reverse, then first to eighth
    gas::GearTrain& g = c.train;
    g.dogs = static_cast<int>(*p++);
    for (double* f : {&g.gap, &g.inputInertia, &g.centre, &g.face}) *f = *p++;
    for (gas::TeethSpec* t : {&g.input, &g.final}) { t->driving = *p++; t->driven = *p++; t->overlap = *p++; }
    for (auto& t : g.pair) { t.driving = *p++; t.driven = *p++; }                    // reverse, then first to eighth
    p = specBuf + SCALARS;
    const int cylinders = std::min(MAX_CYL, static_cast<int>(*p++));
    for (int i = 0; i < cylinders; ++i, p += 4)
        s.cyl.push_back({p[0], static_cast<int>(p[1]), p[2], static_cast<int>(p[3])});
    p = specBuf + SCALARS + 1 + MAX_CYL * 4;
    const int pipes = std::min(MAX_PIPES, static_cast<int>(*p++));
    for (int i = 0; i < pipes; ++i, p += PIPE_FIELDS)
        s.exhaust.push_back({p[0], p[1], p[2], p[3], static_cast<gas::Section>(static_cast<int>(p[4])), p[5], p[6], p[7]});
    return spec;
}

gas::Controls readControls() {
    gas::Controls c;
    c.throttle = controlBuf[0]; c.brake = controlBuf[1]; c.clutch = controlBuf[2];
    c.ignition = controlBuf[3] > 0.5; c.autoClutch = controlBuf[4] > 0.5; c.autoBlip = controlBuf[5] > 0.5;
    c.afr = controlBuf[6]; c.advance = controlBuf[7];
    return c;
}

}  // namespace

EXPORT(spec_ptr)      double* specPtr()      { return specBuf; }
EXPORT(spec_scalars)  int specScalars()      { return SCALARS; }
EXPORT(levels_ptr)    double* levelsPtr()    { return levelBuf; }
EXPORT(controls_ptr)  double* controlsPtr()  { return controlBuf; }
EXPORT(telemetry_ptr) double* telemetryPtr() { return telemetryBuf; }
EXPORT(trace_ptr)     float* tracePtr()      { static float none[72]; return engine ? engine->trace : none; }

// Hold the engine in the spec buffer at one speed and full throttle. Returns Nm at the crank and fills the
// level buffer. Slow, so js/audio/dyno-worker.js does it off the audio thread.
EXPORT(dyno) double dyno(double rpm, double seconds) {
    const auto r = gas::Engine::dyno(readSpec().engine, rpm, readControls(), seconds);
    levelBuf[0] = r.levels.ex; levelBuf[1] = r.levels.in; levelBuf[2] = r.levels.mech;
    telemetryBuf[0] = r.mapBar; telemetryBuf[1] = r.airMg;
    return r.nm;
}

// Swap in the car described by the spec and level buffers, with a short crossfade.
// keep: the same car with another part, so it carries on at the same speed.
EXPORT(load) void load(int keep) {
    const Spec s = readSpec();
    auto next = std::make_unique<gas::Engine>(s.engine, s.car, gas::Levels{levelBuf[0], levelBuf[1], levelBuf[2]});
    if (keep && engine) next->inherit(*engine);
    old = std::move(engine);
    engine = std::move(next);
    fade = old ? FADE : 0;
    recorder.restart();
}

EXPORT(shift) void shift(int gear) { if (engine) engine->car.shift(gear, engine->controls); }
EXPORT(stop_car) void stopCar() {
    if (!engine) return;
    if (studio.flyby.active) engine->settle();    // the listener was far away, and now hears an idle
    else engine->car.reset();
    studio.flyby.active = false;
}

// The car passes someone beside the track at full throttle. It starts `lead` metres before them, at `speed` in
// m/s. The last two say how far the engine and the tailpipes are ahead of the middle of the car. stop_car() ends it.
EXPORT(flyby) void flyby(double speed, int gear, double lead, double engineAhead, double exhaustAhead) {
    if (!engine) return;
    old.reset(); fade = 0;
    engine->rollIn(speed, gear);
    passAt = lead;
    studio.flyby.start(engineAhead, exhaustAhead);
}

// Render up to 128 frames of interleaved stereo at 48 kHz, which also moves the car on by that much time.
EXPORT(render) float* render(int frames) {
    frames = std::min(frames, BLOCK);
    clockS += frames / static_cast<double>(gas::RATE);
    std::fill(out, out + BLOCK * 2, 0.0f);
    if (!engine) return out;
    engine->controls = readControls();
    if (old) old->controls = engine->controls;
    studio.volume = controlBuf[8];
    studio.mic = static_cast<int>(controlBuf[9]);
    if (engine->asleep() && !engine->controls.ignition) { old.reset(); fade = 0; return out; }
    studio.carX = engine->car.distance - passAt; studio.carV = engine->car.vel;
    studio.render(out, frames, [](double* x) {
        engine->step(x[0], x[1], x[2], x[3]); x[4] = engine->road; x[5] = engine->gears;
        recorder.look(*engine);
        if (fade > 0) {
            double y[gas::SIGNALS]; old->step(y[0], y[1], y[2], y[3]); y[4] = old->road; y[5] = old->gears;
            const double t = 0.5 - 0.5 * std::cos(gas::PI * fade / FADE);  // share of the old engine
            for (int i = 0; i < gas::SIGNALS; ++i) x[i] = x[i] * (1 - t) + y[i] * t;
            --fade;
        }
    });
    if (fade == 0) old.reset();
    return out;
}

// Record the path of the gas through this cylinder, over and over; -1 = none. See recorder.hpp.
EXPORT(watch) void watch(int cylinder) { recorder.watch(cylinder); }
// Number of floats at cycle_ptr() if a cycle was completed since the last call, else 0. Copy them before the next render().
EXPORT(cycle_size) int cycleSize() { return recorder.take(); }
EXPORT(cycle_ptr) const float* cyclePtr() { return recorder.data(); }

// Fill the telemetry buffer. Same order as TELEMETRY in js/audio/sim-core.js.
EXPORT(measure) void measure() {
    if (!engine) return;
    const gas::Engine& e = *engine;
    const gas::Drivetrain& c = e.car;
    const double t[] = {
        clockS, e.rpm(), e.throttle(), (e.manifoldPa() - gas::PATM) / 6894.76, e.turboHz(), e.torque(),
        c.vel * (c.reversing ? -1 : 1), static_cast<double>(c.shownGear()), c.shifting ? 1.0 : 0.0, e.limiter() ? 1.0 : 0.0,
        e.running() ? 1.0 : 0.0, c.drag, c.downforce, c.distance, c.slip, c.accel, e.airPerCylinderMg(), e.sparkAdvance(),
        e.cylinderDeg(), e.cylinderBar(), e.knockLevel(), e.misfireLevel(), e.sparking() ? 1.0 : 0.0, c.launchHold ? 1.0 : 0.0,
    };
    std::copy(std::begin(t), std::end(t), telemetryBuf);
}
