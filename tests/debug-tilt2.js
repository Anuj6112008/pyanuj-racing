/* Debug: permission result + pad pointer behavior on controller page. */
const { chromium } = require('playwright');
const BASE = 'http://localhost:3000';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch({
    args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader']
  });
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__PYANUJ__, null, { timeout: 30000 });
  await sleep(1000);
  await page.click('#menu [data-action="pair"]');
  await sleep(800);
  const pin = await page.evaluate(() => window.__PYANUJ__.pairingPin);

  const ctrl = await ctx.newPage();
  ctrl.on('console', (m) => console.log('[' + m.type() + ']', m.text()));
  ctrl.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
  await ctrl.goto(BASE + '/controller?pin=' + pin, { waitUntil: 'domcontentloaded' });
  await sleep(1200);
  await ctrl.click('#btn-motion');
  await sleep(600);

  const perm = await ctrl.evaluate(async () => {
    let direct = 'n/a';
    if (typeof DeviceOrientationEvent.requestPermission === 'function') {
      try { direct = await DeviceOrientationEvent.requestPermission(); }
      catch (e) { direct = 'threw: ' + e.message; }
    }
    return {
      direct,
      label: document.getElementById('st-motion').textContent,
      btn: document.getElementById('btn-motion').textContent,
      toast: document.getElementById('ctrl-toast') ? document.getElementById('ctrl-toast').textContent : 'n/a'
    };
  });
  console.log('permission probe:', JSON.stringify(perm));

  // pad behavior probe
  const pad = await ctrl.evaluate(async () => {
    const el = document.getElementById('pad-left');
    const opts = { pointerId: 7, pointerType: 'touch', bubbles: true, clientX: 10, clientY: 10, buttons: 1 };
    const down = () => el.dispatchEvent(new PointerEvent('pointerdown', opts));
    const up = () => el.dispatchEvent(new PointerEvent('pointerup', opts));
    const read = () => document.getElementById('tilt-readout').textContent;
    const r0 = read();
    down();
    await new Promise((r) => setTimeout(r, 150));
    const pressed = el.classList.contains('pressed');
    const r1 = read();
    await new Promise((r) => setTimeout(r, 900));
    const r2 = read();
    up();
    await new Promise((r) => setTimeout(r, 400));
    const r3 = read();
    return { r0, pressed, r1, r2, r3 };
  });
  console.log('pad probe:', JSON.stringify(pad));

  // is updateSteering writing at all? watch readout text over time while moving pad
  const churn = await ctrl.evaluate(async () => {
    const el = document.getElementById('pad-right');
    const opts = { pointerId: 9, pointerType: 'touch', bubbles: true, clientX: 50, clientY: 10, buttons: 1 };
    el.dispatchEvent(new PointerEvent('pointerdown', opts));
    const samples = [];
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => setTimeout(r, 300));
      samples.push(document.getElementById('tilt-readout').textContent);
    }
    el.dispatchEvent(new PointerEvent('pointerup', opts));
    return samples;
  });
  console.log('churn samples:', JSON.stringify(churn));

  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
