// The sound of a race gearbox: straight-cut gears and dog rings.
// SPDX-License-Identifier: MIT
//
// It takes the torque and speeds of drivetrain.hpp and works out how the metal inside moves. Nothing here changes
// how the car drives.
//
//   * Straight-cut teeth meet along their whole width at once, so one or two pairs of teeth carry the load in turn.
//     The mesh is a spring that keeps changing stiffness, and the gears ring on it. That is the whine: its pitch
//     is teeth times turns per second, and it grows with the torque.
//   * Teeth need some room between them. Gears that carry no load rattle in it.
//   * A dog ring has a few big teeth with wide gaps. A shift drops them into the gaps at different speeds, and every
//     change between pulling and coasting lets them fly across the gap and hit the other side.
#pragma once

#include "blocks.hpp"

namespace gas {

constexpr int MAX_GEARS = 8;
constexpr double STEEL = 7850;                    // kg/m3

struct TeethSpec { double driving = 0, driven = 0, overlap = 0; };   // overlap: 0 = straight cut; more for slanted teeth

// dogs = 0: a road gearbox with synchros, which is not simulated here.
struct GearTrain {
    int    dogs = 0;                              // teeth on each dog ring
    double gap = 0;                               // rad that the ring can turn between pulling and coasting
    double inputInertia = 0.003;                  // kg m2, clutch plates and input shaft
    double centre = 0.09, face = 0.018;           // m, between the shafts; width of the teeth
    TeethSpec input, final, pair[MAX_GEARS + 1];  // before and after the gears, if any; [0] is reverse. 0 teeth = straight through
};

// Two gears that turn each other. The motion along the line where the teeth press on each other is a mass on a
// spring (Kahraman and Singh's model of a gear pair with backlash).
class Mesh {
public:
    bool   exists = false;
    double reach = 0.03, wheelInertia = 0;        // m, lever arm of the driving gear; kg m2 of the driven one
    double ratio = 1;                             // driven teeth over driving teeth

    // design: Nm at the driving gear that the shape of the teeth is made for
    void init(const TeethSpec& t, double centre, double face, double design, Rng& rng) {
        exists = t.driving >= 1 && t.driven >= 1;
        if (!exists) return;
        teeth[0] = static_cast<int>(t.driving + 0.5); teeth[1] = static_cast<int>(t.driven + 0.5);
        ratio = static_cast<double>(teeth[1]) / teeth[0];
        const double module = 2 * centre / (teeth[0] + teeth[1]), angle = 20 * PI / 180;
        double path = -centre * std::sin(angle), light = 0;              // path: how far a pair of teeth stays in touch
        for (int i = 0; i < 2; ++i) {
            const double r = module * teeth[i] / 2, base = r * std::cos(angle), tip = r + module;
            path += std::sqrt(tip * tip - base * base);
            const double inertia = 0.5 * STEEL * PI * face * r * r * r * r;
            light += base * base / (3 * inertia);                        // the shafts add twice as much
            if (i == 0) reach = base; else wheelInertia = inertia;
            error[i].resize(teeth[i]);
            for (double& e : error[i]) e = 2e-6 * rng.gauss();           // ground teeth are a few thousandths of a mm off
            at[i] = rng.uni() * teeth[i];
        }
        mass = 1 / light;
        const double contact = path / (PI * module * std::cos(angle));   // pairs of teeth in touch, on average
        layStiffness(contact, t.overlap, 14e9 * face);
        damp = 2 * 0.08 * std::sqrt(mean * mass);
        for (int i = 0; i < STEPS; ++i) relief[i] = design / reach * (1 / stiffness[i] - 1 / mean);
    }

