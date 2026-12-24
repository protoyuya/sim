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
//   * js/physics.js owns rpm, throttle, boost, gears and the limiter. The clutch, gearbox, car,
//     idle-speed governor and turbo shaft models are gone, and Drive takes their place.
//   * The crank follows the commanded rpm, plus the speed ripple that each firing stroke causes.
//   * Only four-stroke petrol and rotary engines are kept.
//   * Pops and compressor flutter can be triggered from outside, so they match the on-screen events.
//   * There is a fourth, trackside microphone.
//   * The tailpipe radiates less of the lowest frequencies, and reflects less at high flow.
#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <vector>

namespace gas {

constexpr double PI   = 3.14159265358979323846;
constexpr int    RATE = 48000;            // output sample rate
constexpr double SR   = RATE * 2.0;       // simulation rate (2x oversampled)
constexpr double DT   = 1.0 / SR;

constexpr double PATM = 101325.0;         // Pa
constexpr double RGAS = 287.0;            // J/(kg K)
constexpr double GAM  = 1.33;             // heat capacity ratio (hot-gas average)

inline double clampd(double x, double lo, double hi) { return x < lo ? lo : (x > hi ? hi : x); }
inline double lpCoef(double fc, double sr = SR) { return 1.0 - std::exp(-2 * PI * fc / sr); }

// =============================================================================
//  Building blocks
// =============================================================================

struct Rng {
    uint32_t s = 0x9E3779B9u;
    uint32_t next() { s ^= s << 13; s ^= s >> 17; s ^= s << 5; return s; }
    double uni()   { return next() * (1.0 / 4294967296.0); }        // 0..1
    double bi()    { return uni() * 2.0 - 1.0; }                    // -1..1
    double gauss() { return (uni() + uni() + uni() + uni() - 2.0) * 1.732; }
};

struct OnePole {                                                    // 6 dB/oct low-pass
    double a = 1, z = 0;
    void   set(double fc, double sr = SR) { a = lpCoef(fc, sr); }
    double lp(double x) { z += a * (x - z); return z; }
    double hp(double x) { z += a * (x - z); return x - z; }
};

struct Biquad {
    double b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0, z1 = 0, z2 = 0;
    void bandpass(double f, double q, double sr) {
        double w = 2 * PI * f / sr, al = std::sin(w) / (2 * q), a0 = 1 + al;
        b0 = al / a0; b1 = 0; b2 = -b0; a1 = -2 * std::cos(w) / a0; a2 = (1 - al) / a0;
    }
    void lowpass(double f, double q, double sr) {
        double w = 2 * PI * f / sr, al = std::sin(w) / (2 * q), a0 = 1 + al, c = std::cos(w);
        b1 = (1 - c) / a0; b0 = b2 = b1 / 2; a1 = -2 * c / a0; a2 = (1 - al) / a0;
    }
    double run(double x) {
        double y = b0 * x + z1;
        z1 = b1 * x - a1 * y + z2;
        z2 = b2 * x - a2 * y;
        return y;
    }
};

struct Delay {
    std::vector<float> buf;
    size_t mask = 0, w = 0;
    void init(double maxSamples) {
        size_t n = 16;
        while (n < static_cast<size_t>(maxSamples) + 8) n <<= 1;
        buf.assign(n, 0.0f); mask = n - 1; w = 0;
    }
    // WebAssembly cannot flush denormals in hardware, so drop inaudible values before they get slow.
    void write(double x) { buf[w & mask] = std::fabs(x) < 1e-12 ? 0.0f : static_cast<float>(x); ++w; }
    double read(double d) const {                                   // d >= 1
        size_t i = static_cast<size_t>(d);
        double f = d - static_cast<double>(i);
        return buf[(w - i) & mask] * (1 - f) + buf[(w - i - 1) & mask] * f;
    }
};

// One-dimensional pressure waves running in both directions.
struct Pipe {
    Delay fwd, bwd;                 // fwd runs away from the engine, bwd runs back
    OnePole lossF, lossB;           // wall friction eats the high frequencies
    double D = 10;                  // travel time in samples
    double Z = 1, Y = 1;            // impedance, admittance
    double g = 1;                   // broadband loss
    double steep = 0, shF = 0;      // wave steepening (loud peaks travel faster)
    double outF = 0, outB = 0;      // what arrives at the far end / the engine end

