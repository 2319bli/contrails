const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const THICKNESS = 9;
const MINI_THICKNESS = THICKNESS * 0.5;

const server = http.createServer((req, res) => {
  const p = path.join('/Users/141pr/Documents/Battle noodles', req.url === '/' ? 'index.html' : req.url);
  fs.readFile(p, (err, data) => {
    if (err) { res.writeHead(404); res.end(); return; }
    const ext = path.extname(p);
    const ct = {'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png'}[ext] || 'application/octet-stream';
    res.writeHead(200, {'Content-Type': ct});
    res.end(data);
  });
}).listen(8809);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.addInitScript(() => { window.disableAuth = true; });
  await page.goto('http://localhost:8809/');
  await page.waitForTimeout(800);

  await page.evaluate(() => {
    Settings.players = 2;
    Settings.aiPlayers = [false, false, false, false, false, false, false, false];
    Settings.startingPowerup = 'mini';
    Settings.map = '0';
  });
  await page.click('.menu a.start');
  await page.waitForTimeout(1000);

  const active = await page.evaluate(() => {
    var p = Game.players[0];
    if (p.powerup) p.powerup.use();
    return { thickness: p.thickness, mini: p.mini, inUse: p.powerup ? p.powerup.inUse : false };
  });
  console.log('active:', active);

  const stopped = await page.evaluate(() => {
    var p = Game.players[0];
    if (p.powerup) p.powerup.stopUsing();
    return { thickness: p.thickness, mini: p.mini, inUse: p.powerup ? p.powerup.inUse : false };
  });
  console.log('stopped:', stopped);

  const depleted = await page.evaluate(() => {
    var p = Game.players[0];
    if (p.powerup) p.powerup.use();
    p.powerup.energy = 0.1;
    p.powerup.step();
    return { thickness: p.thickness, mini: p.mini, inUse: p.powerup ? p.powerup.inUse : false, energy: p.powerup ? p.powerup.energy : -1 };
  });
  console.log('depleted:', depleted);

  console.log('errors:', errors);
  await browser.close();
  server.close();

  if (errors.length) process.exit(1);
  if (active.thickness !== MINI_THICKNESS || !active.mini || !active.inUse) process.exit(1);
  if (stopped.thickness !== THICKNESS || stopped.mini || stopped.inUse) process.exit(1);
  if (depleted.thickness !== THICKNESS || depleted.mini || depleted.inUse) process.exit(1);
})();