    // speed: rad/s of the driving gear. push: N that it presses with. Returns the N that the teeth really carry.
    double step(double speed, double push) {
        const double pitch = speed * DT * teeth[0] / (2 * PI);           // teeth that pass in this step
        double off = 0;
        for (int i = 0; i < 2; ++i) {
            at[i] += pitch;
            if (at[i] >= teeth[i]) at[i] -= teeth[i];
            else if (at[i] < 0) at[i] += teeth[i];
            const int n = static_cast<int>(at[i]), next = n + 1 < teeth[i] ? n + 1 : 0;
            off += error[i][n] + (error[i][next] - error[i][n]) * smooth01((at[i] - n) * 2 - 0.5);
            off += 5e-6 * std::sin(2 * PI * at[i] / teeth[i]);           // no gear sits exactly in the middle of its shaft
        }
        const int bin = static_cast<int>((at[0] - std::floor(at[0])) * STEPS) & (STEPS - 1);
        const double k = stiffness[bin];
        off += x > lastOff - ROOM / 2 ? -relief[bin] : relief[bin];      // whichever side of the tooth is pressed
        const double squeeze = x - off, rate = v - (off - lastOff) * SR;
        lastOff = off;
        double force = 0;
        if (squeeze > 0) force = std::max(0.0, k * squeeze + damp * rate);
        else if (squeeze < -ROOM) force = std::min(0.0, k * (squeeze + ROOM) + damp * rate);
        v += (push - force) / mass * DT;
        x += v * DT;
        return force;
    }

private:
    static constexpr int    STEPS = 256;
    static constexpr double ROOM = 80e-6;         // m of play between the teeth
    int    teeth[2] = {1, 1};
    double at[2] = {0, 0};                        // which tooth is in the middle of the contact
    double mass = 1, damp = 0, mean = 0, x = 0, v = 0, lastOff = 0;
    std::array<double, STEPS> stiffness{};        // N/m
    // m. Teeth bend, so their tips are ground back by as much as they bend at one load. There they run smoothly.
    // With more load, or with less, they do not.
    std::array<double, STEPS> relief{};
    std::vector<double> error[2];                 // m, of each tooth

    // One pair is stiffest halfway through its contact. Slanted teeth come into contact bit by bit, which evens it out.
    void layStiffness(double contact, double overlap, double most) {
        const double ramp = overlap + 0.25;                              // the tips are eased, so even straight teeth need a moment
        for (int s = 0; s < 32; ++s) {
            const double late = ramp * (s + 0.5) / 32;
            for (int i = 0; i < STEPS; ++i)
                for (double p = std::ceil(late - i / static_cast<double>(STEPS)) + i / static_cast<double>(STEPS) - late; p < contact; p += 1) {
                    const double mid = 2 * p / contact - 1;
                    stiffness[i] += most * (1 - 0.45 * mid * mid) / 32;
                }
        }
        for (double k : stiffness) mean += k / STEPS;
    }
};

class Gearbox {
public:
    bool changed = false;                         // the dogs of another gear have been moved in this step

    bool fitted() const { return train.dogs > 0; }

    void init(const GearTrain& t, double peakTorque) {
        train = t;
        if (!fitted()) return;
        const double design = 0.35 * peakTorque;
        input.init(t.input, t.centre, t.face, design, rng);
        for (int g = 0; g <= MAX_GEARS; ++g) pair[g].init(t.pair[g], t.centre, t.face, design * input.ratio, rng);
        final.init(t.final, t.centre * 1.2, t.face * 1.6, design * input.ratio * pair[3].ratio, rng);
        // How an aluminium case rings. Estimates for its size
        const double hz[MODES] = {640, 1180, 1900, 2850, 4100, 5900};
        for (int i = 0; i < MODES; ++i) wall[i].bandpass(hz[i], 3, SR);
        still.set(300); dogStill.set(900); smoothA.set(3000); bearing.set(2500);
    }