    void init(double len, double area, double c, double rho, double lossHz, double gain, double steepness) {
        Z = rho * c / area; Y = 1 / Z;
        D = std::max(3.0, len / c * SR);
        fwd.init(D * 1.5 + 8); bwd.init(D * 1.5 + 8);
        lossF.set(lossHz); lossB.set(lossHz);
        g = gain; steep = steepness;
    }
    void arrive(double speed) {     // speed: relative speed of sound (hot gas is faster)
        double d = D / speed;
        // Finite-amplitude waves: crests catch up with troughs and form shock fronts.
        double k = clampd(outF * 8.9e-6 * steep, -0.14, 0.14);
        shF += 0.25 * (k - shF);
        outF = lossF.lp(fwd.read(std::max(1.0, d * (1 - shF)))) * g;
        outB = lossB.lp(bwd.read(std::max(1.0, d))) * g;
    }
    void send(double inF, double inB) { fwd.write(inF); bwd.write(inB); }
};

// Gas flow through a valve between a volume (cylinder) and the end of a pipe.
// Solved implicitly, so it stays stable no matter how far the valve is open.
// Returns mass flow out of the volume in kg/s; Upipe is the flow entering the pipe.
inline double valveFlow(double Pc, double Tc, double V, double Pp, double Tp, double Z, double A, double& Upipe) {
    if (Pp < 0.1 * PATM) Pp = 0.1 * PATM;
    const double d    = Pc - Pp;
    const bool   out  = d >= 0;
    const double Pu   = out ? Pc : Pp, Pd = out ? Pp : Pc, Tu = out ? Tc : Tp;
    const double rho  = Pu / (RGAS * Tu);
    // Volume change on the way through: the gas expands, and takes on the pipe's temperature.
    const double rat  = std::min(6.0, Pu / Pd) * (out ? Tp / Tc : 1.0);
    const double comp = GAM * Pc * DT / V;
    const double Zt   = out ? Z * rat + comp : Z + comp * rat;
    const double k    = 2 * A * A / rho;
    double U = 0.5 * (-k * Zt + std::sqrt(k * k * Zt * Zt + 4 * k * std::fabs(d)));
    U = std::min(U, 0.67 * A * std::sqrt(RGAS * Tu));               // choked at sonic speed
    if (!out) {                                                     // density at the actual port pressure
        Upipe = -U;
        return -U * std::max(0.1 * PATM, Pp - Z * U) / (RGAS * Tp);
    }
    Upipe = U * rat;
    return U * rho;
}

// =============================================================================
//  Engine description and controls
// =============================================================================

enum class Blown { None, Turbo, Roots };

struct CylSpec  { double fireDeg; int bank; double headerLen; int header; }; // header -1 = its own
struct PipeSpec { double len, dia, lossHz, gain; };                          // metres, metres, Hz, 0..1

struct EngineSpec {
    bool   rotary = false;
    std::vector<CylSpec> cyl;

    double litres = 2, boreStroke = 1.0, compression = 10.5, rodRatio = 1.7;
    double idle = 850, redline = 6500, inertia = 0.12;
    double breath = 1.0;                         // valve area multiplier
    double evo = 128, evc = 374, ivo = 346, ivc = 588;   // valve timing, deg after firing TDC
    double friction = 1.0;
    double burnVar = 0.03;                       // how much each combustion differs
    double burnDur = 52;

    double headerDia = 0.042;
    std::vector<PipeSpec> exhaust;               // per bank, collector to tip
    int    crossAfter = -1;                      // X-pipe after this exhaust section
    double crossMix = 0;
    double steep = 1.0;                          // exhaust rasp
    double exNoise = 1.0;                        // turbulence hiss
    double airHz = 11000;                        // distance to the listener dulls the exhaust

    double runnerLen = 0.32, plenum = 3.0;       // metres, litres
    double ductLen = 0.45;

    Blown  blown = Blown::None;
    double boostBar = 0, spool = 1.0, whistle = 1.0;

    double crackle = 0.0;                        // pops on the overrun, 0..1
    double exLevel = 1, inLevel = 0.35, mechLevel = 0.18, gearWhine = 0;
    std::array<double, 3> block{{850, 1900, 3600}};      // structure resonances, Hz
};

struct Levels { double ex = 1, in = 1, mech = 1; };

// The state of the car, as js/physics.js reports it about 60 times a second.
struct Drive {
    double rpm = 0;
    double throttle = 0;       // 0..1, without the idle air that physics.js adds
    double boostPa = 0;        // above atmosphere
    double turbo = 0;          // turbo shaft speed, 0..1
    double vel = 0;            // m/s
    double gearHz = 0;         // tooth-meshing frequency of the gearbox, 0 in neutral
    bool   ignition = true;
    bool   sparkCut = false;   // rev limiter or shift cut
};

// =============================================================================
//  The engine
// =============================================================================

class Engine {
public:
    explicit Engine(const EngineSpec& s, const Levels& l = {}) : spec(s), level(l) { build(); }

    Drive drive;

