import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openBrowser, startEngine, waitForText, text, percent, gear, fingers } from './harness.mjs';

let browser;
before(async () => (browser = await openBrowser()));
after(() => browser.close());

test('each finger holds its own pedal, and shifting works with a finger on the gas', async () => {
  const { page } = await browser.open({ device: 'iPhone 13' });
  await startEngine(page);
  await page.locator('.controls-row').evaluate((el) => el.scrollIntoView());
  const touch = await fingers(page);
  await touch.put('right', '#throttlePedal');
  await page.waitForFunction(() => parseInt(document.querySelector('#throttlePedal .pedal-pct').textContent, 10) > 50);
  await touch.put('left', '#brakePedal');
  await page.waitForFunction(() => parseInt(document.querySelector('#brakePedal .pedal-pct').textContent, 10) > 50);
  assert.ok((await percent(page, 'throttle')) > 50, 'the gas stays on');
  await touch.lift('left');
  await page.waitForFunction(() => document.querySelector('#brakePedal .pedal-pct').textContent === '0%');
  assert.ok((await percent(page, 'throttle')) > 50, 'and after the brake is released');

  await touch.put('left', '#shiftUpBtn', 0.5);
  await page.waitForFunction(() => document.querySelector('.gear-btn.active').dataset.gear === '1');
  await touch.lift('left');
  await touch.lift('right');
  await page.waitForFunction(() => document.querySelector('#throttlePedal .pedal-pct').textContent === '0%');
  assert.equal(await page.locator('.pedal-unit.active').count(), 0);
});

test('one press shifts one gear, with the mouse and from the keyboard', async () => {
  const { page } = await browser.open();
  await startEngine(page);
  await page.locator('#shiftUpBtn').click();
  await page.waitForTimeout(1200);
  assert.equal(await gear(page), '1');
  await page.locator('.gear-btn[data-gear="0"]').focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('.gear-btn.active').dataset.gear === '0');
});

for (const file of ['gas_sim.wasm', 'sim-worklet.js', 'dyno-worker.js']) {
  test(`a failed load of ${file} says so, and trying again starts the engine`, async () => {
    browser.missing.add(file);
    const { page } = await browser.open();
    await page.locator('#ignitionBtn').click();
    await page.locator('#loadError').waitFor();
    assert.match(await text(page, 'loadErrorText'), /could not load/);
    assert.equal(await text(page, 'ignitionLabel'), 'START ENGINE');
    browser.missing.delete(file);
    await page.locator('#loadRetryBtn').click();
    await waitForText(page, 'ignitionLabel', 'STOP ENGINE');
    assert.ok(await page.locator('#loadError').isHidden());
  });
}

test('with the engine off, Blip and Dyno Pull start it, and switching off ends a pull', async () => {
  const { page } = await browser.open();
  await startEngine(page);
  await page.locator('#ignitionBtn').click();
  await waitForText(page, 'ignitionLabel', 'START ENGINE');
  await page.locator('#blipBtn').click();
  await waitForText(page, 'ignitionLabel', 'STOP ENGINE');

  await page.locator('#ignitionBtn').click();
  await waitForText(page, 'ignitionLabel', 'START ENGINE');
  await page.locator('#demoPullBtn').click();
  await waitForText(page, 'ignitionLabel', 'STOP ENGINE');
  assert.equal(await text(page, 'demoPullBtn'), 'Stop Pull');
  await page.locator('#ignitionBtn').click();
  await waitForText(page, 'demoPullBtn', 'Dyno Pull 1→4');
  await page.waitForFunction(() => document.querySelector('#throttlePedal .pedal-pct').textContent === '0%');

  await page.locator('#demoPullBtn').click();
  await waitForText(page, 'demoPullBtn', 'Stop Pull');
  await page.keyboard.press('KeyE');
  await waitForText(page, 'demoPullBtn', 'Dyno Pull 1→4');
});

test('changing gear or switching the engine off ends a flyby', async () => {
  const { page } = await browser.open();
  await startEngine(page);
  for (const end of [() => page.keyboard.press('KeyE'), () => page.locator('#ignitionBtn').click()]) {
    await page.locator('#flybyBtn').click();
    await waitForText(page, 'flybyBtn', 'Stop Flyby');
    await end();
    await waitForText(page, 'flybyBtn', 'Flyby');
  }
});

test('scrolling over a pedal scrolls the page, and the wheel works on a clicked pedal', async () => {
  const { page } = await browser.open();
  await page.evaluate(() => scrollTo(0, 9999));
  const box = await page.locator('#throttlePedal').boundingBox();
  await page.mouse.move(box.x + box.width / 2, 320);
  for (let i = 0; i < 25; i++) {
    await page.mouse.wheel(0, -120);
    await page.waitForTimeout(40);
  }
  await page.waitForFunction(() => scrollY === 0);
  assert.equal(await percent(page, 'throttle'), 0);
  assert.equal(await text(page, 'ignitionLabel'), 'START ENGINE');

  await page.locator('#throttlePedal').click({ position: { x: 40, y: 140 } });
  await page.mouse.wheel(0, -120);
  await page.waitForFunction(() => document.getElementById('holdThrottleToggle').checked);
});

test('another car starts with its own tuning', async () => {
  const { page } = await browser.open();
  await page.locator('#afrSlider').fill('17');
  await page.locator('#autoTimingToggle').uncheck();
  await page.reload();
  assert.equal(await text(page, 'afrVal'), '17.0 : 1');
  assert.equal(await text(page, 'timingVal'), '22° BTDC');
  await page.locator('.engine-card').nth(3).click();
  assert.equal(await text(page, 'afrVal'), '13.2 : 1');
  assert.equal(await text(page, 'timingVal'), 'AUTO');
});

test('a sound the browser paused can be resumed', async () => {
  const { page } = await browser.open();
  await page.evaluate(() => {
    window.AudioContext = class extends AudioContext {
      constructor(options) {
        super(options);
        window.audio = this;
      }
    };
  });
  await startEngine(page);
  await page.evaluate(() => window.audio.suspend());
  await page.locator('#loadError').waitFor();
  await page.locator('#loadRetryBtn').click();
  await page.waitForFunction(() => window.audio.state === 'running');
  await page.locator('#loadError').waitFor({ state: 'hidden' });
});
