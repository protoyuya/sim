// Thermodynamic engine + exhaust sound model.
// SPDX-License-Identifier: MIT
//
// Adapted from "Firing Order" (https://github.com/Meenic/firing-order), Copyright (c) 2026 Meenic.
// See LICENSE.firing-order.
//
// Every cylinder has a volume, pressure, temperature and gas mass; valves open by crank angle; pressure
// waves run both ways through headers, mufflers and tailpipes and reflect at every joint. The sound is
// the pressure that leaves the tailpipe, the intake mouth and the block.
//
// What DYNO changes compared with the original:
//   * Only four-stroke petrol and rotary engines are kept.
//   * The clutch, gearbox and car moved to drivetrain.hpp.
//   * The fuel mix and the spark timing can be set, and the engine can knock.
//   * An engine can be measured on a dyno, for its power curve.
//   * There is a fourth, trackside microphone.
//   * The tailpipe radiates less of the lowest frequencies, and reflects less at high flow.
#pragma once

#include "drivetrain.hpp"
#include "flyby.hpp"

namespace gas {

constexpr double TEXH = 850;                // K, the exhaust gas that the pipes are laid out for

// One-dimensional pressure waves running in both directions.
struct Pipe {
    Delay fwd, bwd;                 // fwd runs away from the engine, bwd runs back
    OnePole lossF, lossB;           // wall friction eats the high frequencies
    double D = 10;                  // travel time in samples
    double Z = 1, Y = 1;            // impedance, admittance
    double c0 = 1, Y0 = 1, speed = 1;                             // as built, and the speed of sound now against c0
    double g = 1;                   // broadband loss of the waves. The steady stream passes in full, or gas would vanish
    OnePole streamF, streamB;
    double steep = 0, shF = 0;      // wave steepening (loud peaks travel faster)
    double sharpest = 2;            // how fast lateF may shrink, in samples per sample
    double lateF = 0;               // how long ago the wave that arrives now set off, in samples
    double outF = 0, outB = 0;      // what arrives at the far end / the engine end

    void init(double len, double area, double c, double rho, double lossHz, double gain, double steepness) {
        Z = rho * c / area; Y = Y0 = 1 / Z; c0 = c;
        D = std::max(3.0, len / c * SR);
        fwd.init(D * 1.5 + 8); bwd.init(D * 1.5 + 8);
        lossF.set(lossHz); lossB.set(lossHz);
        streamF.set(15); streamB.set(15);
        g = gain; steep = steepness; lateF = D;
    }
    void arrive(double speed) { passF(speed); passB(speed); }
    // Both return the wave before the walls have dulled it. speed: relative speed of sound (hot gas is faster)
    double passF(double speed) {
        // Finite-amplitude waves: crests catch up with troughs and form shock fronts.
        const double k = clampd(outF * 8.9e-6 * steep, -0.14, 0.14);
        shF += 0.25 * (k - shF);
        // A crest that has caught up merges with the wave in front of it. It cannot overtake it, so the wave is
        // never read backwards, which would tear it apart and crackle. Nor does a front get ever sharper on its way
        // down a long pipe.
        lateF = clampd(std::max(1.0, D / speed * (1 - shF)), lateF - sharpest, lateF + 0.99);
        double x = fwd.read(lateF);
        x = x * g + streamF.lp(x) * (1 - g);
        outF = lossF.lp(x);
        return x;
    }
    double passB(double speed) {
        double x = bwd.read(std::max(1.0, D / speed));
        x = x * g + streamB.lp(x) * (1 - g);
        outB = lossB.lp(x);
        return x;
    }
    void warm(double kelvin) { speed = std::sqrt(GAM * RGAS * kelvin) / c0; Y = Y0 * speed; Z = 1 / Y; }
    void send(double inF, double inB) { fwd.write(inF); bwd.write(inB); }
};

// What a section of the exhaust is made of.
//   Open     a plain pipe
//   Catalyst a brick of narrow channels, which holds back the flow
//   Packed   a perforated tube wrapped in fibres, which soak up the highs
//   Chamber  an empty box. The pipes reach into it, and the closed pockets around them cancel some notes
enum class Section { Open = 0, Catalyst, Packed, Chamber };
struct PipeSpec {
    double len, dia, lossHz, gain;                // metres, metres, Hz, 0..1
    Section kind = Section::Open;
    double pocketIn = 0, pocketOut = 0;           // metres that the pipes reach into a chamber
    double drag = 0;                              // pressure lost on the way in, in times rho/2 v^2 of the narrower pipe
};

// The gas in one section of the exhaust cools against the wall, and the wall warms up and gives its heat to the
// air outside. Cooler gas carries sound more slowly, and takes up less room.
struct HeatLoss {
    double area = 0, dia = 0.05, gas = 700, wall = 500;           // m2, m, K, K
    bool   brick = false;                                         // a converter's channels take on the gas's heat at once
    void init(double len, double d, bool isBrick) { area = PI * d * len; dia = d; brick = isBrick; }
    // flow in kg/s, wind in m/s. Returns the temperature of the gas that leaves.
    double step(double in, double flow, double wind, double seconds) {
        flow = std::max(flow, 1e-4);
        const double reynolds = 4 * flow / (PI * dia * 4e-5);
        // Dittus and Boelter's formula for a hot pipe, doubled because the flow comes in pulses
        const double h = std::max(15.0, 2 * 0.023 * std::pow(reynolds, 0.8) * 0.86 * 0.06 / dia) * (brick ? 20 : 1);
        const double left = std::exp(-h * area / (flow * 1150)), out = wall + (in - wall) * left;
        const double w2 = wall * wall, outside = (12 + 6 * std::pow(wind, 0.6)) * (wall - 295) + 0.7 * 5.67e-8 * (w2 * w2 - 7.6e9);
        const double warmed = flow * 1150 * (in - out) - outside * area;
        wall = clampd(wall + warmed / (area * 5600 * (brick ? 2 : 1)) * seconds, 290, 1300);          // 1.5 mm of steel
        gas = 0.5 * (in + out);
        return out;
    }
};

// The closed pocket between a pipe that reaches into a chamber and the end wall of that chamber.
struct Pocket {
    Delay   path;
    OnePole wall;
    double  D = 0, Y = 0, Y0 = 0, out = 0;                 // Y = 0: there is none
    void init(double len, double area, double c, double rho) {
        if (len <= 0) return;
        Y = Y0 = area / (rho * c); D = std::max(2.0, 2 * len / c * SR);
        path.init(D * 1.5 + 8); wall.set(6000);
    }
    void arrive(double speed) { if (Y > 0) out = 0.97 * wall.lp(path.read(std::max(1.0, D / speed))); }
    void send(double in)      { if (Y > 0) path.write(in); }
};

// One section of the exhaust, and what happens where the gas enters it.
struct Duct {
    Pipe    pipe;
    Section kind = Section::Open;
    Pocket  in, out;
    OnePole soakF, soakB;
    double  drag = 0, drag0 = 0, resist = 0;       // pressure lost at the entry: drag * U^2 + resist * U
    HeatLoss heat;
    // Waves shorter than a chamber is wide do not fill it. They beam across, and leak through the holes in its tubes.
    Delay    beam;
    OnePole  beamLow;
    double   beamOut = 0, beamD = 1;

    void init(const PipeSpec& s, double len, double before, double c, double rho, double steepness) {
        const double area = PI * s.dia * s.dia / 4;
        kind = s.kind;
        const double open = kind == Section::Chamber ? std::max(0.02, len - s.pocketIn - s.pocketOut) : len;
        pipe.init(open, area, c, rho, s.lossHz, s.gain, kind == Section::Open ? steepness : 0);
        if (kind == Section::Chamber) {
            in.init(s.pocketIn, area, c, rho); out.init(s.pocketOut, area, c, rho);
            beam.init(len / c * SR * 1.5 + 8); beamLow.set(1000); beamD = len / c * SR;
        }
        if (kind == Section::Packed)  { soakF.set(s.lossHz); soakB.set(s.lossHz); }
        // Friction in 600 square channels per square inch, of which three quarters are open
        if (kind == Section::Catalyst) resist = 28.4 * 4e-5 * len / (0.9e-3 * 0.9e-3 * 0.75 * area);
        heat.init(len, s.dia, kind == Section::Catalyst);
        const double narrow = std::min(area, before);
        drag = drag0 = s.drag * rho / 2 / (narrow * narrow);
    }
    // Hot gas is thin and fast, so it loses more pressure in the same bends.
    // The volume flow is counted at the temperature of the headers.
    void warm(double kelvin, double header) {
        pipe.warm(kelvin);
        in.Y = in.Y0 * pipe.speed; out.Y = out.Y0 * pipe.speed;
        drag = drag0 * TEXH * kelvin / (header * header);
    }
    // bypass: how far a valve lets the gas bypass the packing
    void arrive(double bypass) {
        const double speed = pipe.speed;
        const double f = pipe.passF(speed), b = pipe.passB(speed);
        if (kind == Section::Packed) {             // the shortest waves beam straight down the tube
            const double past = 0.2 + 0.5 * bypass;
            pipe.outF = soakF.lp(pipe.outF) * (1 - past) + f * past;
            pipe.outB = soakB.lp(pipe.outB) * (1 - past) + b * past;
        }
        in.arrive(speed); out.arrive(speed);
    }
    // Takes the share that beams across out of the wave that comes in.
    void beamAcross(double& wave) {
        if (kind != Section::Chamber) return;
        const double high = 0.7 * (wave - beamLow.lp(wave));
        wave -= high;
        beamOut = beam.read(std::max(1.0, beamD / pipe.speed));
        beam.write(high);
    }
};

// Gas flow through a valve between a volume (cylinder) and the end of a pipe.
// Solved implicitly, so it stays stable no matter how far the valve is open.
// Returns mass flow out of the volume in kg/s; Upipe is the flow entering the pipe. With Pref, that is the volume
// the gas has at this pressure, so that a long pipe carries away exactly the mass that came in.
inline double valveFlow(double Pc, double Tc, double V, double Pp, double Tp, double Z, double A, double& Upipe, double Pref = 0) {
    if (Pp < 0.1 * PATM) Pp = 0.1 * PATM;
    const double d    = Pc - Pp;
    const bool   out  = d >= 0;
    const double Pu   = out ? Pc : Pp, Pd = out ? Pp : Pc, Tu = out ? Tc : Tp;
    const double rho  = Pu / (RGAS * Tu);
    // Volume change on the way through: the gas expands, and takes on the pipe's temperature.
    const double rat  = std::min(6.0, Pu / (Pref > 0 ? Pref : Pd)) * (out ? Tp / Tc : 1.0);
    const double comp = GAM * Pc * DT / V;
    const double Zt   = out ? Z * rat + comp : Z + comp * rat;
    const double k    = 2 * A * A / rho;
    double U = 0.5 * (-k * Zt + std::sqrt(k * k * Zt * Zt + 4 * k * std::fabs(d)));
    U = std::min(U, 0.67 * A * std::sqrt(RGAS * Tu));               // choked at sonic speed
    if (!out) {                                                     // density at the actual port pressure
        const double P = std::max(0.1 * PATM, Pp - Z * U);
        Upipe = Pref > 0 ? -U * P / Pref : -U;
        return -U * P / (RGAS * Tp);
    }
    Upipe = U * rat;
    return U * rho;
}

// =============================================================================
//  Engine description
// =============================================================================

enum class Blown { None, Turbo, Roots };

struct CylSpec  { double fireDeg; int bank; double headerLen; int header; }; // header -1 = its own

struct EngineSpec {
    bool   rotary = false;
    std::vector<CylSpec> cyl;

