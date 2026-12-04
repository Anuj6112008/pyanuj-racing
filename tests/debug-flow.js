const { chromium } = require('playwright');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript(() => localStorage.setItem('pyanj_racing_settings_v1',
    JSON.stringify({ quality: 'low', resolutionScale: 40, volume: 0, difficulty: 'hard', laps: 1, showFps: true, cameraShake: true, showMinimap: true, selectedCar: 'vortex' })));
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  await page.goto('http://localhost:3000/');
  await page.waitForFunction(() => window.__PYANUJ__, null, { timeout: 30000 });
  await page.evaluate(() => window.__PYANUJ__.startRace());
  await page.waitForFunction(() => window.__PYANUJ__.raceState === 'racing', null, { timeout: 40000 });
  await page.evaluate(() => window.__PYANUJ__.setTimeScale(3));

  // replicate control tests
  const setInput = (o) => page.evaluate(x => window.__PYANUJ__.setInput(x), o);
  await page.evaluate(() => window.__PYANUJ__.resetCar(0.02, 0));
  await setInput({ steering: 0, throttle: 1, brake: 0, nitro: false, handbrake: false });
  await sleep(2500);
  await page.evaluate(() => window.__PYANUJ__.resetCar(0.02, 0));
  await setInput({ steering: 0, throttle: 1, brake: 0, nitro: false, handbrake: false });
  await sleep(2200);
  await setInput({ steering: 0, throttle: 0, brake: 1, nitro: false, handbrake: false });
  await sleep(700);
  await setInput({ steering: 0, throttle: 1, brake: 0, nitro: true, handbrake: false });
  await sleep(1600);
  await page.evaluate(() => window.__PYANUJ__.resetCar(0.02, 0));
  await setInput({ steering: 0, throttle: 1, brake: 0, nitro: false, handbrake: false });
  await sleep(2000);
  await setInput({ steering: 1, throttle: 1, brake: 0, nitro: false, handbrake: false });
  await sleep(1600);
  await page.evaluate(() => window.__PYANUJ__.resetCar(0.02, 0));
  await setInput({ steering: 0, throttle: 1, brake: 0, nitro: false, handbrake: false });
  await sleep(2400);
  await setInput({ steering: 0.85, throttle: 1, brake: 0, nitro: false, handbrake: true });
  await sleep(1300);
  await page.evaluate(() => window.__PYANUJ__.clearInput());
  console.log('after controls:', JSON.stringify(await page.evaluate(() => ({ p: window.__PYANUJ__.snapshot().player, r: window.__PYANUJ__.raceDebug() }))));

  // pause / resume
  await page.keyboard.press('KeyP');
  await sleep(300);
  await page.click('#pause [data-action="resume"]');
  await sleep(500);
  await page.evaluate(() => window.__PYANUJ__.autoDrive(true));

  for (let i = 0; i < 25; i++) {
    await sleep(4000);
    const s = await page.evaluate(() => ({ p: window.__PYANUJ__.snapshot().player, r: window.__PYANUJ__.raceDebug(), st: window.__PYANUJ__.raceState, el: window.__PYANUJ__.snapshot().elapsed }));
    console.log(`t=${(i + 1) * 4}s state=${s.st} el=${s.el.toFixed(1)} lap=${s.r.lap} cp=${s.r.nextCp} prev=${s.r.prev.toFixed(3)} pos=(${s.p.x.toFixed(0)},${s.p.z.toFixed(0)}) spd=${s.p.speed.toFixed(1)}`);
    if (s.st === 'finished') { console.log('FINISHED OK'); break; }
  }
  await browser.close();
})();
