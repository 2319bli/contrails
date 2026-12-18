const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const p = path.join(__dirname, '..', pathname === '/' ? 'index.html' : pathname);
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
  await page.addInitScript(() => {
    window.disableAuth = true;
    window.musicPlaying = {};
    const trackFor = audio => audio.src.match(/\/(quiet-menu\.mp3|neon-arcade\.m4a)$/)?.[1];
    const originalPlay = HTMLMediaElement.prototype.play;
    const originalPause = HTMLMediaElement.prototype.pause;
    HTMLMediaElement.prototype.play = function() {
      const track = trackFor(this);
      if (!track) return originalPlay.call(this);
      window.musicPlaying[track] = true;
      return Promise.resolve();
    };
    HTMLMediaElement.prototype.pause = function() {
      const track = trackFor(this);
      if (!track) return originalPause.call(this);
      window.musicPlaying[track] = false;
    };
  });
  await page.goto('http://localhost:8827/');
  await page.waitForTimeout(800);

  function check(name, cond) {
    console.log((cond ? 'PASS' : 'FAIL') + ' ' + name);
    if (!cond) failures.push(name);
  }
  async function esc() {
    // Hold ESC across at least one frame so the game's edge detection sees it.
    await page.keyboard.down('Escape');
    await page.waitForTimeout(120);
    await page.keyboard.up('Escape');
  }
  const state = () => page.evaluate(() => ({
    state: Game.state,
    popup: $('.pausePopup').length,
    title: $('.pausePopup .pauseTitle').text(),
    y: Game.players[0] ? Game.players[0].y : 0,
    menuActive: $('body').hasClass('menuActive'),
    gameMusic: window.musicPlaying['neon-arcade.m4a'],
    menuMusic: window.musicPlaying['quiet-menu.mp3']
  }));

  await page.evaluate(() => {
    Object.assign(Settings, {
      players: 2,
      aiPlayers: [false, false, false, false, false, false, false, false],
      numPowerups: 0,
      map: '0',
      startingPowerup: 'none'
    });
    GameMap.loadRandomMap = function(cb) { // deterministic blank map
      GameMap.currentMap = 0;
      Game.ctx.clearRect(0, 0, cwidth, cheight);
      Game.ctx_bg.clearRect(0, 0, cwidth, cheight);
      Game.virtualPixels = Game.ctx_fg.createImageData(cwidth, cheight);
      GameMap.generateSpawnPoints();
      cb();
    };
    Game.quitGame();
    Game.startGame();
    Game.quit = false; // restart the loop (startGame's step() consumed the quit flag)
    Game.step();
    windowFocused = true;
    FPS.onTick();
  });
  await page.waitForFunction(() => Game.state === 'started', null, { timeout: 5000 });
  await page.evaluate(() => {
    Game.lastPlayerOvertime = 9999;
    // Deterministic positions: p0 drives up the middle, p1 parked far away.
    var orig = Worm.prototype.simulate;
    Worm.prototype.simulate = function() {};
    var p0 = Game.players[0], p1 = Game.players[1];
    p0.x = 0; p0.y = 0; p0.prevx = 0; p0.prevy = 0; p0.angle = 0;
    p1.x = 400; p1.y = 300; p1.prevx = 400; p1.prevy = 300; p1.angle = 0;
    p1.frozen = true;
    Worm.prototype.simulate = orig;
  });
  await page.waitForTimeout(400);

  // --- ESC pauses -------------------------------------------------------------
  const before = await state();
  await esc();
  await page.waitForTimeout(200);
  const paused1 = await state();
  check('ESC pauses the game', before.state === 'started' && paused1.state === 'paused');
  check('pause popup shown', paused1.popup === 1 && paused1.title === 'Paused');
  check('pause stops the game music', before.gameMusic === true && paused1.gameMusic === false);
  await page.keyboard.press('KeyK');
  check('an unrelated key keeps the music paused', (await state()).gameMusic === false);

  // --- simulation is frozen while paused ---------------------------------------
  await page.waitForTimeout(500);
  const paused2 = await state();
  check('worm frozen while paused', Math.abs(paused2.y - paused1.y) < 0.001);

  // --- ESC resumes --------------------------------------------------------------
  await esc();
  await page.waitForTimeout(400);
  const resumed = await state();
  check('ESC resumes the game', resumed.state === 'started' && resumed.popup === 0);
  check('resuming restores the game music', resumed.gameMusic === true);
  check('worm moves after resume', resumed.y > paused2.y + 1);

  // --- Resume button --------------------------------------------------------------
  await esc();
  await page.waitForTimeout(200);
  await page.click('.pausePopup .pauseTitle');
  check('a tap on the pause menu keeps the music paused', (await state()).gameMusic === false);
  await page.click('.pausePopup .resume');
  await page.waitForTimeout(200);
  const resumedBtn = await state();
  check('Resume button works', resumedBtn.state === 'started' && resumedBtn.popup === 0);

  // --- Leaving the tab/window pauses -------------------------------------------
  await page.evaluate(() => { window.dispatchEvent(new Event('blur')); });
  await page.waitForTimeout(200);
  const blurred = await state();
  check('blur pauses the game', blurred.state === 'paused' && blurred.popup === 1);

  // --- Coming back stays paused until manual resume ------------------------------
  await page.evaluate(() => { window.dispatchEvent(new Event('focus')); });
  await page.waitForTimeout(200);
  const focused = await state();
  check('focus stays paused', focused.state === 'paused' && focused.popup === 1);
  await esc();
  await page.waitForTimeout(200);
  const resumedBlur = await state();
  check('ESC resumes after blur', resumedBlur.state === 'started' && resumedBlur.popup === 0);

  // --- Quit button -----------------------------------------------------------------
  await esc();
  await page.waitForTimeout(200);
  await page.click('.pausePopup .quit');
  await page.waitForTimeout(200);
  const quit = await state();
  check('Quit to menu works', quit.state === 'menu' && quit.menuActive === true && quit.popup === 0);
  check('quitting from pause restores the menu music', quit.menuMusic === true && quit.gameMusic === false);

  console.log('errors:', errors);
  await browser.close();
  server.close();

  if (errors.length) process.exit(1);
  if (failures.length) { console.log('failures:', failures); process.exit(1); }
})();