    double litres = 2, boreStroke = 1.0, compression = 10.5, rodRatio = 1.7;
    double idle = 850, redline = 6500, inertia = 0.12;
    double breath = 1.0;                         // valve area multiplier
    double evo = 128, evc = 374, ivo = 346, ivc = 588;   // valve timing, deg after firing TDC
    double camPhase = 0;                         // variable cams: degrees the intake moves later from idle to redline
    double friction = 1.0;
    double heat = 1.0;                           // share of the fuel's heat that is released, fitted to the real power
    double fuelCooling = 0.05;                   // how far evaporating fuel cools the charge; more with direct injection
    double burnVar = 0.03;                       // how much each combustion differs
    double burnDur = 52;

    double headerDia = 0.042;
    std::vector<PipeSpec> exhaust;               // per bank, collector to tip
    double valveRpm = 0;                         // a flap in the muffler opens here; 0 = none
    int    crossAfter = -1;                      // X-pipe after this exhaust section
    double crossMix = 0;
    double steep = 1.0;                          // exhaust rasp
    double exNoise = 1.0;                        // turbulence hiss
    double rumble = 0.04;                        // extra low notes at the tailpipe, which a pipe end hardly radiates
    double popRich = 1.05;                       // how rich the mix must be, against 14.7:1, before spare fuel pops in the exhaust
    double airHz = 11000;                        // distance to the listener dulls the exhaust

    double runnerLen = 0.32, plenum = 3.0;       // metres, litres
    double ductLen = 0.45;
    bool   itb = false;                          // a throttle for each cylinder; the plenum is then the airbox in front
    double boxLeak = 0.05;                       // how much of the sound inside the airbox gets through its walls

    Blown  blown = Blown::None;
    bool   electric = false;                     // a motor keeps the turbo spinning
    int    turbos = 1;                           // 2 = sequential: the second joins at switchRpm
    double switchRpm = 0, shaftHz = 2000;        // turns per second at full boost
    bool   vented = false;                       // the bypass valve blows into the open air, not back into the intake
    double boostBar = 0, spool = 1.0, whistle = 1.0;
    double motorW = 0;                           // hybrid motor on the crank

    double crackle = 0.0;                        // pops on the overrun, 0..1
    double exLevel = 1, inLevel = 0.35, mechLevel = 0.18, bustle = 0, gearWhine = 0;       // bustle: steady noise of the moving parts
    bool   direct = false;                       // injectors in the cylinders, at high pressure: louder
    double timingTeeth = 21;                     // of the crank sprocket or gear that drives the cams
    std::array<double, 3> block{{850, 1900, 3600}};      // structure resonances, Hz
};

struct Levels { double ex = 1, in = 1, mech = 1; };
constexpr double TYPICAL_LEVEL = 1.0 / 500;     // Levels::ex of an ordinary road car. Same as in js/audio/sim-core.js

// =============================================================================
//  Turbocharger
// =============================================================================

// The exhaust spins it up and the air it pumps slows it down. Its energy grows with speed squared,
// and so does the pressure it makes. A wastegate stops it at full boost.
struct Turbo {
    double energy = 0, phase = 0;                // 1 = full boost
    double speed() const { return std::sqrt(energy); }
    // gas: flow through the turbine, as a share of what it needs for full boost.
    void spin(double gas, double tau) {
        const double target = std::min(1.0, 0.004 + std::pow(gas, 1.5));
        energy += (target - energy) * std::min(1.0, DT * (0.35 + gas) / tau);
    }
    double turn(double hz) { phase += hz * speed() * DT; phase -= std::floor(phase); return 2 * PI * phase; }
};

// =============================================================================
//  The engine
// =============================================================================

class Engine {
public:
    explicit Engine(const EngineSpec& s, const CarSpec& c, const Levels& l = {}) : spec(s), level(l) { car.spec = c; build(); }

    Controls   controls;
    Drivetrain car;

    double rpm() const { return omega * 60 / (2 * PI); }

    // Take over from another engine in the same car, when a part is swapped while driving.
    void inherit(const Engine& e) {
        const Drivetrain fresh = car;
        car = e.car; car.spec = fresh.spec; car.idle = fresh.idle; car.red = fresh.red;
        car.inertia = fresh.inertia; car.peakTorque = fresh.peakTorque;
        if (car.gear > car.spec.gears) car.gear = car.spec.gears;
        controls = e.controls; omega = e.omega; thetaDeg = std::fmod(e.thetaDeg, cycle);
        thr = e.thr; thrLP = e.thrLP; idleTrim = e.idleTrim; heat = e.heat; turbo[0] = e.turbo[0]; turbo[1] = e.turbo[1]; second = e.second; boost = e.boost; pPlenum = e.pPlenum;
        for (auto& c : cyls) c.Pport = pPlenum;
        ignition = e.ignition; starter = e.starter; retard = e.retard; catchT = e.catchT;
    }

    // Put the car on the road at full throttle, as if it had been driving for a while.
    void rollIn(double speed, int gear) {
        car.rollIn(speed, gear);
        omega = speed * car.ratio(car.gear); lastRpm = rpm();
        controls.ignition = ignition = true; starter = catchT = fuelCut = 0; limiting = false;
        thr = thrLP = 1; heat = 0.9; turbo[0].energy = turbo[1].energy = 0.4;
    }
    // Back to standstill, as if it had been idling for a while: no fuel left in the hot exhaust to go off.
    void settle() {
        car.reset(); omega = car.idle; lastRpm = rpm(); thr = thrLP = 0; heat = 0.1;
        for (auto& b : banks) b.fuel = b.popTail = 0;
        pPlenum = 0.4 * PATM; boost = 0;                                // a closed throttle, or the revs would flare
        for (auto& c : cyls) c.Pport = pPlenum;
    }

    // ---- the dyno: holds the crank at one speed. Slow, so never call these on the audio thread ----
    struct DynoResult { double nm, mapBar, airMg; Levels levels; };
    static DynoResult dyno(EngineSpec s, double atRpm, const Controls& c, double seconds = 0.4) {
        s.exLevel = s.inLevel = s.mechLevel = 1;
        Engine t(s, CarSpec{});
        t.holding = t.muteExtras = t.ignition = true;
        t.controls = c; t.controls.throttle = t.car.pedal = t.thrLP = 1; t.controls.ignition = true;
        t.omega = atRpm * 2 * PI / 60; t.heat = 0.9; t.turbo[0].energy = t.turbo[1].energy = 0.4;
        double e = 0, i = 0, m = 0, work = 0, map = 0, air = 0;
        OnePole hL, hR, hI; hL.set(35); hR.set(35); hI.set(35);
        const int warm = static_cast<int>(SR * 0.45);
        // whole cycles, so that the torque ripple averages out
        const double cycleSteps = t.cycle / 360 / atRpm * 60 * SR;
        const int run = static_cast<int>(std::ceil(seconds * SR / cycleSteps) * cycleSteps);
        for (int n = 0; n < warm + run; ++n) {
            double a, b, x, d; t.step(a, b, x, d);
            a = hL.hp(a); b = hR.hp(b); x = hI.hp(x);
            if (n < warm) continue;
            e += a * a + b * b; i += x * x; m += d * d; work += t.torqueNow; map += t.pPlenum; air += t.airMg;
        }
        return {work / run, map / run / 1e5, air / run,
                {1 / std::sqrt(e / run + 1e-12), 1 / std::sqrt(i / run + 1e-12), 1 / std::sqrt(m / run + 1e-12)}};
    }

