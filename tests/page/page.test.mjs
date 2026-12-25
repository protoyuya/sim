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
  await waitForText(page, 'demoPullBtn', 'Dyno Pull');
  await page.waitForFunction(() => document.querySelector('#throttlePedal .pedal-pct').textContent === '0%');

  await page.locator('#demoPullBtn').click();
  await waitForText(page, 'demoPullBtn', 'Stop Pull');
  await page.keyboard.press('KeyE');
  await waitForText(page, 'demoPullBtn', 'Dyno Pull');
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

test('the timer says when the tune is not stock, and can put it back', async () => {
  const { page } = await browser.open();
  assert.ok(await page.locator('#tuneNote').isHidden());
  await page.locator('#afrSlider').fill('17');
  await page.reload();
  assert.ok(await page.locator('#tuneNote').isVisible());
  await page.locator('#stockTuneBtn').click();
  assert.ok(await page.locator('#tuneNote').isHidden());
  assert.equal(await text(page, 'afrVal'), '13.2 : 1');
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

for (const device of ['iPhone 13', 'iPhone 13 landscape', 'iPhone SE', 'iPhone SE landscape']) {
  test(`${device}: gauges, shifters and pedals share one screen`, async () => {
    const { page } = await browser.open({ device });
    await page.locator('#startCover').tap();
    await page.locator('#startCover').waitFor({ state: 'hidden' });
    const layout = () => page.evaluate(() => {
      const boxes = Object.fromEntries(
        ['tachCanvas', 'shiftLights', 'carBtn', 'muteBtn', 'ignitionBtn', 'listenerSelect', 'demoPullBtn', 'flybyBtn', 'shiftDownBtn', 'shiftUpBtn', 'clutchPedal', 'brakePedal', 'throttlePedal', 'tabBar']
          .map((id) => [id, document.getElementById(id)])
          .filter(([, el]) => el.offsetParent !== null || el.id === 'tabBar')
          .map(([id, el]) => [id, el.getBoundingClientRect().toJSON()])
      );
      return { boxes, width: innerWidth, height: innerHeight, scroll: document.documentElement.scrollHeight };
    });
    for (const manual of [false, true]) {
      if (manual) await page.evaluate(() => document.getElementById('autoClutchToggle').click());
      const { boxes, width, height, scroll } = await layout();
      assert.equal('clutchPedal' in boxes, manual);
      assert.ok(scroll <= height, 'nothing to scroll');
      const all = Object.entries(boxes);
      for (const [id, box] of all) {
        assert.ok(box.left >= 0 && box.top >= 0 && box.right <= width && box.bottom <= height, `${id} is on the screen`);
        if (!['shiftLights', 'tabBar'].includes(id)) assert.ok(box.height >= 44, `${id} is ${box.height} px tall`);
        for (const [other, b] of all) {
          if ([id, other].includes('tachCanvas') && [id, other].some((x) => ['demoPullBtn', 'flybyBtn'].includes(x))) continue; // round gauge, free corners
          const apart = id === other || box.right <= b.left + 1 || b.right <= box.left + 1 || box.bottom <= b.top + 1 || b.bottom <= box.top + 1;
          assert.ok(apart, `${id} covers ${other}`);
        }
      }
    }
  });
}

test('phone tabs show one part of the page each, and choosing a car goes back to driving', async () => {
  const { page } = await browser.open({ device: 'iPhone 13' });
  const shown = { car: '#enginePresetGrid', tune: '#mufflerSelect', engine: '#cutawayCanvas', data: '#dynoCanvas', drive: '#throttlePedal' };
  await page.locator('#startCover').tap();
  await page.locator('#startCover').waitFor({ state: 'hidden' });
  for (const [view, selector] of Object.entries(shown)) {
    await page.locator(`#tabBar [data-view="${view}"]`).tap();
    for (const other of Object.values(shown)) {
      assert.equal(await page.locator(other).isVisible(), other === selector, `${other} on ${view}`);
    }
  }
  await page.locator('#carBtn').tap();
  await page.locator('.engine-card[data-engine-id="jz2_gte"]').tap();
  assert.ok(await page.locator('#throttlePedal').isVisible());
  assert.equal(await text(page, 'carBtnName'), 'Toyota Supra');
});

test('swiping up past a slider scrolls the page and leaves the slider alone', async () => {
  const { page } = await browser.open({ device: 'iPhone 13' });
  await page.locator('#tabBar [data-view="tune"]').tap();
  const slider = page.locator('#runnerLenSlider');
  await slider.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const box = await slider.boundingBox();
  const from = await page.evaluate(() => scrollY);
  const cdp = await page.context().newCDPSession(page);
  const x = box.x + 40;
  const y = box.y + box.height / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= 12; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + i, y: y - i * 12 }] });
    await page.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(100);
  assert.ok((await page.evaluate(() => scrollY)) > from + 50, 'the page scrolled');
  assert.equal(await slider.inputValue(), '100');
});

test('the engine view plays on its phone tab, and a tap picks another cylinder', async () => {
  const { page } = await browser.open({ device: 'iPhone 13' });
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.locator('#startCover').tap();
  await page.locator('#startCover').waitFor({ state: 'hidden' });
  await page.locator('#tabBar [data-view="engine"]').tap();
  await page.waitForFunction(() => /^\d+x slower$/.test(document.getElementById('cutawayRate').textContent));
  const picture = () => page.locator('#cutawayCanvas').evaluate((el) => el.toDataURL());
  const before = await picture();
  await page.waitForTimeout(300);
  assert.notEqual(await picture(), before, 'it moves');

  // A pixel in the colour of the frame, on the left edge of the second cylinder. Each pixel is judged alone, because
  // the piston passes there too.
  const canvas = page.locator('#cutawayCanvas');
  const { width, height } = await canvas.boundingBox();
  const framed = ([x, y]) => {
    const el = document.getElementById('cutawayCanvas');
    const scale = el.width / el.clientWidth;
    const { data } = el.getContext('2d').getImageData(x * scale - 6, y * scale, 12, 1);
    for (let i = 0; i < data.length; i += 4) if (data[i] > 240 && data[i + 1] < 110 && data[i + 2] < 60) return true;
    return false;
  };
  const edge = [8 + (width - 16 - 35) / 6 + 7, height - 50];
  assert.equal(await page.evaluate(framed, edge), false);
  await canvas.tap({ position: { x: 90, y: height - 50 } });
  await page.waitForFunction(framed, edge, { timeout: 10000 }); // the second cylinder is chosen
  assert.deepEqual(errors, []);
});
