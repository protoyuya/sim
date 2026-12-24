#!/bin/sh
# Builds wasm-engine/pkg/gas_sim.wasm. Needs Zig for its bundled clang, libc and libc++:
#   pip install ziglang==0.17.1
set -e
cd "$(dirname "$0")"
python3 -m ziglang c++ -target wasm32-wasi -mexec-model=reactor -std=c++17 -O3 -ffast-math \
  -fno-exceptions -fno-rtti -Wall -Wextra -s gas_sim.cpp -o ../pkg/gas_sim.wasm
ls -l ../pkg/gas_sim.wasm