    // ---- what the dashboard shows ---------------------------------------------------
    double throttle() const { return thr; }
    double manifoldPa() const { return pPlenum; }
    double turboHz() const { return spec.blown == Blown::Turbo ? spec.shaftHz * turbo[0].speed() : 0; }
    double torque() const { return showT; }
    double airPerCylinderMg() const { return airMg; }
    double sparkAdvance() const { return shownAdvance; }
    double cylinderDeg() const { const double a = cyls[0].lastPh + 360; return a < 0 ? a + 720 : a; }   // 0 = intake top
    double cylinderBar() const { return cyls[0].P / 1e5; }
    bool   running() const { return ignition && catchT <= 0 && rpm() > spec.idle * 0.5; }
    bool   limiter() const { return limiting; }
    bool   sparking() const { return spark; }
    bool   asleep() const { return !ignition && omega < 0.5 && car.vel < 0.05 && car.wheel < 0.05; }
    double knockLevel() const { return knocking; }
    double misfireLevel() const { return misfiring; }
    float  trace[72]{};                                                 // cylinder 1, bar, every 10 degrees

    double road = 0, gears = 0;  // tyres and wind; a race gearbox. Two more microphone signals written by step()

    // One simulation step. Fills the exhaust (stereo), intake and mechanical signals.
    void step(double& exL, double& exR, double& in, double& mech) {
        car.drive(controls, omega, ignition);
        manage();
        const double dTheta = omega * DT;                               // crank radians this step
        thetaDeg += dTheta * (180 / PI);
        if (thetaDeg >= cycle) thetaDeg -= cycle;

        if (--coolIn <= 0) { coolIn = 96; coolExhaust(96 * DT); }
        for (auto& h : headers) { h.pipe.arrive(h.pipe.speed); h.U = 0; }
        flap += ((spec.valveRpm > 0 && rpm() > spec.valveRpm ? 1 : 0) - flap) * DT * 8;
        for (auto& b : banks) for (auto& d : b.ducts) d.arrive(flap);

        double torque = 0, knock = 0, runnerFlow = 0;
        for (auto& c : cyls) stepCylinder(c, dTheta, torque, knock, runnerFlow);

        stepIntake(runnerFlow, in);
        stepExhaust(exL, exR);
        stepCrank(torque);
        car.roll();
        recordTrace();
        stepMechanical(knock, mech);
        road = muteExtras ? 0 : roadSound();
        gears = muteExtras || !gearbox.fitted() ? 0 : gearSound();

        exL *= level.ex * spec.exLevel; exR *= level.ex * spec.exLevel;
        in = in * level.in * spec.inLevel + (muteExtras ? 0 : blowerSound());
    }

private:
    friend class Recorder;                      // recorder.hpp
    static constexpr int MODES = 6;             // ways the block and its covers ring
    struct Cylinder {
        CylSpec s{};
        int header = 0;
        double V = 0, P = PATM, T = 400, m = 0, mf = 0;   // volume, pressure, temp, mass, fresh mass
        double back = 0;                                   // burnt gas pushed back into the intake
        double Q = 0, xb = 0, burnStart = 0, burnDur = 50; // heat release
        bool   burning = false;
        int    tock = 0;
        double hA = 0;                                     // heat loss to the walls, W/K
        double ping = 0, endGas = 0, Pivc = PATM, Tivc = 320;        // how close the unburnt gas is to exploding by itself
        double Ux = 0;                                     // last exhaust flow
        double trim = 1;                                   // each cylinder is a little different
        double lastPh = 0;
        double ring[MODES]{};                              // how well a knock at this cylinder excites each mode
        Pipe   runner;                                     // from the intake valve to the plenum, or to its own throttle
        double Pport = PATM;                               // behind its own throttle
        Pipe   trumpet;                                    // from its own throttle to the airbox
    };
    struct Header {
        Pipe pipe;
        HeatLoss heat;
        double U = 0, Ulast = 0;
        double mass = 0, energy = 0;                       // gas that came in since the last coolExhaust(): kg, kg K
        double flow = 0.005, energyFlow = 4, hot = 800;    // the same per second, averaged; its temperature
    };
    struct Bank {
        std::vector<Duct> ducts;
        std::vector<int>  heads;
        OnePole tip, stream, rumble, n1, n2, air;
        double fuel = 0, popEnv = 0, popTail = 0, popAmp = 0, popRise = 0, popTau = 0.002, panL = 0.7, panR = 0.7;
        double tipArea = 1, hot = 850, pj = 0, pn = 0, fIn = 0;
    };

    EngineSpec spec;
    Levels     level;
    std::vector<Cylinder> cyls;
    std::vector<Header>   headers;
    std::vector<Bank>     banks;
    Pipe duct;
    OnePole ductTip, inNoise, boxWall;
    Rng rng;

    double cycle = 720, norm = 1;             // shaft degrees per cycle; scale to 4-stroke degrees
    double Vd = 0, Vc = 0, crankR = 0, rodL = 0, pistonA = 0, bore = 0, boreTerm = 0;
    double Aex = 0, Ain = 0, Athr = 0, Vpl = 0;

    double omega = 0, thetaDeg = 0, rateLP = 0, lastRpm = 0, catchT = 0, starter = 0, limitHold = 0;
    double thr = 0, thrLP = 0, idleAir = 0, idleTrim = 0.02, idleSpark = 1, kOpen = 0, kClose = 0;
    double pBox = PATM, portSum = 0, hissSum = 0;
    double pPlenum = PATM, boost = 0, exFlow = 0, exFlowRef = 1, exPower = 0;   // exPower: kg K/s, what spins the turbo

    double heat = 0.4, peakTorque = 100, torqueNow = 0, showT = 0;
    double retard = 0, camShift = 0, airMg = 0, shownAdvance = 0, knocking = 0, misfiring = 0;
    int    traceBin = -1;
    double fuelCut = 0, flap = 0;
    int    coolIn = 0;
    bool   ignition = false, limiting = false, holding = false;
    bool   overrun = false, spark = false, muteExtras = false;
    Turbo  turbo[2];
    Gearbox gearbox;
    double second = 0, bypass = 0;             // how far the second turbo has joined; how far the bypass valve is open
    double phBlower = 0, phGear = 0, phStart = 0, wob = 0;
    double tick[MODES]{}, thud = 0, rattle = 0;
    OnePole bovLp, bovHp, rushHp, whLp, roadLp, windLp, windHp, tickLp, knockHp, mechLp, busyLp, busyHp;
    Biquad res[MODES], sq1, sq2;
    OnePole scrubLp;
    double sqEnv = 0;

    // ---- construction --------------------------------------------------------
    void build() {
        const int n = static_cast<int>(spec.cyl.size());
        cycle = spec.rotary ? 1080 : 720;
        norm  = 720.0 / cycle;
        const int breathers = spec.rotary ? n / 3 : n;                   // three faces share a rotor's ports
        Vd = spec.litres * 1e-3 / breathers;
        Vc = Vd / (spec.compression - 1);
        bore = std::cbrt(4 * Vd * spec.boreStroke / PI);
        boreTerm = std::pow(bore, -0.2);
        pistonA = PI * bore * bore / 4;
        crankR = Vd / pistonA / 2;
        rodL = crankR * 2 * spec.rodRatio;
        Aex = 0.120 * pistonA * spec.breath;
        Ain = 0.155 * pistonA * spec.breath;
        // Few cylinders share a throttle poorly (their intake strokes do not overlap), so it must be larger.
        Athr = 0.085 * pistonA * breathers * spec.breath * std::pow(std::max(1.0, 4.0 / breathers), 0.7);
        Vpl = spec.plenum * 1e-3;

        const double cEx = 575, rhoEx = 0.40, cIn = 345, rhoIn = 1.19;

        int nb = 0;
        for (auto& c : spec.cyl) nb = std::max(nb, c.bank + 1);
        banks.resize(nb);
        const double Sh = PI * spec.headerDia * spec.headerDia / 4;

        cyls.resize(n);
        for (int i = 0; i < n; ++i) {
            Cylinder& c = cyls[i];
            c.s = spec.cyl[i];
            c.trim = 1 + 0.012 * rng.bi();
            c.V = volume(0); c.m = PATM * c.V / (RGAS * 400);
            const double Sr = 0.28 * pistonA * spec.breath;
            // No broadband loss in the runner: it would act as an air leak.
            const double runner = spec.runnerLen * (1 + 0.008 * rng.bi()), port = spec.itb ? std::min(0.09, runner * 0.4) : runner;
            c.runner.init(port, Sr, cIn, rhoIn, 6500, 1.0, 0);
            if (spec.itb) c.trumpet.init(runner - port, Sr * 1.15, cIn, rhoIn, 6500, 1.0, 0);
            int h = c.s.header;
            if (h < 0) h = static_cast<int>(headers.size());
            if (h >= static_cast<int>(headers.size())) {
                headers.resize(h + 1);
                // Every metre of wall takes away more of the highs
                const double lossHz = 14000 * std::min(1.0, 0.5 / c.s.headerLen);
                headers[h].pipe.init(c.s.headerLen * (1 + 0.004 * rng.bi()), Sh, cEx * 1.06, rhoEx, lossHz, 0.985, spec.steep);
                headers[h].pipe.sharpest = 0.5 / (c.s.headerLen * c.s.headerLen);         // an estimate
                headers[h].heat.init(c.s.headerLen, spec.headerDia, false);
                banks[c.s.bank].heads.push_back(h);
            }
            c.header = h;
        }
        for (int b = 0; b < nb; ++b) {
            Bank& bk = banks[b];
            double before = 1;                                           // area of the section before
            for (auto& p : spec.exhaust) {
                bk.ducts.emplace_back();
                // small left/right length differences keep the two tips from sounding cloned
                bk.ducts.back().init(p, p.len * (1 + 0.035 * b / nb), before, cEx * 0.95, rhoEx, spec.steep);
                before = PI * p.dia * p.dia / 4;
            }
            const double rTip = spec.exhaust.back().dia / 2;
            bk.tipArea = PI * rTip * rTip;
            bk.tip.set(clampd(0.18 * cEx / rTip, 800, 9000));
            bk.stream.set(15); bk.rumble.set(70); bk.n1.set(3200); bk.n2.set(260); bk.air.set(spec.airHz);
            const double pan = nb == 1 ? 0 : (2.0 * b / (nb - 1) - 1) * 0.55;
            bk.panL = std::cos((pan + 1) * PI / 4); bk.panR = std::sin((pan + 1) * PI / 4);
        }

        duct.init(spec.ductLen, Athr * 1.7, cIn, rhoIn, 7000, 0.97, 0);
        ductTip.set(clampd(0.18 * cIn / std::sqrt(Athr * 1.7 / PI), 500, 6000));
        inNoise.set(3500); boxWall.set(200);

        for (int i = 0; i < 3; ++i) {
            res[i].bandpass(spec.block[i], i == 0 ? 2.2 : 3.0, SR);
            res[i + 3].bandpass(spec.block[i] * (i == 0 ? 3.1 : i == 1 ? 2.6 : 2.1), 7, SR);      // valve cover and fuel rail
        }
        // Each mode has its own still points along the engine, so every cylinder ticks a little differently.
        for (int i = 0; i < n; ++i)
            for (int k = 0; k < MODES; ++k) cyls[i].ring[k] = 0.35 + 0.65 * std::fabs(std::cos(PI * (k + 1) * (i * 0.37 + 0.13)));
        busyLp.set(8000); busyHp.set(900); tickLp.set(5500); knockHp.set(700); mechLp.set(9000);
        kOpen = lpCoef(25); kClose = lpCoef(car.spec.shiftTime < 0.1 ? 18 : 11);
        scrubLp.set(2600); sq1.bandpass(815, 14, SR); sq2.bandpass(1240, 11, SR);
        bovLp.set(5200); bovHp.set(900); rushHp.set(3500); whLp.set(9000);
        roadLp.set(260); windLp.set(900); windHp.set(250);

        const double shown = spec.litres * (spec.rotary ? 2 : 1);
        peakTorque = 95 * shown * (1 + 0.8 * spec.boostBar);
        exFlowRef = shown * 1e-3 * 1.1 * spec.redline / 120 * 0.42;

        car.idle = spec.idle * 2 * PI / 60; car.red = spec.redline * 2 * PI / 60;
        car.inertia = spec.inertia; car.peakTorque = peakTorque;
        gearbox.init(car.spec.train, peakTorque);
    }

