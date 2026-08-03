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
}).listen(8827);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  const failures = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => {
    if (msg.type() === 'error' && !msg.text().includes('Failed to load resource')) errors.push(msg.text());
  });
  await page.addInitScript(() => { window.disableAuth = true; });
  await page.goto('http://localhost:8827/');
  await page.waitForTimeout(800);

  function check(name, cond) {
    console.log((cond ? 'PASS' : 'FAIL') + ' ' + name);
    if (!cond) failures.push(name);
  }

  await page.evaluate(() => {
    Object.assign(Settings, {
      players: 2,
      aiPlayers: [false, false, false, false, false, false, false, false],
      numPowerups: 0,
      map: '0',
      mode: 'laser',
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

  const knownTypes = ['vLeftQuarter','vLeftThird','vHalf','vRightThird','vRightQuarter','hTopThird','hHalf','hBottomThird','leadingDiagonal','backwardsDiagonal'];

  // First volley is scheduled one cycle after round start.
  const schedule = await page.evaluate(() => ({
    roundStart: Game.roundStartedTime,
    nextFire: Lasers.nextFire,
    cycle: Lasers.cycle,
    activeTypes: Lasers.activeTypes
  }));
  check('laser mode schedules first volley one cycle after round start',
    Math.abs(schedule.nextFire - schedule.roundStart - schedule.cycle) < 50);
  check('laser mode selects a valid attack pattern',
    schedule.activeTypes.length > 0 && schedule.activeTypes.every(t => knownTypes.includes(t)));

  // Fix the pattern for the deterministic tests below.
  await page.evaluate(() => { Lasers.setTypes(['vLeftQuarter', 'vHalf', 'vRightQuarter']); });

  // Place player 0 directly under the left-quarter vertical laser and player 1 somewhere safe.
  await page.evaluate(() => {
    Game.players[0].x = -250;
    Game.players[0].y = 0;
    Game.players[0].prevx = -250;
    Game.players[0].prevy = 0;
    Game.players[0].angle = 0;
    Game.players[0].alive = true;

    Game.players[1].x = 400;
    Game.players[1].y = -200;
    Game.players[1].prevx = 400;
    Game.players[1].prevy = -200;
    Game.players[1].alive = true;
  });

  // Trigger a warning: it should be visible but not lethal yet.
  await page.evaluate(() => {
    Lasers.setTypes(['vLeftQuarter']);
    var now = Date.now();
    Lasers.nextFire = now + 100;
    Lasers.nextWarning = now - 1900;
    Lasers.update();
  });
  const warningState = await page.evaluate(() => ({
    state: Lasers.state,
    p0alive: Game.players[0].alive,
    p1alive: Game.players[1].alive
  }));
  check('laser warning phase does not kill players', warningState.state === 'warning' && warningState.p0alive && warningState.p1alive);

  // Trigger active fire: player 0 should die, player 1 should survive.
  // Also draw a fake wall pixel in the beam path and one outside it.
  await page.evaluate(() => {
    Lasers.setTypes(['vLeftQuarter']);
    Game.players[0].alive = true;
    Game.players[0].x = -250;
    Game.players[0].y = 0;
    Game.players[0].prevx = -250;
    Game.players[0].prevy = 0;
    Game.virtualPixels.data[(360 * cwidth + 250) * 4 + 3] = 255;
    Game.virtualPixels.data[(360 * cwidth + 350) * 4 + 3] = 255;
    var now = Date.now();
    Lasers.nextFire = now - 100;
    Lasers.nextWarning = now - 3100;
    Lasers.update();
  });
  const fireState = await page.evaluate(() => ({
    state: Lasers.state,
    p0alive: Game.players[0].alive,
    p1alive: Game.players[1].alive,
    inBeam: Game.virtualPixels.data[(360 * cwidth + 250) * 4 + 3],
    outOfBeam: Game.virtualPixels.data[(360 * cwidth + 350) * 4 + 3]
  }));
  check('laser fire phase kills player in beam', fireState.state === 'firing' && !fireState.p0alive && fireState.p1alive);
  check('laser fire removes trail/wall in beam', fireState.inBeam === 0);
  check('laser fire does not remove pixels outside beam', fireState.outOfBeam > 0);

  // Shield protects a player standing in the beam.
  await page.evaluate(() => {
    Lasers.setTypes(['vLeftQuarter']);
    Game.players[0].alive = true;
    Game.players[0].x = -250;
    Game.players[0].y = 0;
    Game.players[0].prevx = -250;
    Game.players[0].prevy = 0;
    if (Game.players[0].powerup) Game.players[0].powerup.detach();
    Game.players[0].powerup = Powerups.factory('shield', Game.players[0]);
    Game.players[0].powerup.use();
    var now = Date.now();
    Lasers.nextFire = now - 100;
    Lasers.nextWarning = now - 3100;
    Lasers.update();
  });
  const shieldState = await page.evaluate(() => ({
    state: Lasers.state,
    p0alive: Game.players[0].alive,
    shieldActive: Game.players[0].shield && Game.players[0].powerup && Game.players[0].powerup.inUse
  }));
  check('shield protects player from laser', shieldState.state === 'firing' && shieldState.p0alive && shieldState.shieldActive);

  // Ghost protects a player standing in the beam.
  await page.evaluate(() => {
    Lasers.setTypes(['vLeftQuarter']);
    Game.players[0].alive = true;
    Game.players[0].x = -250;
    Game.players[0].y = 0;
    Game.players[0].prevx = -250;
    Game.players[0].prevy = 0;
    if (Game.players[0].powerup) Game.players[0].powerup.detach();
    Game.players[0].powerup = Powerups.factory('ghost', Game.players[0]);
    Game.players[0].powerup.use();
    var now = Date.now();
    Lasers.nextFire = now - 100;
    Lasers.nextWarning = now - 3100;
    Lasers.update();
  });
  const ghostState = await page.evaluate(() => ({
    state: Lasers.state,
    p0alive: Game.players[0].alive,
    ghostActive: Game.players[0].ghost && Game.players[0].powerup && Game.players[0].powerup.inUse
  }));
  check('ghost protects player from laser', ghostState.state === 'firing' && ghostState.p0alive && ghostState.ghostActive);

  // Both diagonals pattern clears the centre crossing and leaves off-diagonal pixels alone.
  await page.evaluate(() => {
    Game.virtualPixels.data[(360 * cwidth + 500) * 4 + 3] = 255;
    Game.virtualPixels.data[(100 * cwidth + 100) * 4 + 3] = 255;
    Lasers.setTypes(['leadingDiagonal', 'backwardsDiagonal']);
    var now = Date.now();
    Lasers.nextFire = now - 100;
    Lasers.nextWarning = now - 2100;
    Lasers.update();
  });
  const diagState = await page.evaluate(() => ({
    state: Lasers.state,
    center: Game.virtualPixels.data[(360 * cwidth + 500) * 4 + 3],
    offDiag: Game.virtualPixels.data[(100 * cwidth + 100) * 4 + 3]
  }));
  check('bothDiagonals pattern removes centre pixel', diagState.state === 'firing' && diagState.center === 0);
  check('bothDiagonals pattern keeps off-diagonal pixel', diagState.offDiag > 0);

  await browser.close();
  server.close();

  if (errors.length) {
    console.log('errors:', errors);
    process.exit(1);
  }
  if (failures.length) {
    console.log('failures:', failures);
    process.exit(1);
  }
})();
