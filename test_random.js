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
}).listen(8816);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.addInitScript(() => { window.disableAuth = true; });
  await page.goto('http://localhost:8816/');
  await page.waitForTimeout(800);

  await page.evaluate(() => {
    localStorage.clear();
    Settings.players = 2;
    Settings.aiPlayers = [false, false, false, false, false, false, false, false];
    Settings.startingPowerup = 'none';
    Settings.map = '0';
    Settings.numPowerups = 0;
    window._origSimulate = Worm.prototype.simulate;
    Worm.prototype.simulate = function() {};
  });
  await page.click('.menu a.start');
  await page.waitForFunction(() => Game.state === 'started');
  await page.evaluate(() => {
    Settings.aiPlayers = [false, false, false, false, false, false, false, false];
    Game.lastPlayerOvertime = 9999;
    Game.ctx.clearRect(0, 0, cwidth, cheight);
    Game.ctx_bg.clearRect(0, 0, cwidth, cheight);
    Game.virtualPixels = Game.ctx.createImageData(cwidth, cheight);
    Worm.prototype.simulate = window._origSimulate;
  });

  // 1) Starting with random gives a real power-up.
  const startRandom = await page.evaluate(() => {
    Game.players[0].powerup = Powerups.factory('random', Game.players[0]);
    return { type: Game.players[0].powerup.type };
  });
  console.log('startRandom:', startRandom);

  // 2) Picking up a random power-up gives a real power-up.
  const pickup = await page.evaluate(() => {
    Game.players[0].powerup = null;
    Game.players[0].x = 0; Game.players[0].y = 0; Game.players[0].alive = true;
    Game.objects = [];
    Game.addObject(new PowerupPickup(0, 0, -1, 'random'));
    Game.players[0]._interactWithObjects();
    return {
      pickupGone: !Game.objects.find(o => o.type === 'PowerupPickup'),
      powerupType: Game.players[0].powerup ? Game.players[0].powerup.type : null,
      valid: Game.players[0].powerup ? Powerups.types.indexOf(Game.players[0].powerup.type) !== -1 : false
    };
  });
  console.log('pickup:', pickup);

  console.log('errors:', errors);
  await browser.close();
  server.close();

  if (errors.length) process.exit(1);
  if (startRandom.type === 'random') process.exit(1);
  if (!pickup.pickupGone || !pickup.powerupType || pickup.powerupType === 'random' || !pickup.valid) process.exit(1);
})();