    // ---- how hot the exhaust is ------------------------------------------------
    void coolExhaust(double seconds) {
        // On the dyno the pipes have had time to reach their final temperature.
        const double k = 1 - std::exp(-seconds / 0.12);
        const auto cool = [&](HeatLoss& h, double in, double flow) {
            if (!holding) return h.step(in, flow, car.vel, seconds);
            for (int i = 0; i < 19; ++i) h.step(in, flow, 10, 20 * seconds);
            return h.step(in, flow, 10, 20 * seconds);
        };
        exPower = 0;
        for (auto& b : banks) {
            double flow = 0, energy = 0;
            for (int i : b.heads) {
                Header& h = headers[i];
                h.flow += k * (h.mass / seconds - h.flow);
                h.energyFlow += k * (h.energy / seconds - h.energyFlow);
                if (h.flow > 1e-5) h.hot = clampd(h.energyFlow / h.flow, 300, 1700);
                h.mass = h.energy = 0;
                const double out = cool(h.heat, h.hot, h.flow), share = std::max(1e-5, h.flow);
                h.pipe.warm(h.heat.gas);
                flow += share; energy += share * out;
            }
            double T = energy / flow;
            exPower += energy;
            b.hot = headers[b.heads[0]].heat.gas;
            for (auto& d : b.ducts) { T = cool(d.heat, T, flow); d.warm(d.heat.gas, b.hot); }
        }
    }

    // ---- geometry ------------------------------------------------------------
    double volume(double deg) const {
        const double a = deg * PI / 180;
        if (spec.rotary) return Vc + Vd * 0.5 * (1 - std::cos(a));
        const double s = crankR * std::sin(a);
        return Vc + pistonA * (crankR + rodL - crankR * std::cos(a) - std::sqrt(rodL * rodL - s * s));
    }
    // Opening of a valve (smooth cam) or port (quick, square-ish) at an angle, 0..1.
    double opening(double ph, double open, double close) const {
        double u = (ph - open) / (close - open);
        if (u <= 0 || u >= 1) return 0;
        double s = std::sin(PI * u);
        return spec.rotary ? std::sqrt(s) : s * s * (1.35 - 0.35 * s * s);
    }

    // ---- starting, idling, limiter, turbo -----------------------------------------------
    void manage() {
        const double r = rpm(), red = spec.redline;
        // At light load the intake cam moves late, so that little exhaust gas flows back: a steady idle.
        const double loaded = smooth01((pPlenum / PATM - 0.55) / 0.35);
        camShift = spec.camPhase * (0.35 + (clampd(r / red, 0, 1) - 1) * loaded);
        if (controls.ignition && !ignition) { starter = 5.0; catchT = 0.45 + 0.4 * rng.uni(); }
        ignition = controls.ignition;

        const double want = car.want;
        thrLP += (want > thrLP ? kOpen : kClose) * (want - thrLP);
        thr = ignition ? clampd(thrLP, 0, 1) : 0;

        // Idle governor: bleeds in just enough air to keep the engine turning, and moves the spark for quick fixes.
        const double err = clampd((spec.idle - r) / spec.idle, -1, 1);
        rateLP += ((r - lastRpm) / (DT * spec.idle) - rateLP) * DT * 12;    // idle speeds gained per second
        lastRpm = r;
        const bool coupled = car.gear != 0 && car.locked;
        if (ignition && !holding && r < spec.idle * 2.2 && thrLP < 0.03 && catchT <= 0 && !coupled)
            idleTrim = clampd(idleTrim + clampd(err, -0.3, 0.4) * DT * (err < 0 ? 0.030 : 0.014), 0.0005, 0.08);
        idleAir = ignition ? clampd(idleTrim + 0.012 * err - 0.002 * rateLP, 0, 0.12) : 0;
        idleSpark = r < spec.idle * 1.5 && thr < 0.05 ? clampd(1 + 2.5 * err, 0.45, 1.25) : 1;

        // Rev limiter: cuts the spark until the revs have dropped a little. Holding the brake
        // and the gas in first gear uses it as launch control, at a lower speed.
        const double lim = car.launchHold ? spec.idle + 0.42 * (red - spec.idle) : red;
        if (limiting) { limitHold -= DT; if (limitHold <= 0 && r < lim * 0.978) limiting = false; }
        else if (r > lim && !holding) { limiting = true; limitHold = 0.012; }

        // Overrun: most injected engines stop fuelling when you lift off, and ease it back in near idle.
        overrun = want < 0.02 && thrLP < 0.08 && r > spec.idle * (overrun ? 1.5 : 2.0);
        fuelCut = clampd(fuelCut + DT * (overrun ? 7.0 : (want > 0.02 ? -40.0 : -4.0)), 0, 1);

        if (catchT > 0) catchT -= DT;                                        // still cranking, not caught yet
        spark = ignition && !car.cutSpark && !limiting && catchT <= 0;
        if (!ignition) starter = 0;
        else if (starter > 0) { starter -= DT; if (r > spec.idle * 0.7) starter = 0; }
        else if (!holding && r < spec.idle * 0.35) starter = 2.0;            // about to stall: crank it again

        if (spec.blown == Blown::Turbo) {
            spinTurbos(r);
        } else if (spec.blown == Blown::Roots) {
            boost = spec.boostBar * 1e5 * smooth01(thr * 1.3) * clampd(r / red * 1.8, 0, 1);
        }
        heat += (clampd(exFlow / exFlowRef, 0, 1) - heat) * DT * 1.2;
        knocking -= knocking * DT * 5; misfiring -= misfiring * DT * 5;
    }

    void spinTurbos(double r) {
        // A small first turbo works alone at low revs. Then the exhaust is shared between two.
        const bool pair = spec.turbos == 2;
        const double joins = pair && r > spec.switchRpm - (second > 0.5 ? 400 : 0) ? 1 : 0;
        second += (joins - second) * DT / (holding ? 0.02 : 0.12);
        const double gas = std::max(0.0, exPower) / (exFlowRef * 1250), tau = (holding ? 0.04 : 0.45) * spec.spool;
        if (spec.electric) {
            turbo[0].energy += (std::pow(0.35 + 0.65 * thr, 2) - turbo[0].energy) * DT / (holding ? 0.05 : 0.3);
        } else {
            turbo[0].spin(pair ? gas * (1.7 - 0.7 * second) : gas, tau);
            // Some exhaust already spins the second one before it joins.
            if (pair) turbo[1].spin(gas * (second + 0.45 * smooth01(r / spec.switchRpm * 2 - 1) * (1 - second)), tau);
        }
        const double made = pair ? turbo[0].energy * (1 - 0.5 * second) + turbo[1].energy * 0.5 * second : turbo[0].energy;
        // Lift off, and the vacuum behind the throttle opens a valve that lets the pressure out.
        const double pull = spec.boostBar * made > 0.03 && pPlenum < 0.85 * PATM ? 1 : 0;
        bypass += (pull - bypass) * DT / (pull > bypass ? 0.015 : 0.12);
        boost += (spec.boostBar * 1e5 * made * (1 - bypass) - boost) * DT / (0.05 + 0.07 * bypass);
    }

