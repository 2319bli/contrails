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
}).listen(8806);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.addInitScript(() => { window.disableAuth = true; });
  await page.goto('http://localhost:8806/');
  await page.waitForTimeout(800);

  await page.evaluate(() => {
    Settings.players = 2;
    Settings.aiPlayers = [false, false, false, false, false, false, false, false];
    Settings.startingPowerup = 'shield';
    Settings.map = '0';
  });
  await page.click('.menu a.start');
  await page.waitForTimeout(1000);

  // Move the second player far away so it can't interfere with the test.
  await page.evaluate(() => {
    Game.players[1].x = 400;
    Game.players[1].y = 400;
    Game.players[1].prevx = 400;
    Game.players[1].spawny = 400;
  });

  // Activate shield for player 0
  await page.evaluate(() => {
    var p = Game.players[0];
    if (p.powerup) p.powerup.use();
  });

  // Fire a bullet from near player 0 heading roughly at them
  const before = await page.evaluate(() => {
    var p = Game.players[0];
    var bullet = new Bullet(p.x, p.y - 30, 99, 0); // from below, heading up
    Game.addObject(bullet);
    return { alive: p.alive, shield: p.shield, inUse: p.powerup ? p.powerup.inUse : false, bulletAngle: bullet.angle };
  });
  console.log('before:', before);

  await page.waitForTimeout(500);

  const after = await page.evaluate(() => {
    var p = Game.players[0];
    var bullet = Game.objects.find(o => o.type === 'Bullet' && o.owner === 99);
    return { alive: p.alive, bulletExists: !!bullet, bulletAngle: bullet ? bullet.angle : null };
  });
  console.log('after bullet deflect:', after);

  // Test bomb explosion protection
  await page.evaluate(() => {
    var p = Game.players[0];
    var exp = new Explosion(p.x + 5, p.y, 99);
    Game.addObject(exp);
  });
  await page.waitForTimeout(300);
  const afterBomb = await page.evaluate('Game.players[0].alive');
  console.log('after bomb inside shield:', afterBomb);

  console.log('errors:', errors);
  await browser.close();
  server.close();
  if (errors.length || !after.alive || after.bulletAngle === before.bulletAngle) process.exit(1);
})();
