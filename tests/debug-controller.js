/* Debug: controller pairing + tilt pipeline, and disconnect reset timing. */
const { chromium } = require('playwright');

const BASE = 'http://localhost:3000';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch({
    args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader']
  });
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR game:', e.message));

  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__PYANUJ__, null, { timeout: 30000 });
  await sleep(1500);

  // pairing + simulated controller disconnect
  await page.click('#menu [data-action="pair"]');
  await sleep(1000);
  const pin = await page.evaluate(() => window.__PYANUJ__.pairingPin);
  console.log('pin =', pin);

  const pairRes = await page.evaluate(async (p) => {
    const s = window.__testCtrl = window.io();
    await new Promise((res) => { if (s.connected) res(); else s.on('connect', res); });
    return await new Promise((res) => s.emit('controller_hello', { pin: p }, res));
  }, pin);
  console.log('pair =', JSON.stringify(pairRes));

  await page.evaluate(() => {
    window.__testCtrl.emit('control', { steering: 0, throttle: 1, brake: 0, nitro: false, handbrake: false });
    window.__testCtrl.disconnect();
  });
  for (const t of [300, 700, 1000, 1300, 2000]) {
    await sleep(t === 300 ? 300 : 300);
    const s = await page.evaluate(() => ({
      active: window.__PYANUJ__.controller,
      remote: window.__PYANUJ__.remote
    }));
    console.log(`  t~${t}: active=${s.active} remote=${s.remote ? JSON.stringify(s.remote) : 'null'}`);
  }

  // ---- controller page tilt ----
  const ctrl = await ctx.newPage();
  ctrl.on('pageerror', (e) => console.log('PAGEERROR ctrl:', e.message));
  await ctrl.goto(BASE + '/controller?pin=' + pin, { waitUntil: 'domcontentloaded' });
  await sleep(1500);
  console.log('pair-status:', await ctrl.textContent('#pair-status').catch(() => '?'));
  console.log('pad visible:', await ctrl.locator('#pad-screen').isVisible().catch(() => false));
  console.log('btn-motion visible:', await ctrl.locator('#btn-motion').isVisible().catch(() => false));

  const clickRes = await ctrl.evaluate(() => {
    const b = document.getElementById('btn-motion');
    if (!b) return 'no button';
    b.click();
    return 'clicked';
  });
  console.log('motion click:', clickRes);
  await sleep(300);

  const preState = await ctrl.evaluate(() => ({
    readout: document.getElementById('tilt-readout').textContent,
    raf: window.__rafCount || 'n/a'
  }));
  console.log('pre-dispatch:', JSON.stringify(preState));

  const post = await ctrl.evaluate(async () => {
    window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { gamma: 5, beta: 60 }));
    await new Promise((r) => setTimeout(r, 500));
    window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { gamma: 22, beta: 60 }));
    await new Promise((r) => setTimeout(r, 900));
    return {
      readout: document.getElementById('tilt-readout').textContent,
      hidden: document.hidden,
      visibility: document.visibilityState
    };
  });
  console.log('post-dispatch:', JSON.stringify(post));

  // count rAF frames over 1s on the controller page
  const frames = await ctrl.evaluate(() => new Promise((res) => {
    let n = 0;
    const t0 = performance.now();
    function tick() {
      n++;
      if (performance.now() - t0 < 1000) requestAnimationFrame(tick);
      else res({ frames: n, hidden: document.hidden });
    }
    requestAnimationFrame(tick);
  }));
  console.log('rAF on controller page:', JSON.stringify(frames));

  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