    // Start on the commanded speed instead of sweeping up from zero.
    void settle() { omegaCmd = omegaBase = drive.rpm * 2 * PI / 60; omega = omegaBase; thrLP = thr = drive.throttle; }

    // Run on a virtual dyno for a moment and measure each microphone, so that exLevel / inLevel /
    // mechLevel mean the same thing for every engine. Takes a while: never call it on the audio thread.
    static Levels calibrate(EngineSpec s) {
        s.exLevel = s.inLevel = s.mechLevel = 1;
        Engine t(s);
        t.muteExtras = true;
        t.drive.rpm = s.redline * 0.7; t.drive.throttle = 1; t.drive.turbo = 1; t.drive.boostPa = s.boostBar * 1e5;
        t.heat = 1; t.settle();
        double e = 0, i = 0, m = 0; int k = 0;
        OnePole hL, hR, hI; hL.set(35); hR.set(35); hI.set(35);
        const int warm = static_cast<int>(SR * 0.45), total = static_cast<int>(SR * 0.85);
        for (int n = 0; n < total; ++n) {
            double a, b, c, d; t.step(a, b, c, d);
            a = hL.hp(a); b = hR.hp(b); c = hI.hp(c);
            if (n > warm) { e += a * a + b * b; i += c * c; m += d * d; ++k; }
        }
        return {1 / std::sqrt(e / k + 1e-12), 1 / std::sqrt(i / k + 1e-12), 1 / std::sqrt(m / k + 1e-12)};
    }

    // ---- one-shot events ------------------------------------------------------------
    void pop(double amount) {                                       // unburnt fuel reaches the hot exhaust
        for (auto& b : banks) b.fuel += Vd * 1.2 * 1.6 * amount / static_cast<double>(banks.size());
        eager = 0.12;
    }
    void flutter(double amount) { bovT = 0.95; bovAmp = clampd(amount, 0, 1); bovPhase = 0; }
    void cancelFlutter()        { bovT = std::min(bovT, 0.02); }
    void clunkGear(double amount) { clunk = 14.0 * amount; }
    void grind(double amount)   { grindT = 0.28; grindAmp = amount; }

    double road = 0;             // tyres and wind, a fifth microphone signal written by step()

    // One simulation step. Fills the exhaust (stereo), intake and mechanical signals.
    void step(double& exL, double& exR, double& in, double& mech) {
        controls();
        const double dTheta = omega * DT;                               // crank radians this step
        thetaDeg += dTheta * (180 / PI);
        if (thetaDeg >= cycle) thetaDeg -= cycle;

        const double gasSpeed = 0.86 + 0.18 * heat;
        for (auto& h : headers) { h.pipe.arrive(gasSpeed); h.U = 0; }
        for (auto& b : banks) for (auto& p : b.pipes) p.arrive(gasSpeed);

        double torque = 0, knock = 0, runnerFlow = 0;
        for (auto& c : cyls) stepCylinder(c, dTheta, torque, knock, runnerFlow);

        stepIntake(runnerFlow, in);
        stepExhaust(exL, exR);
        stepCrank(torque);
        stepMechanical(knock, mech);
        road = muteExtras ? 0 : roadSound();

        exL *= level.ex * spec.exLevel; exR *= level.ex * spec.exLevel;
        in = in * level.in * spec.inLevel + (muteExtras ? 0 : blowerSound());
    }

private:
    struct Cylinder {
        CylSpec s{};
        int header = 0;
        double V = 0, P = PATM, T = 400, m = 0, mf = 0;   // volume, pressure, temp, mass, fresh mass
        double back = 0;                                   // burnt gas pushed back into the intake
        double Q = 0, xb = 0, burnStart = 0, burnDur = 50; // heat release
        bool   burning = false;
        double Ux = 0;                                     // last exhaust flow
        double trim = 1;                                   // each cylinder is a little different
        double lastPh = 0;
        Pipe   runner;
    };
    struct Header { Pipe pipe; double U = 0, Ulast = 0; };
    struct Bank {
        std::vector<Pipe> pipes;
        std::vector<int>  heads;
        OnePole tip, rumble, n1, n2, air;
        double fuel = 0, popEnv = 0, popTail = 0, popAmp = 0, popRise = 0, popTau = 0.002, panL = 0.7, panR = 0.7;
        double pj = 0, fIn = 0;
    };

    EngineSpec spec;
    Levels     level;
    std::vector<Cylinder> cyls;
    std::vector<Header>   headers;
    std::vector<Bank>     banks;
    Pipe duct;
    OnePole ductTip, inNoise;
    Rng rng;