    // ---- combustion ------------------------------------------------------------
    // Called once per cycle: decides how much heat this charge will release and when.
    void armCombustion(Cylinder& c) {
        const double n = clampd(rpm() / spec.redline, 0, 1);
        const double fresh = clampd(c.mf / std::max(c.m, 1e-9), 0, 1), residual = 1 - fresh;
        double late = 0;
        c.burning = false;
        if (&c == &cyls[0]) airMg = c.mf * 1e6;

        // Fuel mix. Burning needs both: a lean charge runs out of fuel, a rich one out of oxygen.
        const double afr = controls.afr;
        const double air = 1 / (1 + 1 / afr);                             // share of air in the fresh charge
        const double perKgAir = 44e6 * std::min(1 / 14.7, 1 / afr) * (1 - 0.30 * clampd((14.7 - afr) / 14.7, 0, 1));
        const double fuelMix = perKgAir * air * 0.90 * spec.heat;          // J per kg of mixture
        const double spare = clampd((14.7 / afr - spec.popRich) * 3, 0, 1);  // unburnt fuel in the exhaust
        const double off = clampd((afr - 16.2) / 2.5, 0, 1) + clampd((10.4 - afr) / 2.0, 0, 1);      // too lean or too rich to light
        const double slow = 1 + 0.9 * clampd((afr - 13.2) / 4, 0, 1) + 0.4 * clampd((11.5 - afr) / 2.5, 0, 1);

        // Exhaust gas left in the cylinder slows and sometimes kills the burn -> lumpy idle.
        double dil = clampd((residual - 0.16) / 0.40, 0, 1);
        // Combustion is steadier at full load than at idle.
        const double steady = 1 - 0.65 * clampd(pPlenum / PATM, 0, 1);
        double eff = 1 - 0.45 * dil + (spec.burnVar * steady * 1.4 + 0.16 * dil) * rng.gauss();
        bool fire = spark && !(rng.uni() < (dil - 0.62) * 0.9) && !(rng.uni() < car.tcCut * 0.5);
        if (fire && rng.uni() < off * 0.6) { fire = false; misfiring = 1; }

        if (fire && fuelCut > 0) {
            // On the overrun a crackle tune fires a few cylinders very late, straight into the exhaust.
            if (rng.uni() < spec.crackle * 0.45 * fuelCut) { late = 48 + 25 * rng.uni(); eff *= 0.95; }
            else if (rng.uni() < fuelCut) { banks[c.s.bank].fuel += c.mf * spec.crackle * 0.6; return; }
        }
        if (!fire) {
            if (ignition && catchT <= 0) banks[c.s.bank].fuel += c.mf * (0.25 + (rpm() > spec.idle * 1.5 ? spec.crackle : 0));   // unburnt mixture leaves
            return;
        }
        if (rpm() > spec.idle * 2) banks[c.s.bank].fuel += c.mf * spare * 0.05;
        c.Q = c.mf * fuelMix * clampd(eff, 0.1, 1.25) * c.trim * idleSpark;
        double adv = 9 + 17 * n + 6 * (1 - clampd(pPlenum / PATM, 0, 1)) - 6 * dil;
        if (spec.boostBar > 0) adv -= 5 * boost / (spec.boostBar * 1e5);
        // The ECU backs off when it hears knock, then slowly tries again. With manual timing it does not help.
        adv -= retard; retard = std::max(0.0, retard - 0.006);
        if (controls.advance >= 0) adv = controls.advance;
        shownAdvance = adv;
        c.burnStart = -adv + late;
        // Lit early, the gas is still thin and cool, and the flame needs longer to get going.
        const double early = 1 + 0.022 * std::max(0.0, adv - 24);
        c.burnDur = spec.burnDur * slow * early * (1 + 0.55 * dil) * (1 + 0.08 * steady * rng.gauss());
        c.burning = true; c.xb = 0; c.endGas = 0; c.Pivc = c.P; c.Tivc = c.T;
        c.mf *= 0.02;                                                    // burnt: no longer fresh mixture
    }

    // The gas ahead of the flame is squeezed and heated too. Given long enough it explodes by itself: knock.
    // (Douaud and Eyzat's ignition delay, for 98 octane.)
    void endGas(Cylinder& c) {
        if (c.xb > 0.75 || c.endGas >= 1) return;
        const double atm = c.P / PATM, T = (1 - spec.fuelCooling) * c.Tivc * std::pow(c.P / c.Pivc, 0.235);
        c.endGas += 8 * DT / (0.01768 * 0.934 * std::pow(atm, -1.7) * std::exp(3800 / T));
        if (c.endGas >= 1) { c.ping = 1 - c.xb; knocking = std::min(1.0, knocking + 0.1); retard = std::min(retard + 1.0, 14.0); }
    }

    double burnHeat(Cylinder& c, double ph) {                            // ph: -360..360 around TDC
        if (!c.burning || ph < c.burnStart) return 0;
        double u = (ph - c.burnStart) / c.burnDur, x;
        if (u >= 1) { x = 1; c.burning = false; }
        else x = 1 - std::exp(-6 * u * u * u);
        double dq = c.Q * std::max(0.0, x - c.xb);
        c.xb = std::max(c.xb, x);
        return dq;
    }

    // Heat lost to the walls, by Woschni's formula: denser, faster and burning gas sheds more. In W/K.
    void wallLoss(Cylinder& c) {
        const double pistonSpeed = 2 * crankR * omega / PI, flame = 6.4e-3 * 330 * c.P / c.Pivc * c.xb * 0.3;
        const double h = 3.26 * boreTerm * std::pow(c.P * 1e-3, 0.8) * std::pow(c.T, -0.55) * std::pow(2.28 * pistonSpeed + flame + 0.5, 0.8);
        c.hA = h * (2.2 * pistonA + 4 * (c.V - Vc) / bore);
    }

    // Compression/expansion, heat release, wall losses, crank torque.
    void compress(Cylinder& c, double Vn, double ph, double dTheta, double& torque, double& knock) {
        const double P0 = c.P, r = (Vn - c.V) / Vn;
        c.P *= 1 - GAM * r + 0.5 * GAM * (GAM - 1) * r * r;
        double dq = burnHeat(c, ph);
        c.T = c.P * Vn / (c.m * RGAS);
        if ((++c.tock & 7) == 0) { wallLoss(c); if (c.burning) endGas(c); }
        dq -= c.hA * (c.T - 460) * DT;
        c.P += (GAM - 1) * dq / Vn;
        if (c.P < 3000) c.P = 3000;
        if (dTheta > 1e-7) torque += (0.5 * (P0 + c.P) - PATM) * (Vn - c.V) / dTheta;
        knock += c.P - P0;
        if (c.ping > 0) { knock += 9e5 * c.ping * rng.bi(); c.ping -= DT * 700; }
        c.V = Vn;
    }

    // Move mass across a cylinder boundary (md > 0 leaves). fresh: share of incoming gas that can burn.
    void moveMass(Cylinder& c, double md, double Tin, double fresh) {
        const double dm = md * DT;
        if (dm >= 0) {
            double f = std::min(0.5, dm / c.m);
            c.P -= GAM * RGAS * c.T * dm / c.V;
            c.m *= 1 - f; c.mf = std::min(c.mf * (1 - f), c.m * 0.97);
        } else {
            c.P -= GAM * RGAS * Tin * dm / c.V;
            c.m -= dm; c.mf -= dm * fresh;
        }
        c.P = std::max(c.P, 3000.0);
        c.T = c.P * c.V / (c.m * RGAS);
    }

    void exhaustFlow(Cylinder& c, double A) {
        Header& h = headers[c.header];
        if (A <= 1e-9) { c.Ux = 0; return; }
        double Up;
        const double Pp = PATM + 2 * h.pipe.outB + h.pipe.Z * (h.Ulast - c.Ux);
        if (Pp > c.P) A *= 0.3;                                          // the valve is a worse nozzle backwards
        const double md = valveFlow(c.P, c.T, c.V, Pp, h.heat.gas, h.pipe.Z, A, Up, PATM);
        h.mass += md * DT; h.energy += md * DT * (md > 0 ? c.T : h.hot);
        moveMass(c, md, h.heat.gas, 0);
        Up *= (1 + 0.04 * spec.exNoise * rng.bi());                      // turbulent jet at the valve
        c.Ux = Up; h.U += Up;
        exFlow += std::max(0.0, md) * DT * 6;
    }

    void intakeMass(Cylinder& c, double md) {
        if (md >= 0) { c.back += md * DT * (1 - c.mf / c.m); moveMass(c, md, 315, 1); return; }
        const double in = std::max(1e-12, -md * DT);
        const double burnt = std::min(c.back, in);                       // re-breathes its own exhaust first
        c.back -= burnt;
        moveMass(c, md, 315 + 250 * burnt / in, 1 - burnt / in);
    }

    void stepCylinder(Cylinder& c, double dTheta, double& torque, double& knock, double& runnerFlow) {
        double sh = thetaDeg - c.s.fireDeg;
        if (sh < 0) sh += cycle;
        const double a = sh * norm;                                      // 0..720, 0 = firing TDC
        const double ph = a > 360 ? a - 720 : a;
        if (c.lastPh < -75 && ph >= -75) armCombustion(c);
        clatter(c, a);
        c.lastPh = ph;

        compress(c, volume(a), ph, dTheta, torque, knock);
        exhaustFlow(c, Aex * opening(a, spec.evo, spec.evc));

        c.runner.arrive(1.0);
        double Up = 0;
        const double Aiv = Ain * opening(a, spec.ivo + camShift, spec.ivc + camShift);
        if (Aiv > 1e-9) {
            const double Pp = PATM + 2 * c.runner.outB;
            intakeMass(c, valveFlow(c.P, c.T, c.V, Pp, 315, c.runner.Z, Aiv, Up));
        }
        const double inF = c.runner.outB + c.runner.Z * Up;
        const double inB = (spec.itb ? c.Pport : pPlenum) - PATM - c.runner.outF;
        const double Ur = (c.runner.outF - inB) * c.runner.Y;
        if (spec.itb) stepThrottle(c, Ur, runnerFlow); else runnerFlow += Ur;
        c.runner.send(inF, inB);
    }

