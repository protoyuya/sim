// Someone standing beside the track while the car drives past.
// SPDX-License-Identifier: MIT
#pragma once

#include "blocks.hpp"

namespace gas {

// Sound that is on its way to the listener. Read between samples with a cubic, because the delay slides all the
// time and a straight line between two samples would turn that into hiss.
struct Airway {
    std::vector<float> buf = std::vector<float>(1 << 17);                    // 2.7 s, or 900 m
    size_t w = 0;
    void clear() { std::fill(buf.begin(), buf.end(), 0.0f); w = 0; }
    void write(double x) { buf[w++ & (buf.size() - 1)] = std::fabs(x) < 1e-12 ? 0.0f : static_cast<float>(x); }
    double read(double d) const {                                           // d in samples
        d = clampd(d, 2, static_cast<double>(buf.size() - 4));
        const size_t i = static_cast<size_t>(d), mask = buf.size() - 1;
        const double f = d - static_cast<double>(i);
        const double a = buf[(w - i) & mask], b = buf[(w - i - 1) & mask], c = buf[(w - i - 2) & mask], e = buf[(w - i - 3) & mask];
        // b and c are the neighbours of the wanted point
        return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - e + f * (3 * (b - c) + e - a)));
    }
};

// Distances in metres along the track. The car comes from the left, which is negative, and passes at 0.
class Flyby {
public:
    bool active = false;

    void start(double engineAhead, double exhaustAhead) {
        active = true; open = 0; tick = 0; env = 0; gain = 0.3;
        place[0] = exhaustAhead; place[1] = engineAhead;
        for (auto& a : air) a.clear();
    }

    // s: exhaust L and R, intake, mechanical, road, gearbox. x: the middle of the car. v: its speed in m/s.
    void step(const double* s, double x, double v, double& L, double& R) {
        const double exhaust = 0.6 * (s[0] + s[1]), engine = 0.9 * s[2] + 1.3 * s[3] + 0.3 * s[4] + s[5];
        // Like Studio, this keeps half of the difference in loudness that the car makes itself. It is done before
        // the sound sets off, so that it does not undo the swelling and fading as the car passes.
        const double heard = ears.hp(exhaust + engine), pk = heard * heard;
        env += (pk > env ? 0.0009 : 0.00010) * (pk - env);
        gain += 0.002 * (std::min(0.345 / std::sqrt(std::sqrt(env) + 1e-4), 4.5) - gain);
        open += (1 - open) * 0.0008;
        air[0].write(exhaust * gain * open);
        air[1].write(engine * gain * open);

        const bool retune = tick++ % 16 == 0;
        L = R = 0;
        for (int i = 0; i < 2; ++i) {
            const double at = x + place[i];
            for (int ear = 0; ear < 2; ++ear) {
                const double along = at + (ear ? -EAR : EAR);
                const double direct = delay(along, v, EAR_HEIGHT - HEIGHT[i]), bounced = delay(along, v, EAR_HEIGHT + HEIGHT[i]);
                const double from = along - v * direct, dist = direct * SOUND; // where the car was when it made this sound
                if (retune) tune(i, ear, -from / dist, dist);
                // Off the asphalt the sound comes a little later. The two add up or cancel, note by note, as the car moves.
                const double y = air[i].read(direct * RATE) + 0.6 * soft[i][ear].lp(air[i].read(bounced * RATE));
                const double side = from / dist * (ear ? 1 : -1);
                const double level = std::pow(ASIDE / dist, FADE) * std::sqrt(0.5 * (1 + 0.8 * side));
                (ear ? R : L) += far[i][ear].lp(body[i][ear].lp(y)) * level;
            }
        }
    }

private:
    static constexpr double SOUND = 343, ASIDE = 8;                          // m/s; from the listener to the car's line
    static constexpr double EAR = 0.09, EAR_HEIGHT = 1.6, HEIGHT[2] = {0.35, 0.6};
    static constexpr double FADE = 0.8;                                      // 1 is real; speakers cannot play all of that

    // How long ago the sound that arrives now was made. The car has moved on by v times that since.
    static double delay(double x, double v, double height) {
        const double k = SOUND * SOUND - v * v, r2 = x * x + ASIDE * ASIDE + height * height;
        return (std::sqrt(x * x * v * v + k * r2) - x * v) / k;
    }

    // ahead: 1 = the car comes straight at the listener, -1 = it drives away. The ends and the middle are the
    // same estimates as in SPOTS.
    void tune(int source, int ear, double ahead, double dist) {
        static constexpr double HZ[2][3] = {{900, 2400, 9000}, {6000, 5000, 1100}};  // front, side, behind
        const double* hz = HZ[source];
        body[source][ear].set(hz[1] * std::pow(hz[ahead > 0 ? 0 : 2] / hz[1], std::fabs(ahead)), RATE);
        // Air takes about 3 dB for each 100 m at 4 kHz, and more above that.
        far[source][ear].set(std::min(20000.0, 4000 / std::sqrt(std::pow(10, 0.003 * dist) - 1)), RATE);
        soft[source][ear].set(5000, RATE);
    }

    Airway air[2];                                                           // exhaust, engine
    double place[2] = {0, 0};
    OnePole body[2][2], far[2][2], soft[2][2];
    struct Ears : OnePole { Ears() { set(180, RATE); } } ears;
    double env = 0, gain = 0.3, open = 0;
    unsigned tick = 0;
};

}  // namespace gas
