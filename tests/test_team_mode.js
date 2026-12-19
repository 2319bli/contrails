const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
  const p = path.join(__dirname, '..', pathname === '/' ? 'index.html' : pathname);
  fs.readFile(p, (err, data) => {
    if (err) { res.writeHead(404); res.end(); return; }
    const ext = path.extname(p);
    const ct = {'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png'}[ext] || 'application/octet-stream';
    res.writeHead(200, {'Content-Type': ct});
    res.end(data);
  });
}).listen(8826, '127.0.0.1');

(async () => {
  const browser = await chromium.launch({ chromiumSandbox: true });
  const page = await browser.newPage();
  const errors = [];
  const failures = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => {
    if (msg.type() === 'error' && !msg.text().includes('Failed to load resource')) errors.push(msg.text());
  });
  await page.addInitScript(() => { window.disableAuth = true; });
  await page.goto('http://127.0.0.1:8826/');
  await page.waitForTimeout(800);

  function check(name, cond) {
    console.log((cond ? 'PASS' : 'FAIL') + ' ' + name);
    if (!cond) failures.push(name);
  }

  async function startWith(settings) {
    await page.evaluate(s => {
      Object.assign(Settings, s);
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
    }, settings);
    await page.waitForFunction(() => Game.state === 'started', null, { timeout: 5000 });
  }

  const base = {
    players: 4,
    aiPlayers: [false, false, false, false, false, false, false, false],
    numPowerups: 0,
    map: '0',
    startingPowerup: 'none',
    playerTeams: [0, 4, 0, 4, 0, 4, 0, 4]
  };

  // --- Invalid team configuration: all players on the same team ---------------
  await page.evaluate(() => {
    Settings.mode = 'team';
    Settings.players = 4;
    Settings.playerTeams = [0, 0, 0, 0, 0, 0, 0, 0];
    GUI.validateTeams();
  });
  const invalidState = await page.evaluate(() => ({
    disabled: $('.menu a.start').hasClass('disabled'),
    error: $('.menu .teamError').text()
  }));
  check('team mode disables start when all players are on the same team', invalidState.disabled);
  check('team mode shows error when all players are on the same team', /at least two different teams/.test(invalidState.error));

  check('invalid teams expose the disabled state to assistive technology', await page.isDisabled('.menu a.start'));
  // Verify that the click handler also refuses to start an invalid game.
  await page.dispatchEvent('.menu a.start', 'click');
  await page.waitForTimeout(200);
  const stillMenu = await page.evaluate(() => Game.state);
  check('team mode does not start when all players are on the same team', stillMenu !== 'started');

  // --- Team assignments: even-numbered players vs odd-numbered players --------
  await startWith(Object.assign({}, base, { mode: 'team' }));
  const teams = await page.evaluate(() => Game.players.map(p => p.team));
  check('team mode assigns players 0,2 to team 0', teams[0] === 0 && teams[2] === 0);
  check('team mode assigns players 1,3 to team 4', teams[1] === 4 && teams[3] === 4);
  const teamClasses = await page.evaluate(() => ({
    p0: $('.player.p0').hasClass('team0'),
    p1: $('.player.p1').hasClass('team4'),
    p2: $('.player.p2').hasClass('team0'),
    p3: $('.player.p3').hasClass('team4')
  }));
  check('team mode HUD panels show team classes', teamClasses.p0 && teamClasses.p1 && teamClasses.p2 && teamClasses.p3);
  const teamScoreText = await page.evaluate(() => jQuery('.teamScores').text());
  check('team mode sidebar shows team scores', /Red:\s*0\s*pts/.test(teamScoreText) && /Blue:\s*0\s*pts/.test(teamScoreText));
  const scoreHidden = await page.evaluate(() => jQuery('.player.p0 .score').css('visibility') === 'hidden');
  check('team mode hides per-player score but keeps the gap', scoreHidden);

  // --- Friendly fire in classic mode: same-team bullet kills ------------------
  await startWith(Object.assign({}, base, { mode: 'classic' }));
  const noTeamClasses = await page.evaluate(() => {
    var has = false;
    for (var i = 0; i < Game.numPlayers; i++) {
      if (jQuery('.player.p'+i).hasClass('team0') || jQuery('.player.p'+i).hasClass('team4')) has = true;
    }
    return !has;
  });
  check('classic mode HUD has no team classes', noTeamClasses);
  const scoreVisible = await page.evaluate(() => jQuery('.player.p0 .score').css('visibility') !== 'hidden');
  check('classic mode shows per-player score', scoreVisible);
  const classicKill = await page.evaluate(() => {
    Game.lastPlayerOvertime = 9999;
    var shooter = Game.players[0];
    var target = Game.players[2]; // same team in team mode, but classic ignores teams
    shooter.x = 0; shooter.y = 0; shooter.angle = 0;
    target.x = 0; target.y = 220; target.angle = 0;
    // Freeze everyone so only the bullet moves.
    for (var i = 0; i < Game.numPlayers; i++) Game.players[i].frozen = true;
    // Stamp heads for visual/collision state and give the shooter a shot.
    shooter.drawHead(true);
    target.drawHead(true);
    shooter.powerup = Powerups.factory('shot', shooter);
    shooter.powerup.use();
    return { bulletExists: Game.objects.some(o => o.type === 'Bullet'), targetAliveBefore: target.alive };
  });
  await page.waitForTimeout(500);
  const classicAfter = await page.evaluate(() => ({
    targetAlive: Game.players[2].alive,
    bulletExists: Game.objects.some(o => o.type === 'Bullet')
  }));
  check('classic mode: same-team bullet still kills (friendly fire on)', classicKill.targetAliveBefore && !classicAfter.targetAlive);

  // --- Friendly fire on in team mode: same-team bullet kills ------------------
  await startWith(Object.assign({}, base, { mode: 'team' }));
  const teamKill = await page.evaluate(() => {
    Game.lastPlayerOvertime = 9999;
    var shooter = Game.players[0];
    var target = Game.players[2]; // teammate
    shooter.x = 0; shooter.y = 0; shooter.angle = 0;
    target.x = 0; target.y = 220; target.angle = 0;
    for (var i = 0; i < Game.numPlayers; i++) Game.players[i].frozen = true;
    shooter.drawHead(true);
    target.drawHead(true);
    shooter.powerup = Powerups.factory('shot', shooter);
    shooter.powerup.use();
    return { bulletExists: Game.objects.some(o => o.type === 'Bullet'), targetAliveBefore: target.alive };
  });
  await page.waitForTimeout(500);
  const teamAfter = await page.evaluate(() => ({
    targetAlive: Game.players[2].alive,
    bulletExists: Game.objects.some(o => o.type === 'Bullet')
  }));
  check('team mode: same-team bullet kills teammate (friendly fire on)', teamKill.targetAliveBefore && !teamAfter.targetAlive);

  // --- Teammates cannot pass through each other -----------------------------
  await startWith(Object.assign({}, base, { mode: 'team' }));
  const overlap = await page.evaluate(() => {
    Game.lastPlayerOvertime = 9999;
    var p0 = Game.players[0];
    var p2 = Game.players[2];
    p0.x = 0; p0.y = 0; p0.prevx = 0; p0.prevy = 0; p0.angle = 0;
    p2.x = 0; p2.y = 0; p2.prevx = 0; p2.prevy = 0; p2.angle = 0;
    p0.ignoreCloneCollisionCounter = 0;
    p2.ignoreCloneCollisionCounter = 0;
    return p0._detectCollision();
  });
  check('team mode: overlapping teammates collide', overlap === 2);

  // --- Round over screen orders teams 1st then 2nd with colours --------------
  await startWith(Object.assign({}, base, { mode: 'team' }));
  const popup = await page.evaluate(() => {
    Game.lastPlayerOvertime = 9999;
    Game.players[1].alive = false;
    Game.players[3].alive = false;
    Game.players[1].updateHUD();
    Game.players[3].updateHUD();
    Game.state = 'roundEnd';
    GUI.showEndRoundPopup();
    var rows = jQuery('.statsPopup .stats .row');
    return {
      rowCount: rows.length,
      first: rows.eq(0).find('.pl').text(),
      firstPlace: rows.eq(0).find('.place').text(),
      firstScore: rows.eq(0).find('.score').text(),
      firstColor: rows.eq(0).find('.pl').css('color'),
      second: rows.eq(1).find('.pl').text(),
      secondPlace: rows.eq(1).find('.place').text(),
      secondScore: rows.eq(1).find('.score').text(),
      secondColor: rows.eq(1).find('.pl').css('color')
    };
  });
  check('round over popup shows two team rows', popup.rowCount === 2);
  check('round over popup puts winner first', /Red/.test(popup.first) && /1/.test(popup.firstPlace));
  check('round over popup puts loser second', /Blue/.test(popup.second) && /2/.test(popup.secondPlace));
  check('round over popup colours winner red', popup.firstColor === 'rgb(231, 76, 60)' || popup.firstColor === '#e74c3c');
  check('round over popup colours loser blue', popup.secondColor === 'rgb(52, 152, 219)' || popup.secondColor === '#3498db');
  check('round over popup shows winner +1 point', /\+1\s*=\s*1\s*pt/.test(popup.firstScore));
  check('round over popup shows loser +0 points', /\+0\s*=\s*0\s*pts/.test(popup.secondScore));

  // --- Round over winner is that round's winner, not overall leader ----------
  await startWith(Object.assign({}, base, { mode: 'team', ptsToWin: 5 }));
  const roundWinnerOrder = await page.evaluate(() => {
    Game.lastPlayerOvertime = 9999;
    // Give Blue a higher overall score, but make Red win this round.
    Game.players[0].score = 1; Game.players[2].score = 1;
    Game.players[1].score = 3; Game.players[3].score = 3;
    Game.players[1].alive = false;
    Game.players[3].alive = false;
    Game.players[1].updateHUD();
    Game.players[3].updateHUD();
    Game.state = 'roundEnd';
    GUI.showEndRoundPopup();
    var rows = jQuery('.statsPopup .stats .row');
    return {
      first: rows.eq(0).find('.pl').text(),
      firstPlace: rows.eq(0).find('.place').text(),
      firstScore: rows.eq(0).find('.score').text(),
      second: rows.eq(1).find('.pl').text(),
      secondPlace: rows.eq(1).find('.place').text(),
      secondScore: rows.eq(1).find('.score').text()
    };
  });
  check('round over popup shows round winner first', /Red/.test(roundWinnerOrder.first) && /1/.test(roundWinnerOrder.firstPlace));
  check('round over popup shows round loser second', /Blue/.test(roundWinnerOrder.second) && /2/.test(roundWinnerOrder.secondPlace));
  check('round over popup shows round winner +1 = 2 pts', /\+1\s*=\s*2\s*pts/.test(roundWinnerOrder.firstScore));
  check('round over popup shows round loser +0 = 3 pts', /\+0\s*=\s*3\s*pts/.test(roundWinnerOrder.secondScore));

  // --- Results screen orders teams 1st then 2nd with colours -----------------
  await startWith(Object.assign({}, base, { mode: 'team', ptsToWin: 5 }));
  const results = await page.evaluate(() => {
    Game.players[0].score = 5;
    Game.players[2].score = 5;
    Game.players[1].score = 2;
    Game.players[3].score = 2;
    Game.state = 'results';
    GUI.showResultsScreen();
    var rows = jQuery('.resultsPopup .stats .row');
    return {
      rowCount: rows.length,
      first: rows.eq(0).find('.pl').text(),
      firstPlace: rows.eq(0).find('.place').text(),
      firstColor: rows.eq(0).find('.pl').css('color'),
      second: rows.eq(1).find('.pl').text(),
      secondPlace: rows.eq(1).find('.place').text(),
      secondColor: rows.eq(1).find('.pl').css('color')
    };
  });
  check('results popup shows two team rows', results.rowCount === 2);
  check('results popup puts winner first', /Red/.test(results.first) && /1/.test(results.firstPlace));
  check('results popup puts loser second', /Blue/.test(results.second) && /2/.test(results.secondPlace));
  check('results popup colours winner red', results.firstColor === 'rgb(231, 76, 60)' || results.firstColor === '#e74c3c');
  check('results popup colours loser blue', results.secondColor === 'rgb(52, 152, 219)' || results.secondColor === '#3498db');

  // --- Team mode still kills opponents ---------------------------------------
  await startWith(Object.assign({}, base, { mode: 'team' }));
  const opponentKill = await page.evaluate(() => {
    Game.lastPlayerOvertime = 9999;
    var shooter = Game.players[0];
    var target = Game.players[1]; // opponent
    shooter.x = 0; shooter.y = 0; shooter.angle = 0;
    target.x = 0; target.y = 220; target.angle = 0;
    for (var i = 0; i < Game.numPlayers; i++) Game.players[i].frozen = true;
    shooter.drawHead(true);
    target.drawHead(true);
    shooter.powerup = Powerups.factory('shot', shooter);
    shooter.powerup.use();
    return { targetAliveBefore: target.alive };
  });
  await page.waitForTimeout(500);
  const opponentAfter = await page.evaluate(() => ({ targetAlive: Game.players[1].alive }));
  check('team mode: opponent bullet still kills', opponentKill.targetAliveBefore && !opponentAfter.targetAlive);

  // --- Team mode AI avoids shooting through a teammate -----------------------
  await startWith(Object.assign({}, base, { mode: 'team' }));
  const noFriendlyFire = await page.evaluate(() => {
    Game.lastPlayerOvertime = 9999;
    var shooter = Game.players[0];
    var teammate = Game.players[2];
    var opponent = Game.players[1];
    shooter.x = 0; shooter.y = 0; shooter.angle = 0; shooter.aiState = {};
    teammate.x = 0; teammate.y = 120; teammate.angle = 0;
    opponent.x = 0; opponent.y = 240; opponent.angle = 0;
    for (var i = 0; i < Game.numPlayers; i++) Game.players[i].frozen = true;
    shooter.drawHead(true);
    teammate.drawHead(true);
    opponent.drawHead(true);
    shooter.powerup = Powerups.factory('shot', shooter);
    AI.handlePowerup(shooter);
    return { bulletExists: Game.objects.some(o => o.type === 'Bullet') };
  });
  check('team mode AI does not shoot through a teammate', !noFriendlyFire.bulletExists);

  console.log('errors:', errors);
  await browser.close();
  server.close();

  if (errors.length) process.exit(1);
  if (failures.length) { console.log('failures:', failures); process.exit(1); }
})();