    // ---- a cylinder's own throttle ------------------------------------------------------
    // Lifted off at speed, the ECU lets some air past the throttle, so that the vacuum does not get too deep.
    double opened() const { return std::min(1.0, (spec.itb ? 0.25 : 1.0) * (0.0004 + idleAir + 0.035 * fuelCut * clampd((rpm() - 2 * spec.idle) / spec.redline, 0, 1)) + std::pow(thr, 1.7)); }

    // Ur: flow out of the runner into the short space behind the throttle.
    void stepThrottle(Cylinder& c, double Ur, double& boxFlow) {
        c.trumpet.arrive(1.0);
        const double A = 0.33 * pistonA * spec.breath, V = A * 0.03;     // of the throttle: 50 mm across in the S54, 3 cm long
        double Ut = 0;
        const double md = valveFlow(c.Pport, 320, V, PATM + 2 * c.trumpet.outB, 310, c.trumpet.Z, A * opened(), Ut);
        c.Pport = clampd(c.Pport + 1.4 * DT / V * (Ur * c.Pport - md * RGAS * 312), 0.12 * PATM, 3 * PATM);
        if (omega < 5) c.Pport += (PATM - c.Pport) * DT * 3;
        const double end = pBox - PATM - c.trumpet.outF;                 // the airbox end
        boxFlow += (c.trumpet.outF - end) * c.trumpet.Y;
        c.trumpet.send(c.trumpet.outB + c.trumpet.Z * Ut, end);
        portSum += c.Pport; hissSum += std::fabs(Ut) * c.trumpet.Z;
    }

    // The airbox in front of the throttles, and its inlet.
    void stepAirbox(double boxFlow, double& in) {
        const double inF = pBox - PATM - duct.outB, Ud = (inF - duct.outB) * duct.Y;
        pBox = clampd(pBox + 1.4 * DT / Vpl * PATM * (boxFlow - Ud), 0.5 * PATM, 2 * PATM);
        const double back = -ductTip.lp(duct.outF) * 0.96, n = static_cast<double>(cyls.size());
        const double hiss = inNoise.lp(rng.bi()) * hissSum / n * 0.007;
        in = duct.outF + back + spec.boxLeak * boxWall.hp(boxFlow) / (n * cyls[0].trumpet.Y) + hiss;
        duct.send(inF, back);
        pPlenum += (portSum / n - pPlenum) * DT * 120;                   // what a pressure gauge shows
        portSum = hissSum = 0;
    }

    // ---- intake manifold, throttle and air inlet -------------------------------------
    void stepIntake(double runnerFlow, double& in) {
        duct.arrive(1.0);
        if (spec.itb) { stepAirbox(runnerFlow, in); return; }
        // The duct's engine end is at the throttle, its far end is the open inlet.
        const double Pin = PATM + boost + 2 * duct.outB;
        double Ud = 0;
        const double md = valveFlow(pPlenum, 320, Vpl, Pin, 310, duct.Z, Athr * opened(), Ud);
        pPlenum += 1.4 * DT / Vpl * (runnerFlow * pPlenum - md * RGAS * 312);
        if (omega < 5) pPlenum += (PATM - pPlenum) * DT * 3;
        pPlenum = clampd(pPlenum, 0.12 * PATM, 6 * PATM);

        const double hiss = inNoise.lp(rng.bi()) * std::fabs(Ud) * duct.Z * 0.007;
        const double back = -ductTip.lp(duct.outF) * 0.96;
        in = duct.outF + back + hiss;
        duct.send(duct.outB + duct.Z * Ud, back);
    }

    // ---- exhaust system ----------------------------------------------------------------
    void stepExhaust(double& exL, double& exR) {
        exL = exR = 0;
        exFlow -= exFlow * DT * 6;
        for (auto& b : banks) {                                            // headers meet at the collector
            Pipe& p0 = b.ducts[0].pipe;
            double num = p0.Y * p0.outB, den = p0.Y;
            for (int h : b.heads) { num += headers[h].pipe.Y * headers[h].pipe.outF; den += headers[h].pipe.Y; }
            b.pj = (2 * num + afterfire(b)) / den;
            for (int h : b.heads) {
                Header& H = headers[h];
                H.pipe.send(H.pipe.outB + H.pipe.Z * H.U, b.pj - H.pipe.outF);
                H.Ulast = H.U;
            }
            b.fIn = b.pj - p0.outB;
        }
        const size_t np = banks[0].ducts.size();
        for (auto& b : banks)
            for (size_t k = 1; k + 1 < np; ++k) b.ducts[k].beamAcross(b.ducts[k - 1].pipe.outF);
        for (size_t k = 0; k + 1 < np; ++k) {                              // joints, and the X-pipe
            double avg = 0;
            for (auto& b : banks) {
                Duct &p = b.ducts[k], &q = b.ducts[k + 1];
                // Each side is a pipe, or a pipe and the pocket around it, which act as one.
                const double Yp = p.pipe.Y + p.out.Y, Yq = q.pipe.Y + q.in.Y;
                const double from = (p.pipe.Y * p.pipe.outF + p.out.Y * p.out.out) / Yp;
                const double to   = (q.pipe.Y * q.pipe.outB + q.in.Y * q.in.out) / Yq;
                const double push = 2 * (from - to), S = 1 / Yp + 1 / Yq + p.resist / 2 + q.resist / 2;
                const double U = 2 * push / (S + std::sqrt(S * S + 4 * q.drag * std::fabs(push)));
                b.pj = 2 * from - U / Yp; b.pn = 2 * to + U / Yq;
                avg += b.pj;
            }
            avg /= static_cast<double>(banks.size());
            const double mix = static_cast<int>(k) == spec.crossAfter ? spec.crossMix : 0;
            for (auto& b : banks) {
                Duct &p = b.ducts[k], &q = b.ducts[k + 1];
                const double shift = mix * (avg - b.pj), left = b.pj + shift, right = b.pn + shift;
                p.pipe.send(b.fIn, left - p.pipe.outF); p.out.send(left - p.out.out);
                b.fIn = right - q.pipe.outB + p.beamOut; q.in.send(right - q.in.out);
            }
        }
        // The faster the gas streams out, the less of each wave the open end sends back.
        const double mouth = 0.88 - 0.30 * heat;
        for (auto& b : banks) {                                            // the tailpipe tip
            Pipe& p = b.ducts[np - 1].pipe;
            const double low = b.tip.lp(p.outF), back = -low * mouth - b.stream.lp(low) * (1 - mouth);
            // A pipe end radiates the change in flow, so the lowest notes mostly stay inside.
            double rad = p.outF - low + spec.rumble * b.rumble.hp(low);
            const double flow = std::fabs(p.outF - back);
            double nz = b.n1.lp(rng.bi()); nz -= b.n2.lp(nz);
            // Speed of the gas, m/s. Its hiss grows steeply with it
            const double speed = (p.outF - back) * p.Y / b.tipArea * b.ducts[np - 1].heat.gas / b.hot;
            rad += nz * flow * 0.007 * spec.exNoise * std::min(2.0, speed * speed / (150.0 * 150.0));
            p.send(b.fIn, back);
            rad = b.air.lp(rad);
            exL += rad * b.panL; exR += rad * b.panR;
        }
    }

    // Unburnt mixture lighting up in the hot exhaust: the pops and bangs.
    double afterfire(Bank& b) {
        b.fuel -= b.fuel * DT * 1.6;
        if (b.popEnv < 0.02) {
            const double unit = Vd * 1.2;
            const double f = b.fuel / unit;
            if (f > 0.15 && heat > 0.12 && rng.uni() < DT * std::min(f, 6.0) * 7.0 * (0.15 + spec.crackle)) {
                b.popAmp = std::min(f, 4.0) * (0.25 + rng.uni()) * unit * 55000;
                b.popEnv = b.popTail = 1; b.popRise = 0; b.popTau = 0.0010 + 0.0022 * rng.uni();
                b.fuel *= 0.35;
            }
        }
        if (b.popTail <= 1e-4) return 0;
        b.popEnv  -= b.popEnv * DT / b.popTau;
        b.popTail -= b.popTail * DT / (b.popTau * 4);
        b.popRise += (1 - b.popRise) * DT / 0.00012;
        // The burning pocket swells, then shrinks again as it cools: a crack, not a thud.
        // Limited so it never exceeds a strong blowdown pulse.
        const double swell = (b.popEnv - 0.25 * b.popTail) * b.popRise;
        return clampd(b.popAmp * 1.25 * swell, -0.25, 0.60) * (1 + 0.5 * rng.bi());
    }

    // ---- crankshaft ---------------------------------------------------------------------
    void stepCrank(double gasTorque) {
        const double n = omega * 60 / (2 * PI) / spec.redline;
        const double vol = spec.litres * 1e-3 * (spec.rotary ? 2 : 1);
        const double fmep = (0.55 + 0.45 * n + 0.75 * n * n) * 1e5 * spec.friction;
        double drag = fmep * vol / (4 * PI);
        if (spec.blown == Blown::Roots) drag += 0.10 * boost * vol / PI;
        double T = gasTorque - (omega > 0.5 ? drag : drag * omega * 2);
        if (spec.motorW > 0 && spark) T += thr * std::min(200.0, spec.motorW / std::max(50.0, omega));
        torqueNow = T;
        showT += (T - showT) * DT * 5;
        if (starter > 0) {
            const double cranking = 27.0;                                   // rad/s, about 260 rpm
            T += std::max(0.0, cranking * 1.25 - omega) * peakTorque * 0.09;
        }
        const double load = car.clutchTorque(omega);
        if (!holding) omega = std::max(0.0, omega + (T - load) / spec.inertia * DT);
    }
    void recordTrace() {
        const int bin = std::min(71, static_cast<int>(cylinderDeg() / 10));
        if (bin != traceBin) { traceBin = bin; trace[bin] = static_cast<float>(cylinderBar()); }
        else trace[bin] = std::max(trace[bin], static_cast<float>(cylinderBar()));
    }

