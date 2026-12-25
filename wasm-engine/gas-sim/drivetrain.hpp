// Clutch, gearbox, tyres and car.
// SPDX-License-Identifier: MIT
//
// Adapted from "Firing Order" (https://github.com/Meenic/firing-order), Copyright (c) 2026 Meenic.
// See LICENSE.firing-order. DYNO adds real gear ratios, reverse, downforce, a manual clutch, and shifts
// that need it.
#pragma once

#include "gearbox.hpp"

namespace gas {

constexpr double GRAVITY = 9.81;
constexpr double AIR = 1.225;             // kg/m3

struct CarSpec {
    int    gears = 6;
    double ratio[MAX_GEARS + 1]{};        // gearbox times final drive; [0] is reverse
    double wheelR = 0.325;                // m
    double mass = 1400;
    double grip = 1.0;                    // tyre grip in g
    double driven = 0.62;                 // share of the weight on the driven wheels when pulling away
    double cdA = 0.7, clA = 0.1;          // m2
    double efficiency = 0.90;             // crank to road
    double shiftTime = 0.22;              // s; under 0.1 = quick-shift
    bool   manual = true;                 // has a clutch pedal
    GearTrain train;                      // the teeth inside, for the sound of a race gearbox
};

// What the driver does. The pedals are targets: a foot needs a moment to travel.
struct Controls {
    double throttle = 0, brake = 0, clutch = 0;                             // 0..1; clutch 1 = pushed down
    bool   ignition = false, autoClutch = true, autoBlip = true;
    double afr = 13.0;                    // air to fuel, by mass
    double advance = -1;                  // spark, degrees before top; negative = let the ECU decide
};

class Drivetrain {
public:
    CarSpec spec;
    double  idle = 85, red = 800;         // crank speeds, rad/s
    double  inertia = 0.15, peakTorque = 300;

    // results for the engine
    double want = 0;                      // throttle after shifts, blips and traction control
    bool   cutSpark = false;              // quick-shift
    double tcCut = 0;                     // share of sparks that traction control drops
    bool   launchHold = false;            // rev limit for a launch
    double clunk = 0;                     // set when gears engage; the engine turns it into sound
    double grindT = 0;

    // state
    int    gear = 0;                      // -1 = reverse
    double vel = 0, wheel = 0, slip = 0, accel = 0;                          // m/s
    double pedal = 0, brake = 0, clutchPedal = 0;
    double shaftT = 0, drag = 0, downforce = 0, distance = 0;
    bool   shifting = false, locked = false, reversing = false;

    // Nm for each rad/s between the crank and the gearbox, from the damper in the clutch
    double clutchDamping() const { return shaftT == 0 ? 0 : 2 * 0.24 * inertia * 2 * PI * (3.6 + 0.9 * std::abs(gear)); }
    int shownGear() const { return shifting && swapped ? shiftTo : gear; }
    double ratio(int g) const {           // crank rad/s for each m/s of the wheels
        if (g == 0) return 0;
        return spec.ratio[g < 0 ? 0 : g] / spec.wheelR;
    }

    void shift(int to, const Controls& c) {
        to = std::max(-1, std::min(spec.gears, to));
        if (to == (shifting ? shiftTo : gear)) return;
        const bool rolling = vel > 1.0;
        const bool wrongWay = rolling && ((to < 0 && !reversing) || (to > 0 && reversing));
        const bool overRev = to != 0 && wheel * ratio(to) > red * 1.02;
        if (wrongWay || overRev) { clunk = std::max(clunk, 5.0); return; }
        if (spec.manual && !c.autoClutch && to != 0 && clutchPedal < 0.5) { grindT = 0.28; return; }
        if (shifting && swapped) { queued = to; hasQueued = true; return; }                // finish this one first
        if (shifting) { shiftTo = to; return; }
        begin(to);
    }

    void reset() {
        const CarSpec s = spec; const double i = idle, r = red, in = inertia, p = peakTorque;
        *this = Drivetrain(); spec = s; idle = i; red = r; inertia = in; peakTorque = p;
    }

