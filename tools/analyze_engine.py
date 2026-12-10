#!/usr/bin/env python3
"""
DYNO Acoustic Spectral Analyzer & Zero-Crossing Loop Slicer
Zero-dependency pure-Python tool (uses built-in wave, struct, math, cmath, json).

Usage:
  1) Analyze all .wav loops in assets/audio/ and write spectral_profiles.json:
       python3 tools/analyze_engine.py --dir assets/audio --out assets/audio/spectral_profiles.json
  2) Analyze a single real dyno recording (.wav) and extract its harmonic fingerprint + clean loop:
       python3 tools/analyze_engine.py --file my_s54_dyno.wav --slice-out assets/audio/custom_s54.wav
"""

import argparse
import cmath
import glob
import json
import math
import os
import struct
import wave


def read_wav_mono(path):
    with wave.open(path, "rb") as w:
        n_ch = w.getnchannels()
        sampwidth = w.getsampwidth()
        sr = w.getframerate()
        n_frames = w.getnframes()
        raw = w.readframes(n_frames)

    if sampwidth != 2:
        raise ValueError(f"Only 16-bit PCM WAV supported (got {sampwidth * 8}-bit) in {path}")

    samples = struct.unpack(f"<{n_frames * n_ch}h", raw)
    if n_ch == 1:
        mono = [s / 32768.0 for s in samples]
    else:
        mono = [
            sum(samples[i + c] for c in range(n_ch)) / (n_ch * 32768.0)
            for i in range(0, len(samples), n_ch)
        ]
    return sr, mono


def write_wav_mono(path, sr, samples):
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    clamped = [max(-32767, min(32767, int(round(s * 32767.0)))) for s in samples]
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(struct.pack(f"<{len(clamped)}h", *clamped))


def fft_radix2(x):
    n = len(x)
    if n <= 1:
        return x
    even = fft_radix2(x[0::2])
    odd = fft_radix2(x[1::2])
    factor = [cmath.exp(-2j * math.pi * k / n) * odd[k] for k in range(n // 2)]
    return [even[k] + factor[k] for k in range(n // 2)] + [
        even[k] - factor[k] for k in range(n // 2)
    ]


def analyze_spectrum(sr, samples, fft_size=4096):
    if len(samples) < fft_size:
        buf = samples + [0.0] * (fft_size - len(samples))
    else:
        start = (len(samples) - fft_size) // 2
        buf = samples[start : start + fft_size]

    # Hann window
    windowed = [
        buf[i] * (0.5 - 0.5 * math.cos(2.0 * math.pi * i / (fft_size - 1)))
        for i in range(fft_size)
    ]
    spec = fft_radix2([complex(v, 0.0) for v in windowed])
    mags = [abs(spec[k]) / (fft_size / 2) for k in range(fft_size // 2)]
    bin_hz = sr / fft_size

    # RMS & Crest factor
    rms = math.sqrt(sum(s * s for s in samples) / max(1, len(samples)))
    peak = max(abs(s) for s in samples) if samples else 0.0

    # Fundamental peak search (35 Hz .. 650 Hz)
    min_bin = max(1, int(35 / bin_hz))
    max_bin = min(len(mags) - 1, int(650 / bin_hz))
    fund_bin = max(range(min_bin, max_bin), key=lambda k: mags[k])
    fund_hz = fund_bin * bin_hz

    # Measure energy in automotive acoustic bands
    def band_db(f_lo, f_hi):
        b0 = max(1, int(f_lo / bin_hz))
        b1 = min(len(mags) - 1, int(f_hi / bin_hz))
        if b1 <= b0:
            return -96.0
        avg = math.sqrt(sum(mags[k] * mags[k] for k in range(b0, b1)) / (b1 - b0))
        return round(20.0 * math.log10(max(1e-6, avg)), 2)

    # Top 5 formant peaks above fundamental
    peaks = []
    for k in range(max(2, min_bin), min(len(mags) - 2, int(6000 / bin_hz))):
        if mags[k] > mags[k - 1] and mags[k] > mags[k + 1]:
            peaks.append((mags[k], round(k * bin_hz, 1)))
    peaks.sort(reverse=True)
    top_formants = [
        {"hz": hz, "db": round(20.0 * math.log10(max(1e-6, m)), 2)}
        for m, hz in peaks[:5]
    ]

    return {
        "sampleRate": sr,
        "durationSec": round(len(samples) / sr, 3),
        "rms": round(rms, 4),
        "peak": round(peak, 4),
        "fundamentalHz": round(fund_hz, 1),
        "bandsDb": {
            "subBass_35_120": band_db(35, 120),
            "body_120_400": band_db(120, 400),
            "midGrowl_400_1200": band_db(400, 1200),
            "rasp_1200_2800": band_db(1200, 2800),
            "scream_2800_6000": band_db(2800, 6000),
        },
        "topFormants": top_formants,
    }


def slice_zero_crossing_loop(sr, samples, target_sec=0.65):
    """Extract a seamless click-free zero-crossing loop from the steady middle of a recording."""
    n = len(samples)
    target_n = min(n - 2, int(sr * target_sec))
    start_guess = max(1, (n - target_n) // 2)

    # Find rising zero-crossing near start_guess
    start = start_guess
    for i in range(start_guess, min(n - 2, start_guess + int(sr * 0.05))):
        if samples[i] <= 0.0 and samples[i + 1] > 0.0:
            start = i + 1
            break

    end_guess = min(n - 2, start + target_n)
    end = end_guess
    for i in range(end_guess, max(start + 100, end_guess - int(sr * 0.05)), -1):
        if samples[i] <= 0.0 and samples[i + 1] > 0.0:
            end = i
            break

    loop = list(samples[start:end])
    # Micro crossfade (5ms) at boundary for guaranteed click-free looping
    fade_n = min(len(loop) // 8, int(sr * 0.005))
    for i in range(fade_n):
        t = i / max(1, fade_n)
        loop[i] = loop[i] * t + loop[-fade_n + i] * (1.0 - t)
    return loop[:-fade_n] if fade_n > 0 else loop


def main():
    parser = argparse.ArgumentParser(description="Analyze engine .wav recordings and extract spectral profiles.")
    parser.add_argument("--dir", help="Directory of .wav loops to analyze")
    parser.add_argument("--file", help="Single .wav file to analyze")
    parser.add_argument("--out", help="Output JSON path for spectral profiles")
    parser.add_argument("--slice-out", help="Optional output .wav path for a clean zero-crossing loop")
    args = parser.parse_args()

    results = {}
    files = []
    if args.dir:
        files.extend(sorted(glob.glob(os.path.join(args.dir, "*.wav"))))
    if args.file:
        files.append(args.file)

    if not files:
        parser.error("Provide --dir or --file")

    for path in files:
        sr, mono = read_wav_mono(path)
        profile = analyze_spectrum(sr, mono)
        key = os.path.basename(path)
        results[key] = profile
        print(
            f"{key:14s} | {profile['durationSec']:.2f}s | fund={profile['fundamentalHz']:5.1f} Hz | "
            f"rms={profile['rms']:.3f} | rasp={profile['bandsDb']['rasp_1200_2800']:6.1f} dB"
        )
        if args.slice_out and path == args.file:
            loop = slice_zero_crossing_loop(sr, mono)
            write_wav_mono(args.slice_out, sr, loop)
            print(f"Wrote seamless loop -> {args.slice_out} ({len(loop)/sr:.2f}s)")

    if args.out:
        with open(args.out, "w", encoding="utf-8") as f:
            json.dump(results, f, indent=2)
        print(f"Saved spectral profiles -> {args.out}")


if __name__ == "__main__":
    main()
