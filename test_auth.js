const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });

  await page.goto('http://localhost:3000/login.html');
  await page.waitForTimeout(800);

  const toggleBefore = await page.textContent('#authLink, .authBox .loggedOut');
  console.log('initial:', toggleBefore);

  const username = 'testuser' + Date.now();
  await page.fill('.authBox .username', username);
  await page.fill('.authBox .password', 'testpass123');

  // Create account and expect redirect to the game.
  await Promise.all([
    page.waitForNavigation({ url: 'http://localhost:3000/index.html', timeout: 5000 }),
    page.click('.authBox .register')
  ]);

  const authText = await page.textContent('#authLink');
  console.log('after register:', authText);

  // Go back to the account page and log out.
  await page.goto('http://localhost:3000/login.html');
  await page.waitForTimeout(500);
  await page.click('.authBox .logout');
  await page.waitForTimeout(500);

  const loggedOut = await page.isVisible('.authBox .loggedOut');
  console.log('logged out form visible:', loggedOut);

  console.log('errors:', errors);
  await browser.close();

  if (errors.length) process.exit(1);
  if (!authText.includes(username)) process.exit(1);
  if (!loggedOut) process.exit(1);
})();