    // Already under way in this gear, foot down.
    void rollIn(double speed, int inGear) {
        reset();
        gear = std::max(1, std::min(spec.gears, inGear)); vel = wheel = speed; pedal = 1; locked = true;
        lastOmega = speed * ratio(gear);
    }

    // Works the pedals, clutch and lever for one step.
    void drive(const Controls& c, double omega, bool running) {
        pedal       = travel(pedal, c.throttle, 0.16, 0.09);
        brake       = travel(brake, c.brake, 0.20, 0.12);
        clutchPedal = travel(clutchPedal, c.clutch, 0.09, 0.11);
        byHand = spec.manual && !c.autoClutch;

        alpha += ((omega - lastOmega) / DT - alpha) * DT * 70; lastOmega = omega;           // crank acceleration
        want = pedal; cutSpark = false;
        double biteTo = 1, open = 0.045, close = 0.12;
        launchHold = !byHand && running && gear == 1 && !shifting && brake > 0.35 && pedal > 0.75 && vel < 0.7;

        if (shifting) {
            shiftT += DT;
            const double S = spec.shiftTime;
            const double wt = std::max(wheel * ratio(shiftTo), idle);                       // crank speed the new gear needs
            if (shiftTo == 0) {                                                             // out of gear
                biteTo = 0; open = 0.025;
                if (bite < 0.05 || gear == 0) { swap(); bite = 1; locked = false; finish(c); }
            } else if (quick) {                                                             // dual clutch, foot stays down
                cutSpark = !(swapped && omega < wt * 1.05) && shiftT < S * 1.2 + 0.15;
                open = S * 0.3; close = S * 0.6;
                biteTo = swapped ? 1 : 0;
                if (!swapped && bite < 0.1 && shiftT > S * 0.5) { swap(); locked = true; }
                if (swapped && bite > 0.99 && !cutSpark) finish(c);
            } else if (shiftTo > gearFrom && gearFrom > 0) {                                // foot lifts, clutch, lever, clutch, foot down
                want = swapped ? pedal * smooth01((bite - 0.25) / 0.6) : 0;
                biteTo = swapped || shiftT < 0.03 ? 1 : 0;
                close = S * 0.8;
                if (!swapped && bite < 0.05 && shiftT > S * 0.6) { swap(); locked = wt > idle * 1.1; }
                if (swapped && bite > 0.99) finish(c);
            } else {                                                                        // down: blip the gas to match revs
                if (!swapped && bite < 0.05 && shiftT > S * 0.5) { swap(); locked = wt > idle * 1.1; bite = 0; }
                if (std::fabs(omega - wt) < 0.030 * red) matchedT += DT;
                const bool blips = c.autoBlip && running;
                const bool ready = swapped && (!blips || matchedT > 0.012 || shiftT > S + 0.50);
                biteTo = ready ? 1 : 0; close = blips ? 0.10 : 0.22;
                const double ahead = omega + alpha * 0.050;                                  // where the revs are heading
                const double blip = blips ? clampd(9.0 * (wt * 1.01 - ahead) / red + 0.05, 0, 0.95) : 0;
                want = ready ? std::max(pedal * smooth01((bite - 0.2) / 0.6), blip * (1 - bite) * 0.4) : blip;
                if (ready && bite > 0.99) finish(c);
            }
        }
        bite = travel(bite, biteTo, close, open);

        // Traction control: closes the throttle a little and drops the odd spark.
        if (gear != 0 && !launchHold && pedal > 0.03) {
            const double over = slip - 0.17;                                                // aim for the peak of the tyre's grip
            tcHeld = clampd(tcHeld + over * DT * (over > 0 ? 9 : 14), 0, 0.8);
            tcCut = clampd(tcHeld + 0.6 * over, 0, 0.9) * (tcHeld > 0 ? 1 : 0);
        } else tcHeld = tcCut = 0;
        want *= 1 - 0.8 * tcCut;
    }

