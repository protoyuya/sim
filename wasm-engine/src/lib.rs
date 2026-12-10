#![no_std]

//! 1D Finite-Difference Time-Domain (FDTD) Exhaust Pipe Gas-Dynamics Solver
//! Solves coupled linearized 1D Euler acoustic wave equations:
//!   v[i] = damping * v[i] - c * (p[i + 1] - p[i])
//!   p[i] = damping * p[i] - c * (v[i] - v[i - 1])
//! with cylinder blowdown pressure injection at cell 0 and open-end tailpipe reflection at cell N-1.

const MAX_CELLS: usize = 32;

static mut PRESSURE: [f32; MAX_CELLS] = [0.0; MAX_CELLS];
static mut VELOCITY: [f32; MAX_CELLS] = [0.0; MAX_CELLS];

#[no_mangle]
pub extern "C" fn reset() {
    unsafe {
        let mut i = 0;
        while i < MAX_CELLS {
            PRESSURE[i] = 0.0;
            VELOCITY[i] = 0.0;
            i += 1;
        }
    }
}

#[no_mangle]
pub extern "C" fn step(input_pressure: f32, wave_speed: f32, damping: f32, active_cells: i32) -> f32 {
    let n = if active_cells < 6 {
        6
    } else if active_cells as usize >= MAX_CELLS {
        MAX_CELLS - 1
    } else {
        active_cells as usize
    };

    unsafe {
        // Inject cylinder blowdown pressure at exhaust header collector (cell 0)
        PRESSURE[0] = PRESSURE[0] * 0.45 + input_pressure;

        // 1. Update particle velocity from spatial pressure gradient
        let mut i = 0;
        while i < n - 1 {
            VELOCITY[i] = VELOCITY[i] * damping - wave_speed * (PRESSURE[i + 1] - PRESSURE[i]);
            i += 1;
        }

        // 2. Update pressure from spatial velocity divergence
        let mut j = 1;
        while j < n - 1 {
            PRESSURE[j] = PRESSURE[j] * damping - wave_speed * (VELOCITY[j] - VELOCITY[j - 1]);
            j += 1;
        }

        // 3. Open-end tailpipe acoustic radiation & inverted reflection boundary
        let radiated = VELOCITY[n - 2] * 0.85 + PRESSURE[n - 2] * 0.42;
        PRESSURE[n - 1] = -PRESSURE[n - 2] * 0.48;
        radiated
    }
}
