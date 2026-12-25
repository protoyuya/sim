// Copies one whole engine cycle out of the running simulation, so that the page can replay it in slow motion.
// It only reads: the engine sounds and drives the same with or without it.
#pragma once

#include "gas_sim.hpp"

namespace gas {

class Recorder {
public:
    static constexpr int STEPS = 240;            // moments in a cycle: one every 3 of the 720 degrees
    // What describes the whole cycle. Same order as CYCLE_FIELDS in js/audio/engine-cycle.js.
    enum Field {
        Steps, Cylinders, Focus, Sections, Points, Seconds, Rotary, OwnThrottles, Blown, Direct,
        Bore, CrankRadius, RodLength, Clearance, Rpm, Throttle, Boost, TurboSpeed, Afr, SparkDeg,
        Lit, Injecting, InjectOpen, InjectShut, ExhaustOpen, ExhaustClose, IntakeOpen, IntakeClose, FIELDS
    };
    // One section of pipe on the way from the air inlet to the tail. Same order as SECTION_FIELDS.
    static constexpr int SECTION_FIELDS = 6;     // role, kind, length m, area m2, temperature K, points
    enum Role { InletDuct = 0, Trumpet, Runner, HeaderPipe, ExhaustPipe };
    // Every step then holds the manifold pressure, these of every cylinder, and pressure and flow at every point.
    static constexpr int CYLINDER_FIELDS = 6;    // bar, K, volume m3, share burnt, intake opening, exhaust opening

    // Takes all the memory it can need now: allocating while the sound runs could make it stutter.
    Recorder() { out.reserve(FIELDS + 16 * SECTION_FIELDS + STEPS * (1 + 16 * CYLINDER_FIELDS + 2 * 16 * 16)); lit.reserve(16); }

    const float* data() const { return out.data(); }

    // cylinder: whose path from inlet to tail to record, or -1 for no recording.
    void watch(int cylinder) { if (cylinder != focus) { focus = cylinder; restart(); } }
    void restart() { step = -1; lastBin = -1; done = false; lit.clear(); }

    // Number of values in data() once a cycle is complete, else 0. Asking for it starts the next one.
    int take() {
        if (!done) return 0;
        const int size = static_cast<int>(at);
        restart();
        return size;
    }

    // Call after every simulation step.
    void look(const Engine& e) {
        if (focus < 0 || done || focus >= static_cast<int>(e.cyls.size())) return;
        lit.resize(e.cyls.size(), 0);
        for (size_t i = 0; i < e.cyls.size(); ++i) {
            const auto& c = e.cyls[i];
            if (c.burning) lit[i] = 1;
            else if (c.lastPh < -90) lit[i] = 0;                         // the next charge
        }
        clock += DT;
        const auto& c = e.cyls[focus];
        if (c.burning) { spark = c.burnStart; fired = true; }
        const int bin = static_cast<int>(degrees(c) / 720 * STEPS) % STEPS;
        if (bin == lastBin) return;
        const bool wrapped = lastBin >= 0 && bin < lastBin;
        lastBin = bin;
        if (wrapped) {
            if (step == STEPS) { finish(e); return; }
            begin(e);
        }
        if (step < 0) return;
        while (step <= bin) { snapshot(e); ++step; }                     // at very high revs a step can be skipped
    }

private:
    std::vector<float> out;
    std::vector<char>  lit;                      // the charge in this cylinder has been set alight
    size_t at = 0;
    int    focus = -1, step = -1, lastBin = -1;
    bool   done = false, fired = false;
    double clock = 0, spark = 0;

    static double degrees(const Engine::Cylinder& c) { const double a = c.lastPh + 360; return a < 0 ? a + 720 : a; }
    static int points(double len) { return static_cast<int>(clampd(std::ceil(len / 0.1) + 1, 2, 16)); }
    void put(double x) { if (at < out.size()) out[at] = static_cast<float>(x); ++at; }

    // Calls f(role, kind, pipe, length, temperature, reference temperature, towards the tail?) from inlet to tail.
    template <class F> void path(const Engine& e, F f) const {
        const auto& c = e.cyls[focus];
        const auto& s = e.spec;
        const double port = s.itb ? std::min(0.09, s.runnerLen * 0.4) : s.runnerLen;
        f(InletDuct, 0, e.duct, s.ductLen, 310.0, 310.0);
        if (s.itb) f(Trumpet, 0, c.trumpet, s.runnerLen - port, 310.0, 310.0);
        f(Runner, 0, c.runner, port, 315.0, 315.0);
        const auto& h = e.headers[c.header];
        f(HeaderPipe, 0, h.pipe, c.s.headerLen, h.heat.gas, h.heat.gas);
        const auto& bank = e.banks[c.s.bank];
        for (size_t i = 0; i < bank.ducts.size(); ++i)
            f(ExhaustPipe, static_cast<int>(bank.ducts[i].kind), bank.ducts[i].pipe, s.exhaust[i].len, bank.ducts[i].heat.gas, bank.hot);
    }

