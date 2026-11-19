// flow2b: 请求拦截延迟店铺接口，强制骨架屏可见期并截图
const { launch, sleep, shot, login } = require('./lib');

(async () => {
  const browser = await launch();
  const page = await browser.newPage();
  try {
    await login(page);

    // 拦截店铺详情接口：延迟 2.5s 响应，制造白屏期观察骨架
    await page.setRequestInterception(true);
    let delayedOnce = false;
    page.on('request', (req) => {
      const url = req.url();
      if (!delayedOnce && /\/shop\/\d+/.test(url) && req.method() === 'GET' && !/voucher|blog/.test(url)) {
        delayedOnce = true;
        console.log('[intercept] delaying', url);
        setTimeout(() => req.continue(), 2500);
      } else {
        req.continue();
      }
    });

    await page.goto('http://localhost:8083/#/shop/1', { waitUntil: 'domcontentloaded' });
    // 数据被延迟：此时应显示骨架
    await sleep(1000);
    const skeletonVisible = await page.evaluate(() => Boolean(document.querySelector('[class*="skeleton"]')));
    console.log('[skeleton] visible =', skeletonVisible);
    await shot(page, '02-shop-skeleton');

    // 数据到达后骨架消失
    await page.waitForFunction(
      () => document.body.textContent.includes('103茶餐厅') && !document.querySelector('[class*="skeleton"]'),
      { timeout: 15000 }
    );
    await sleep(600);
    await shot(page, '03-shop-loaded');
    console.log('FLOW2B DONE');
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error('FLOW2B FAIL:', e.message); process.exit(1); });
