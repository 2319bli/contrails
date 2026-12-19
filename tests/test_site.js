// Run the real client against a local, read-only map fixture.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const origin = 'http://contrails.test';

(async () => {
    const browser = await chromium.launch({ chromiumSandbox: true });
    try {
        const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        page.setDefaultTimeout(6000);
        let map, holdNext, failNext = false;
        await page.route('**/*', async route => {
            const url = new URL(route.request().url());
            if (url.origin !== origin || route.request().method() !== 'GET') return route.abort();
            if (url.pathname === '/api/me') return route.fulfill({ json: { loggedIn: false } });
            if (url.pathname.startsWith('/api/maps/')) {
                if (holdNext) {
                    const hold = holdNext;
                    holdNext = null;
                    await new Promise(release => hold(release));
                }
                if (failNext || url.pathname !== '/api/maps/0000001') {
                    failNext = false;
                    return route.fulfill({ json: {}, status: 404 });
                }
                return route.fulfill({ json: map });
            }
            return route.fulfill({ path: path.join(root, url.pathname) });
        });
        const click = selector => page.locator(selector).first().click();
        const open = async (query = '') => {
            await page.goto(origin + '/index.html' + query);
            await page.waitForFunction(() => window.Game && Game.ctx);
        };
        const idle = () => page.waitForFunction(() => $.active === 0);
        const load = async code => {
            await page.fill('.customMapId', code);
            await click('.loadCustomMap');
        };
        const disabled = () => page.locator('.menu a.start').evaluate(a => a.classList.contains('disabled'));
        const pause = async () => {
            await page.keyboard.down('Escape');
            await page.waitForSelector('.pausePopup');
            await page.keyboard.up('Escape');
        };
        await open();
        await click('.bannerPreference[data-option=sound]');
        map = {
            publicId: '0000001', name: 'Test',
            image: await page.evaluate(() => Game.ctx_bg.canvas.toDataURL()),
            spawns: Array.from({length: 8}, (_,i) => ({cx: 100 + 100*i, cy: 360, angle: 0}))
        };
        const keys = () => page.locator('.keys .key').allTextContents();
        const before = await keys();
        await click('.keys .key');
        await page.keyboard.press('Escape');
        assert.deepEqual(await keys(), before);
        assert.equal(await page.locator('.key.focused').count(), 0);
        await click('[data-option=map] [data-value=custom]');
        await load('0000001');
        await idle();
        assert.equal(await disabled(), false);
        await page.focus('.customMapId');
        await page.keyboard.press('Space');
        assert.equal(await page.evaluate(() => Game.state), 'menu');
        assert.equal(await disabled(), true);
        console.log('PASS key cancellation and Space while editing');

        for (const code of ['bad', '0000000']) {
            await load(code);
            await idle();
            assert.ok(await page.textContent('.customMapError'));
            assert.ok(await disabled());
            assert.equal(new URL(page.url()).searchParams.has('map'), false);
            const start = page.locator('a.start');
            assert.ok(await start.isDisabled());
            // Exercise the handler even though Playwright respects aria-disabled.
            await start.dispatchEvent('click');
            await start.focus();
            await page.keyboard.press('Space');
            assert.equal(await page.evaluate(() => Game.state), 'menu');
        }
        await open('?map=0000000');
        await idle();
        assert.equal(await page.textContent('.customMapError'), 'Map not found');
        assert.ok(await disabled());
        let held = new Promise(resolve => { holdNext = resolve; });
        await load('0000001');
        assert.ok(await disabled());
        await click('[data-option=map] [data-value="3"]');
        (await held)();
        await idle();
        assert.equal(await page.evaluate(() => Settings.map), '3');
        assert.equal(new URL(page.url()).searchParams.has('map'), false);

        await open('?map=0000001');
        await idle();
        held = new Promise(resolve => { holdNext = resolve; });
        await click('a.start');
        await click('.sidebar .exit');
        (await held)();
        await idle();
        assert.equal(await page.evaluate(() => Game.state), 'menu');
        failNext = true;
        await click('a.start');
        await page.waitForSelector('.customMapError:visible');
        assert.ok(await disabled());
        assert.equal(await page.evaluate(() => Game.state), 'menu');
        console.log('PASS missing maps, stale responses, quitting during load and round load errors');

        await click('[data-option=map] [data-value="2"]');
        await click('[data-option=mode] [data-value=laser]');
        await click('[data-option=numPowerups] [data-value="0"]');
        await click('[data-option=startingPowerup] [data-value=mine]');
        await click('a.start');
        await page.waitForFunction(() => Game.state === 'started');
        await page.keyboard.down('ArrowDown');
        await page.waitForFunction(() => Game.objects.some(o => o.type === 'Mine'));
        await page.keyboard.up('ArrowDown');
        await pause();
        const remaining = () => page.evaluate(() => {
            const mine = Game.objects.find(o => o.type === 'Mine');
            return [mine && mine.armedAt - Game.now(), Lasers.nextWarning - Game.now(), Game._initialSlowdown];
        });
        for (let i = 0; i < 2; i++) {
            const paused = await remaining();
            // Advance the wall clock past the mine's arming delay and the laser volley.
            await page.evaluate(() => {
                const now = Date.now;
                Date.now = () => now() + 6100;
            });
            assert.deepEqual(await remaining(), paused);
            await click('.pausePopup .resume');
            await page.waitForTimeout(100);
            const resumed = await remaining();
            assert.ok(resumed[0] > 0 && resumed[0] < paused[0]);
            assert.ok(resumed[1] > 0 && resumed[1] < paused[1]);
            assert.ok(await page.evaluate(() => Game.players[0].alive && Lasers.state === 'idle'));
            if (!i) await pause();
        }
        console.log('PASS mine, laser warning and opening speed survive repeated pauses');

        await open();
        await click('.bannerPreference[data-option=darkMode]');
        assert.ok(await page.locator('.aboutLink').evaluate(el => {
            const style = getComputedStyle(el);
            return style.color !== style.backgroundColor;
        }));
        await click('[data-option=mode] [data-value=classic]');
        await click('[data-option=startingPowerup] [data-value=none]');
        await click('.checkbox[data-option=touch]');
        await page.setViewportSize({width: 320, height: 568});
        assert.ok(await page.locator('.map .radios img').evaluateAll(tiles => tiles.every(tile =>
            tile.getBoundingClientRect().right <= innerWidth)));
        await click('.numBox.b8');
        await click('a.start');
        await page.waitForFunction(() => Game.state === 'started');
        for (const [width, height] of [[320,568],[568,320],[390,844],[844,390],[768,1024],[1280,720]]) {
            await page.setViewportSize({width,height});
            await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
            const checked = await page.evaluate(() => {
                const boxes = GUI.touchBoxes;
                return boxes.filter(({rect,player,which}) => {
                    if (rect.left < -0.1 || rect.top < -0.1 || rect.right > innerWidth+.1 ||
                        rect.bottom > innerHeight+.1 || rect.width < 39 || rect.height < 39) return false;
                    GUI.touches = [{ clientX: rect.x + rect.width/2, clientY: rect.y + rect.height/2 }];
                    GUI.processTouches();
                    const pressed = Object.keys(Input.keysPressed).filter(k => +k >= 1000 && Input.keysPressed[k]);
                    return pressed.length === 1 && +pressed[0] === 1000 + player + which;
                }).length;
            });
            assert.equal(checked, 24, 'Touch controls at ' + width + ' × ' + height);
        }
        await page.goto(origin + '/about.html');
        for (const width of [320,390,560]) {
            await page.setViewportSize({width,height:700});
            assert.ok(await page.evaluate(() => {
                const panel = document.querySelector('section.about').getBoundingClientRect();
                const cards = [...document.querySelectorAll('.powerupCard')];
                return cards.length > 0 && cards.every(el => el.getBoundingClientRect().right <= panel.right &&
                    el.getBoundingClientRect().right <= innerWidth);
            }));
        }
        console.log('PASS touch hit targets, dark link contrast, narrow map picker and About page');
        assert.deepEqual(errors, []);
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
