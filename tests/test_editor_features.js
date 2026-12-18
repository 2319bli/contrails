const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const p = path.join(__dirname, '..', pathname === '/' ? 'editor.html' : pathname);
  fs.readFile(p, (err, data) => {
    if (err) { res.writeHead(404); res.end(); return; }
    const ext = path.extname(p);
    const ct = {'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png'}[ext] || 'application/octet-stream';
    res.writeHead(200, {'Content-Type': ct});
    res.end(data);
  });
}).listen(8824, '127.0.0.1');

(async () => {
  const browser = await chromium.launch({ chromiumSandbox: true });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  const failures = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => {
    if (msg.type() === 'error' && !msg.text().includes('Failed to load resource')) errors.push(msg.text());
  });
  await page.addInitScript(() => { window.disableAuth = true; });
  await page.goto('http://127.0.0.1:8824/editor.html');
  await page.waitForTimeout(800);

  const box = await page.locator('#mapEditorCanvas').boundingBox();
  const sx = x => box.x + x * box.width / 1000;
  const sy = y => box.y + y * box.height / 720;
  async function drag(x0, y0, x1, y1) {
    await page.mouse.move(sx(x0), sy(y0));
    await page.mouse.down();
    await page.mouse.move(sx(x1), sy(y1), { steps: 6 });
    await page.mouse.up();
  }
  function check(name, cond) {
    console.log((cond ? 'PASS' : 'FAIL') + ' ' + name);
    if (!cond) failures.push(name);
  }
  const alphaAt = (x, y) => page.evaluate(([px, py]) => {
    const c = MapEditor.getWallCanvas().getContext('2d');
    return c.getImageData(Math.round(px), Math.round(py), 1, 1).data[3];
  }, [x, y]);

  // --- 1. Brush sizes -----------------------------------------------------
  await page.evaluate(() => {
    MapEditor.setTool('pink');
    MapEditor.setBrushSize(40);
    MapEditor.drawLine(100, 60, 300, 60);
    MapEditor.setBrushSize(10);
  });
  check('brush 40 covers 18px below line', await alphaAt(200, 78) > 50);
  check('brush 40 does not cover 25px below line', await alphaAt(200, 85) === 0);

  // --- 2. Line tool (mouse drag) ------------------------------------------
  await page.evaluate(() => MapEditor.setTool('line'));
  await drag(100, 120, 300, 120);
  check('line tool drew a line', await alphaAt(200, 120) > 50);
  check('line tool stays thin', await alphaAt(200, 140) === 0);

  // --- 3. Rectangle tool ----------------------------------------------------
  await page.evaluate(() => MapEditor.setTool('rect'));
  await drag(400, 100, 520, 200);
  check('rect filled inside', await alphaAt(460, 150) > 50);
  check('rect leaves outside empty', await alphaAt(460, 220) === 0);

  // --- 4. Ellipse tool ------------------------------------------------------
  await page.evaluate(() => MapEditor.setTool('ellipse'));
  await drag(600, 100, 760, 220);
  check('ellipse filled at centre', await alphaAt(680, 160) > 50);
  check('ellipse leaves bounding corner empty', await alphaAt(610, 110) === 0);

  // --- 5. Mirror mode -------------------------------------------------------
  await page.evaluate(() => {
    MapEditor.setMirror('both');
    MapEditor.setTool('pink');
    MapEditor.drawLine(100, 400, 160, 400);
    MapEditor.setMirror('off');
  });
  check('mirror: primary stroke', await alphaAt(130, 400) > 50);
  check('mirror: horizontal copy', await alphaAt(870, 400) > 50);
  check('mirror: vertical copy', await alphaAt(130, 320) > 50);
  check('mirror: both copy', await alphaAt(870, 320) > 50);

  // --- 6. Snap-to-grid spawn placement --------------------------------------
  await page.evaluate(() => {
    MapEditor.setSnap(true);
    MapEditor.setTool('spawn');
  });
  await page.mouse.click(sx(203), sy(497));
  let spawns = await page.evaluate(() => MapEditor.getSpawns().map(s => ({ cx: s.cx, cy: s.cy, angle: s.angle })));
  check('snap placed spawn on grid', spawns.length === 1 && Math.abs(spawns[0].cx - 200) < 2 && Math.abs(spawns[0].cy - 480) < 2);
  check('new spawn faces map centre', spawns.length === 1 && spawns[0].angle > 0 && spawns[0].angle < 90);
  await page.evaluate(() => MapEditor.setSnap(false));

  // --- 7. Drag a spawn to move it -------------------------------------------
  await drag(200, 480, 280, 520);
  spawns = await page.evaluate(() => MapEditor.getSpawns());
  check('spawn dragged to new position', spawns.length === 1 && Math.abs(spawns[0].cx - 280) < 4 && Math.abs(spawns[0].cy - 520) < 4);

  // --- 8. Shift-click rotates the spawn -------------------------------------
  const angleBefore = spawns[0].angle;
  await page.keyboard.down('Shift');
  await page.mouse.click(sx(280), sy(520));
  await page.keyboard.up('Shift');
  spawns = await page.evaluate(() => MapEditor.getSpawns());
  check('shift-click rotated spawn 45°', spawns.length === 1 && spawns[0].angle === (angleBefore + 45) % 360);

  // --- 9. Plain click removes the spawn -------------------------------------
  await page.mouse.click(sx(280), sy(520));
  spawns = await page.evaluate(() => MapEditor.getSpawns());
  check('click removed spawn', spawns.length === 0);

  // --- 10. Duplicate selection ------------------------------------------------
  await page.evaluate(() => {
    MapEditor.setTool('pink');
    MapEditor.drawLine(100, 600, 180, 600);
    MapEditor.setTool('move');
  });
  await drag(80, 580, 200, 640);            // select the line
  await page.click('#mapEditorModal .duplicate');
  check('duplicate keeps original', await alphaAt(140, 600) > 50);
  check('duplicate stamps offset copy', await alphaAt(164, 624) > 50);

  // --- 11. Grid toggle does not error ----------------------------------------
  await page.evaluate(() => { MapEditor.setGrid(true); MapEditor.setGrid(false); });
  check('grid toggled', true);

  // --- 12. Export / import round trip -----------------------------------------
  await page.evaluate(() => {
    MapEditor.addSpawn(500, 500);
    MapEditor.addSpawn(600, 500);
  });
  const exported = await page.evaluate(() => MapEditor.exportMapData());
  check('export has image + spawns', exported.image.indexOf('data:image') === 0 && exported.spawns.length === 2);
  await page.evaluate(() => MapEditor.clear());
  check('clear emptied walls', await alphaAt(140, 600) === 0);
  await page.evaluate(data => MapEditor.importMapData(data), exported);
  await page.waitForTimeout(600); // image loads async in loadMap
  check('import restored walls', await alphaAt(140, 600) > 50);
  spawns = await page.evaluate(() => MapEditor.getSpawns());
  check('import restored spawns', spawns.length === 2);

  console.log('errors:', errors);
  await browser.close();
  server.close();

  if (errors.length) process.exit(1);
  if (failures.length) { console.log('failures:', failures); process.exit(1); }
})();
