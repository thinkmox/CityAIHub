// flow3: 秒杀券抢购（异步下单）→ 不支付 → 等 30s 自动关单
const { launch, sleep, shot, clickByText, login } = require('./lib');

(async () => {
  const browser = await launch();
  const page = await browser.newPage();
  try {
    await login(page);
    await page.goto('http://localhost:8083/#/shop/1', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.body.textContent.includes('秒杀专享券'), { timeout: 15000 });
    await sleep(600);

    // 点秒杀券“抢券”
    const clicked = await page.evaluate(() => {
      const items = [...document.querySelectorAll('.offer-item')];
      const item = items.find((i) => i.textContent.includes('秒杀券'));
      const btn = item?.querySelector('button');
      if (btn && !btn.disabled) { btn.click(); return btn.textContent.trim(); }
      return null;
    });
    console.log('[seckill] clicked:', clicked);
    if (!clicked) throw new Error('seckill button not found');

    // 等订单落库（待支付）
    await page.waitForFunction(
      () => (document.querySelector('.order-status-text')?.textContent || '').includes('待支付'),
      { timeout: 15000 }
    );
    await shot(page, '06-seckill-order-created');
    const orderId = await page.evaluate(() =>
      document.querySelector('.payment-box strong')?.textContent.trim());
    console.log('[seckill]', orderId);

    // 不支付，等 30s 服务端延迟消息关单；页面不自动轮询，需点“查状态”同步
    console.log('[seckill] waiting 32s for server-side timeout close...');
    await sleep(32000);
    await clickByText(page, '查状态');
    let closed = false;
    for (let i = 0; i < 10; i++) {
      await sleep(1000);
      closed = await page.evaluate(() =>
        (document.querySelector('.order-status-text')?.textContent || '').includes('已关闭'));
      if (closed) break;
    }
    await shot(page, '07-seckill-order-closed');
    if (!closed) throw new Error('seckill order did not auto close in 45s');

    console.log('FLOW3 DONE');
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error('FLOW3 FAIL:', e.message); process.exit(1); });
