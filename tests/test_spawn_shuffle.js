const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const server = http.createServer((req, res) => {
  const p = path.join('/Users/141pr/Documents/Battle noodles', req.url === '/' ? 'index.html' : req.url);
  fs.readFile(p, (err, data) => {
    if (err) { res.writeHead(404); res.end(); return; }
    const ext = path.extname(p);
    const ct = {'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png'}[ext] || 'application/octet-stream';
    res.writeHead(200, {'Content-Type': ct});
    res.end(data);
  });
}).listen(8814);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.addInitScript(() => { window.disableAuth = true; });
  await page.goto('http://localhost:8814/');
  await page.waitForTimeout(800);

  await page.evaluate(() => {
    Settings.players = 2;
    Settings.aiPlayers = [false, false, false, false, false, false, false, false];
    Settings.map = '0';
  });
  await page.click('.menu a.start');
  await page.waitForTimeout(1000);

  const first = await page.evaluate(() => {
    return Game.players.slice(0, 2).map(p => ({ x: p.x, y: p.y, angle: p.angle }));
  });
  console.log('first spawns:', first);

  await page.evaluate(() => { Game.startRound(); });
  await page.waitForFunction(() => Game.state === 'started' && GameMap.spawnLocations.length >= 2, { timeout: 3000 });
  await page.waitForTimeout(500);

  const second = await page.evaluate(() => {
    return Game.players.slice(0, 2).map(p => ({ x: p.x, y: p.y, angle: p.angle }));
  });
  console.log('second spawns:', second);

  console.log('errors:', errors);
  await browser.close();
  server.close();

  if (errors.length) process.exit(1);
  var same = first[0].x === second[0].x && first[0].y === second[0].y &&
             first[1].x === second[1].x && first[1].y === second[1].y;
  if (same) process.exit(1);
})();
