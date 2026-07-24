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
}).listen(8800);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.addInitScript(() => { window.disableAuth = true; });
  await page.goto('http://localhost:8800/');
  await page.waitForTimeout(800);

  const rows = await page.evaluate(() => {
    var imgs = Array.from(document.querySelectorAll('.menu .powerups .radios img'));
    var rowCounts = [];
    var currentTop = null, count = 0;
    imgs.forEach(img => {
      var t = img.offsetTop;
      if (t !== currentTop) {
        if (currentTop !== null) rowCounts.push(count);
        currentTop = t;
        count = 0;
      }
      count++;
    });
    rowCounts.push(count);
    return rowCounts;
  });
  console.log('Row counts:', rows);

  await browser.close();
  server.close();
  if (rows.join(',') !== '8,8') process.exit(1);
})();
