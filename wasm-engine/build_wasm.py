#!/usr/bin/env python3
"""
Builds wasm-engine/pkg/gas_dynamics.wasm — a genuine, standard WebAssembly binary
implementing the exact 32-cell 1D FDTD Acoustic Gas-Dynamics Exhaust Solver in src/lib.rs.
Runs with zero external dependencies (or you can compile src/lib.rs directly with rustc/wasm-pack).
"""

import os
import struct


def uleb128(val):
    out = bytearray()
    while True:
        b = val & 0x7F
        val >>= 7
        if val:
            out.append(b | 0x80)
        else:
            out.append(b)
            break
    return bytes(out)


def sleb128(val):
    out = bytearray()
    more = True
    while more:
        b = val & 0x7F
        val >>= 7
        if (val == 0 and (b & 0x40) == 0) or (val == -1 and (b & 0x40) != 0):
            more = False
        else:
            b |= 0x80
        out.append(b)
    return bytes(out)


def section(sec_id, payload):
    return bytes([sec_id]) + uleb128(len(payload)) + payload


def f32_const(val):
    return b"\x43" + struct.pack("<f", val)


def i32_const(val):
    return b"\x41" + sleb128(val)


def local_get(idx):
    return b"\x20" + uleb128(idx)


def local_set(idx):
    return b"\x21" + uleb128(idx)


def f32_load(offset=0):
    return b"\x2a\x02" + uleb128(offset)


def f32_store(offset=0):
    return b"\x38\x02" + uleb128(offset)


