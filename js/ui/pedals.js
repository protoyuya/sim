// Tactile Analog Pedal Controller (Drag, Wheel, Touch, Keyboard & Gamepad)
import { isDrivingKey } from './keyboard.js';

export class PedalController {
  constructor({ clutchEl, brakeEl, throttleEl, holdToggleEl, onUserInteract }) {
    this.els = {
      clutch: clutchEl,
      brake: brakeEl,
      throttle: throttleEl,
    };
    this.holdToggleEl = holdToggleEl;
    this.onUserInteract = onUserInteract || (() => {});

    this.values = { clutch: 0, brake: 0, throttle: 0 };
    this.holdThrottle = false;

    // Keyboard state
    this.keys = new Set();
    this.activeDrag = null;

    this._bindPedal('clutch', clutchEl);
    this._bindPedal('brake', brakeEl);
    this._bindPedal('throttle', throttleEl);
    this._bindKeyboard();

    if (this.holdToggleEl) {
      this.holdToggleEl.addEventListener('change', () => {
        this.holdThrottle = this.holdToggleEl.checked;
        if (!this.holdThrottle && this.activeDrag !== 'throttle') {
          this.values.throttle = 0;
        }
      });
    }
  }

  _bindPedal(name, el) {
    if (!el) return;
    const track = el.querySelector('.pedal-track');

    const updateFromClientY = (clientY) => {
      const rect = track.getBoundingClientRect();
      // Dragging DOWN or pressing deeper into the pedal increases travel (0% at top -> 100% at bottom)
      // Also allow dragging UP from bottom? Let's make intuitive vertical travel:
      // Bottom of pedal = 0% (rest) or Top = 100%? Actually, like a fader/throttle slider,
      // dragging UP = more gas (100% at top, 0% at bottom) feels super natural on screen AND matches the fill bar rising!
      const frac = 1 - (clientY - rect.top) / rect.height;
      this.values[name] = Math.max(0, Math.min(1, frac));
    };

    const onPointerDown = (e) => {
      e.preventDefault();
      this.onUserInteract();
      this.activeDrag = name;
      el.setPointerCapture(e.pointerId);
      el.classList.add('active');
      updateFromClientY(e.clientY);
    };

    const onPointerMove = (e) => {
      if (this.activeDrag !== name) return;
      updateFromClientY(e.clientY);
    };

    const onPointerUp = (e) => {
      if (this.activeDrag !== name) return;
      this.activeDrag = null;
      el.classList.remove('active');
      if (el.hasPointerCapture(e.pointerId)) {
        el.releasePointerCapture(e.pointerId);
      }
      if (name !== 'throttle' || !this.holdThrottle) {
        this.values[name] = 0;
      }
    };

    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onPointerUp);
    el.addEventListener('pointercancel', onPointerUp);

    // Mouse wheel fine analog adjustment
    el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.onUserInteract();
        const delta = e.deltaY < 0 ? 0.04 : -0.04;
        this.values[name] = Math.max(0, Math.min(1, this.values[name] + delta));
        // If user scrolls throttle up, auto-enable Hold mode so it doesn't snap away immediately
        if (name === 'throttle' && this.values.throttle > 0 && !this.holdThrottle) {
          this.holdThrottle = true;
          if (this.holdToggleEl) this.holdToggleEl.checked = true;
        }
      },
      { passive: false }
    );
  }

  _bindKeyboard() {
    window.addEventListener('keydown', (e) => {
      if (!isDrivingKey(e)) return;
      const typesIntoSelect = e.target.tagName === 'SELECT' && /^(Key|Digit)/.test(e.code);
      if (e.code === 'Space' || e.code.startsWith('Arrow') || typesIntoSelect) {
        e.preventDefault(); // no page scrolling, and no letters changing a focused <select>
      }
      this.keys.add(e.code);
      if (['KeyW', 'ArrowUp', 'Space', 'KeyS', 'ArrowDown', 'KeyC'].includes(e.code)) {
        this.onUserInteract();
      }
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
    });
  }

  step(dt, physics) {
    // Skip overriding pedals during automated dyno pull or AI track driving
    if (physics.demoPullActive || physics.trackDriverActive) {
      this._renderPedalUI('clutch', physics.clutch);
      this._renderPedalUI('brake', physics.brake);
      this._renderPedalUI('throttle', physics.throttle);
      return;
    }

    // Progressive keyboard analog ramp
    const gasKey = this.keys.has('KeyW') || this.keys.has('ArrowUp') || this.keys.has('Space');
    const brakeKey = this.keys.has('KeyS') || this.keys.has('ArrowDown');
    const clutchKey = this.keys.has('KeyC') || this.keys.has('ShiftLeft');

    if (this.activeDrag !== 'throttle') {
      if (gasKey) {
        this.values.throttle = Math.min(1, this.values.throttle + dt * 5.2);
      } else if (!this.holdThrottle) {
        this.values.throttle = Math.max(0, this.values.throttle - dt * 8.5);
      }
    }

    if (this.activeDrag !== 'brake') {
      if (brakeKey) {
        this.values.brake = Math.min(1, this.values.brake + dt * 5.0);
      } else {
        this.values.brake = Math.max(0, this.values.brake - dt * 8.5);
      }
    }

    if (this.activeDrag !== 'clutch') {
      if (clutchKey) {
        this.values.clutch = Math.min(1, this.values.clutch + dt * 5.5);
      } else {
        this.values.clutch = Math.max(0, this.values.clutch - dt * 6.5);
      }
    }

    // Poll Gamepad API if any controller / racing pedal set is connected
    let gpThrottle = 0;
    let gpBrake = 0;
    let gpClutch = 0;
    const gamepads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gp of gamepads) {
      if (!gp) continue;
      // Standard Gamepad triggers: button 7 = RT (gas), button 6 = LT (brake), button 4 = LB (clutch)
      if (gp.buttons[7]) gpThrottle = Math.max(gpThrottle, gp.buttons[7].value);
      if (gp.buttons[6]) gpBrake = Math.max(gpBrake, gp.buttons[6].value);
      if (gp.buttons[4]) gpClutch = Math.max(gpClutch, gp.buttons[4].value);
    }

    physics.throttle = Math.max(this.values.throttle, gpThrottle);
    physics.brake = Math.max(this.values.brake, gpBrake);
    physics.clutch = Math.max(this.values.clutch, gpClutch);

    this._renderPedalUI('clutch', physics.clutch);
    this._renderPedalUI('brake', physics.brake);
    this._renderPedalUI('throttle', physics.throttle);
  }

  reset() {
    this.values.clutch = 0;
    this.values.brake = 0;
    this.values.throttle = 0;
    this.holdThrottle = false;
    this.activeDrag = null;
    if (this.holdToggleEl) this.holdToggleEl.checked = false;
    this._renderPedalUI('clutch', 0);
    this._renderPedalUI('brake', 0);
    this._renderPedalUI('throttle', 0);
  }

  _renderPedalUI(name, value) {
    const el = this.els[name];
    if (!el) return;
    const pct = Math.round(value * 100);
    const fill = el.querySelector('.pedal-fill');
    const pad = el.querySelector('.pedal-pad');
    const readout = el.querySelector('.pedal-pct');
    if (fill) fill.style.height = `${pct}%`;
    if (pad) {
      // Visual pedal depression + travel
      const tilt = value * 18;
      const scale = 1 - value * 0.05;
      pad.style.transform = `perspective(240px) rotateX(${tilt}deg) scale(${scale})`;
    }
    if (readout) readout.textContent = `${pct}%`;
  }
}
