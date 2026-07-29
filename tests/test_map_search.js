const { chromium } = require('playwright');
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 3001;
const DB_PATH = path.join('/tmp', 'contrails_search_test_' + Date.now() + '.db');
const BASE = 'http://localhost:' + PORT;

function waitForServer() {
  return new Promise((resolve, reject) => {
    let attempts = 0;
    function ping() {
      attempts++;
      http.get(BASE + '/api/me', (res) => {
        if (res.statusCode === 200) return resolve();
        setTimeout(ping, 200);
      }).on('error', () => {
        if (attempts > 30) return reject(new Error('Server did not start'));
        setTimeout(ping, 200);
      });
    }
    ping();
  });
}

function check(label, condition) {
  console.log((condition ? 'PASS ' : 'FAIL ') + label);
  if (!condition) process.exitCode = 1;
}

(async () => {
  const server = spawn('node', ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: Object.assign({}, process.env, { PORT, DB_PATH }),
    stdio: 'ignore'
  });

  try {
    await waitForServer();

    const browser = await chromium.launch();
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });

    // Register a test user.
    const username = 'searcher' + Date.now();
    await page.goto(BASE + '/login.html');
    await page.waitForTimeout(400);
    await page.fill('.authBox .username', username);
    await page.fill('.authBox .password', 'searchpass');
    await Promise.all([
      page.waitForNavigation({ url: BASE + '/index.html', timeout: 5000 }),
      page.click('.authBox .register')
    ]);

    // Publish two maps with different names and save one draft.
    const results = await page.evaluate(async () => {
      function api(method, url, data) {
        return new Promise((resolve, reject) => {
          $.ajax({ type: method, url: url, contentType: 'application/json', data: JSON.stringify(data) })
            .done(resolve)
            .fail(xhr => reject(xhr.responseJSON || xhr.statusText || xhr.responseText));
        });
      }
      const spawns = [];
      for (let i = 0; i < 8; i++) spawns.push({ cx: 100 + i * 80, cy: 300, angle: 0 });
      const castle = await api('POST', '/api/maps/publish', {
        name: 'Castle Clash',
        image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        spawns
      });
      const neon = await api('POST', '/api/maps/publish', {
        name: 'Neon Maze',
        image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        spawns
      });
      const draft = await api('POST', '/api/maps/save', {
        name: 'Secret Draft',
        image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        spawns
      });
      return { castle, neon, draft };
    });

    console.log('published:', { castle: results.castle.publicId, neon: results.neon.publicId, draft: results.draft.map.id });

    // Backend API tests.
    const apiTests = await page.evaluate(async (author) => {
      function api(method, url, data) {
        return new Promise((resolve, reject) => {
          $.ajax({ type: method, url: url, contentType: 'application/json', data: JSON.stringify(data) })
            .done(resolve)
            .fail(xhr => reject(xhr.responseJSON || xhr.statusText || xhr.responseText));
        });
      }
      const byName = await api('GET', '/api/maps?q=Castle&field=name');
      const byAuthor = await api('GET', '/api/maps?q=' + encodeURIComponent(author) + '&field=author');
      const byAll = await api('GET', '/api/maps?q=Neon');
      const byDraft = await api('GET', '/api/maps?q=Secret');
      const paginated = await api('GET', '/api/maps?q=&limit=1&page=1');
      return { byName, byAuthor, byAll, byDraft, paginated };
    }, username);

    check('API search by name returns Castle Clash',
      apiTests.byName.maps.length === 1 && apiTests.byName.maps[0].name === 'Castle Clash');
    check('API search by author returns both published maps',
      apiTests.byAuthor.total === 2 && apiTests.byAuthor.maps.every(m => m.author === username));
    check('API search across all fields finds Neon Maze',
      apiTests.byAll.maps.some(m => m.name === 'Neon Maze'));
    check('API search excludes draft maps',
      apiTests.byDraft.total === 0);
    check('API pagination returns total and limit',
      apiTests.paginated.total === 2 && apiTests.paginated.maps.length === 1);

    // UI test: browse page shows results and clicking a map loads it.
    await page.goto(BASE + '/maps.html?q=Neon&field=name');
    await page.waitForTimeout(800);
    await page.waitForSelector('.mapCard', { timeout: 3000 });
    const cardText = await page.textContent('.mapCard');
    check('Browse page shows Neon Maze result', /Neon Maze/.test(cardText));

    await page.click('.mapCard .mapPlay');
    await page.waitForTimeout(800);
    const uiInfo = await page.evaluate(() => ({
      href: window.location.href,
      mapSetting: Settings.map,
      previewVisible: $('.menu .customMapPreview').is(':visible'),
      name: $('.menu .customMapName').text()
    }));
    check('Clicking result navigates to game with custom map',
      uiInfo.href.indexOf('/index.html') !== -1 && uiInfo.mapSetting.indexOf('custom:') === 0);
    check('Custom map preview loads', uiInfo.previewVisible && /Neon Maze/.test(uiInfo.name));

    await browser.close();

    if (errors.length) {
      console.log('errors:', errors);
      process.exitCode = 1;
    }
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    server.kill('SIGKILL');
    setTimeout(() => { try { fs.unlinkSync(DB_PATH); } catch (e) {} }, 200);
  }
})();
