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
}).listen(8813);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.addInitScript(() => { window.disableAuth = true; });
  await page.goto('http://localhost:8813/');
  await page.waitForTimeout(800);

  await page.evaluate(() => {
    Settings.players = 4;
    Settings.aiPlayers = [true, true, true, true, false, false, false, false];
    Settings.startingPowerup = 'none';
    Settings.map = '0';
    Settings.numPowerups = 0;
  });
  await page.click('.menu a.start');
  await page.waitForTimeout(3000);

  const result = await page.evaluate(() => {
    return {
      state: Game.state,
      alive: Game.players.filter(p => p.alive).length,
      rounds: Game.players[0].score + Game.players[1].score + Game.players[2].score + Game.players[3].score
    };
  });
  console.log('result:', result);
  console.log('errors:', errors);

  await browser.close();
  server.close();

  if (errors.length) process.exit(1);
})();
