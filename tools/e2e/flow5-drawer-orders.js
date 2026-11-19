// flow5: 抽屉品牌化一致性（首页 AI 推荐 → 店铺分析）+ 我的订单弹窗刷新
const { launch, sleep, shot, clickByText, login } = require('./lib');

(async () => {
  const browser = await launch();
  const page = await browser.newPage();
  await page.setCacheEnabled(false);
  try {
    await login(page);

    // ── 1. 首页卡片“AI 推荐”进入抽屉
    await page.goto('http://localhost:8083/#/', { waitUntil: 'domcontentloaded' });
    await sleep(1500);
    await page.evaluate(() => {
      const articles = [...document.querySelectorAll('article')];
      for (const a of articles) {
        const btn = [...a.querySelectorAll('button')].find((b) => b.textContent.includes('AI 推荐'));
        if (btn) { btn.click(); return true; }
      }
      return false;
    });
    await page.waitForSelector('.assistant-drawer', { timeout: 8000 });
    await sleep(1200);

    const drawer = await page.evaluate(() => {
      const drawerEl = document.querySelector('.assistant-drawer');
      const header = drawerEl?.querySelector('.el-drawer__header');
      return {
        width: drawerEl?.querySelector('.el-drawer') ? getComputedStyle(drawerEl.querySelector('.el-drawer')).width : getComputedStyle(drawerEl).width,
        headerText: header?.querySelector('.drawer-header strong')?.textContent.trim(),
        headerGradient: header ? getComputedStyle(header).backgroundImage.includes('linear-gradient') : false,
        whiteList: header ? getComputedStyle(header.querySelector('.el-drawer__body') || drawerEl.querySelector('.el-drawer__body')).backgroundColor : '',
        chips: drawerEl?.querySelectorAll('.scene-chip').length,
        editor: Boolean(drawerEl?.querySelector('.ai-editor')),
        bubbles: drawerEl?.querySelectorAll('.ai-bubble-row').length,
        convPanel: Boolean(drawerEl?.querySelector('.conversation-panel'))
      };
    });
    console.log('[drawer]', JSON.stringify(drawer));
    if (drawer.headerText !== 'AI美食助手' || !drawer.headerGradient || drawer.chips !== 4 || !drawer.editor) {
      throw new Error('drawer branding assertions failed: ' + JSON.stringify(drawer));
    }

    // ── 2. 抽屉内发起店铺分析（推荐商家菜品 chips → sendShopInsight(shop)）
    await page.evaluate(() => {
      const chips = [...document.querySelectorAll('.assistant-drawer .scene-chip')];
      chips.find((c) => c.textContent.includes('推荐商家菜品'))?.click();
    });
    console.log('[drawer] shop insight fired');
    // 等回答完成（点动画或光标消失）
    const start = Date.now();
    while (Date.now() - start < 150000) {
      const busy = await page.evaluate(() =>
        Boolean(document.querySelector('.assistant-drawer .stream-caret') ||
                document.querySelector('.assistant-drawer .typing-dots')));
      if (!busy) break;
      await sleep(600);
    }
    await sleep(600);
    const insight = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.assistant-drawer .ai-bubble-row')];
      const last = rows[rows.length - 1];
      return { rows: rows.length, lastText: last?.textContent.replace(/\s+/g, ' ').slice(0, 80) };
    });
    console.log('[drawer]', JSON.stringify(insight));
    await shot(page, '19-ai-drawer-consistent');

    // ── 3. 我的订单弹窗 + 刷新
    await page.goto('http://localhost:8083/#/profile', { waitUntil: 'domcontentloaded' });
    await sleep(1500);
    await clickByText(page, '我的订单', { scope: 'button, .menu-item, div' , index: 0 });
    await sleep(800);
    const ordersDialog = await page.evaluate(() => Boolean(document.querySelector('.el-dialog')));
    console.log('[orders] dialog =', ordersDialog);
    // 点刷新按钮（弹窗内）
    await page.evaluate(() => {
      const dialog = document.querySelector('.el-dialog');
      const btn = [...(dialog?.querySelectorAll('button') || [])].find((b) => b.textContent.includes('刷新'));
      btn?.click();
    });
    await sleep(1500);
    const ordersInfo = await page.evaluate(() => {
      const dialog = document.querySelector('.el-dialog');
      return {
        items: dialog?.querySelectorAll('.order-item, [class*="order"]').length,
        toast: [...document.querySelectorAll('.el-message')].map((m) => m.textContent).join('|')
      };
    });
    console.log('[orders]', JSON.stringify(ordersInfo));
    await shot(page, '20-profile-orders-refresh');

    console.log('FLOW5 DONE');
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error('FLOW5 FAIL:', e.message); process.exit(1); });
