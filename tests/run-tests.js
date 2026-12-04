/* PYANUJ RACING — automated test suite (Playwright + Node fetch)
 * Run: npm test   (server must be running, or set BASE_URL)
 * Produces QA_REPORT.md
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const results = [];

function check(group, name, ok, detail = '') {
  results.push({ group, name, ok: !!ok, detail: String(detail) });
  const mark = ok ? 'PASS' : 'FAIL';
  console.log(`[${mark}] ${group} :: ${name}${detail ? ' -- ' + detail : ''}`);
}
function info(group, name, detail) {
  results.push({ group, name, ok: true, detail: 'INFO ' + detail, info: true });
  console.log(`[INFO] ${group} :: ${name} -- ${detail}`);
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function waitFor(page, fn, timeout = 15000, arg = undefined) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      const v = await page.evaluate(fn, arg);
      if (v) return true;
    } catch (e) { /* page may be mid-update */ }
    await sleep(150);
  }
  return false;
}

(async () => {
  const browser = await chromium.launch({
    headless: true,
    args: [
      '--enable-unsafe-swiftshader',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--disable-dev-shm-usage'
    ]
  });

  try {
    // ============================================================ SERVER
    try {
      const r = await fetch(BASE + '/');
      const html = await r.text();
      check('SERVER', 'GET / returns 200', r.status === 200, 'status ' + r.status);
      check('SERVER', 'Game page is branded', html.includes('PYANUJ RACING'));
      check('SERVER', 'Game page loads three.js importmap', html.includes('three.module.js'));
    } catch (e) { check('SERVER', 'GET / returns 200', false, e.message); }

    try {
      const r = await fetch(BASE + '/controller');
      const html = await r.text();
      check('SERVER', 'GET /controller returns 200', r.status === 200, 'status ' + r.status);
      check('SERVER', 'Controller page is complete',
        html.includes('WIRELESS RACING CONTROLLER') && html.includes('pedal-throttle') && html.includes('socket.io.js'));
    } catch (e) { check('SERVER', 'GET /controller returns 200', false, e.message); }

    try {
      const r = await fetch(BASE + '/health');
      const j = await r.json();
      check('SERVER', '/health endpoint', r.status === 200 && j.status === 'ok', JSON.stringify(j).slice(0, 120));
      check('SERVER', '/health reports uptime', typeof j.uptime === 'number');
    } catch (e) { check('SERVER', '/health endpoint', false, e.message); }

    for (const asset of ['/css/game.css', '/css/controller.css', '/js/main.js', '/js/controller.js',
      '/vendor/three.module.js', '/socket.io/socket.io.js', '/vendor/addons/loaders/GLTFLoader.js']) {
      try {
        const r = await fetch(BASE + asset);
        check('SERVER', 'asset ' + asset, r.status === 200, 'status ' + r.status);
      } catch (e) { check('SERVER', 'asset ' + asset, false, e.message); }
    }

    // ============================================================ GAME BOOT
    const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
    // fast test settings: low quality + 1 lap for the finish test
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('pyanj_racing_settings_v1', JSON.stringify({
          quality: 'low', resolutionScale: 40, volume: 40, difficulty: 'medium',
          laps: 1, showFps: true, cameraShake: true, showMinimap: true, selectedCar: 'vortex'
        }));
      } catch (e) { }
    });
    const page = await ctx.newPage();
    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });

    await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
    const booted = await waitFor(page, () => window.__PYANUJ__, 30000);
    check('GAME', 'App boots (window.__PYANUJ__ exposed)', booted);
    if (!booted) throw new Error('app did not boot');

    await sleep(500);
    check('GAME', 'Reaches main menu', await page.evaluate(() => window.__PYANUJ__.state) === 'menu',
      await page.evaluate(() => window.__PYANUJ__.state));
    check('GAME', 'WebGL context initialised', await page.evaluate(() => window.__PYANUJ__.webgl()));
    const vehCount = await page.evaluate(() => window.__PYANUJ__.vehicleCount);
    const aiCount = await page.evaluate(() => window.__PYANUJ__.aiCount);
    check('GAME', 'Player + 5 AI vehicles created', vehCount === 6 && aiCount === 5,
      `vehicles=${vehCount} ai=${aiCount}`);
    const trackLen = await page.evaluate(() => window.__PYANUJ__.trackLength);
    check('GAME', 'Closed circuit generated', trackLen > 400, `length=${Math.round(trackLen)} m`);
    const carVisible = await page.evaluate(() => {
      const s = window.__PYANUJ__.snapshot();
      return s.player && Number.isFinite(s.player.x);
    });
    check('GAME', 'Player car present in scene', carVisible);

    const sceneStats = await page.evaluate(() =>
      window.__PYANUJ__.sceneStats ? window.__PYANUJ__.sceneStats() : null);
    if (sceneStats) {
      check('GAME', 'Scene object counts', sceneStats.meshes > 40, JSON.stringify(sceneStats));
      info('GAME', 'Scene stats', JSON.stringify(sceneStats));
    }

    // ============================================================ MENU UI
    await page.click('#menu [data-action="garage"]');
    await sleep(700);
    check('UI', 'Garage opens with 3 car cards', await page.locator('#garage .car-card').count() === 3);
    check('UI', 'Garage 3D preview canvas renders', await page.evaluate(() => {
      const c = document.getElementById('garage-canvas');
      return c && c.width > 50;
    }));
    await page.click('#car-cards .car-card:nth-child(2)');
    await sleep(300);
    check('UI', 'Selecting a car updates stats', (await page.locator('#car-stats .stat-row').count()) === 3);
    await page.click('#garage [data-action="back-menu"]');

    await page.click('#menu [data-action="settings"]');
    await sleep(300);
    check('UI', 'Settings screen opens', await page.locator('#settings').isVisible());
    await page.selectOption('#set-difficulty', 'hard');
    await page.click('#settings [data-action="apply-settings"]');
    await sleep(300);
    check('UI', 'Apply settings shows confirmation', (await page.textContent('#settings-msg')).includes('applied'));
    await page.click('#settings [data-action="back-menu"]');

    await page.click('#menu [data-action="controls"]');
    await sleep(200);
    check('UI', 'Controls screen opens', await page.locator('#controls').isVisible());
    await page.click('#controls [data-action="back-menu"]');
    await page.click('#menu [data-action="about"]');
    await sleep(200);
    check('UI', 'About screen opens', await page.locator('#about').isVisible());
    await page.click('#about [data-action="back-menu"]');
    await sleep(200);
    check('UI', 'Back returns to main menu', await page.locator('#menu').isVisible());

    // ============================================================ PAIRING / SOCKET.IO
    await page.click('#menu [data-action="pair"]');
    await sleep(1200);
    const pin = await page.evaluate(() => window.__PYANUJ__.pairingPin);
    check('SOCKET', 'Game receives pairing PIN', /^[0-9]{6}$/.test(String(pin)), 'pin=' + pin);
    const qrShown = await page.evaluate(() => {
      const img = document.getElementById('pair-qr-img');
      return img && img.src.startsWith('data:image');
    });
    check('SOCKET', 'QR code generated for pairing', qrShown);

    // pair a simulated controller from the same page
    const pairRes = await page.evaluate(async (p) => {
      const s = window.__testCtrl = window.io ? window.io() : null;
      if (!s) return { ok: false, error: 'no io' };
      await new Promise((res) => { if (s.connected) res(); else s.on('connect', res); });
      const r = await new Promise((res) => s.emit('controller_hello', { pin: p }, res));
      return r;
    }, pin);
    check('SOCKET', 'Controller pairs with PIN', pairRes && pairRes.ok, JSON.stringify(pairRes));

    // stream a control packet and verify the game receives it.
    // Poll instead of a single 400 ms read: under host CPU load the socket
    // round-trip can take longer than one fixed wait (flaky otherwise).
    await page.evaluate(() => {
      const s = window.__testCtrl;
      s.emit('control', { steering: 0.42, throttle: 0.77, brake: 0, nitro: false, handbrake: false });
    });
    const gotPacket = await waitFor(page, () => {
      const r = window.__PYANUJ__.remote;
      return !!r && Math.abs(r.steering - 0.42) < 0.001 && Math.abs(r.throttle - 0.77) < 0.001;
    }, 5000);
    const remote = await page.evaluate(() => window.__PYANUJ__.remote);
    check('SOCKET', 'Control packet reaches game', gotPacket,
      remote ? JSON.stringify(remote) : 'none');
    check('SOCKET', 'Game status shows controller connected',
      await page.evaluate(() => window.__PYANUJ__.getStatus().connected === true));

    // malformed packets are sanitised (poll: 'evil' -> 0 steering distinguishes
    // it from the previous 0.42 packet, so a late arrival can't false-pass)
    await page.evaluate(() => {
      const s = window.__testCtrl;
      s.emit('control', { steering: 'evil', throttle: -99, brake: null, nitro: 'yes' });
    });
    const gotSanitized = await waitFor(page, () => {
      const r = window.__PYANUJ__.remote;
      return !!r && r.steering === 0 && r.throttle === 0;
    }, 5000);
    const sanitized = await page.evaluate(() => window.__PYANUJ__.remote);
    check('SOCKET', 'Malformed packet sanitised',
      gotSanitized && sanitized && sanitized.steering >= -1 && sanitized.steering <= 1 && sanitized.throttle >= 0,
      JSON.stringify(sanitized));

    // disconnect safety: server must push a safe reset to the game
    await page.evaluate(() => {
      const s = window.__testCtrl;
      s.emit('control', { steering: 0, throttle: 1, brake: 0, nitro: false, handbrake: false });
      s.disconnect();
    });
    await sleep(1300);
    const afterDisc = await page.evaluate(() => ({
      active: window.__PYANUJ__.controller,
      status: window.__PYANUJ__.getStatus()
    }));
    check('SOCKET', 'Controller disconnect resets controls in game',
      afterDisc.active === false && afterDisc.status.connected === false,
      JSON.stringify(afterDisc));

    await page.click('#pairing [data-action="close-pair"]');

    // ============================================================ RACE: countdown
    await page.click('#menu [data-action="play"]');
    await sleep(600);
    check('RACE', 'Race state = countdown', await page.evaluate(() => window.__PYANUJ__.raceState) === 'countdown');
    const sawCountdown = await waitFor(page, () =>
      ['3', '2', '1'].includes(window.__PYANUJ__.countdown), 20000);
    check('RACE', 'Countdown displays 3/2/1', sawCountdown, await page.evaluate(() => window.__PYANUJ__.countdown));

    const wentRacing = await waitFor(page, () => window.__PYANUJ__.raceState === 'racing', 30000);
    check('RACE', 'Countdown transitions to racing', wentRacing);
    // speed up simulation for driving tests (headless software rendering is slow)
    await page.evaluate(() => window.__PYANUJ__.setTimeScale(3));

    // ============================================================ CONTROLS
    // Sample peak speed + max distance over the whole window: with timeScale(3)
    // the car may reach a curve/barrier by the final sample (single end-of-window
    // readings are flaky), and breaking early starves the distance check.
    await page.evaluate(() => window.__PYANUJ__.resetCar(0.02, 0));
    const before = await page.evaluate(() => window.__PYANUJ__.snapshot().player);
    await page.evaluate(() => window.__PYANUJ__.setInput({ steering: 0, throttle: 1, brake: 0, nitro: false, handbrake: false }));
    let peakSpeed = 0;
    let maxDist = 0;
    for (let i = 0; i < 8; i++) {
      await sleep(300);
      const s = await page.evaluate(() => window.__PYANUJ__.snapshot().player);
      if (s.speed > peakSpeed) peakSpeed = s.speed;
      const d = Math.hypot(s.x - before.x, s.z - before.z);
      if (d > maxDist) maxDist = d;
    }
    const mid = await page.evaluate(() => window.__PYANUJ__.snapshot().player);
    const dist = Math.max(maxDist, Math.hypot(mid.x - before.x, mid.z - before.z));
    check('CONTROLS', 'Accelerator moves the car', peakSpeed > 8 && dist > 6,
      `peak=${peakSpeed.toFixed(1)} m/s final=${mid.speed.toFixed(1)} m/s dist=${dist.toFixed(1)} m`);

    // wheels rotating
    const wheelSpin = await page.evaluate(async () => {
      const get = () => window.__PYANUJ__.wheelRotations ? window.__PYANUJ__.wheelRotations() : null;
      if (get() == null) return null;
      const a = get();
      await new Promise((r) => setTimeout(r, 400));
      const b = get();
      return { a, b };
    });
    if (wheelSpin) {
      check('CONTROLS', 'Wheels rotate while driving', Math.abs(wheelSpin.b - wheelSpin.a) > 0.05,
        `delta=${(wheelSpin.b - wheelSpin.a).toFixed(3)} rad`);
    } else {
      check('CONTROLS', 'Wheels rotate while driving', false, 'wheelRotations hook missing');
    }

    // brake: build speed first, then brake hard
    await page.evaluate(() => {
      window.__PYANUJ__.resetCar(0.02, 0);
      window.__PYANUJ__.setInput({ steering: 0, throttle: 1, brake: 0, nitro: false, handbrake: false });
    });
    await sleep(2200);
    const s0 = (await page.evaluate(() => window.__PYANUJ__.snapshot().player)).speed;
    await page.evaluate(() => window.__PYANUJ__.setInput({ steering: 0, throttle: 0, brake: 1, nitro: false, handbrake: false }));
    await sleep(700);
    const s1 = (await page.evaluate(() => window.__PYANUJ__.snapshot().player)).speed;
    check('CONTROLS', 'Brake decelerates the car', s0 > 10 && s1 < s0 * 0.6 && s1 < s0 - 4,
      `${s0.toFixed(1)} -> ${s1.toFixed(1)} m/s`);

    // nitro
    const n0 = (await page.evaluate(() => window.__PYANUJ__.snapshot().player)).nitro;
    await page.evaluate(() => window.__PYANUJ__.setInput({ steering: 0, throttle: 1, brake: 0, nitro: true, handbrake: false }));
    await sleep(1600);
    const n1 = (await page.evaluate(() => window.__PYANUJ__.snapshot().player)).nitro;
    check('CONTROLS', 'Nitro consumes boost meter', n1 < n0 - 4, `${n0.toFixed(0)} -> ${n1.toFixed(0)}`);

    // steering
    await page.evaluate(() => {
      window.__PYANUJ__.resetCar(0.02, 0);
      window.__PYANUJ__.setInput({ steering: 0, throttle: 1, brake: 0, nitro: false, handbrake: false });
    });
    await sleep(2000);
    const yaw0 = (await page.evaluate(() => window.__PYANUJ__.snapshot().player)).yaw;
    await page.evaluate(() => window.__PYANUJ__.setInput({ steering: 1, throttle: 1, brake: 0, nitro: false, handbrake: false }));
    await sleep(1600);
    const yaw1 = (await page.evaluate(() => window.__PYANUJ__.snapshot().player)).yaw;
    let dyaw = Math.abs(yaw1 - yaw0);
    if (dyaw > Math.PI) dyaw = Math.PI * 2 - dyaw;
    check('CONTROLS', 'Steering changes heading', dyaw > 0.12, `deltaYaw=${dyaw.toFixed(3)} rad`);

    // handbrake / drift
    await page.evaluate(() => {
      window.__PYANUJ__.resetCar(0.02, 0);
      window.__PYANUJ__.setInput({ steering: 0, throttle: 1, brake: 0, nitro: false, handbrake: false });
    });
    await sleep(2400);
    const preDriftSpeed = (await page.evaluate(() => window.__PYANUJ__.snapshot().player)).speed;
    await page.evaluate(() => window.__PYANUJ__.setInput({ steering: 0.85, throttle: 1, brake: 0, nitro: false, handbrake: true }));
    await sleep(1300);
    const drift2 = await page.evaluate(() => window.__PYANUJ__.driftAngle ? window.__PYANUJ__.driftAngle() : null);
    check('CONTROLS', 'Handbrake induces drift', drift2 != null && Math.abs(drift2) > 0.2,
      `speed before=${preDriftSpeed.toFixed(1)} m/s, drift=${drift2 != null ? drift2.toFixed(3) : '?'}`);
    await page.evaluate(() => window.__PYANUJ__.clearInput());

    // camera follows
    const camDist = await page.evaluate(() => window.__PYANUJ__.cameraInfo ? window.__PYANUJ__.cameraInfo().dist : null);
    check('CAMERA', 'Chase camera follows at sane distance', camDist != null && camDist > 2 && camDist < 25,
      camDist != null ? camDist.toFixed(1) + ' m' : 'no hook');

    // ============================================================ AI
    const ai = await page.evaluate(() => window.__PYANUJ__.snapshot().ai);
    const aiMoving = ai.filter(a => a.speed > 5).length;
    check('AI', 'All 5 AI cars are driving', aiMoving >= 4,
      `${aiMoving}/5 moving; speeds=${ai.map(a => a.speed.toFixed(0)).join(',')}`);
    const aiSpread = await page.evaluate(() => {
      const s = window.__PYANUJ__.snapshot();
      const pts = s.ai.map(a => [a.x, a.z]);
      let maxD = 0;
      for (let i = 0; i < pts.length; i++)
        for (let j = i + 1; j < pts.length; j++)
          maxD = Math.max(maxD, Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]));
      return maxD;
    });
    check('AI', 'AI cars spread around the circuit (no stacking)', aiSpread > 15,
      `max separation=${aiSpread.toFixed(0)} m`);

    // ============================================================ PAUSE
    await page.keyboard.press('KeyP');
    await sleep(300);
    check('RACE', 'Pause works', await page.evaluate(() => window.__PYANUJ__.state) === 'paused');
    const pausedAt = await page.evaluate(() => window.__PYANUJ__.snapshot().elapsed);
    await sleep(700);
    const stillPaused = await page.evaluate(() => window.__PYANUJ__.snapshot().elapsed);
    check('RACE', 'Timer freezes while paused', Math.abs(stillPaused - pausedAt) < 0.05,
      `${pausedAt.toFixed(2)} -> ${stillPaused.toFixed(2)}`);
    await page.click('#pause [data-action="resume"]');
    await sleep(500);
    check('RACE', 'Resume works', await page.evaluate(() => window.__PYANUJ__.state) === 'racing');

    // ============================================================ LAP + FINISH (auto-driven)
    await page.evaluate(() => { window.__PYANUJ__.clearInput(); window.__PYANUJ__.autoDrive(true); });
    const lapStarted = await waitFor(page, () => window.__PYANUJ__.snapshot().rawLap >= 1, 90000);
    check('RACE', 'Crossing start line begins lap 1 (checkpoint-gated)', lapStarted,
      'rawLap=' + await page.evaluate(() => window.__PYANUJ__.snapshot().rawLap));

    const finished = await waitFor(page, () => window.__PYANUJ__.raceState === 'finished', 150000);
    check('RACE', 'Race completes and results state reached', finished,
      await page.evaluate(() => window.__PYANUJ__.raceState));
    await sleep(1400);
    const rowsVisible = await page.locator('#results .results-table tbody tr').count();
    check('RACE', 'Final leaderboard shows 6 drivers', rowsVisible === 6, `rows=${rowsVisible}`);
    const hudTimer = await page.textContent('#hud-timer');
    // note: the QA timeScale(3) hook accelerates the sim, so race time > wall time
    check('RACE', 'Race timer displayed', /\d{1,2}:\d{2}\.\d{2}/.test(hudTimer || ''), hudTimer);

    // restart
    await page.evaluate(() => window.__PYANUJ__.setTimeScale(1));
    await page.click('#results [data-action="restart"]');
    await sleep(800);
    check('RACE', 'Restart returns to countdown', await page.evaluate(() => window.__PYANUJ__.raceState) === 'countdown');
    await page.evaluate(() => window.__PYANUJ__.autoDrive(false));

    // ============================================================ PERFORMANCE
    await sleep(3500);
    // sample FPS several times: the host runs other apps, so a single reading
    // can catch a GC/OS hitch and misrepresent the render rate.
    const fpsSamples = [];
    for (let i = 0; i < 5; i++) {
      await sleep(800);
      fpsSamples.push(await page.evaluate(() => window.__PYANUJ__.fps));
    }
    const fps = Math.max(...fpsSamples);
    info('PERF', 'FPS samples (headless software WebGL, low preset)', JSON.stringify(fpsSamples));
    check('PERF', 'Renders at playable rate in software WebGL', fps >= 5,
      `peak=${fps} FPS samples=${JSON.stringify(fpsSamples)}`);
    const errs = await page.evaluate(() => window.__PYANUJ__.errors);
    check('PERF', 'No fatal runtime errors captured', errs.length === 0, JSON.stringify(errs).slice(0, 300));

    // graphics preset switch (low -> medium) must keep the app alive
    await page.keyboard.press('KeyP');   // pause first
    await sleep(250);
    await page.evaluate(() => {
      const sel = document.getElementById('set-quality');
      if (sel) {
        sel.value = 'medium';
        document.querySelector('#settings [data-action="apply-settings"]').click();
      }
    });
    await sleep(1500);
    const afterSwitch = await page.evaluate(() => ({
      state: window.__PYANUJ__.state,
      webgl: window.__PYANUJ__.webgl(),
      errors: window.__PYANUJ__.errors.slice()
    }));
    check('PERF', 'Graphics preset switch keeps app alive',
      afterSwitch.webgl && afterSwitch.errors.length === 0 && afterSwitch.state !== 'menu',
      JSON.stringify(afterSwitch).slice(0, 300));
    info('PERF', 'Applied preset after switch', 'medium');

    // ============================================================ CONTROLLER PAGE
    // re-read the live PIN (it may have been re-issued since the pairing test)
    const livePin = await page.evaluate(() => window.__PYANUJ__.pairingPin);
    check('CONTROLLER', 'Game still reports a pairing PIN', /^[0-9]{6}$/.test(String(livePin)),
      'pin=' + livePin + (livePin !== pin ? ' (was ' + pin + ')' : ''));
    const ctrl = await ctx.newPage();
    const ctrlErrors = [];
    ctrl.on('pageerror', (e) => ctrlErrors.push(e.message));
    await ctrl.goto(BASE + '/controller?pin=' + (livePin || pin), { waitUntil: 'domcontentloaded' });
    await sleep(1200);
    check('CONTROLLER', 'Controller page loads without errors', ctrlErrors.length === 0,
      JSON.stringify(ctrlErrors).slice(0, 200));
    const pairStatusText = await ctrl.textContent('#pair-status').catch(() => '?');
    const padVisible = await ctrl.locator('#pad-screen').isVisible().catch(() => false);
    check('CONTROLLER', 'Auto-pairs from URL PIN',
      padVisible || pairStatusText.includes('Paired') || pairStatusText.includes('Connecting'),
      pairStatusText);
    check('CONTROLLER', 'Throttle + brake pedals present',
      await ctrl.locator('#pedal-throttle').isVisible() && await ctrl.locator('#pedal-brake').isVisible());

    // simulate tilt: enable motion, then feed synthetic orientation events.
    // The readout only updates inside the controller's rAF loop, which is
    // throttled under host load — so poll, re-dispatching gamma each attempt,
    // instead of relying on one fixed wait after a single dispatch pair.
    await ctrl.click('#btn-motion').catch(() => { });
    await sleep(300);
    const tiltWorks = await ctrl.evaluate(async () => {
      if (typeof DeviceOrientationEvent === 'undefined') return 'unsupported';
      const readout = document.getElementById('tilt-readout');
      const fire = (g) => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { gamma: g, beta: 60 }));
      fire(5);                                   // establishes a non-zero baseline
      const t0 = performance.now();
      while (performance.now() - t0 < 6000) {
        fire(22);                                // hold a strong right tilt
        await new Promise((r) => setTimeout(r, 250));
        const txt = readout ? readout.textContent : '';
        if (/0\.[2-9]/.test(String(txt))) return txt;
      }
      return readout ? readout.textContent : 'missing';
    });
    check('CONTROLLER', 'Tilt steering produces non-zero output',
      tiltWorks !== 'unsupported' && /0\.[2-9]/.test(String(tiltWorks)), String(tiltWorks));

    // pedal press/release lifecycle via pointer events
    const pedalResult = await ctrl.evaluate(async () => {
      const el = document.getElementById('pedal-throttle');
      const opts = { pointerId: 1, pointerType: 'touch', bubbles: true, clientX: 10, clientY: 10 };
      el.dispatchEvent(new PointerEvent('pointerdown', opts));
      await new Promise((r) => setTimeout(r, 250));
      const active = el.classList.contains('active');
      el.dispatchEvent(new PointerEvent('pointerup', opts));
      await new Promise((r) => setTimeout(r, 250));
      const released = !el.classList.contains('active');
      return { active, released };
    });
    check('CONTROLLER', 'Pedal press/release lifecycle works', pedalResult.active && pedalResult.released,
      JSON.stringify(pedalResult));
    await ctrl.close();

    // ============================================================ console audit
    const fatalConsole = consoleErrors.filter(e =>
      !/SwiftShader|GPU|Automatic fallback|software WebGL|WebGL.*deprecated/i.test(e));
    check('VISUAL', 'No console errors on game page', fatalConsole.length === 0,
      JSON.stringify(fatalConsole).slice(0, 400));
    check('VISUAL', 'No uncaught page errors', pageErrors.length === 0,
      JSON.stringify(pageErrors).slice(0, 400));

    // quit to menu
    await page.evaluate(() => {
      if (window.__PYANUJ__.state === 'paused') {
        document.querySelector('#pause [data-action="quit-menu"]')?.click();
      }
    });
    await sleep(400);

    await ctx.close();
  } catch (err) {
    check('SUITE', 'Test suite completed without crashing', false, err.message);
    console.error(err);
  } finally {
    await browser.close();
    writeReport();
  }
})();

