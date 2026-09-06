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
}).listen(8825);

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
  await page.goto('http://localhost:8825/');
  await page.waitForTimeout(800);

  function check(name, cond) {
    console.log((cond ? 'PASS' : 'FAIL') + ' ' + name);
    if (!cond) failures.push(name);
  }
  async function startWith(settings) {
    await page.evaluate(s => {
      Object.assign(Settings, s);
      // Deterministic blank map (Settings.map '0' actually means *random*).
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
      // startGame's step() call consumes the quit flag and returns without
      // scheduling the next frame - kick the loop again so it keeps running.
      Game.quit = false;
      Game.step();
      windowFocused = true;
      FPS.onTick();
    }, settings);
    await page.waitForFunction(() => Game.state === 'started', null, { timeout: 5000 });
  }

  const base = {
    players: 2,
    aiPlayers: [false, false, false, false, false, false, false, false],
    numPowerups: 0,
    map: '0',
    startingPowerup: 'none'
  };

  // --- Bug 1: mini right after spawning must not kill you -------------------
  await startWith(Object.assign({}, base, { startingPowerup: 'mini' }));
  await page.evaluate(() => {
    Game.lastPlayerOvertime = 9999;
    // Freeze the simulation, place players deterministically, stamp heads.
    var orig = Worm.prototype.simulate;
    Worm.prototype.simulate = function() {};
    var p0 = Game.players[0], p1 = Game.players[1];
    p0.x = 0; p0.y = 0; p0.prevx = 0; p0.prevy = 0; p0.angle = 0;
    p1.x = 400; p1.y = 300; p1.prevx = 400; p1.prevy = 300; p1.angle = 0;
    p1.frozen = true; // keep the second player parked far away
    p0.drawHead(true); // fat head collision circle, as at spawn
    Game._initialSlowdown = 5; // round-start slow-mo: tiny steps per frame
    p0.powerup.use();  // activate mini immediately
    Worm.prototype.simulate = orig;
  });
  await page.waitForTimeout(1200);
  const miniState = await page.evaluate(() => ({
    alive: Game.players[0].alive,
    mini: Game.players[0].mini,
    thickness: Game.players[0].thickness,
    moved: Math.abs(Game.players[0].x) + Math.abs(Game.players[0].y)
  }));
  check('mini at spawn: player survives', miniState.alive === true);
  check('mini at spawn: still mini', miniState.mini === true && miniState.thickness === 4.5);
  check('mini at spawn: game actually simulated', miniState.moved > 4);

  // --- Bug 1b: mini must not ignore all collisions ---------------------------
  await startWith(Object.assign({}, base, { startingPowerup: 'mini' }));
  const miniGrace = await page.evaluate(() => {
    var p = Game.players[0];
    p.powerup.use();
    return {
      ignoreSensorDistance: p.ignoreSensorDistance,
      ignoreFront: p.ignoreFrontSensorCounter,
      ignoreSide: p.ignoreSideSensorsCounter
    };
  });
  check('mini use does not disable all collision sensors',
    !miniGrace.ignoreSensorDistance && !miniGrace.ignoreFront && !miniGrace.ignoreSide);

  // --- Bug 2: spawns must be clear of walls (map 5 grey bar; also covers the
  // tweaked ring/plus/saltire maps 8-10) --------------------------------------
  for (const mapNum of [5, 8, 9, 10]) {
    const spawnCheck = await page.evaluate(m => new Promise(resolve => {
      Settings.players = 8;
      GameMap.currentMap = m;
      GameMap.generateSpawnPoints();
      var locs = GameMap.spawnLocations;
      var img = new Image();
      img.onload = function() {
        var off = document.createElement('canvas');
        off.width = cwidth; off.height = cheight;
        var octx = off.getContext('2d');
        octx.drawImage(img, 0, 0);
        var data = octx.getImageData(0, 0, cwidth, cheight).data;
        var bad = [];
        for (var i = 0; i < locs.length; i++) {
          var cx = Math.round(locs[i][0] + cwidth / 2);
          var cy = Math.round(cheight / 2 - locs[i][1]);
          var worst = 0;
          for (var py = cy - 12; py <= cy + 12; py++) {
            for (var px = cx - 12; px <= cx + 12; px++) {
              var dx = px - cx, dy = py - cy;
              if (dx * dx + dy * dy > 144) continue;
              if (data[(py * cwidth + px) * 4 + 3] > worst) worst = data[(py * cwidth + px) * 4 + 3];
            }
          }
          if (worst > 0) bad.push({ i: i, x: locs[i][0], y: locs[i][1] });
        }
        resolve({ count: locs.length, bad: bad });
      };
      img.src = 'data:image/png;base64,' + MapMasks[m - 1];
    }), mapNum);
    check('map ' + mapNum + ': 8 spawn points generated', spawnCheck.count === 8);
    check('map ' + mapNum + ': no spawn touches a wall', spawnCheck.bad.length === 0);
  }

  // --- Bug 3: every configured power-up spawns at round start -----------------
  await startWith(Object.assign({}, base, { numPowerups: 0 }));
  const puCount = await page.evaluate(() => {
    Game.lastPlayerOvertime = 9999;
    Game.objects = [];
    // Worst case: players clustered in one spot.
    Game.players.forEach(p => { p.x = 0; p.y = 0; });
    for (var i = 0; i < 20; i++) Game.spawnPowerup(true);
    return Game.objects.filter(o => o.type === 'PowerupPickup').length;
  });
  check('all 20 power-ups placed at round start', puCount === 20);

  // --- Bug 4: split clones pick up and use power-ups independently ------------
  await startWith(Object.assign({}, base, { startingPowerup: 'split' }));
  const splitState = await page.evaluate(() => {
    Game.lastPlayerOvertime = 9999;
    var master = Game.players[0];
    master.powerup.use(); // split!
    var clone = Game.players[Game.players.length - 1];
    Game.addObject(new PowerupPickup(master.x, master.y, -1, 'shield'));
    Game.addObject(new PowerupPickup(clone.x, clone.y, -1, 'ghost'));
    master._interactWithObjects();
    clone._interactWithObjects();
    var afterPickup = {
      count: Game.players.length,
      master: master.powerup && master.powerup.type,
      clone: clone.powerup && clone.powerup.type
    };
    // The AI mirror must not stomp the clone's own power-up.
    if (clone.aiCloneOf) AI.update(clone);
    var afterMirror = clone.powerup && clone.powerup.type;
    // And the clone can use its own power-up.
    if (clone.powerup) clone.powerup.use();
    return {
      count: afterPickup.count,
      master: afterPickup.master,
      clone: afterPickup.clone,
      afterMirror: afterMirror,
      ghostOn: !!clone.ghost
    };
  });
  check('split creates a clone', splitState.count === 3);
  check('master picked up its own power-up', splitState.master === 'shield');
  check('clone picked up a different power-up', splitState.clone === 'ghost');
  check('AI mirror keeps clone power-up', splitState.afterMirror === 'ghost');
  check('clone can use its power-up', splitState.ghostOn === true);

  // --- Bug 5: spikes are drawn with rounded caps ------------------------------
  const spikeCaps = await page.evaluate(() => {
    var p = Game.players[1];
    p.powerup = Powerups.factory('spikes', p);
    var caps = [];
    var orig = Game.ctx.stroke.bind(Game.ctx);
    Game.ctx.stroke = function() { caps.push(Game.ctx.lineCap); return orig(); };
    p.powerup.use();
    Game.ctx.stroke = orig;
    return caps;
  });
  check('spikes stroked with round caps', spikeCaps.length === 3 && spikeCaps.every(c => c === 'round'));

  // --- Bug 6: using spikes instantly must not kill the user -------------------
  await startWith(Object.assign({}, base, { startingPowerup: 'spikes' }));
  const spikeSurvival = await page.evaluate(() => {
    Game.lastPlayerOvertime = 9999;
    var p = Game.players[0];
    var other = Game.players[1];
    other.x = 300; other.y = 0; other.frozen = true;
    p.x = 0; p.y = 0; p.angle = 0;
    p.powerup.use();
    return { startedAlive: p.alive };
  });
  await page.waitForTimeout(400);
  const spikeAfter = await page.evaluate(() => ({
    alive: Game.players[0].alive,
    frontCounter: Game.players[0].ignoreFrontSensorCounter
  }));
  check('spikes instant use: player survives', spikeSurvival.startedAlive && spikeAfter.alive === true);
  check('spikes instant use: front sensor grace decrements', spikeAfter.frontCounter < 4);

  // --- Bug 7: split clone then original death scores the winner once ---------
  await startWith(Object.assign({}, base, { startingPowerup: 'split' }));
  await page.evaluate(() => {
    Game.lastPlayerOvertime = 9999;
    var master = Game.players[0];
    var other = Game.players[1];
    other.x = 300; other.y = 0; other.frozen = true;
    master.x = 0; master.y = 0; master.angle = 0;
    master.powerup.use(); // creates clone at players[2]
    var clone = Game.players[2];
    clone.die();
    master.die();
  });
  await page.waitForTimeout(100);
  const splitScore = await page.evaluate(() => {
    Game.state = 'roundEnd';
    var before = Game.players[1].score;
    GUI.showEndRoundPopup();
    return {
      deadEntries: Game.playersDead.map(d => d.player),
      before: before,
      after: Game.players[1].score
    };
  });
  check('split scoring: other player gets winning point', splitScore.after === splitScore.before + 1);
  check('split scoring: dead list contains split player once', splitScore.deadEntries.filter(n => n === 0).length === 1);

  // --- Bug 8: bullet through a wall must not leave thin remnants -------------
  await startWith(Object.assign({}, base, { startingPowerup: 'shot' }));
  await page.evaluate(() => {
    Game.lastPlayerOvertime = 9999;
    var shooter = Game.players[0];
    var other = Game.players[1];
    other.x = 300; other.y = 0; other.frozen = true;
    // Fire horizontally across the middle of the canvas.
    shooter.x = -200; shooter.y = 0; shooter.angle = 90; shooter.frozen = true;
    var wallX = 500, wallY = 300, wallW = 40, wallH = 200;
    Game.ctx_bg.fillStyle = 'rgb(233, 30, 99)';
    Game.ctx_bg.fillRect(wallX, wallY, wallW, wallH);
    var data = Game.virtualPixels.data;
    for (var py = wallY; py < wallY + wallH; py++) {
      for (var px = wallX; px < wallX + wallW; px++) {
        data[(py * cwidth + px) * 4 + 3] = 255;
      }
    }
    shooter.powerup = Powerups.factory('shot', shooter);
    shooter.powerup.use();
  });
  await page.waitForTimeout(700);
  const bulletClear = await page.evaluate(() => {
    var img = Game.ctx_bg.getImageData(0, 0, cwidth, cheight).data;
    var maxAlpha = 0;
    // Sample through the wall along the bullet's horizontal path (canvas y = 360).
    for (var x = 490; x <= 550; x++) {
      for (var y = 355; y <= 365; y++) {
        var a = img[(y * cwidth + x) * 4 + 3];
        if (a > maxAlpha) maxAlpha = a;
      }
    }
    return { maxAlpha: maxAlpha };
  });
  check('bullet through wall: no thin remnants left', bulletClear.maxAlpha < 30);

  // --- Dark mode toggle and persistence --------------------------------------
  await startWith(base);
  const darkTheme = await page.evaluate(() => {
    Settings.darkMode = true;
    Settings.save();
    Settings.applyTheme();
    return document.documentElement.dataset.theme;
  });
  await page.reload({ waitUntil: 'networkidle' });
  const themeAfterReload = await page.evaluate(() => document.documentElement.dataset.theme);
  check('dark mode: toggles and persists across reload', darkTheme === 'dark' && themeAfterReload === 'dark');

  // --- Dark mode gameplay arena ----------------------------------------------
  await startWith(Object.assign({}, base, { darkMode: true }));
  const gamePixels = await page.evaluate(() => {
    return new Promise(function(resolve) {
      var img = new Image();
      img.onload = function() {
        GameMap._drawBackgroundMap(img);
        var bg = Game.ctx_bg.getImageData(0, 0, cwidth, cheight).data;
        var under = Game.ctx_under.getImageData(0, 0, cwidth, cheight).data;
        function get(data, x, y) {
          var i = (y * cwidth + x) * 4;
          return { r: data[i], g: data[i + 1], b: data[i + 2], a: data[i + 3] };
        }
        var containerBg = window.getComputedStyle(document.querySelector('.game .container')).backgroundImage;
        resolve({ empty: get(under, 200, 360), wall: get(bg, 500, 360), containerBg: containerBg });
      };
      img.src = 'maps/1.png';
    });
  });
  console.log('gamePixels:', gamePixels);
  check('dark mode gameplay: under-canvas is transparent so the background pattern shows',
    gamePixels.empty.a === 0);
  check('dark mode gameplay: container has a textured background',
    gamePixels.containerBg.indexOf('url(') !== -1);
  check('dark mode gameplay: walls keep their colour and stay visible',
    gamePixels.wall.r > 150 &&
    gamePixels.wall.g < 110 &&
    gamePixels.wall.b > 80);

  console.log('errors:', errors);
  await browser.close();
  server.close();

  if (errors.length) process.exit(1);
  if (failures.length) { console.log('failures:', failures); process.exit(1); }
})();