    // crank, shaft speeds in rad/s. inputAt: speed of the input shaft that fits the wheels in this gear.
    // wheels: rad/s. torque: Nm through the clutch. grip: Nm for each rad/s that the clutch gives way. open: clutch pedal, 0..1
    double step(int gear, double crank, double inputAt, double wheels, double torque, double grip, double open) {
        changed = gear != selected;
        if (changed) { selected = gear; engaged = false; depth = searchT = 0; slack = rng.uni() * pitch(); }
        const double before = turning;
        double carried = 0;                                              // Nm through the dogs
        if (gear == 0) {
            turning += ((crank - turning) * 1500 * (1 - smooth01(open)) - turning * 0.8) * DT;
        } else if (!engaged) {
            seek(inputAt);
        } else {
            carried = pull(inputAt, torque, grip);
        }

        // Every pair of teeth in the path carries the same power. One loose pair stands for the others.
        const double speedup = smoothA.lp((turning - before) * SR), mid = turning / input.ratio;
        const int g = gear < 0 ? 0 : gear;
        const bool direct = gear != 0 && !pair[g].exists;                // the input is locked to the output: only the rest turns
        double force = 0;
        if (input.exists) force += shake(input, turning, direct ? 0 : carried);
        if (gear != 0 && !direct) force += shake(pair[g], mid, carried * input.ratio);
        if (final.exists) force += shake(final, wheels * final.ratio, carried * input.ratio * pair[g].ratio);
        Mesh& loose = pair[g == 3 ? 2 : 3];
        if (loose.exists) {
            const double lever = loose.reach * loose.ratio;              // of the driven gear
            const double jerk = loose.wheelInertia * speedup / input.ratio / loose.ratio / lever;
            force += 2 * loose.step(mid, clampd(jerk, -400, 400) + 0.15 / lever);
        }
        force = bearing.lp(still.hp(force)) + 0.05 * dogStill.hp(carried / DOG_ARM) + REACHES * knock;
        knock -= knock * DT / 0.00012;

        double y = 0.12 * force;
        for (auto& w : wall) y += w.run(force);
        return y;
    }

private:
    static constexpr int    MODES = 6;
    static constexpr double DOG_ARM = 0.035, RING = 0.4;                 // m from the shaft; kg that hits
    static constexpr double REACHES = 0.025;                              // share of a hit that the shafts do not swallow, estimated
    static constexpr double STIFF = 6e3;                                 // Nm/rad of the input shaft
    GearTrain train;
    Mesh   input, final, pair[MAX_GEARS + 1];
    Biquad wall[MODES];
    OnePole still, dogStill, smoothA, bearing;
    Rng    rng;
    int    selected = 0;
    bool   engaged = false, touching = false;
    double turning = 0;                                                  // rad/s of the input shaft
    double slack = 0, depth = 0, searchT = 0;                            // where the dogs are in their gap, rad; how far in, m
    double knock = 0;

    double pitch() const { return 2 * PI / train.dogs; }
    void hit(double slip) { knock += RING * std::fabs(slip) * DOG_ARM / 0.00012 * (0.7 + 0.6 * rng.uni()); }

    static double shake(Mesh& m, double speed, double torque) {
        const double push = (torque + 0.2) / m.reach;                    // the oil always drags a little
        return m.step(speed, push) - push;
    }

    // The fork pushes the ring against the gear. It drops in where a gap passes, or bounces off if that is too brief.
    void seek(double inputAt) {
        const double slip = turning - inputAt;
        slack += slip * DT; searchT += DT;
        const double p = pitch();
        slack -= p * std::floor(slack / p);
        if (slack < train.gap) { depth += 1.2 * DT; if (depth > 0.004) engaged = true; }
        else if (depth > 0) {
            if (depth > 0.0008) { engaged = true; slack = slip > 0 ? train.gap : 0; }          // caught by the side of a dog
            else hit(0.3 * slip);                                        // thrown out by its edge
            depth = 0;
        }
        if (searchT > 0.03) { engaged = true; slack = std::min(slack, train.gap); }
        touching = false;
    }

    // Engaged: free within the gap, a stiff spring at either side of it. Returns the Nm that get through.
    double pull(double inputAt, double torque, double grip) {
        const double J = train.inputInertia, slip = turning - inputAt;
        const double into = slack > train.gap ? slack - train.gap : std::min(0.0, slack);
        double carried = 0;
        if (into != 0) {
            carried = STIFF * into + 2 * 0.3 * std::sqrt(STIFF * J) * slip;
            if (carried * into < 0) carried = 0;                         // dogs push, they do not stick
            if (!touching) hit(slip);
        }
        touching = into != 0;
        const double speed = slip + (torque - grip * slip - 0.5 - carried) / J * DT;
        slack += speed * DT;
        turning = inputAt + speed;
        return carried;
    }
};

}  // namespace gas
