// Opens the real page in Chromium, served from this folder.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname } from 'node:path';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const ROOT = new URL('../../', import.meta.url);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.wav': 'audio/wav' };

export async function openBrowser() {
  const missing = new Set(); // file names that fail to load, whoever asks
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    if (missing.has(path.split('/').at(-1))) return res.writeHead(404).end();
    try {
      const body = await readFile(new URL(`.${path === '/' ? '/index.html' : path}`, ROOT));
      res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'text/html' }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });

  return {
    missing,
    async open({ device, ...options } = {}) {
      const context = await browser.newContext(device ? devices[device] : { viewport: { width: 1280, height: 640 }, ...options });
      const page = await context.newPage();
      await page.goto(url);
      return { page };
    },
    async close() {
      await browser.close();
      server.close();
    },
  };
}

export const text = (page, id) => page.locator(`#${id}`).textContent();
export const percent = async (page, pedal) => parseInt(await page.locator(`#${pedal}Pedal .pedal-pct`).textContent(), 10);
export const gear = (page) => page.locator('.gear-btn.active, .gear-btn.active-rev').getAttribute('data-gear');

export async function waitForText(page, id, wanted, timeout = 30000) {
  await page.waitForFunction(([i, t]) => document.getElementById(i).textContent === t, [id, wanted], { timeout });
}

export async function startEngine(page) {
  await page.locator('#ignitionBtn').click();
  await waitForText(page, 'ignitionLabel', 'STOP ENGINE');
}

// Real fingers. put('gas', x, y) lands or moves one, lift('gas') takes it away.
export async function fingers(page) {
  const cdp = await page.context().newCDPSession(page);
  const down = new Map();
  const ids = new Map();
  const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  return {
    async put(name, selector, depth = 0.7) {
      const box = await page.locator(selector).boundingBox();
      const isNew = !down.has(name);
      if (!ids.has(name)) ids.set(name, ids.size + 1);
      down.set(name, { x: box.x + box.width / 2, y: box.y + box.height * (1 - depth), id: ids.get(name) });
      await send(isNew ? 'touchStart' : 'touchMove', [...down.values()]);
    },
    async lift(name) {
      await send('touchEnd', [down.get(name)]);
      down.delete(name);
    },
  };
}
