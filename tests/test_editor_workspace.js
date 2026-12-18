// Run against a private in-memory API fixture, never against players' accounts.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const app = 'http://contrails.test';
const api = 'https://maps.test';
const root = path.resolve(__dirname, '..');
const maps = [];
let loggedIn = false;

async function fixture(route) {
    const req = route.request();
    const url = new URL(req.url());
    const file = url.pathname;
    if (url.origin === app) {
        if (file === '/js/cloud-config.js') return route.fulfill({
            contentType: 'application/javascript', body: 'window.CONTRAILS_API_ORIGIN = "' + api + '";'
        });
        return route.fulfill({ path: path.join(root, file) });
    }
    if (url.origin !== api) return route.abort();
    const headers = { 'access-control-allow-origin': app, 'access-control-allow-headers': '*' };
    function reply(json, status = 200) { return route.fulfill({ json, headers, status }); }
    if (req.method() === 'OPTIONS') return reply({});
    if (file === '/api/me') return reply({ loggedIn, user: { username: 'test' } });
    if (!loggedIn) return reply({ error: 'Log in' }, 401);
    if (file === '/api/maps/mine') return reply({
        maps: maps.map(({ id, publicId, name }) => ({ id, name, published: !!publicId, public_id: publicId }))
    });
    if (file.startsWith('/api/maps/mine/')) return reply(maps[Number(file.split('/').pop()) - 1]);
    if (file === '/api/maps/save' || file === '/api/maps/publish') {
        const data = req.postDataJSON();
        const id = data.id || maps.length + 1;
        const publicId = file.endsWith('/publish') ? id.toString(16).padStart(7, '0') : null;
        maps[id - 1] = { ...data, id, publicId };
        return reply({ map: { id }, publicId });
    }
    const publicMap = maps.find(m => m.publicId === file.split('/').pop());
    return publicMap ? reply(publicMap) : reply({}, 404);
}

