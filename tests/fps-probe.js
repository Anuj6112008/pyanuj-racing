// Quick probe: how high can the software-WebGL FPS peak go right now?
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({
    args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader']
  });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript(() => {
    localStorage.setItem('pyanuj-settings', JSON.stringify({
      laps: 1, quality: 'low', resolutionScale: 40, difficulty: 'medium',
      cameraShake: true, sound: false, tiltSensitivity: 1
    }));
  });
  const page = await ctx.newPage();
  const t0 = Date.now();
  await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__PYANUJ__ && window.__PYANUJ__.snapshot, null, { timeout: 30000 });
  console.log('boot: ' + ((Date.now() - t0) / 1000).toFixed(1) + 's');
  await page.waitForFunction(() => window.__PYANUJ__.state === 'menu', null, { timeout: 20000 });
  await page.evaluate(() => window.__PYANUJ__.startRace());
  await page.waitForFunction(() => ['countdown', 'racing'].includes(window.__PYANUJ__.state), null, { timeout: 20000 });
  const samples = [];
  for (let i = 0; i < 20; i++) {
    await new Promise(r => setTimeout(r, 700));
    samples.push(await page.evaluate(() => window.__PYANUJ__.fps));
  }
  console.log('samples: ' + JSON.stringify(samples));
  console.log('peak: ' + Math.max(...samples) + '  median: ' +
    [...samples].sort((a, b) => a - b)[Math.floor(samples.length / 2)]);
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