    // The clutch is a friction plate in series with a springy driveline. It locks once both
    // sides turn together, and slips when asked for more torque than it is clamped for.
    double clutchTorque(double omega) {
        if (gear == 0) { twist = shaftT = 0; locked = false; return 0; }
        const double wg = wheel * ratio(gear), d = omega - wg;
        double engage = bite * (1 - smooth01(clutchPedal * 1.15));
        if (byHand) locked = true;                                         // the left foot does it all, and can stall it
        else if (locked && !shifting && (wg < idle * 0.90 || (pedal < 0.03 && wg < idle * 1.12))) locked = false;
        if (!locked) {                                                     // pulling away: hold the revs up and let it slip
            const double lift = std::pow(pedal, 1.3);
            const double bitePoint = idle * 1.42 * (1 - lift) + (idle + 0.34 * (red - idle)) * lift;
            engage *= launchHold ? 0 : smooth01((omega - 0.82 * bitePoint) / (0.55 * bitePoint));
            if (std::fabs(d) < 0.012 * red && wg > idle * 1.15 && bite > 0.9 && clutchPedal < 0.1) locked = true;
        }
        const double cap = peakTorque * 2.3 * engage * std::sqrt(engage);
        if (cap < 1e-6) { twist = shaftT = 0; return 0; }
        const double wn = 2 * PI * (3.6 + 0.9 * std::abs(gear)), K = inertia * wn * wn, C = 2 * 0.24 * inertia * wn;
        twist += d * DT;
        double Ts = K * twist + C * d;
        if (std::fabs(Ts) > cap) { Ts = Ts > 0 ? cap : -cap; twist = (Ts - C * d) / K; }
        shaftT = Ts;
        return Ts;
    }

    // Driven wheels and car are separate, joined by tyre grip, so the wheels can spin or lock.
    void roll() {
        const double m = spec.mass, mw = m * 0.05, q = 0.5 * AIR * vel * vel;
        drag = q * spec.cdA; downforce = q * spec.clA;
        const double normal = m * GRAVITY + downforce;
        slip = (wheel - vel) / std::max(1.5, std::max(wheel, vel));
        const double tyre = normal * spec.grip * (slip > 0 ? spec.driven : 0.4) * std::sin(1.5 * std::atan(8.5 * slip));
        const double torque = shaftT * ratio(gear);
        const double push = torque * (torque > 0 ? spec.efficiency : 1 / spec.efficiency);
        const double stop = brake * 0.98 * normal * spec.grip;
        const double before = vel;
        wheel += DT / mw * (push - tyre - 0.35 * stop * clampd(wheel * 8, 0, 1));
        vel   += DT / m * (tyre - 0.65 * stop * clampd(vel * 8, 0, 1) - 0.0135 * normal * clampd(vel * 4, 0, 1) - drag);
        if (wheel < 0) wheel = 0;
        if (vel < 0) vel = 0;
        accel += ((vel - before) / DT - accel) * DT * 12;
        distance += vel * DT;
    }

private:
    int    gearFrom = 0, shiftTo = 0, queued = 0;
    bool   hasQueued = false, swapped = false, quick = false, byHand = false;
    double shiftT = 0, matchedT = 0, bite = 1, twist = 0, tcHeld = 0;
    double alpha = 0, lastOmega = 0;

    static double travel(double now, double to, double secondsUp, double secondsDown) {
        return now + clampd(to - now, -DT / secondsDown, DT / secondsUp);
    }
    void begin(int to) {
        gearFrom = gear; shiftTo = to; shifting = true; swapped = false; shiftT = matchedT = 0;
        quick = spec.shiftTime < 0.1 && gear > 0 && to > gear;
        if (gear == 0) { bite = 0; locked = false; }
    }
    void swap() {
        gear = shiftTo; swapped = true; twist = 0;
        if (gear != 0) reversing = gear < 0;
        clunk = 6.0 + 9.0 * clampd(std::fabs(shaftT) / peakTorque, 0, 1);              // dogs / synchros engaging
    }
    void finish(const Controls& c) {
        shifting = false;
        if (hasQueued) { hasQueued = false; shift(queued, c); }
    }
};

}  // namespace gas
