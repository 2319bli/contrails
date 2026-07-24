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
}).listen(8810);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.addInitScript(() => { window.disableAuth = true; });
  await page.goto('http://localhost:8810/');
  await page.waitForTimeout(800);

  await page.evaluate(() => {
    localStorage.clear();
    Settings.players = 2;
    Settings.aiPlayers = [false, false, false, false, false, false, false, false];
    Settings.startingPowerup = 'mine';
    Settings.map = '0';
    // Pause worm simulation until we've placed the players.
    window._origSimulate = Worm.prototype.simulate;
    Worm.prototype.simulate = function() {};
  });
  await page.click('.menu a.start');
  await page.waitForFunction(() => Game.state === 'started');
  await page.evaluate(() => {
    Settings.aiPlayers = [false, false, false, false, false, false, false, false];
    // Keep rounds alive while we test player death.
    Game.lastPlayerOvertime = 9999;
    // Wipe any spawn trails so our teleported players don't collide instantly.
    Game.ctx.clearRect(0, 0, cwidth, cheight);
    Game.ctx_bg.clearRect(0, 0, cwidth, cheight);
    Game.virtualPixels = Game.ctx.createImageData(cwidth, cheight);
    Game.players[0].x = 0; Game.players[0].y = 0; Game.players[0].angle = 0;
    Game.players[0].prevx = 0; Game.players[0].prevy = 0;
    Game.players[1].x = 300; Game.players[1].y = 300; Game.players[1].angle = 180;
    Game.players[1].prevx = 300; Game.players[1].prevy = 300;
    // Resume normal movement.
    Worm.prototype.simulate = window._origSimulate;
  });

  // 1) Drop a mine.
  const drop = await page.evaluate(() => {
    Game.players[0].powerup.use();
    var mine = Game.objects.find(o => o.type === 'Mine');
    return {
      mineExists: !!mine,
      owner: mine ? mine.owner : null,
      x: mine ? mine.x : null,
      y: mine ? mine.y : null,
      active: mine ? mine.active : null
    };
  });
  console.log('drop:', drop);

  // Move the owner far away before the mine arms.
  await page.waitForTimeout(50);
  await page.evaluate(() => {
    Game.players[0].x = -300; Game.players[0].y = 0;
    Game.players[0].prevx = -300; Game.players[0].prevy = 0;
    Game.players[0].angle = 0;
  });

  // 2) Another player drives over the armed mine and dies.
  await page.waitForTimeout(2100);
  await page.evaluate(() => {
    var mine = Game.objects.find(o => o.type === 'Mine');
    Game.players[1].x = mine.x; Game.players[1].y = mine.y;
    Game.players[1].prevx = mine.x; Game.players[1].prevy = mine.y;
    Game.players[1].alive = true;
  });
  await page.waitForTimeout(300);
  const playerTrigger = await page.evaluate(() => {
    var mine = Game.objects.find(o => o.type === 'Mine');
    var exp = Game.objects.find(o => o.type === 'Explosion');
    return {
      mineExists: !!mine,
      explosionExists: !!exp,
      p0alive: Game.players[0].alive,
      p1alive: Game.players[1].alive
    };
  });
  console.log('playerTrigger:', playerTrigger);

  // 3) A bullet detonates a mine.
  await page.evaluate(() => {
    Game.state = 'started';
    Game.lastPlayerOvertime = 9999;
    Game.ctx.clearRect(0, 0, cwidth, cheight);
    Game.virtualPixels = Game.ctx.createImageData(cwidth, cheight);
    Game.objects = [];
    Game.players[0].x = -300; Game.players[0].y = 0; Game.players[0].alive = true;
    Game.players[1].x = 200; Game.players[1].y = 200; Game.players[1].alive = true;
    var mine = new Mine(0, 0, 0);
    mine.armedAt = 0;
    Game.addObject(mine);
    Game.addObject(new Bullet(0, -100, 99, 0));
  });
  await page.waitForTimeout(300);
  const bulletTrigger = await page.evaluate(() => {
    return {
      mineExists: !!Game.objects.find(o => o.type === 'Mine'),
      explosionExists: !!Game.objects.find(o => o.type === 'Explosion')
    };
  });
  console.log('bulletTrigger:', bulletTrigger);

  // 4) A bomb explosion detonates a nearby mine.
  await page.evaluate(() => {
    Game.state = 'started';
    Game.lastPlayerOvertime = 9999;
    Game.ctx.clearRect(0, 0, cwidth, cheight);
    Game.virtualPixels = Game.ctx.createImageData(cwidth, cheight);
    Game.objects = [];
    Game.players[0].x = -300; Game.players[0].y = 0; Game.players[0].alive = true;
    Game.players[1].x = 200; Game.players[1].y = 200; Game.players[1].alive = true;
    var mine = new Mine(0, 0, 0);
    mine.armedAt = 0;
    Game.addObject(mine);
    Game.addObject(new Explosion(0, 0, 99));
  });
  await page.waitForTimeout(300);
  const explosionTrigger = await page.evaluate(() => {
    return {
      mineExists: !!Game.objects.find(o => o.type === 'Mine'),
      explosionExists: !!Game.objects.find(o => o.type === 'Explosion')
    };
  });
  console.log('explosionTrigger:', explosionTrigger);

  // 5) Digging detonates a mine in the forward semicircle.
  await page.evaluate(() => {
    Game.state = 'started';
    Game.lastPlayerOvertime = 9999;
    Game.ctx.clearRect(0, 0, cwidth, cheight);
    Game.virtualPixels = Game.ctx.createImageData(cwidth, cheight);
    Game.objects = [];
    Game.players[0].x = 0; Game.players[0].y = 0; Game.players[0].angle = 0; Game.players[0].alive = true;
    Game.players[0].powerup = Powerups.factory('dig', Game.players[0]);
    Game.players[0].powerup.inUse = true;
    Game.players[0].digging = true;
    Game.players[1].x = 200; Game.players[1].y = 200; Game.players[1].alive = true;
    var mine = new Mine(0, 30, 0);
    mine.armedAt = 0;
    Game.addObject(mine);
    Game.players[0].powerup._dig();
  });
  await page.waitForTimeout(300);
  const digTrigger = await page.evaluate(() => {
    return {
      mineExists: !!Game.objects.find(o => o.type === 'Mine'),
      explosionExists: !!Game.objects.find(o => o.type === 'Explosion')
    };
  });
  console.log('digTrigger:', digTrigger);

  console.log('errors:', errors);
  await browser.close();
  server.close();

  if (errors.length) process.exit(1);
  if (!drop.mineExists || drop.owner !== 0 || !drop.active) process.exit(1);
  if (playerTrigger.mineExists || !playerTrigger.explosionExists || !playerTrigger.p0alive || playerTrigger.p1alive) process.exit(1);
  if (bulletTrigger.mineExists) process.exit(1);
  if (explosionTrigger.mineExists || !explosionTrigger.explosionExists) process.exit(1);
  if (digTrigger.mineExists || !digTrigger.explosionExists) process.exit(1);
})();
