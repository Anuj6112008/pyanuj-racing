const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
  const ctx = await browser.newContext({ viewport: { width: 800, height: 450 } });
  await ctx.addInitScript(() => localStorage.setItem('pyanj_racing_settings_v1',
    JSON.stringify({ quality: 'low', resolutionScale: 30, volume: 0, difficulty: 'medium', laps: 1, showFps: false, cameraShake: false, showMinimap: false, selectedCar: 'vortex' })));
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  await page.goto('http://localhost:3000/');
  await page.waitForFunction(() => window.__PYANUJ__, null, { timeout: 30000 });
  await page.evaluate(() => window.__PYANUJ__.startRace());
  await page.waitForFunction(() => window.__PYANUJ__.raceState === 'racing', null, { timeout: 30000 });
  await page.evaluate(() => { window.__PYANUJ__.setTimeScale(4); window.__PYANUJ__.autoDrive(true); });
  for (let i = 0; i < 24; i++) {
    await page.waitForTimeout(5000);
    const s = await page.evaluate(() => {
      const g = window.__PYANUJ__;
      const snap = g.snapshot();
      const race = g.raceDebug ? g.raceDebug() : null;
      return { ...snap, race };
    });
    const p = s.player;
    console.log(`t=${((i + 1) * 5)}s raceState=${s.raceState} rawLap=${s.rawLap} elapsed=${s.elapsed.toFixed(1)} ` +
      `pos=(${p.x.toFixed(0)},${p.z.toFixed(0)}) spd=${p.speed.toFixed(1)} ` +
      `race=${JSON.stringify(s.race)} fps=${s.fps}`);
    if (s.raceState === 'finished') { console.log('FINISHED'); break; }
  }
  await browser.close();
})();
