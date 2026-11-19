const { launch, sleep, shot, clickByText, login } = require('./lib');
(async () => {
  const browser = await launch();
  const page = await browser.newPage();
  await page.setCacheEnabled(false);
  try {
    await login(page);
    await page.goto('http://localhost:8083/#/profile', { waitUntil: 'domcontentloaded' });
    await sleep(1500);
    await clickByText(page, '我的订单', { scope: '.stat-card' });
    await sleep(900);
    const opened = await page.evaluate(() => Boolean(document.querySelector('.el-dialog')));
    console.log('[orders] dialog =', opened);
    if (!opened) throw new Error('orders dialog not opened');
    // 弹窗内点刷新
    await page.evaluate(() => {
      const dialog = document.querySelector('.el-dialog');
      const btn = [...(dialog?.querySelectorAll('button') || [])].find((b) => b.textContent.includes('刷新'));
      btn?.click();
    });
    await sleep(2000);
    const info = await page.evaluate(() => {
      const dialog = document.querySelector('.el-dialog');
      return {
        title: dialog?.querySelector('.el-dialog__title')?.textContent.trim(),
        orders: dialog ? [...dialog.querySelectorAll('article, .panel-item')].length : 0,
        toast: [...document.querySelectorAll('.el-message')].map((m) => m.textContent).join('|'),
        text: dialog?.textContent.replace(/\s+/g, ' ').slice(0, 150)
      };
    });
    console.log('[orders]', JSON.stringify(info));
    await shot(page, '20-profile-orders-refresh');
    console.log('FLOW5B DONE');
  } finally { await browser.close(); }
})().catch((e) => { console.error('FLOW5B FAIL:', e.message); process.exit(1); });
