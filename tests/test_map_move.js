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
}).listen(8823, '127.0.0.1');

(async () => {
  const browser = await chromium.launch({ chromiumSandbox: true });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => {
    if (msg.type() === 'error' && !msg.text().includes('Failed to load resource')) errors.push(msg.text());
  });
  await page.addInitScript(() => { window.disableAuth = true; });
  await page.goto('http://127.0.0.1:8823/editor.html');
  await page.waitForTimeout(800);

  // Draw a small wall blob in the centre of the canvas.
  const box = await page.locator('#mapEditorCanvas').boundingBox();
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 40, cy + 40);
  await page.mouse.up();

  // Select the move tool.
  await page.click('.tool[data-tool="move"]');

  // Clicking the tool may have scrolled the page; re-measure the canvas.
  const box2 = await page.locator('#mapEditorCanvas').boundingBox();
  const cx2 = box2.x + box2.width / 2;
  const cy2 = box2.y + box2.height / 2;

  // Select an area around the wall.
  await page.mouse.move(cx2 - 30, cy2 - 30);
  await page.mouse.down();
  await page.mouse.move(cx2 + 70, cy2 + 70);
  await page.mouse.up();

  // Drag the selection to the right.
  await page.mouse.move(cx2 + 20, cy2 + 20);
  await page.mouse.down();
  await page.mouse.move(cx2 + 120, cy2 + 20);
  await page.mouse.up();

  await page.waitForTimeout(200);

  const result = await page.evaluate(() => {
    var wallCtx = MapEditor.getWallCanvas().getContext('2d');
    // Original centre should now be empty.
    const scale = 1000 / document.querySelector("#mapEditorCanvas").getBoundingClientRect().width;
    var oldPixel = wallCtx.getImageData(Math.round(MapEditor.getWallCanvas().width / 2 + 20 * scale),
                                        Math.round(MapEditor.getWallCanvas().height / 2 + 20 * scale), 1, 1).data[3];
    // Moved area should have wall pixels.
    var newPixel = wallCtx.getImageData(Math.round(MapEditor.getWallCanvas().width / 2 + 120 * scale),
                                        Math.round(MapEditor.getWallCanvas().height / 2 + 20 * scale), 1, 1).data[3];
    return { oldPixel: oldPixel, newPixel: newPixel };
  });
  console.log('result:', result);
  console.log('errors:', errors);

  await browser.close();
  server.close();

  if (errors.length) process.exit(1);
  if (result.oldPixel > 20) process.exit(1);
  if (result.newPixel < 50) process.exit(1);
})();