    double cycle = 720, norm = 1;             // shaft degrees per cycle; scale to 4-stroke degrees
    double Vd = 0, Vc = 0, crankR = 0, rodL = 0, pistonA = 0;
    double Aex = 0, Ain = 0, Athr = 0, Vpl = 0;

    double omega = 0, omegaCmd = 0, omegaBase = 0, ripple = 0, thetaDeg = 0;
    double thr = 0, thrLP = 0, idleAir = 0, idleTrim = 0.02, kOpen = 0, kClose = 0;
    double pPlenum = PATM, boost = 0, turbo = 0, exFlow = 0, exFlowRef = 1;
    double heat = 0.4, torqueLP = 0, peakTorque = 100;
    double fuelCut = 0;
    bool   overrun = false, idling = false, spark = false, muteExtras = false;
    double bovPhase = 0, bovT = 0, bovAmp = 0, eager = 0;
    double phTurbo = 0, phBlower = 0, phGear = 0, wob = 0;
    double clunk = 0, grindT = 0, grindAmp = 0, tick = 0;
    OnePole bovLp, bovHp, whLp, roadLp, windLp, windHp, tickLp, knockHp, mechLp;
    Biquad res[3];

    double rpm() const { return omega * 60 / (2 * PI); }

    // ---- construction --------------------------------------------------------
    void build() {
        const int n = static_cast<int>(spec.cyl.size());
        cycle = spec.rotary ? 1080 : 720;
        norm  = 720.0 / cycle;
        const int breathers = spec.rotary ? n / 3 : n;                   // three faces share a rotor's ports
        Vd = spec.litres * 1e-3 / breathers;
        Vc = Vd / (spec.compression - 1);
        const double bore = std::cbrt(4 * Vd * spec.boreStroke / PI);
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
            c.runner.init(spec.runnerLen * (1 + 0.008 * rng.bi()), Sr, cIn, rhoIn, 6500, 1.0, 0);
            int h = c.s.header;
            if (h < 0) h = static_cast<int>(headers.size());
            if (h >= static_cast<int>(headers.size())) {
                headers.resize(h + 1);
                headers[h].pipe.init(c.s.headerLen * (1 + 0.004 * rng.bi()), Sh, cEx * 1.06, rhoEx, 14000, 0.985, spec.steep);
                banks[c.s.bank].heads.push_back(h);
            }
            c.header = h;
        }
        for (int b = 0; b < nb; ++b) {
            Bank& bk = banks[b];
            for (auto& p : spec.exhaust) {
                bk.pipes.emplace_back();
                // small left/right length differences keep the two tips from sounding cloned
                bk.pipes.back().init(p.len * (1 + 0.035 * b / nb), PI * p.dia * p.dia / 4,
                                     cEx * 0.95, rhoEx, p.lossHz, p.gain, spec.steep);
            }
            const double rTip = spec.exhaust.back().dia / 2;
            bk.tip.set(clampd(0.18 * cEx / rTip, 800, 9000));
            bk.rumble.set(240); bk.n1.set(3200); bk.n2.set(260); bk.air.set(spec.airHz);
            const double pan = nb == 1 ? 0 : (2.0 * b / (nb - 1) - 1) * 0.55;
            bk.panL = std::cos((pan + 1) * PI / 4); bk.panR = std::sin((pan + 1) * PI / 4);
        }

        duct.init(spec.ductLen, Athr * 1.7, cIn, rhoIn, 7000, 0.97, 0);
        ductTip.set(clampd(0.18 * cIn / std::sqrt(Athr * 1.7 / PI), 500, 6000));
        inNoise.set(3500);

        for (int i = 0; i < 3; ++i) res[i].bandpass(spec.block[i], i == 0 ? 2.2 : 3.0, SR);
        tickLp.set(5500); knockHp.set(700); mechLp.set(9000);
        kOpen = lpCoef(25); kClose = lpCoef(18);
        bovLp.set(5200); bovHp.set(900); whLp.set(9000);
        roadLp.set(260); windLp.set(900); windHp.set(250);

        const double shown = spec.litres * (spec.rotary ? 2 : 1);
        peakTorque = 95 * shown * (1 + 0.8 * spec.boostBar);
        exFlowRef = shown * 1e-3 * 1.1 * spec.redline / 120 * 0.42;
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