    // ---- valve train, block, gears --------------------------------------------------------
    static bool passed(double from, double to, double at) { return from < at && to >= at && to - from < 90; }
    void hit(const Cylinder& c, double force) {
        force *= 0.7 + 0.6 * rng.uni();
        for (int k = 0; k < MODES; ++k) tick[k] += force * c.ring[k];
        rattle += force;
    }
    // The metal parts of one cylinder that knock against each other. a: 0..720, 0 = firing TDC.
    // When the injectors open and shut, in degrees after firing TDC.
    std::pair<double, double> injection() const {
        const double at = spec.direct ? 440 : 250;
        return {at, at + 6 * 0.0015 * rpm() + 200 * (rpm() / spec.redline) * clampd(pPlenum / PATM, 0, 1)};
    }
    void clatter(const Cylinder& c, double a) {
        const double prev = c.lastPh < 0 ? c.lastPh + 720 : c.lastPh, n = rpm() / spec.redline;
        // An injector's needle opens and shuts just as hard at every speed, so it is what ticks at idle.
        if (fuelCut < 0.5 && spark) {
            const auto [at, shut] = injection();
            const double force = spec.direct ? 0.16 : 0.07;
            if (passed(prev, a, at)) hit(c, force * 0.6);
            if (passed(prev, a, shut)) hit(c, force);
        }
        if (spec.rotary) return;
        // A valve lands on its seat faster the faster the engine turns.
        const double land = (0.05 + n) * (0.25 + n);
        if (passed(prev, a, spec.ivc + camShift)) hit(c, land);
        if (passed(prev, a, spec.evc)) hit(c, land * 0.8);
        // Past the top the rod pushes the piston over to the other side of its bore.
        if (passed(prev, a, 8)) thud += 0.35 * std::sqrt(c.P / 60e5) * (0.3 + n) * (0.8 + 0.4 * rng.uni());
    }
    void stepMechanical(double knock, double& mech) {
        const double k = knockHp.hp(knock) * 0.7e-4;
        double& clunk = car.clunk;
        clunk -= clunk * DT * 420;
        if (car.grindT > 0) {                                               // dog teeth skipping past each other
            car.grindT -= DT;
            if (rng.uni() < DT * 160) clunk = 7 * (0.5 + rng.uni());
        }
        const double noise = tickLp.lp(rng.bi()) * 3.0;
        const double body = k + clunk * (0.7 + 0.6 * rng.bi()) + thud * (0.4 + noise);
        thud -= thud * DT * 1500;
        // Chain links or gear teeth meeting: a faint whine that rises with the revs.
        const double n = rpm() / spec.redline;
        const double mesh = std::sin(PI / 180 * thetaDeg * spec.timingTeeth) * 0.05 * n * std::sqrt(n) * (1 + noise);
        double y = 0;
        for (int i = 0; i < MODES; ++i) {
            const double x = tick[i] * (0.4 + noise) * 3.0;
            tick[i] -= tick[i] * DT * 3200;
            y += res[i].run(i < 3 ? body + x + mesh : 0.25 * body + 1.3 * x + mesh) * (i == 0 ? 1.2 : i == 1 ? 1.0 : 0.8);
        }
        // Belts, pumps, chain and valve gear never fall silent, and every knock rattles on around the engine bay for
        // some hundredths of a second. Without this, an idle is a row of separate clicks.
        if (spec.bustle > 0) {
            rattle -= rattle * DT * 120;
            y += busyHp.hp(busyLp.lp(rng.bi())) * spec.bustle * (0.25 + n + 8 * rattle);
        }
        mech = mechLp.lp(y) * level.mech * spec.mechLevel;
        if (muteExtras) return;
        if (starter > 0) {                                                  // starter motor pinion whine
            phStart += omega * 11.5 * DT; if (phStart > 2 * PI) phStart -= 2 * PI;
            const double x = std::sin(phStart) + 0.6 * std::sin(phStart * 2 + 0.4) + 0.35 * std::sin(phStart * 5) + 0.25 * rng.bi();
            mech += x * 0.05 * clampd(omega / 20, 0, 1);
        }
        if (spec.gearWhine > 0 && car.gear != 0) {                          // straight-cut gears
            phGear += car.wheel * car.ratio(car.gear) / (2 * PI) * 23 * DT; phGear -= std::floor(phGear);
            const double p = 2 * PI * phGear;
            mech += (std::sin(p) + 0.4 * std::sin(2 * p)) * spec.gearWhine * (0.3 + clampd(std::fabs(car.shaftT) / peakTorque, 0, 1)) * 0.05 * clampd(car.vel / 25, 0, 1);
        }
    }
    double gearSound() {
        const double y = gearbox.step(car.gear, omega, car.wheel * car.ratio(car.gear), car.wheel / car.spec.wheelR,
                                      car.shaftT, car.clutchDamping(), car.clutchPedal);
        if (gearbox.changed) car.clunk = 0;                                 // the dogs make their own sound
        // A loud car is turned down, and its gears with it. Then they are as loud against the engine as they are in any car.
        const double turnedDown = std::min(1.0, level.ex / TYPICAL_LEVEL);
        return 2.5 * std::tanh(y * 0.5e-4 * turnedDown / 2.5);              // a bang into gear is far louder than speakers can play
    }
    double roadSound() {
        const double n = rng.bi(), sp = car.vel / 40;
        // Kept faint on purpose: at its real level, the wind would hide the engine.
        double y = roadLp.lp(n) * 0.25 * std::min(1.5, sp) + windHp.hp(windLp.lp(n)) * 0.08 * std::min(4.0, sp * sp);
        // Tyres past their grip: scrub plus a wavering squeal.
        const double over = clampd((std::fabs(car.slip) - 0.16) * 4, 0, 1) * clampd(std::fabs(car.wheel - car.vel) / 2.0, 0, 1);
        sqEnv += (over - sqEnv) * DT * (over > sqEnv ? 25 : 12);
        if (sqEnv > 0.002) y += sqEnv * (sq1.run(n) * 17.0 + sq2.run(n) * 9.0 + scrubLp.lp(n) * 0.5);
        return y;
    }

    // ---- turbo, compressor surge, supercharger ----------------------------------------
    double blowerSound() {
        if (spec.blown == Blown::None) return 0;
        wob += 0.0006 * (rng.bi() - wob);
        double y = 0;
        if (spec.blown == Blown::Turbo) {
            // The shaft is never perfectly balanced: a whistle at its own speed. The blades pass six times per turn.
            for (int i = 0; i < spec.turbos; ++i) {
                Turbo& t = turbo[i];
                const double p = t.turn(spec.shaftHz * (i ? 1.04 : 1) * (1 + 0.05 * wob)), e = t.energy;
                y += (std::sin(p) + 0.25 * std::sin(2 * p + 0.6) + 0.22 * std::sin(6 * p)) * e * 0.13 * spec.whistle;
            }
            // Air tearing through the wheel, most when it pumps hard.
            const double made = boost / (spec.boostBar * 1e5), air = clampd(exFlow / exFlowRef, 0, 1.2);
            const double nz = rng.bi();
            y += rushHp.hp(whLp.lp(nz)) * made * (0.2 + 0.8 * air) * 0.2 * spec.whistle;
            // The bypass valve: back into the intake it is a short sigh, into the open air a loud hiss.
            y += bovHp.hp(bovLp.lp(nz)) * bypass * std::sqrt(std::max(0.0, boost) / 1e5) * (spec.vented ? 1.3 : 0.35);
        } else {
            // Meshing rotors: pitch locked to the crank, loudness follows boost.
            phBlower += omega / (2 * PI) * 2.15 * 6 * (1 + 0.004 * wob) * DT; phBlower -= std::floor(phBlower);
            const double p = 2 * PI * phBlower;
            const double lvl = (0.10 + 0.9 * boost / (spec.boostBar * 1e5)) * clampd(rpm() / spec.redline * 1.5, 0, 1);
            y += (std::sin(p) + 0.55 * std::sin(2 * p + 0.7) + 0.32 * std::sin(3 * p + 1.9) + 0.15 * std::sin(4 * p)) * lvl * 0.13 * spec.whistle;
        }
        return y;
    }
};

// =============================================================================
//  Microphones, space and mastering
// =============================================================================

constexpr int SIGNALS = 6;
enum Mic { Behind = 0, EngineBay = 1, Cabin = 2, Trackside = 3, Standing = 4 };   // 4 and up: a place in SPOTS

// Where someone stands around the car. Lengths in metres, frequencies in Hz.
// A tailpipe sends its highs straight back, so they fade towards the side, and the body hides either the
// engine or the tailpipe. The distances are real; how much is lost at each angle is an estimate.
struct Spot {
    double exhaustDist, exhaustHz;        // to the tailpipe, and how bright it still is from that angle
    double engineDist, engineHz;          // to the engine bay
    double ground;                        // extra way of the sound that bounces off the ground
    double wet;
};
constexpr Spot SPOTS[] = {
    {3.0, 9000, 7.0, 1100, 0.27, 0.16},   // 3 m straight behind
    {2.6, 2400, 3.2, 5000, 0.30, 0.14},   // 2 m beside the rear wheel
    {6.3,  900, 2.4, 6000, 0.24, 0.14},   // 2 m in front
};

// Turns the sound down just before a peak that is too loud, and slowly up again. Bending the peak itself would
// add notes that are not in the engine: a rough, crackling sound.
class Limiter {
public:
    void run(double& L, double& R) {
        L = crack(L); R = crack(R);
        const double peak = std::max(std::fabs(L), std::fabs(R));
        wanted[at] = peak > MOST ? MOST / peak : 1;
        const double least = *std::min_element(wanted.begin(), wanted.end());
        held = least < held ? least : held + (least - held) * RELEASE;
        sum += held - recent[at]; recent[at] = held;                       // the average moves in a straight line to the peak
        std::swap(L, wait[0][at]); std::swap(R, wait[1][at]);
        at = (at + 1) % AHEAD;
        const double gain = sum / AHEAD;
        L = clampd(L * gain, -1, 1); R = clampd(R * gain, -1, 1);
    }

private:
    static constexpr int    AHEAD = 72;                                    // samples: 1.5 ms
    static constexpr double MOST = 0.8, RELEASE = 1.0 / (0.04 * RATE);
    // A backfire is a crack anyway. It is cut short, or it would pull the engine down with it.
    static double crack(double x) {
        const double a = std::fabs(x);
        return a <= 1 ? x : std::copysign(1 + 0.3 * std::tanh((a - 1) / 0.3), x);
    }
    static std::array<double, AHEAD> ones() { std::array<double, AHEAD> a; a.fill(1); return a; }
    std::array<double, AHEAD> wanted = ones(), recent = ones();
    std::array<double, AHEAD> wait[2]{};
    double held = 1, sum = AHEAD;
    int    at = 0;
};

class Studio {
public:
    int    mic = Behind;
    double volume = 0.8;
    Flyby  flyby;                         // takes the place of the microphone while it is active
    double carX = 0, carV = 0;            // where the car is at the start of a block, and its speed

