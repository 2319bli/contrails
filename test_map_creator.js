const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });

  // Register an account first.
  await page.goto('http://localhost:3000/login.html');
  await page.waitForTimeout(500);
  await page.fill('.authBox .username', 'mapper' + Date.now());
  await page.fill('.authBox .password', 'mappass');
  await Promise.all([
    page.waitForNavigation({ url: 'http://localhost:3000/index.html', timeout: 5000 }),
    page.click('.authBox .register')
  ]);

  // Open the map creator page.
  await page.goto('http://localhost:3000/editor.html');
  await page.waitForTimeout(800);

  // Draw a pink wall and a grey wall, then add 8 spawn points.
  const publishResult = await page.evaluate(() => {
    MapEditor.clear();
    MapEditor.setTool('pink');
    MapEditor.drawLine(100, 100, 300, 100);
    MapEditor.setTool('grey');
    MapEditor.drawLine(100, 200, 300, 200);
    var spawns = [];
    for (var i = 0; i < 8; i++) {
      var s = { cx: 150 + i * 80, cy: 500, angle: 0 };
      spawns.push(s);
      MapEditor.addSpawn(s.cx, s.cy);
    }
    $('#mapEditorModal .mapName').val('Test Map');

    return new Promise(function(resolve, reject) {
      $.ajax({
        type: 'POST',
        url: '/api/maps/publish',
        contentType: 'application/json',
        data: JSON.stringify({
          name: 'Test Map',
          image: MapEditor.getMapImage(),
          spawns: spawns
        })
      }).done(resolve).fail(function(xhr) {
        reject(xhr.responseJSON || xhr.statusText);
      });
    });
  });

  console.log('publish:', publishResult);

  if (!publishResult.publicId) {
    throw new Error('Publishing did not return a public id');
  }

  // Go back to the game, select the custom map, and load the preview.
  await page.goto('http://localhost:3000/index.html');
  await page.waitForTimeout(800);

  await page.click('.menu .radios > [data-value=custom]');
  await page.fill('.menu .customMapId', publishResult.publicId);
  await page.click('.menu .loadCustomMap');

  await page.waitForSelector('.menu .customMapPreview[src^="data:image"]', { timeout: 3000 });
  const previewSrc = await page.getAttribute('.menu .customMapPreview', 'src');
  console.log('preview loaded:', previewSrc.length > 0);

  // Start the game and verify the map loads (custom map with walls).
  await page.click('.menu a.start');
  await page.waitForTimeout(1500);

  const gameInfo = await page.evaluate(() => {
    return {
      state: Game.state,
      currentMap: GameMap.currentMap,
      spawnCount: GameMap.spawnLocations.length,
      wallPixel: Game.virtualPixels ? Game.virtualPixels.data[(100 * cwidth + 200) * 4 + 3] : 0
    };
  });
  console.log('game info:', gameInfo);

  await browser.close();

  if (errors.length) {
    console.log('errors:', errors);
    process.exit(1);
  }
  if (!previewSrc) process.exit(1);
  if (gameInfo.state !== 'started') process.exit(1);
  if (gameInfo.currentMap !== -2) process.exit(1);
  if (gameInfo.spawnCount !== 8) process.exit(1);
  if (gameInfo.wallPixel < 50) process.exit(1);
})();
