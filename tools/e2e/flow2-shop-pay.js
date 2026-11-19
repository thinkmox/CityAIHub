// flow2: 店铺详情（骨架屏）→ 普通券下单 → 模拟支付 → 订单状态自动刷新
const { launch, sleep, shot, clickByText, hasText, login } = require('./lib');

(async () => {
  const browser = await launch();
  const page = await browser.newPage();
  try {
    await login(page);

    // 冷加载店铺详情：DOM ready 后立刻截骨架屏（数据未返回时）
    await page.goto('http://localhost:8083/#/shop/1', { waitUntil: 'domcontentloaded' });
    await sleep(120);
    const skeletonSeen = await hasText(page, 'skeleton') || await page.evaluate(() => Boolean(document.querySelector('.skeleton, .sk-block, [class*="skeleton"]')));
    await shot(page, '02-shop-skeleton');
    console.log('[skeleton] visible =', skeletonSeen);

    // 等数据渲染完成
    await page.waitForFunction(
      () => document.body.textContent.includes('103茶餐厅') && !document.querySelector('[class*="skeleton"]'),
      { timeout: 15000 }
    );
    await sleep(800);
    await shot(page, '03-shop-loaded');

    // 普通券下单（type=0，按钮文案为“立即购买/下单”之一，按券卡片区第一个非秒杀按钮）
    const voucherBox = await page.evaluate(() => {
      const items = [...document.querySelectorAll('.offer-item')];
      return items.map((i) => i.textContent.replace(/\s+/g, ' ').slice(0, 80));
    });
    console.log('[vouchers]', JSON.stringify(voucherBox, null, 0));

    // 点普通券的下单按钮（“抢”字开头的是秒杀，排除）
    const ordered = await page.evaluate(() => {
      const items = [...document.querySelectorAll('.offer-item')];
      for (const item of items) {
        if (item.textContent.includes('秒杀券')) continue;
        const btn = item.querySelector('button');
        if (btn && !btn.disabled) { btn.click(); return btn.textContent.trim(); }
      }
      return null;
    });
    console.log('[order] clicked normal voucher button:', ordered);
    if (!ordered) throw new Error('normal voucher button not found');

    // 等订单落库（支付框出现“订单已落库”或“待支付”）
    await page.waitForFunction(() => document.body.textContent.includes('当前订单'), { timeout: 15000 });
    await sleep(800);
    const createdStatus = await page.evaluate(() =>
      document.querySelector('.order-status-text')?.textContent.replace(/\s+/g, ' ').trim());
    console.log('[order] status after create:', createdStatus);
    await shot(page, '04-order-created-unpaid');

    // 模拟支付
    await clickByText(page, '模拟支付');
    await sleep(1500);

    // 验收点：支付后订单状态自动刷新为“已支付”（不手动点查状态）
    let paidAuto = false;
    for (let i = 0; i < 10; i++) {
      paidAuto = await page.evaluate(() =>
        (document.querySelector('.order-status-text')?.textContent || '').includes('已支付'));
      if (paidAuto) break;
      await sleep(1000);
    }
    console.log('[pay] auto refresh to paid =', paidAuto);
    await shot(page, '05-order-paid-auto-refresh');
    if (!paidAuto) throw new Error('order status did not auto refresh to 已支付');

    console.log('FLOW2 DONE');
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error('FLOW2 FAIL:', e.message); process.exit(1); });
