const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({
    headless: true,
    args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--disable-dev-shm-usage']
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const logs = [];
  page.on('console', m => logs.push(`[${m.type()}] ${m.text()}`));
  page.on('pageerror', e => logs.push(`[pageerror] ${e.message}`));
  await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
  try {
    await page.waitForFunction(() => window.__PYANUJ__, null, { timeout: 20000 });
    console.log('BOOTED, state =', await page.evaluate(() => window.__PYANUJ__.state));
    await page.waitForTimeout(1500);
    console.log('SNAPSHOT:', JSON.stringify(await page.evaluate(() => window.__PYANUJ__.snapshot())).slice(0, 500));
    console.log('SCENE:', JSON.stringify(await page.evaluate(() => window.__PYANUJ__.sceneStats())));
    console.log('WEBGL:', await page.evaluate(() => window.__PYANUJ__.webgl()));
    console.log('ERRORS:', JSON.stringify(await page.evaluate(() => window.__PYANUJ__.errors)));
    await page.screenshot({ path: 'test-results/smoke-menu.png' });
  } catch (e) {
    console.log('BOOT FAILED:', e.message);
  }
  console.log('--- console/page logs ---');
  logs.forEach(l => console.log(l));
  await browser.close();
})();