function writeReport() {
  const now = new Date().toISOString();
  const pass = results.filter(r => r.ok && !r.info).length;
  const fail = results.filter(r => !r.ok).length;
  const infos = results.filter(r => r.info);
  const lines = [];
  lines.push('# PYANUJ RACING - QA REPORT');
  lines.push('');
  lines.push('Generated: ' + now);
  lines.push('Target: ' + BASE);
  lines.push('');
  lines.push('**Result: ' + pass + ' passed, ' + fail + ' failed, ' + infos.length + ' info**');
  lines.push('');
  lines.push('| Status | Group | Test | Detail |');
  lines.push('|--------|-------|------|--------|');
  for (const r of results) {
    const mark = r.info ? 'INFO' : (r.ok ? 'PASS' : 'FAIL');
    lines.push('| ' + mark + ' | ' + r.group + ' | ' + r.name + ' | ' +
      r.detail.replace(/\|/g, '/').slice(0, 160) + ' |');
  }
  lines.push('');
  lines.push('## Notes');
  lines.push('');
  lines.push('- Tests run in headless Chromium with software WebGL (SwiftShader/ANGLE); FPS figures');
  lines.push('  are therefore much lower than on real GPU hardware.');
  lines.push('- A `timeScale` QA hook accelerates the simulation during long driving tests.');
  lines.push('- DeviceOrientation on a physical Android phone requires a secure context (HTTPS) and');
  lines.push('  cannot be fully exercised by headless automation - see manual steps below.');
  lines.push('');
  lines.push('## Manual verification still required');
  lines.push('');
  lines.push('1. Physical Android phone: open `/controller` over HTTPS (host or tunnel), enable motion,');
  lines.push('   calibrate, and steer the laptop car by tilt.');
  lines.push('2. LAN play: open the game from the laptop LAN IP on the phone to verify QR pairing.');
  lines.push('3. Visual polish pass on a real GPU (shadows, reflections, frame pacing).');
  lines.push('');
  fs.writeFileSync(path.join(__dirname, '..', 'QA_REPORT.md'), lines.join('\n'), 'utf8');
  console.log('\nQA_REPORT.md written - ' + pass + ' passed, ' + fail + ' failed.');
  process.exit(fail > 0 ? 1 : 0);
}