    void begin(const Engine& e) {
        int sections = 0, all = 0;
        path(e, [&](int, int, const Pipe&, double len, double, double) { ++sections; all += points(len); });
        out.assign(FIELDS + sections * SECTION_FIELDS + STEPS * (1 + e.cyls.size() * CYLINDER_FIELDS + 2 * all), 0.0f);
        at = FIELDS;
        path(e, [&](int role, int kind, const Pipe& p, double len, double T, double) {
            put(role); put(kind); put(len); put(area(role, p)); put(T); put(points(len));
        });
        out[Sections] = static_cast<float>(sections);
        out[Points] = static_cast<float>(all);
        step = 0; clock = 0; fired = false;
    }

    // From the impedance that the pipe was built with, so that it cannot disagree with build().
    static double area(int role, const Pipe& p) { return (role >= HeaderPipe ? 0.40 : 1.19) * p.c0 * p.Y0; }

    // Pressure in Pa against the ambient, and flow in kg/s towards the tail, a share x of the way from the inlet side.
    static std::pair<double, double> wave(const Pipe& p, double x, bool inlet, double ambient, double T) {
        if (inlet) x = 1 - x;                                            // there "forward" runs against the gas
        const double way = std::max(0.0, p.D / p.speed - 1);
        const double f = p.fwd.read(1 + x * way), b = p.bwd.read(1 + (1 - x) * way);
        // The intake counts its volume at the pressure in the pipe, the exhaust at the pressure outside.
        const double rho = (inlet ? std::max(0.1 * PATM, ambient + f + b) : PATM) / (RGAS * T);
        return {f + b, (inlet ? b - f : f - b) * p.Y * rho};
    }

    void snapshot(const Engine& e) {
        put(e.manifoldPa() / 1e5);
        for (size_t i = 0; i < e.cyls.size(); ++i) {
            const auto& c = e.cyls[i];
            const double a = c.lastPh < 0 ? c.lastPh + 720 : c.lastPh;
            put(c.P / 1e5); put(c.T); put(c.V); put(c.burning ? c.xb : lit[i]);
            put(e.opening(a, e.spec.ivo + e.camShift, e.spec.ivc + e.camShift));
            put(e.opening(a, e.spec.evo, e.spec.evc));
        }
        path(e, [&](int role, int, const Pipe& p, double len, double, double Tref) {
            const int n = points(len);
            const bool inlet = role < HeaderPipe;
            const double ambient = PATM + (role == InletDuct ? e.boost : 0);
            for (int i = 0; i < n; ++i) {
                const double x = static_cast<double>(i) / (n - 1);
                auto [pressure, flow] = wave(p, x, inlet, ambient, Tref);
                // The three faces of a rotor breathe through one port.
                if (role == Runner && e.spec.rotary)
                    for (const auto& c : e.cyls)
                        if (c.header == e.cyls[focus].header && &c != &e.cyls[focus]) flow += wave(c.runner, x, true, PATM, Tref).second;
                put(pressure); put(flow);
            }
        });
    }

    void finish(const Engine& e) {
        const auto& s = e.spec;
        const auto shown = [](double a) { return std::fmod(a + 360 + 720, 720.0); };    // 0 = top, start of the intake stroke
        const auto window = e.injection();
        const double values[][2] = {
            {Steps, STEPS}, {Cylinders, static_cast<double>(e.cyls.size())}, {Focus, static_cast<double>(focus)}, {Seconds, clock},
            {Rotary, s.rotary ? 1.0 : 0.0}, {OwnThrottles, s.itb ? 1.0 : 0.0}, {Blown, static_cast<double>(s.blown)}, {Direct, s.direct ? 1.0 : 0.0},
            {Bore, e.bore}, {CrankRadius, e.crankR}, {RodLength, e.rodL}, {Clearance, e.Vc}, {Rpm, e.rpm()},
            {Throttle, e.thr}, {Boost, e.boost / 1e5}, {TurboSpeed, e.turbo[0].speed()}, {Afr, e.controls.afr},
            {SparkDeg, shown(fired ? spark : -e.shownAdvance)}, {Lit, fired ? 2.0 : e.spark ? 1.0 : 0.0},
            {Injecting, e.spark && e.fuelCut < 0.5 ? 1.0 : 0.0}, {InjectOpen, shown(window.first)}, {InjectShut, shown(window.second)},
            {ExhaustOpen, s.evo}, {ExhaustClose, s.evc}, {IntakeOpen, s.ivo + e.camShift}, {IntakeClose, s.ivc + e.camShift},
        };
        for (const auto& v : values) out[static_cast<size_t>(v[0])] = static_cast<float>(v[1]);
        done = at == out.size();
        if (!done) restart();
    }
};

}  // namespace gas
