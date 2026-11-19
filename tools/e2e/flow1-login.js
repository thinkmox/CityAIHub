// flow1: 登录 + 登录后首页截图（回归门禁第1步）
const { launch, sleep, shot, login } = require('./lib');

(async () => {
  const browser = await launch();
  const page = await browser.newPage();
  try {
    await login(page);
    await page.goto('http://localhost:8083/#/', { waitUntil: 'domcontentloaded' });
    await sleep(1800);
    const ok = await page.evaluate(() => document.body.textContent.includes('user_'));
    if (!ok) throw new Error('header does not show logged-in user');
    await shot(page, '01-login-ok');
    console.log('FLOW1 DONE');
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error('FLOW1 FAIL:', e.message); process.exit(1); });