    Studio() {
        const double len[4] = {0.0297, 0.0371, 0.0411, 0.0437};
        for (int i = 0; i < 4; ++i) { fdn[i].init(len[i] * RATE); fl[i] = len[i] * RATE; fdLp[i].set(2600, RATE); }
        for (int c = 0; c < 2; ++c) {
            ground[c].init(3200);
            dcOut[c].set(30, RATE); ears[c].set(180, RATE); boom[c].bandpass(95, 0.9, RATE); wall[c].lowpass(620, 0.6, RATE);
            exLp[c].lowpass(1500, 0.6, RATE); farLp[c].set(4200, RATE);
        }
        for (auto& w : way) w.init(1300);
        inLp.lowpass(1500, 0.6, RATE); meLp.lowpass(1400, 0.6, RATE);
        // half-band low-pass that takes the 96 kHz simulation down to 48 kHz
        double sum = 0;
        for (int i = 0; i < TAPS; ++i) {
            double x = i - (TAPS - 1) / 2.0;
            double h = x == 0 ? 0.46 : std::sin(PI * 0.46 * x) / (PI * x);
            h *= 0.42 - 0.5 * std::cos(2 * PI * i / (TAPS - 1)) + 0.08 * std::cos(4 * PI * i / (TAPS - 1));
            fir[i] = h; sum += h;
        }
        for (double& h : fir) h /= sum;
    }

    // `next(signals)` runs one simulation step and fills exhaust L, exhaust R, intake, mechanical, road, gearbox.
    template <class Next>
    void render(float* out, int frames, Next&& next) {
        for (int n = 0; n < frames; ++n) {
            for (int k = 0; k < 2; ++k) {
                double x[SIGNALS]; next(x);
                for (int q = 0; q < SIGNALS; ++q) hist[q][pos] = x[q];
                pos = (pos + 1) % TAPS;
            }
            double s[SIGNALS] = {};
            for (int i = 0; i < TAPS; ++i) {
                int j = pos + i; if (j >= TAPS) j -= TAPS;
                for (int q = 0; q < SIGNALS; ++q) s[q] += fir[i] * hist[q][j];
            }
            double L, R, wet;
            if (flyby.active) { flyby.step(s, carX, carV, L, R); carX += carV / RATE; wet = 0.10; }
            else switch (mic) {
                case EngineBay: {
                    const double x = 1.0 * s[2] + 2.0 * s[3] + 0.3 * s[4] + 0.7 * s[5];
                    L = 0.15 * exLp[0].run(s[0]) + x; R = 0.15 * exLp[1].run(s[1]) + x; wet = 0.10; break;
                }
                case Cabin: {
                    const double x = 0.7 * inLp.run(s[2]) + 0.8 * meLp.run(s[3]) + 0.06 * s[2] + 0.8 * s[4] + s[5]; // a race car has nothing that keeps the gears out
                    L = wall[0].run(s[0]) * 0.4 + 0.03 * s[0] + x; R = wall[1].run(s[1]) * 0.4 + 0.03 * s[1] + x;
                    L += 0.9 * boom[0].run(L); R += 0.9 * boom[1].run(R); wet = 0.05; break;
                }
                case Trackside: {                                          // air dulls the highs, both sides blend
                    const double m = 0.5 * (s[0] + s[1]), x = 0.15 * s[2] + 0.25 * s[3] + 0.35 * s[4] + 0.2 * s[5];
                    L = farLp[0].lp(m + 0.5 * (s[0] - m) + x); R = farLp[1].lp(m + 0.5 * (s[1] - m) + x); wet = 0.42; break;
                }
                case Behind: {
                    const double x = 0.12 * s[2] + 0.8 * s[3] + 0.6 * s[4] + 0.35 * s[5];
                    L = s[0] + x; R = s[1] + x; wet = 0.16; break;
                }
                default: standing(SPOTS[std::min(mic - Standing, 2)], s, L, R, wet);
            }
            // reflection off the ground, then a small diffuse space
            const int at = flyby.active ? -1 : mic;
            ground[0].write(L); ground[1].write(R);
            if (at == Behind)    { L += 0.30 * ground[0].read(173);  R += 0.30 * ground[1].read(191); }
            if (at == Trackside) { L += 0.34 * ground[0].read(2016); R += 0.34 * ground[1].read(2640); }
            double f[4], sum = 0;
            for (int i = 0; i < 4; ++i) { f[i] = fdLp[i].lp(fdn[i].read(fl[i])) * 0.80; sum += f[i]; }
            for (int i = 0; i < 4; ++i) fdn[i].write((i & 1 ? R : L) * 0.5 + f[i] - 0.5 * sum);
            L += wet * (f[0] + f[2] - f[3]) * 1.4; R += wet * (f[1] + f[3] - f[2]) * 1.4;
            L = dcOut[0].hp(L); R = dcOut[1].hp(R);

            // A car is louder at full throttle than at idle by more than most speakers and rooms allow.
            // This keeps half of the difference, in decibels.
            // It listens above the lowest rumble, which most speakers cannot play.
            const double hL = ears[0].hp(L), hR = ears[1].hp(R), pk = 0.5 * (hL * hL + hR * hR);
            env += (pk > env ? 0.0009 : 0.00010) * (pk - env);
            const double lvl = std::sqrt(env) + 1e-4;
            const double g = std::pow(lvl, -0.5) * 0.23;
            gain += 0.002 * (std::min(g, 3.0) - gain);
            const double level = flyby.active ? 1 : gain * 1.5;                      // the flyby has levelled itself
            vol  += 0.002 * (volume - vol);
            // Going to or from a flyby is a jump, so let the old sound die away under the new one.
            if (flyby.active != wasFlyby) {
                wasFlyby = flyby.active; tail[0] = last[0]; tail[1] = last[1];
                back = flyby.active ? 1 : -0.4;                              // back at the car, wait for it to settle
            }
            back = std::min(1.0, back + 1.5 / RATE);
            const double y[2] = {L * level, R * level};
            double heard[2];
            for (int c = 0; c < 2; ++c) {
                tail[c] *= 0.995;
                last[c] = y[c] * smooth01(back) + tail[c];
                heard[c] = last[c] * vol;
            }
            limiter.run(heard[0], heard[1]);
            for (int c = 0; c < 2; ++c) out[2 * n + c] = static_cast<float>(heard[c]);
        }
    }

private:
    // Sound gets weaker with distance and takes time: 343 m in a second.
    void standing(const Spot& p, const double* s, double& L, double& R, double& wet) {
        if (mic != spotSet) {
            for (auto& f : spotEx) f.set(p.exhaustHz, RATE);
            spotEng.set(p.engineHz, RATE); spotSet = mic;
        }
        way[0].write(spotEx[0].lp(s[0]) / p.exhaustDist);
        way[1].write(spotEx[1].lp(s[1]) / p.exhaustDist);
        way[2].write((spotEng.lp(0.9 * s[2] + 1.3 * s[3] + s[5]) + 0.3 * s[4]) / p.engineDist);
        const double m = RATE / 343.0, e = way[2].read(1 + p.engineDist * m), dx = 1 + p.exhaustDist * m, bounce = p.ground * m;
        const auto side = [&](int c) { return way[c].read(dx) + 0.45 * way[c].read(dx + bounce) + 0.25 * way[1 - c].read(dx + 24); };
        L = 2.5 * (side(0) + e); R = 2.5 * (side(1) + e); wet = p.wet;
    }

    static constexpr int TAPS = 47;
    double fir[TAPS]{}, hist[SIGNALS][TAPS]{};
    int pos = 0;
    Delay fdn[4], ground[2], way[3];
    OnePole spotEx[2], spotEng;
    int spotSet = -1;
    double fl[4]{};
    OnePole fdLp[4], dcOut[2], farLp[2], ears[2];
    Biquad boom[2], wall[2], exLp[2], inLp, meLp;
    double env = 0.0, gain = 0.3, vol = 0;
    double last[2]{}, tail[2]{}, back = 1;                                    // back: fades in after a flyby
    bool   wasFlyby = false;
    Limiter limiter;
};

}  // namespace gas
