// Decides whether a key press should drive the car or belongs to the focused form control

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'number', 'email', 'password', 'tel', 'url']);
const ARROW_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

export function isDrivingKey(e) {
  // Browser shortcuts (Ctrl+R, Cmd+C...). macOS also drops keyup while Cmd is held, which would stick a pedal.
  if (e.ctrlKey || e.metaKey || e.altKey) return false;

  const tag = e.target.tagName;
  if (tag === 'TEXTAREA') return false;
  if (tag === 'SELECT') return !ARROW_KEYS.includes(e.code) && e.code !== 'Space';
  if (tag === 'INPUT') {
    if (TEXT_INPUT_TYPES.has(e.target.type)) return false;
    if (e.target.type === 'range') return !ARROW_KEYS.includes(e.code);
    if (e.target.type === 'checkbox') return e.code !== 'Space';
  }
  return true;
}

// After a mouse or touch change, hand every key back to the car.
// Keyboard users keep focus so they can go on adjusting the control.
export function releaseFocusAfterPointerChange() {
  let lastInputWasPointer = false;
  window.addEventListener('pointerdown', () => (lastInputWasPointer = true), true);
  window.addEventListener('keydown', () => (lastInputWasPointer = false), true);
  window.addEventListener('change', (e) => {
    if (lastInputWasPointer && e.target.matches('input, select')) e.target.blur();
  });
}
