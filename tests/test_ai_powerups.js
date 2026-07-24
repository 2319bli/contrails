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

  // 1) AI uses shot when cornered by a wall.
  const shotResult = await page.evaluate(() => {
    var p0 = Game.players[0];
    var p1 = Game.players[1];
    p0.x = 0; p0.y = 0; p0.angle = 0; p0.alive = true;
    p1.x = 300; p1.y = 300; p1.alive = true;
    p0.powerup = Powerups.factory('shot', p0);
    p0.aiState = {};

    // Build a wall 60 units ahead of the player.
    var sx = cwidth / 2 - 100;
    var sy = cheight / 2 - 60;
    var ex = cwidth / 2 + 100;
    var ey = cheight / 2 - 60;
    Game.ctx.save();
    Game.ctx.strokeStyle = '#ffffff';
    Game.ctx.lineWidth = 12;
    Game.ctx.beginPath();
    Game.ctx.moveTo(sx, sy);
    Game.ctx.lineTo(ex, ey);
    Game.ctx.stroke();
    Game.ctx.restore();
    drawLineThickness(Game.virtualPixels.data, Math.round(sx), Math.round(sy), Math.round(ex), Math.round(ey), 12, 255);

    AI.handlePowerup(p0);
    return {
      energy: p0.powerup.energy,
      bulletExists: !!Game.objects.find(o => o.type === 'Bullet'),
      forwardDist: AI.rayDistance(p0, p0.angle)
    };
  });
  console.log('shotResult:', shotResult);

  // 2) AI uses mine when an opponent is close behind.
  const mineResult = await page.evaluate(() => {
    Game.objects = [];
    var p0 = Game.players[0];
    var p1 = Game.players[1];
    p0.x = 0; p0.y = 0; p0.angle = 0; p0.alive = true;
    p1.x = 0; p1.y = -80; p1.alive = true; // directly behind
    p0.powerup = Powerups.factory('mine', p0);
    p0.aiState = {};
    AI.handlePowerup(p0);
    return {
      energy: p0.powerup.energy,
      mineExists: !!Game.objects.find(o => o.type === 'Mine')
    };
  });
  console.log('mineResult:', mineResult);

  console.log('errors:', errors);
  await browser.close();
  server.close();

  if (errors.length) process.exit(1);
  if (shotResult.energy >= 100 || !shotResult.bulletExists) process.exit(1);
  if (mineResult.energy >= 100 || !mineResult.mineExists) process.exit(1);
})();
