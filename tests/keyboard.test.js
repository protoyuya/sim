import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isDrivingKey } from '../js/ui/keyboard.js';

const press = (code, tagName, type, modifiers = {}) => isDrivingKey({ code, target: { tagName, type }, ...modifiers });

test('driving keys work while a slider, checkbox or select has focus', () => {
  for (const code of ['KeyW', 'KeyS', 'KeyC', 'KeyE', 'KeyQ', 'Digit3']) {
    assert.ok(press(code, 'BODY'));
    assert.ok(press(code, 'INPUT', 'range'));
    assert.ok(press(code, 'INPUT', 'checkbox'));
    assert.ok(press(code, 'SELECT'));
  }
});

test('focused controls keep the keys that operate them', () => {
  assert.ok(!press('ArrowRight', 'INPUT', 'range'));
  assert.ok(!press('Space', 'INPUT', 'checkbox'));
  assert.ok(!press('ArrowDown', 'SELECT'));
  assert.ok(!press('Space', 'SELECT'));
  assert.ok(!press('KeyW', 'INPUT', 'text'));
});

test('browser shortcuts do not drive the car', () => {
  assert.ok(!press('KeyR', 'BODY', undefined, { ctrlKey: true }));
  assert.ok(!press('KeyC', 'BODY', undefined, { metaKey: true }));
});
