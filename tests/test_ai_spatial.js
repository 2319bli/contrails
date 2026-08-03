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
}).listen(8830);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.addInitScript(() => { window.disableAuth = true; });
  await page.goto('http://localhost:8830/');
  await page.waitForTimeout(800);

  function check(name, cond) {
    console.log((cond ? 'PASS' : 'FAIL') + ' ' + name);
    if (!cond) process.exitCode = 1;
  }

  await page.evaluate(() => {
    Object.assign(Settings, {
      players: 2,
      aiPlayers: [true, false, false, false, false, false, false, false],
      numPowerups: 0,
      map: '0',
      startingPowerup: 'none'
    });
    GameMap.loadRandomMap = function(cb) {
      GameMap.currentMap = 0;
      Game.ctx.clearRect(0, 0, cwidth, cheight);
      Game.ctx_bg.clearRect(0, 0, cwidth, cheight);
      Game.virtualPixels = Game.ctx_fg.createImageData(cwidth, cheight);
      GameMap.generateSpawnPoints();
      cb();
    };
    Game.quitGame();
    Game.startGame();
    Game.quit = false;
    Game.step();
    windowFocused = true;
    FPS.onTick();
  });
  await page.waitForFunction(() => Game.state === 'started', null, { timeout: 5000 });
  await page.evaluate(() => { Game._initialSlowdown = 1; FPS.onTick(); });

  // --- AI dodges an incoming bullet ------------------------------------------
  const bulletDodge = await page.evaluate(() => {
    Game.objects = [];
    var p0 = Game.players[0];
    var p1 = Game.players[1];
    p0.x = -100; p0.y = 0; p0.angle = 0; p0.alive = true; p0.aiState = {};
    p1.x = 400; p1.y = 300; p1.alive = true; p1.frozen = true;
    // Bullet coming from below, travelling up along x=-100.
    Game.addObject(new Bullet(-100, -130, 99, 0));
    for (var i = 0; i < 6; i++) AI.update(p0);
    return { angle: p0.angle };
  });
  console.log('bulletDodge angle:', bulletDodge.angle);
  check('AI dodges incoming bullet (turns off the bullet line)', Math.abs(bulletDodge.angle) > 18);

  // --- AI steers away from an armed mine --------------------------------------
  const mineAvoid = await page.evaluate(() => {
    Game.objects = [];
    var p0 = Game.players[0];
    var p1 = Game.players[1];
    p0.x = -100; p0.y = 0; p0.angle = 0; p0.alive = true; p0.aiState = {};
    p1.x = 400; p1.y = 300; p1.alive = true; p1.frozen = true;
    var mine = new Mine(-45, 0, 99);
    mine.armedAt = 0; // already armed
    Game.addObject(mine);
    for (var i = 0; i < 3; i++) AI.update(p0);
    return { angle: p0.angle };
  });
  console.log('mineAvoid angle:', mineAvoid.angle);
  check('AI steers away from armed mine', mineAvoid.angle < -10);

  // --- AI avoids a vertical laser beam during warning -------------------------
  const laserWarning = await page.evaluate(() => {
    Settings.mode = 'laser';
    Game.objects = [];
    var p0 = Game.players[0];
    var p1 = Game.players[1];
    p0.x = 30; p0.y = 0; p0.angle = 0; p0.alive = true; p0.aiState = {}; p0.oilyDistance = 0;
    p1.x = 400; p1.y = 300; p1.alive = true; p1.frozen = true;
    Lasers.setPattern('oneVertical');
    Lasers.state = 'warning';
    for (var i = 0; i < 10; i++) AI.update(p0);
    return { angle: p0.angle };
  });
  console.log('laserWarning angle:', laserWarning.angle);
  check('AI avoids laser beam during warning', Math.abs(laserWarning.angle) > 10);

  // --- AI avoids a vertical laser beam during firing --------------------------
  const laserFiring = await page.evaluate(() => {
    var p0 = Game.players[0];
    p0.x = 10; p0.y = 0; p0.angle = 0; p0.alive = true; p0.aiState = {}; p0.oilyDistance = 0;
    Lasers.setPattern('oneVertical');
    Lasers.state = 'firing';
    for (var i = 0; i < 10; i++) AI.update(p0);
    return { angle: p0.angle };
  });
  console.log('laserFiring angle:', laserFiring.angle);
  check('AI avoids laser beam during firing', Math.abs(laserFiring.angle) > 10);

  await page.evaluate(() => { Settings.mode = 'classic'; });

  // --- AI uses bomb defensively against a close pursuer -----------------------
  const bombDefensive = await page.evaluate(() => {
    Game.objects = [];
    var p0 = Game.players[0];
    var p1 = Game.players[1];
    p0.x = 0; p0.y = 0; p0.angle = 0; p0.alive = true; p0.aiState = {};
    p1.x = 0; p1.y = -70; p1.alive = true; p1.frozen = true; // directly behind
    p0.powerup = Powerups.factory('bomb', p0);
    AI.handlePowerup(p0);
    return {
      energy: p0.powerup.energy,
      bombExists: !!Game.objects.find(o => o.type === 'Bomb')
    };
  });
  console.log('bombDefensive:', bombDefensive);
  check('AI uses bomb defensively when pursued', bombDefensive.energy < 100 && bombDefensive.bombExists);

  console.log('errors:', errors);
  await browser.close();
  server.close();

  if (errors.length) process.exit(1);
})();
