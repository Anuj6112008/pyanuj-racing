/* Steering-sign verification (collision-proof):
 *   steering +1 (Right key / tilt right) must turn RIGHT  (yaw decreases)
 *   steering -1 (Left key / tilt left)  must turn LEFT   (yaw increases)
 *   the AI must still track the circuit after the sign flip.
 *
 * Why the gating: AI cars race through the test car, and a ram flips longSpeed
 * negative — physics then uses dir=-1, which inverts the yaw response for that
 * window. So yaw is only integrated between samples where the car is clearly
 * moving FORWARD (long > 2) with full steering applied, with reset retries at
 * different track positions to dodge traffic.
 *
 * Run: node tests/debug-steer.js   (server must be up on :3000)
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const BASE = process.env.BASE || 'http://localhost:3000';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;

function check(ok, label, detail) {
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${label}${detail ? ' -- ' + detail : ''}`);
  if (!ok) fails++;
}

function norm(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

async function snap(page) {
  return page.evaluate(() => {
    const p = window.__PYANUJ__.snapshot().player;
    return { yaw: p.yaw, long: p.long, steer: p.steer, speed: p.speed, x: p.x, z: p.z };
  });
}

/* Collect yaw deltas from clean forward-moving windows; retry from different
 * track positions if traffic keeps interfering. The MEDIAN delta is the
 * verdict: a collision occasionally contaminates a window, but it can't
 * outvote the consistent steering direction. */
async function measureSteer(page, target, progressList) {
  const deltas = [];
  const trace = [];
  for (let attempt = 0; attempt < progressList.length && deltas.length < 8; attempt++) {
    await page.evaluate(({ t, pr }) => {
      window.__PYANUJ__.resetCar(pr, 0);
      window.__PYANUJ__.setInput({ steering: t, throttle: 1, brake: 0, nitro: false, handbrake: false });
    }, { t: target, pr: progressList[attempt] });
    await sleep(650); // let steerInput converge + car build forward speed
    let prev = await snap(page);
    for (let i = 0; i < 8 && deltas.length < 14; i++) {
      await sleep(250);
      const cur = await snap(page);
      const d = norm(cur.yaw - prev.yaw);
      // dir=+1 (and thus the fixed sign) only holds while moving forward;
      // |d| bound just excludes absurd teleport-like steps.
      const clean = prev.long > 2 && cur.long > 2 &&
        Math.abs(cur.steer) > 0.85 && Math.abs(d) < 3.5;
      trace.push(`${clean ? '+' : 'x'}d=${d.toFixed(3)}@long=${cur.long.toFixed(1)}`);
      if (clean) deltas.push(d);
      prev = cur;
    }
  }
  const sorted = [...deltas].sort((a, b) => a - b);
  const median = sorted.length
    ? sorted.length % 2
      ? sorted[(sorted.length - 1) / 2]
      : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2
    : 0;
  return { median, used: deltas.length, trace };
}

(async () => {
  const browser = await chromium.launch({
    headless: true,
    args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--disable-dev-shm-usage']
  });
  try {
    const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
    await ctx.addInitScript(() => {
      try {
        localStorage.setItem('pyanj_racing_settings_v1', JSON.stringify({
          quality: 'low', resolutionScale: 40, volume: 40, difficulty: 'medium',
          laps: 1, showFps: false, cameraShake: false, showMinimap: false, selectedCar: 'vortex'
        }));
      } catch (e) { }
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
    await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__PYANUJ__, null, { timeout: 30000 });

    await page.click('#menu [data-action="play"]');
    await page.waitForFunction(() => window.__PYANUJ__.raceState === 'racing', null, { timeout: 40000 });
    await page.evaluate(() => window.__PYANUJ__.setTimeScale(3));

    const spots = [0.02, 0.31, 0.57, 0.82];

    // --- steering +1 (Right) must decrease yaw (turn right) ---
    const r1 = await measureSteer(page, 1, spots);
    console.log(`  [+1] cleanWindows=${r1.used} median=${r1.median.toFixed(3)}`);
    console.log('  [+1] ' + r1.trace.join(' | '));
    check(r1.used >= 4 && r1.median < -0.1,
      'steering +1 turns RIGHT (yaw decreases)',
      `median=${r1.median.toFixed(3)} rad over ${r1.used} clean windows`);

    // --- steering -1 (Left) must increase yaw (turn left) ---
    const r2 = await measureSteer(page, -1, spots);
    console.log(`  [-1] cleanWindows=${r2.used} median=${r2.median.toFixed(3)}`);
    console.log('  [-1] ' + r2.trace.join(' | '));
    check(r2.used >= 4 && r2.median > 0.1,
      'steering -1 turns LEFT (yaw increases)',
      `median=${r2.median.toFixed(3)} rad over ${r2.used} clean windows`);

    // --- visual evidence: straight vs right-turn screenshots ---
    try {
      const dir = path.join(__dirname, '..', 'test-results');
      fs.mkdirSync(dir, { recursive: true });
      await page.evaluate(() => {
        window.__PYANUJ__.clearInput();
        window.__PYANUJ__.resetCar(0.02, 0);
        window.__PYANUJ__.setInput({ steering: 0, throttle: 1, brake: 0, nitro: false, handbrake: false });
      });
      await sleep(1200);
      await page.screenshot({ path: path.join(dir, 'steer-straight.png') });
      await page.evaluate(() => {
        window.__PYANUJ__.setInput({ steering: 1, throttle: 1, brake: 0, nitro: false, handbrake: false });
      });
      await sleep(1800);
      await page.screenshot({ path: path.join(dir, 'steer-right.png') });
      console.log('  screenshots -> test-results/steer-straight.png, steer-right.png');
    } catch (e) { console.log('  screenshot skipped:', e.message); }

    // --- AI must still track the circuit ---
    await page.evaluate(() => {
      window.__PYANUJ__.clearInput();
      window.__PYANUJ__.resetCar(0.02, 0);
      window.__PYANUJ__.autoDrive(true);
    });
    const before = await snap(page);
    await sleep(7000);
    const after = await snap(page);
    const moved = Math.hypot(after.x - before.x, after.z - before.z);
    check(after.speed > 8, 'AI drives (speed)', `speed=${after.speed.toFixed(1)} m/s`);
    check(moved > 40, 'AI tracks circuit (distance covered)', `dist=${moved.toFixed(1)} m`);

    await ctx.close();
  } catch (e) {
    console.error('ERROR:', e.message);
    fails++;
  } finally {
    await browser.close();
    console.log(fails === 0 ? '\nSTEER OK — all checks passed' : `\nSTEER FAILED — ${fails} failing`);
    process.exit(fails === 0 ? 0 : 1);
  }
})();