(async () => {
    const browser = await chromium.launch({ chromiumSandbox: true });
    const errors = [];
    try {
        const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, hasTouch: true });
        await context.route('**/*', fixture);
        const page = await context.newPage();
        page.setDefaultTimeout(5000);
        page.on('pageerror', e => errors.push(e.message));
        const click = selector => page.locator(selector).click();
        const canvas = page.locator('#mapEditorCanvas');
        const visible = selector => page.locator(selector).waitFor({ state: 'visible' });
        const count = n => page.waitForFunction(n => MapEditor.getSpawns().length === n, n);
        const saved = () => page.waitForFunction(() => document.querySelector('.draftStatus').textContent === 'Saved in this tab');
        const image = () => page.evaluate(() => MapEditor.getMapImage());
        await page.goto(app + '/editor.html');
        await page.evaluate(() => document.fonts.ready);
        await click('.myMaps');
        await visible('.libraryLogin');
        await click('.library .close');
        await click('.playtest');
        assert.equal(await page.locator('.tool.active').getAttribute('data-tool'), 'spawn');
        await click('[data-tool=brush]');
        await click('.bannerPreference[data-option=sound]');
        await click('.bannerPreference[data-option=darkMode]');
        assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
        await page.fill('.mapName', 'Test design');
        const rect = await canvas.boundingBox();
        const point = (x, y) => [rect.x + rect.width * x / 1000, rect.y + rect.height * y / 720];
        await page.mouse.move(...point(160, 100));
        await page.mouse.down();
        await page.mouse.move(...point(320, 100));
        await page.mouse.up();
        const wall = await image();
        await click('.undo');
        assert.ok(await image() !== wall);
        await click('.redo');
        assert.ok(await image() === wall);
        await click('.zoomIn');
        await click('[data-tool=pan]');
        const before = await canvas.boundingBox();
        await page.mouse.move(...point(500, 360));
        await page.mouse.down();
        await page.mouse.move(...point(500, 415));
        await page.mouse.up();
        assert.ok((await canvas.boundingBox()).y > before.y);
        await click('.zoomFit');
        assert.equal((await canvas.boundingBox()).width, rect.width);
        assert.ok(await image() === wall);
        await click('.fullscreen');
        await visible('body.focusMode');
        await click('.fullscreen');
        await page.waitForFunction(() => !document.body.classList.contains('focusMode'));
        await click('.spawnStatus');
        await page.touchscreen.tap(...point(220, 360));
        await page.touchscreen.tap(...point(780, 360));
        await count(2);
        await saved();
        assert.equal(maps.length, 0);
        await page.reload();
        await count(2);
        assert.equal(await page.inputValue('.mapName'), 'Test design');
        assert.ok(await image() === wall);
        assert.equal(await page.locator('.publish').isDisabled(), true);
        console.log('PASS drawing, undo, zoom, pan, fullscreen, touch and tab recovery');

        const settings = await page.evaluate(() => localStorage.settings);
        await click('.playtest');
        await visible('.testWindow iframe');
        const game = page.frames().find(frame => frame.parentFrame());
        await game.waitForFunction(() => window.Game && Game.state === 'started');
        assert.ok(await game.evaluate(() => Settings.aiPlayers[1] && !Settings.aiPlayers[0] &&
            GameMap.currentMap === -2 && GameMap.spawnLocations.length === 2 &&
            Game.virtualPixels.data[(100 * 1000 + 240) * 4 + 3] > 100));
        await click('.testWindow .close');
        await page.waitForSelector('iframe', { state: 'detached' });
        assert.equal(await page.evaluate(() => localStorage.settings), settings);
        assert.equal(maps.length, 0);
        assert.ok(await image() === wall);
        console.log('PASS playtest uses real wall collisions, leaves editor and game preferences intact');

        await click('.save');
        await visible('.mapSignIn');
        loggedIn = true;
        await click('.save');
        await page.waitForFunction(() => document.querySelector('.editorSuccess').textContent.includes('account'));
        assert.equal(maps.length, 1);
        assert.equal(maps[0].publicId, null);
        await click('.spawnStatus');
        for (let x = 150; x <= 900; x += 150) await page.mouse.click(...point(x, 540));
        await count(8);
        await visible('.spawnStatus.ready');
        await click('.publish');
        await visible('.publishedMapLink');
        assert.equal(await page.locator('.publishedMapLink').getAttribute('href'), 'index.html?map=0000001');
        await page.fill('.mapName', 'Updated name');
        await click('.publish');
        await page.waitForFunction(() => !document.querySelector('.publish').disabled);
        assert.equal(maps[0].name, 'Updated name');
        await page.fill('.mapName', 'Copy');
        await click('.save');
        await page.waitForFunction(() => document.querySelector('.publishedMapLink').hidden);
        assert.equal(maps[0].name, 'Updated name');
        assert.equal(maps[1].publicId, null);
        await click('.fileMenu summary');
        await click('.clear');
        await count(0);
        await click('.myMaps');
        await page.waitForFunction(() => document.querySelectorAll('.mapListItem img').length === 2 &&
            [...document.querySelectorAll('.mapListItem img')].every(img => img.naturalWidth === 1000));
        await click('.mapListItem:first-child');
        await count(8);
        assert.equal(await page.inputValue('.mapName'), 'Updated name');
        assert.ok(await image() === wall);
        console.log('PASS private drafts, publish, update by code, save copy and My maps previews');
        for (const [width, height] of [[320,568],[390,844],[568,320],[812,375],[768,1024],[1024,600],[1440,900]]) {
            await page.setViewportSize({ width, height });
            await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
            const clipped = await page.evaluate(() => [...document.querySelectorAll('button, input, select, canvas, summary')].filter(el => {
                const b = el.getBoundingClientRect();
                return b.width > 0 && b.height > 0 && (b.left < -1 || b.top < -1 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1);
            }).map(el => el.className));
            assert.deepEqual(clipped, [], 'Clipped controls at ' + width + ' x ' + height + ': ' + clipped);
        }
        await click('.publishedMapLink');
        await visible('.customMapPreview');
        await click('.menu a.start');
        await page.waitForFunction(() => Game.state === 'started');
        assert.ok(await page.evaluate(() => GameMap.currentMap === -2 && GameMap.spawnLocations.length === 8));
        console.log('PASS responsive controls and playing a shared map through the standard game menu');
        assert.deepEqual(errors, []);
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