    // ---- following the car --------------------------------------------------------------
    void controls() {
        // Two equal low-passes turn the 60 Hz rpm steps into a smooth sweep, about 20 ms behind.
        const double kRpm = DT * 95;
        omegaCmd  += (drive.rpm * 2 * PI / 60 - omegaCmd) * kRpm;
        omegaBase += (omegaCmd - omegaBase) * kRpm;

        const double r = rpm(), want = drive.throttle;
        thrLP += (want > thrLP ? kOpen : kClose) * (want - thrLP);
        thr = drive.ignition ? clampd(thrLP, 0, 1) : 0;

        // Near idle, let in just enough air for the simulated engine to carry its own friction.
        idling = drive.ignition && thrLP < 0.03 && r < spec.idle * 1.35;
        if (idling) idleTrim = clampd(idleTrim - clampd(torqueLP / (0.12 * peakTorque), -1, 1) * DT * 0.02, 0.0005, 0.08);
        idleAir = drive.ignition ? idleTrim : 0;

        // Overrun: most injected engines stop fuelling when you lift off, and ease it back in near idle.
        overrun = want < 0.02 && thrLP < 0.08 && r > spec.idle * (overrun ? 1.5 : 2.0);
        fuelCut = clampd(fuelCut + DT * (overrun ? 7.0 : (want > 0.02 ? -40.0 : -4.0)), 0, 1);
        spark = drive.ignition && !drive.sparkCut;

        turbo += (drive.turbo - turbo) * DT * 40;
        boost += (std::max(0.0, drive.boostPa) - boost) * DT * 40;

        heat += (clampd(exFlow / exFlowRef, 0, 1) - heat) * DT * 1.2;
    }

