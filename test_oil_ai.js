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
}).listen(8807);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.addInitScript(() => { window.disableAuth = true; });
  await page.goto('http://localhost:8807/');
  await page.waitForTimeout(800);

  await page.evaluate(() => {
    Settings.players = 2;
    Settings.aiPlayers = [true, false, false, false, false, false, false, false];
    Settings.map = '0';
  });
  await page.click('.menu a.start');
  await page.waitForTimeout(1000);

  const result = await page.evaluate(() => {
    var p = Game.players[0];
    var other = Game.players[1];
    // Stop the game loop from running AI for this player automatically.
    Settings.aiPlayers[0] = false;

    // Force the AI to want a sharp right turn.
    var originalChooser = AI.chooseTargetAngle;
    AI.chooseTargetAngle = function(player) { return 90; };

    // Put the players in safe, known positions so the test is deterministic.
    p.alive = true;
    p.x = 500;
    p.y = 360;
    other.x = 900;
    other.y = 600;

    // 1) Without oil the AI should turn toward 90 degrees.
    p.angle = 0;
    p.oilyDistance = 0;
    AI.update(p);
    var angleWithoutOil = p.angle;

    // 2) With oil the AI must not turn at all.
    p.angle = 0;
    p.oilyDistance = 999;
    AI.update(p);
    var angleWithOil = p.angle;

    AI.chooseTargetAngle = originalChooser;

    return { angleWithoutOil: angleWithoutOil, angleWithOil: angleWithOil };
  });

  console.log('result:', result);
  console.log('errors:', errors);

  await browser.close();
  server.close();

  var turnedWithoutOil = Math.abs(result.angleWithoutOil) > 0.01;
  var stayedWithOil = Math.abs(result.angleWithOil) < 0.01;
  if (errors.length || !turnedWithoutOil || !stayedWithOil) process.exit(1);
})();
