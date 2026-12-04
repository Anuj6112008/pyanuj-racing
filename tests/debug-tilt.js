/* Debug: why does tilt stay 0 on the controller page? */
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
  await sleep(1200);
  await page.click('#menu [data-action="pair"]');
  await sleep(900);
  const pin = await page.evaluate(() => window.__PYANUJ__.pairingPin);

  const ctrl = await ctx.newPage();
  ctrl.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
  ctrl.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE:', m.text()); });
  await ctrl.goto(BASE + '/controller?pin=' + pin, { waitUntil: 'domcontentloaded' });
  await sleep(1200);

  console.log('DeviceOrientationEvent defined:', await ctrl.evaluate(() => typeof window.DeviceOrientationEvent));
  console.log('requestPermission type:', await ctrl.evaluate(() =>
    typeof (window.DeviceOrientationEvent && window.DeviceOrientationEvent.requestPermission)));
  console.log('motion label before:', await ctrl.textContent('#st-motion').catch(() => '?'));
  console.log('readout before:', await ctrl.textContent('#tilt-readout'));

  // click motion the way Playwright does (trusted click)
  await ctrl.click('#btn-motion');
  await sleep(400);
  console.log('motion label after click:', await ctrl.textContent('#st-motion').catch(() => '?'));
  console.log('btn text after click:', await ctrl.textContent('#btn-motion'));

  // attach our own listener to confirm events are dispatched at all
  const seen = await ctrl.evaluate(async () => {
    const got = [];
    const h = (e) => got.push({ g: e.gamma, b: e.beta });
    window.addEventListener('deviceorientation', h);
    window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { gamma: 5, beta: 60 }));
    await new Promise((r) => setTimeout(r, 300));
    window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { gamma: 22, beta: 60 }));
    await new Promise((r) => setTimeout(r, 900));
    window.removeEventListener('deviceorientation', h);
    return {
      got,
      readout: document.getElementById('tilt-readout').textContent,
      marker: document.getElementById('steer-marker') ? document.getElementById('steer-marker').style.left : 'n/a'
    };
  });
  console.log('events seen:', JSON.stringify(seen));

  // does updateSteering run at all? force pad-left target and watch readout
  const padTest = await ctrl.evaluate(async () => {
    const el = document.getElementById('pad-left') || document.querySelector('[data-pad="left"]');
    if (!el) return 'no pad-left element';
    const opts = { pointerId: 1, pointerType: 'touch', bubbles: true, clientX: 10, clientY: 10 };
    el.dispatchEvent(new PointerEvent('pointerdown', opts));
    await new Promise((r) => setTimeout(r, 700));
    const during = document.getElementById('tilt-readout').textContent;
    el.dispatchEvent(new PointerEvent('pointerup', opts));
    await new Promise((r) => setTimeout(r, 300));
    return { during, after: document.getElementById('tilt-readout').textContent };
  });
  console.log('pad-left test:', JSON.stringify(padTest));

  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