    // ---- combustion ------------------------------------------------------------
    // Called once per cycle: decides how much heat this charge will release and when.
    void armCombustion(Cylinder& c) {
        const double n = clampd(rpm() / spec.redline, 0, 1);
        const double fresh = clampd(c.mf / std::max(c.m, 1e-9), 0, 1), residual = 1 - fresh;
        const double fuelMix = 2.55e6;                                   // J per kg of mixture
        double late = 0;
        c.burning = false;

        // Exhaust gas left in the cylinder slows and sometimes kills the burn -> lumpy idle.
        double dil = clampd((residual - 0.16) / 0.40, 0, 1);
        // Combustion is steadier at full load than at idle.
        const double steady = 1 - 0.65 * clampd(pPlenum / PATM, 0, 1);
        double eff = 1 - 0.45 * dil + (spec.burnVar * steady * 1.4 + 0.16 * dil) * rng.gauss();
        bool fire = spark && !(rng.uni() < (dil - 0.62) * 0.9);

        if (fire && fuelCut > 0) {
            // On the overrun a crackle tune fires a few cylinders very late, straight into the exhaust.
            if (rng.uni() < spec.crackle * 0.45 * fuelCut) { late = 48 + 25 * rng.uni(); eff *= 0.95; }
            else if (rng.uni() < fuelCut) { banks[c.s.bank].fuel += c.mf * spec.crackle * 0.6; return; }
        }
        if (!fire) {
            if (drive.ignition) banks[c.s.bank].fuel += c.mf * (0.25 + (idling ? 0 : spec.crackle));    // unburnt mixture leaves
            return;
        }
        c.Q = c.mf * fuelMix * clampd(eff, 0.1, 1.25) * c.trim;
        double adv = 9 + 17 * n + 6 * (1 - clampd(pPlenum / PATM, 0, 1)) - 6 * dil;
        if (spec.boostBar > 0) adv -= 5 * boost / (spec.boostBar * 1e5);
        // Real idles run late spark, to hold torque in reserve. It also leaves more pressure for the exhaust.
        if (idling) adv -= 16;
        c.burnStart = -adv + late;
        c.burnDur = spec.burnDur * (1 + 0.55 * dil) * (1 + 0.08 * steady * rng.gauss());
        c.burning = true; c.xb = 0;
        c.mf *= 0.02;                                                    // burnt: no longer fresh mixture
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

    // Compression/expansion, heat release, wall losses, crank torque.
    void compress(Cylinder& c, double Vn, double ph, double dTheta, double& torque, double& knock) {
        const double P0 = c.P, r = (Vn - c.V) / Vn;
        c.P *= 1 - GAM * r + 0.5 * GAM * (GAM - 1) * r * r;
        double dq = burnHeat(c, ph);
        c.T = c.P * Vn / (c.m * RGAS);
        const double hA = 1500 * pistonA * (0.25 + c.P * 4e-7) * (0.4 + omega * 2.2e-3);
        dq -= hA * (c.T - 460) * DT * 2.2;
        c.P += (GAM - 1) * dq / Vn;
        if (c.P < 3000) c.P = 3000;
        if (dTheta > 1e-7) torque += (0.5 * (P0 + c.P) - PATM) * (Vn - c.V) / dTheta;
        knock += c.P - P0;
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
        const double md = valveFlow(c.P, c.T, c.V, Pp, 850, h.pipe.Z, A, Up);
        moveMass(c, md, 850, 0);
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
        valveTicks(c, a);
        c.lastPh = ph;

        compress(c, volume(a), ph, dTheta, torque, knock);
        exhaustFlow(c, Aex * opening(a, spec.evo, spec.evc));

        c.runner.arrive(1.0);
        double Up = 0;
        const double Aiv = Ain * opening(a, spec.ivo, spec.ivc);
        if (Aiv > 1e-9) {
            const double Pp = PATM + 2 * c.runner.outB;
            intakeMass(c, valveFlow(c.P, c.T, c.V, Pp, 315, c.runner.Z, Aiv, Up));
        }
        const double inF = c.runner.outB + c.runner.Z * Up;
        const double inB = pPlenum - PATM - c.runner.outF;
        runnerFlow += (c.runner.outF - inB) * c.runner.Y;
        c.runner.send(inF, inB);
    }

    // ---- intake manifold, throttle and air inlet -------------------------------------
    void stepIntake(double runnerFlow, double& in) {
        duct.arrive(1.0);
        // The duct's engine end is at the throttle, its far end is the open inlet.
        const double open = std::min(1.0, 0.0004 + idleAir + std::pow(thr, 1.7));
        const double Pin = PATM + boost + 2 * duct.outB;
        double Ud = 0;
        const double md = valveFlow(pPlenum, 320, Vpl, Pin, 310, duct.Z, Athr * open, Ud);
        pPlenum += 1.4 * DT / Vpl * (runnerFlow * pPlenum - md * RGAS * 312);
        if (omega < 5) pPlenum += (PATM - pPlenum) * DT * 3;
        pPlenum = clampd(pPlenum, 0.12 * PATM, 6 * PATM);

        const double hiss = inNoise.lp(rng.bi()) * std::fabs(Ud) * duct.Z * 0.05;
        const double back = -ductTip.lp(duct.outF) * 0.96;
        in = duct.outF + back + hiss;
        duct.send(duct.outB + duct.Z * Ud, back);
    }

    // ---- exhaust system ----------------------------------------------------------------
    void stepExhaust(double& exL, double& exR) {
        exL = exR = 0;
        exFlow -= exFlow * DT * 6;
        if (eager > 0) eager -= DT;
        for (auto& b : banks) {                                            // headers meet at the collector
            Pipe& p0 = b.pipes[0];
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
        const size_t np = banks[0].pipes.size();
        for (size_t k = 0; k + 1 < np; ++k) {                              // joints, and the X-pipe
            double avg = 0;
            for (auto& b : banks) {
                Pipe &p = b.pipes[k], &q = b.pipes[k + 1];
                b.pj = 2 * (p.Y * p.outF + q.Y * q.outB) / (p.Y + q.Y);
                avg += b.pj;
            }
            avg /= static_cast<double>(banks.size());
            const double mix = static_cast<int>(k) == spec.crossAfter ? spec.crossMix : 0;
            for (auto& b : banks) {
                Pipe &p = b.pipes[k], &q = b.pipes[k + 1];
                const double pj = b.pj + mix * (avg - b.pj);
                p.send(b.fIn, pj - p.outF);
                b.fIn = pj - q.outB;
            }
        }
        // The faster the gas streams out, the less of each wave the open end sends back.
        const double mouth = 0.88 - 0.30 * heat;
        for (auto& b : banks) {                                            // the tailpipe tip
            Pipe& p = b.pipes[np - 1];
            const double low = b.tip.lp(p.outF), back = -low * mouth;
            // A pipe end radiates the change in flow, so the lowest notes mostly stay inside. Without this an
            // idle is a pure 40 Hz hum that small speakers cannot play.
            double rad = p.outF - low + 0.12 * b.rumble.hp(low);
            const double flow = std::fabs(p.outF - back);
            double nz = b.n1.lp(rng.bi()); nz -= b.n2.lp(nz);
            rad += nz * flow * 0.022 * spec.exNoise;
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
            const double chance = eager > 0 ? 60.0 : 7.0 * (0.15 + spec.crackle);
            if (f > 0.15 && heat > 0.12 && rng.uni() < DT * std::min(f, 6.0) * chance) {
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
    // The mean speed comes from js/physics.js. Each firing stroke still speeds the crank up a little
    // and each compression slows it down, which is a large part of why an idle sounds uneven.
    void stepCrank(double gasTorque) {
        const double n = omega * 60 / (2 * PI) / spec.redline;
        const double vol = spec.litres * 1e-3 * (spec.rotary ? 2 : 1);
        const double fmep = (0.55 + 0.45 * n + 0.75 * n * n) * 1e5 * spec.friction;
        const double accessories = idling ? 0.35e5 : 0;                     // alternator, pumps
        const double T = gasTorque - (fmep + accessories) * vol / (4 * PI);
        torqueLP += (T - torqueLP) * DT * 14;
        ripple += ((T - torqueLP) / spec.inertia - ripple * 30) * DT;
        ripple = clampd(ripple, -0.12 * omegaBase, 0.12 * omegaBase);
        omega = std::max(0.0, omegaBase + ripple);
    }

    // ---- valve train, block, gears --------------------------------------------------------
    void valveTicks(Cylinder& c, double a) {
        if (spec.rotary) return;
        const double prev = c.lastPh < 0 ? c.lastPh + 720 : c.lastPh;
        const double n = 0.25 + rpm() / spec.redline;
        if (prev < spec.ivc && a >= spec.ivc) tick += n * n * (0.7 + 0.5 * rng.uni());
        if (prev < spec.evc && a >= spec.evc && prev > 90) tick += n * n * (0.5 + 0.5 * rng.uni());
    }
    void stepMechanical(double knock, double& mech) {
        const double k = knockHp.hp(knock) * 2.2e-4;
        clunk -= clunk * DT * 420;
        if (grindT > 0) {                                                   // dog teeth skipping past each other
            grindT -= DT;
            if (rng.uni() < DT * 160) clunk = 9 * grindAmp * (0.5 + rng.uni());
        }
        const double ex = k + tickLp.lp(tick * (0.6 + rng.bi())) * 2.0 + clunk * (0.7 + 0.6 * rng.bi());
        tick -= tick * DT * 2600;
        double y = res[0].run(ex) * 1.2 + res[1].run(ex) + res[2].run(ex) * 0.8;
        mech = mechLp.lp(y) * level.mech * spec.mechLevel;
        if (muteExtras) return;
        if (spec.gearWhine > 0 && drive.gearHz > 0) {                       // straight-cut gears
            phGear += drive.gearHz * DT; phGear -= std::floor(phGear);
            const double p = 2 * PI * phGear;
            mech += (std::sin(p) + 0.4 * std::sin(2 * p)) * spec.gearWhine * (0.3 + thr) * 0.05 * clampd(drive.vel / 25, 0, 1);
        }
    }
    double roadSound() {
        const double n = rng.bi(), sp = drive.vel / 40;
        return roadLp.lp(n) * 3.0 * std::min(1.5, sp) + windHp.hp(windLp.lp(n)) * 0.95 * std::min(4.0, sp * sp);
    }

    // ---- turbo, compressor surge, supercharger ----------------------------------------
    double blowerSound() {
        if (spec.blown == Blown::None) return 0;
        wob += 0.0006 * (rng.bi() - wob);
        double y = 0;
        if (spec.blown == Blown::Turbo) {
            const double rps = (250 + 2150 * turbo) / std::sqrt(spec.spool);      // turbo shaft speed
            phTurbo += rps * (1 + 0.05 * wob) * DT; phTurbo -= std::floor(phTurbo);
            const double lvl = std::pow(std::max(0.0, turbo), 1.6) * (0.35 + 0.65 * thr);
            y += (std::sin(2 * PI * phTurbo) * 0.55 + 0.30 * std::sin(4 * PI * phTurbo)) * lvl * 0.075 * spec.whistle;
            y += whLp.lp(rng.bi()) * lvl * turbo * 0.045 * spec.whistle;            // compressor rush
            if (bovT > 0) {                                                         // surge: "stu-tu-tu"
                bovT -= DT;
                const double nz = bovHp.hp(bovLp.lp(rng.bi()));
                const double t = 0.95 - bovT;
                bovPhase += (27 - 15 * t) * DT; bovPhase -= std::floor(bovPhase);
                const double chop = std::exp(-bovPhase * 5.5) * (1 - std::exp(-bovPhase * 60));
                y += nz * bovAmp * chop * std::exp(-t * 2.6) * 1.5;
                y += std::sin(2 * PI * phTurbo) * chop * bovAmp * std::exp(-t * 3) * 0.10;
            }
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

enum Mic { Behind = 0, EngineBay = 1, Cabin = 2, Trackside = 3 };

class Studio {
public:
    int    mic = Behind;
    double volume = 0.8;

    Studio() {
        const double len[4] = {0.0297, 0.0371, 0.0411, 0.0437};
        for (int i = 0; i < 4; ++i) { fdn[i].init(len[i] * RATE); fl[i] = len[i] * RATE; fdLp[i].set(2600, RATE); }
        for (int c = 0; c < 2; ++c) {
            ground[c].init(3200);
            dcOut[c].set(30, RATE); ears[c].set(180, RATE); boom[c].bandpass(95, 0.9, RATE); wall[c].lowpass(620, 0.6, RATE);
            exLp[c].lowpass(1500, 0.6, RATE); farLp[c].set(4200, RATE);
        }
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

    // `next(signals)` runs one simulation step and fills exhaust L, exhaust R, intake, mechanical, road.
    template <class Next>
    void render(float* out, int frames, Next&& next) {
        for (int n = 0; n < frames; ++n) {
            for (int k = 0; k < 2; ++k) {
                double x[5]; next(x);
                for (int q = 0; q < 5; ++q) hist[q][pos] = x[q];
                pos = (pos + 1) % TAPS;
            }
            double s[5] = {0, 0, 0, 0, 0};
            for (int i = 0; i < TAPS; ++i) {
                int j = pos + i; if (j >= TAPS) j -= TAPS;
                for (int q = 0; q < 5; ++q) s[q] += fir[i] * hist[q][j];
            }
            double L, R, wet;
            switch (mic) {
                case EngineBay: {
                    const double x = 1.5 * s[2] + 2.6 * s[3] + 0.3 * s[4];
                    L = 0.45 * exLp[0].run(s[0]) + x; R = 0.45 * exLp[1].run(s[1]) + x; wet = 0.10; break;
                }
                case Cabin: {
                    const double x = 1.2 * inLp.run(s[2]) + 1.2 * meLp.run(s[3]) + 0.10 * s[2] + 0.8 * s[4];
                    L = wall[0].run(s[0]) * 0.85 + 0.05 * s[0] + x; R = wall[1].run(s[1]) * 0.85 + 0.05 * s[1] + x;
                    L += 0.9 * boom[0].run(L); R += 0.9 * boom[1].run(R); wet = 0.05; break;
                }
                case Trackside: {                                          // air dulls the highs, both sides blend
                    const double m = 0.5 * (s[0] + s[1]), x = 0.25 * s[2] + 0.25 * s[3] + 0.35 * s[4];
                    L = farLp[0].lp(m + 0.5 * (s[0] - m) + x); R = farLp[1].lp(m + 0.5 * (s[1] - m) + x); wet = 0.42; break;
                }
                default: {
                    const double x = 0.55 * s[2] + 0.8 * s[3] + 0.6 * s[4];
                    L = s[0] + x; R = s[1] + x; wet = 0.16;
                }
            }
            // reflection off the ground, then a small diffuse space
            ground[0].write(L); ground[1].write(R);
            if (mic == Behind)    { L += 0.30 * ground[0].read(173);  R += 0.30 * ground[1].read(191); }
            if (mic == Trackside) { L += 0.34 * ground[0].read(2016); R += 0.34 * ground[1].read(2640); }
            double f[4], sum = 0;
            for (int i = 0; i < 4; ++i) { f[i] = fdLp[i].lp(fdn[i].read(fl[i])) * 0.80; sum += f[i]; }
            for (int i = 0; i < 4; ++i) fdn[i].write((i & 1 ? R : L) * 0.5 + f[i] - 0.5 * sum);
            L += wet * (f[0] + f[2] - f[3]) * 1.4; R += wet * (f[1] + f[3] - f[2]) * 1.4;
            L = dcOut[0].hp(L); R = dcOut[1].hp(R);

            // A recorder's level control: idle stays audible, full throttle does not clip.
            // It listens above the lowest rumble, which most speakers cannot play.
            const double hL = ears[0].hp(L), hR = ears[1].hp(R), pk = 0.5 * (hL * hL + hR * hR);
            env += (pk > env ? 0.0009 : 0.00010) * (pk - env);
            const double lvl = std::sqrt(env) + 1e-4;
            const double g = std::pow(lvl / 0.9, -0.55) * 0.24;
            gain += 0.002 * (std::min(g, 3.0) - gain);
            vol  += 0.002 * (volume - vol);
            out[2 * n]     = static_cast<float>(limit(L * gain * vol * 1.5));
            out[2 * n + 1] = static_cast<float>(limit(R * gain * vol * 1.5));
        }
    }

private:
    static constexpr int TAPS = 47;
    double fir[TAPS]{}, hist[5][TAPS]{};
    int pos = 0;
    Delay fdn[4], ground[2];
    double fl[4]{};
    OnePole fdLp[4], dcOut[2], farLp[2], ears[2];
    Biquad boom[2], wall[2], exLp[2], inLp, meLp;
    double env = 0.0, gain = 0.3, vol = 0;
    static double limit(double x) {                                           // clean to 0.6, then rounds off
        const double a = std::fabs(x);
        if (a <= 0.6) return x;
        const double y = 0.6 + 0.38 * std::tanh((a - 0.6) / 0.38);
        return x < 0 ? -y : y;
    }
};

}  // namespace gas