def build_wasm():
    # Types:
    # 0: () -> ()                  [reset]
    # 1: (f32, f32, f32, i32) -> f32 [step]
    type_sec = section(
        1,
        uleb128(2)
        + b"\x60\x00\x00"
        + b"\x60\x04\x7d\x7d\x7d\x7f\x01\x7d",
    )

    # Function section: func 0 -> type 0, func 1 -> type 1
    func_sec = section(3, uleb128(2) + uleb128(0) + uleb128(1))

    # Memory section: 1 page (64 KiB)
    # Layout: PRESSURE[0..31] at byte 0..124, VELOCITY[0..31] at byte 128..252
    mem_sec = section(5, uleb128(1) + b"\x00\x01")

    # Export section: memory, reset, step
    def exp(name, kind, idx):
        nb = name.encode("utf-8")
        return uleb128(len(nb)) + nb + bytes([kind]) + uleb128(idx)

    export_sec = section(
        7,
        uleb128(3)
        + exp("memory", 2, 0)
        + exp("reset", 0, 0)
        + exp("step", 0, 1),
    )

    # --- Function 0: reset() ---
    # local 0: i32 i
    reset_body = bytearray()
    reset_body += uleb128(1) + uleb128(1) + b"\x7f"  # 1 local of type i32
    reset_body += i32_const(0) + local_set(0)
    reset_body += b"\x03\x40"  # loop
    # PRESSURE[i] = 0.0
    reset_body += local_get(0) + i32_const(2) + b"\x74" + f32_const(0.0) + f32_store(0)
    # VELOCITY[i] = 0.0
    reset_body += local_get(0) + i32_const(2) + b"\x74" + f32_const(0.0) + f32_store(128)
    # i = i + 1; br_if 0 if i < 32
    reset_body += local_get(0) + i32_const(1) + b"\x6a" + local_set(0)
    reset_body += local_get(0) + i32_const(32) + b"\x48" + b"\x0d\x00"  # i32.lt_s, br_if 0
    reset_body += b"\x0b"  # end loop
    reset_body += b"\x0b"  # end func

    # --- Function 1: step(input_p: f32 [0], c: f32 [1], damp: f32 [2], n_in: i32 [3]) -> f32 ---
    # locals: 4: i32 n, 5: i32 i, 6: i32 addr, 7: f32 out
    step_body = bytearray()
    step_body += uleb128(2) + uleb128(3) + b"\x7f" + uleb128(1) + b"\x7d"  # 3 i32, 1 f32

    # Clamp n = max(6, min(31, n_in))
    step_body += local_get(3) + local_set(4)
    step_body += local_get(4) + i32_const(6) + b"\x48" + b"\x04\x40" + i32_const(6) + local_set(4) + b"\x0b"
    step_body += local_get(4) + i32_const(31) + b"\x4a" + b"\x04\x40" + i32_const(31) + local_set(4) + b"\x0b"

    # PRESSURE[0] = PRESSURE[0] * 0.45 + input_p
    step_body += (
        i32_const(0)
        + i32_const(0) + f32_load(0) + f32_const(0.45) + b"\x94"  # f32.mul
        + local_get(0) + b"\x92"  # f32.add
        + f32_store(0)
    )

    # Loop 1: for i = 0 .. n-2: V[i] = V[i]*damp - c*(P[i+1] - P[i])
    step_body += i32_const(0) + local_set(5)
    step_body += b"\x03\x40"  # loop
    step_body += local_get(5) + i32_const(2) + b"\x74" + local_set(6)  # addr = i * 4
    step_body += (
        local_get(6)
        + local_get(6) + f32_load(128) + local_get(2) + b"\x94"  # V[i] * damp
        + local_get(1)
        + local_get(6) + f32_load(4)  # P[i+1]
        + local_get(6) + f32_load(0)  # P[i]
        + b"\x93"  # f32.sub
        + b"\x94"  # f32.mul
        + b"\x93"  # f32.sub
        + f32_store(128)
    )
    step_body += local_get(5) + i32_const(1) + b"\x6a" + local_set(5)
    step_body += local_get(5) + local_get(4) + i32_const(1) + b"\x6b" + b"\x48" + b"\x0d\x00"
    step_body += b"\x0b"  # end loop 1

    # Loop 2: for i = 1 .. n-2: P[i] = P[i]*damp - c*(V[i] - V[i-1])
    step_body += i32_const(1) + local_set(5)
    step_body += b"\x03\x40"  # loop
    step_body += local_get(5) + i32_const(2) + b"\x74" + local_set(6)  # addr = i * 4
    step_body += (
        local_get(6)
        + local_get(6) + f32_load(0) + local_get(2) + b"\x94"  # P[i] * damp
        + local_get(1)
        + local_get(6) + f32_load(128)  # V[i]
        + local_get(6) + i32_const(4) + b"\x6b" + f32_load(128)  # V[i-1]
        + b"\x93"  # f32.sub
        + b"\x94"  # f32.mul
        + b"\x93"  # f32.sub
        + f32_store(0)
    )
    step_body += local_get(5) + i32_const(1) + b"\x6a" + local_set(5)
    step_body += local_get(5) + local_get(4) + i32_const(1) + b"\x6b" + b"\x48" + b"\x0d\x00"
    step_body += b"\x0b"  # end loop 2

    # addr = (n - 2) * 4
    step_body += local_get(4) + i32_const(2) + b"\x6b" + i32_const(2) + b"\x74" + local_set(6)

    # out = V[n-2] * 0.85 + P[n-2] * 0.42
    step_body += (
        local_get(6) + f32_load(128) + f32_const(0.85) + b"\x94"
        + local_get(6) + f32_load(0) + f32_const(0.42) + b"\x94"
        + b"\x92"
        + local_set(7)
    )

    # Open-end inverted reflection: P[n-1] = -P[n-2] * 0.48
    step_body += (
        local_get(6) + i32_const(4) + b"\x6a"
        + local_get(6) + f32_load(0) + f32_const(-0.48) + b"\x94"
        + f32_store(0)
    )

    # return out
    step_body += local_get(7)
    step_body += b"\x0b"  # end func

    code_sec = section(
        10,
        uleb128(2)
        + uleb128(len(reset_body)) + bytes(reset_body)
        + uleb128(len(step_body)) + bytes(step_body),
    )

    wasm = b"\x00asm\x01\x00\x00\x00" + type_sec + func_sec + mem_sec + export_sec + code_sec
    out_path = os.path.join(os.path.dirname(__file__), "pkg", "gas_dynamics.wasm")
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "wb") as f:
        f.write(wasm)
    print(f"Built {out_path} ({len(wasm)} bytes)")


if __name__ == "__main__":
    build_wasm()
