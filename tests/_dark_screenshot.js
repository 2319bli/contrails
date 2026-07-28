const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const root = '/Users/141pr/Documents/Battle noodles';
const server = http.createServer((req, res) => {
  const p = path.join(root, req.url === '/' ? 'index.html' : req.url);
  fs.readFile(p, (err, data) => {
    if (err) { res.writeHead(404); res.end(); return; }
    const ext = path.extname(p);
    const ct = {'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png'}[ext] || 'application/octet-stream';
    res.writeHead(200, {'Content-Type': ct});
    res.end(data);
  });
}).listen(8807);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.addInitScript(() => { window.disableAuth = true; });
  await page.goto('http://localhost:8807/');
  await page.waitForTimeout(600);
  for (const m of ['1','5','6','7']) {
    await page.evaluate((map) => {
      Settings.darkMode = true;
      Settings.applyTheme();
      Settings.players = 2;
      Settings.aiPlayers = [true, true, false, false, false, false, false, false];
      Settings.numPowerups = 0;
      Settings.map = map;
    }, m);
    await page.click('.menu a.start');
    await page.waitForFunction(() => Game.state === 'started', null, { timeout: 5000 });
    await page.waitForTimeout(500);
    const pixels = await page.evaluate((map) => {
      var bg = Game.ctx_bg.getImageData(0, 0, cwidth, cheight).data;
      function get(x, y) {
        var i = (y * cwidth + x) * 4;
        return { r: bg[i], g: bg[i + 1], b: bg[i + 2], a: bg[i + 3] };
      }
      var samples = { empty: get(200, 360) };
      if (map === '1') samples.wall = get(500, 360);
      if (map === '5') samples.wall = get(500, 360);
      if (map === '6') samples.wall = get(60, 360);
      if (map === '7') samples.wall = get(60, 360);
      return samples;
    }, m);
    console.log('map', m, pixels);
    await page.screenshot({ path: '/Users/141pr/Documents/Battle noodles/tests/dark_map'+m+'.png', fullPage: false });
    await page.evaluate(() => { Game.quitGame(); Game.quit = false; });
    await page.waitForTimeout(300);
  }
  await browser.close();
  server.close();
})();
