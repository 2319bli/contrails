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
}).listen(8815);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.addInitScript(() => { window.disableAuth = true; });
  await page.goto('http://localhost:8815/');
  await page.waitForTimeout(800);

  await page.evaluate(() => {
    localStorage.clear();
    Settings.players = 2;
    Settings.aiPlayers = [true, false, false, false, false, false, false, false];
    Settings.startingPowerup = 'none';
    Settings.map = '0';
    Settings.numPowerups = 0;
    window._origSimulate = Worm.prototype.simulate;
    Worm.prototype.simulate = function() {};
  });
  await page.click('.menu a.start');
  await page.waitForFunction(() => Game.state === 'started');
  await page.evaluate(() => {
    Settings.aiPlayers = [true, false, false, false, false, false, false, false];
    Game.lastPlayerOvertime = 9999;
    Game.ctx.clearRect(0, 0, cwidth, cheight);
    Game.ctx_bg.clearRect(0, 0, cwidth, cheight);
    Game.virtualPixels = Game.ctx.createImageData(cwidth, cheight);
    Worm.prototype.simulate = window._origSimulate;
  });

  const result = await page.evaluate(() => {
    var p0 = Game.players[0];
    var p1 = Game.players[1];
    p0.x = 0; p0.y = 0; p0.angle = 0; p0.alive = true;
    p1.x = 500; p1.y = 500; p1.alive = true;

    var angles = [];
    for (var i = 0; i < 12; i++) {
      angles.push(AI.chooseTargetAngle(p0));
    }
    var unique = {};
    angles.forEach(a => { unique[Math.round(a)] = true; });
    return {
      angles: angles,
      uniqueCount: Object.keys(unique).length,
      safe: AI.isSafe(p0)
    };
  });
  console.log('result:', result);
  console.log('errors:', errors);

  await browser.close();
  server.close();

  if (errors.length) process.exit(1);
  if (!result.safe) process.exit(1);
  if (result.uniqueCount < 3) process.exit(1);
})();
