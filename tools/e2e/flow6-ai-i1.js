// flow6: AI 深度链路验收 —— 真实链路推荐卡片/城市切换兜底文案/会话标题自动生成/stats 可观测
const { BASE, launch, sleep, shot, clickByText, login } = require('./lib');

async function waitForState(page, selector, timeoutMs = 40000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const found = await page.evaluate((sel) => Boolean(document.querySelector(sel)), selector);
    if (found) return true;
    await sleep(250);
  }
  return false;
}

async function waitGone(page, selector, timeoutMs = 120000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const found = await page.evaluate((sel) => Boolean(document.querySelector(sel)), selector);
    if (!found) return true;
    await sleep(300);
  }
  return false;
}

(async () => {
  const browser = await launch();
  const page = await browser.newPage();
  try {
    await login(page);
    await page.goto(`${BASE}/#/ai-assistant`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      const token = localStorage.getItem('hm-dianping-token') || '';
      localStorage.removeItem(`hm-dianping-ai-store:${token}`);
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await sleep(1500);

    // ── 1. 真实链路推荐卡片：默认城市（北京）发起推荐，无 stub
    await clickByText(page, '推荐附近美食', { scope: '.scene-card' });
    const sawWaiting = await waitForState(page, '.typing-dots', 15000);
    console.log('[i1-1] waiting =', sawWaiting);
    const realDone = await waitGone(page, '.typing-dots', 180000);
    const realUserMsg = await page.evaluate(() => {
      const msgs = [...document.querySelectorAll('.ai-bubble-row.user .md-body')];
      return msgs[msgs.length - 1]?.textContent.trim() || '';
    });
    console.log('[i1-1] real recommend done =', realDone, ', user msg =', realUserMsg);
    if (!realUserMsg.includes('附近美食推荐')) throw new Error('real recommend did not send expected query: ' + realUserMsg);
    const realCards = await page.evaluate(() => ({
      count: document.querySelectorAll('.shop-card').length,
      shopIds: [...document.querySelectorAll('.shop-card')].map((c) => !c.classList.contains('disabled'))
    }));
    console.log('[i1-1] real cards =', JSON.stringify(realCards));
    if (realCards.count < 1) throw new Error('real recommend rendered no cards');
    await sleep(600);
    await shot(page, '21-i1-real-recommend-cards');

    // 卡片可点击跳转店铺详情（真实 shopId）
    const clickable = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('.shop-card')];
      const target = cards.find((c) => !c.disabled && !c.classList.contains('disabled')) || cards[0];
      target.click();
      return true;
    });
    await page.waitForFunction(() => location.hash.includes('/shop/'), { timeout: 8000 });
    console.log('[i1-1] click-through =', clickable, await page.evaluate(() => location.hash));
    await shot(page, '21b-i1-real-card-shop-detail');
    await page.goBack({ waitUntil: 'domcontentloaded' });
    await sleep(1200);

    // ── 2. 城市切换兜底文案：首页 header 切「杭州」→ 再推荐
    await page.evaluate(() => { location.hash = '#/'; });
    await sleep(1500);
    await page.evaluate(() => document.querySelector('.location-box')?.click());
    await waitForState(page, '.city-item', 5000);
    const cityClicked = await page.evaluate(() => {
      const items = [...document.querySelectorAll('.city-item')];
      const hz = items.find((n) => n.textContent.trim() === '杭州');
      if (!hz) return false;
      hz.click();
      return true;
    });
    await sleep(800);
    const headerCity = await page.evaluate(() => document.querySelector('.location-box span')?.textContent.trim());
    console.log('[i1-2] city clicked =', cityClicked, ', header now =', headerCity);
    if (headerCity !== '杭州') throw new Error('city switch to 杭州 failed, header = ' + headerCity);
    await page.evaluate(() => { location.hash = '#/ai-assistant'; });
    await sleep(1500);
    await clickByText(page, '推荐附近美食', { scope: '.scene-card' });
    await waitGone(page, '.typing-dots', 180000);
    await sleep(500);
    const hzMsg = await page.evaluate(() => {
      const msgs = [...document.querySelectorAll('.ai-bubble-row.user .md-body')];
      return msgs[msgs.length - 1]?.textContent.trim() || '';
    });
    const hzNotice = await page.evaluate(() => document.body.textContent.includes('已按 杭州'));
    const hzCards = await page.evaluate(() => document.querySelectorAll('.shop-card').length);
    console.log('[i1-2] hangzhou user msg =', hzMsg, ', notice含已按杭州 =', hzNotice, ', cards =', hzCards);
    if (!hzMsg.includes('杭州附近美食推荐') || !hzNotice || hzCards < 1) {
      throw new Error(`hangzhou check failed: msg=${hzMsg}, notice=${hzNotice}, cards=${hzCards}`);
    }
    await shot(page, '22-i1-city-hangzhou-notice');

    // ── 3. 切回「北京」再推荐（文案随城市变化）
    await page.evaluate(() => { location.hash = '#/'; });
    await sleep(1500);
    await page.evaluate(() => document.querySelector('.location-box')?.click());
    await waitForState(page, '.city-item', 5000);
    await page.evaluate(() => {
      const items = [...document.querySelectorAll('.city-item')];
      items.find((n) => n.textContent.trim() === '北京')?.click();
    });
    await sleep(800);
    await page.evaluate(() => { location.hash = '#/ai-assistant'; });
    await sleep(1500);
    await clickByText(page, '推荐附近美食', { scope: '.scene-card' });
    await waitGone(page, '.typing-dots', 180000);
    await sleep(500);
    const bjNotice = await page.evaluate(() => document.body.textContent.includes('已按 北京'));
    const bjCards = await page.evaluate(() => document.querySelectorAll('.shop-card').length);
    console.log('[i1-2] beijing notice =', bjNotice, ', cards =', bjCards);
    if (!bjNotice || bjCards < 1) throw new Error(`beijing check failed: notice=${bjNotice}, cards=${bjCards}`);
    await shot(page, '23-i1-city-beijing-notice');

    // ── 4. 会话标题自动生成：新建会话 → 发首条消息(>12字) → 列表标题=前12字
    await page.evaluate(() => {
      const btn = [...document.querySelectorAll('button')].find((b) => b.title === '新建会话');
      if (btn) btn.click();
    });
    await sleep(1200);
    const TITLE_MSG = '帮我找一家适合约会又安静人均两百的西餐厅谢谢';
    const editor = await page.$('.ai-editor textarea');
    await editor.type(TITLE_MSG);
    await clickByText(page, '发送', { scope: '.ai-editor button' });
    const titleDone = await waitGone(page, '.typing-dots', 180000) && await waitGone(page, '.stream-caret', 180000);
    console.log('[i1-3] first message done =', titleDone);
    await sleep(1500);
    // 刷新会话列表（面板刷新按钮）
    await page.evaluate(() => {
      const btn = [...document.querySelectorAll('button')].find((b) => b.title === '刷新会话列表');
      if (btn) btn.click();
    });
    await sleep(1500);
    const expectedTitle = TITLE_MSG.slice(0, 12);
    const panelTitles = await page.evaluate(() =>
      [...document.querySelectorAll('.conversation-item strong')].map((n) => n.textContent.trim())
    );
    console.log('[i1-3] expected =', JSON.stringify(expectedTitle), ', panel =', JSON.stringify(panelTitles.slice(0, 3)));
    if (!panelTitles.includes(expectedTitle)) {
      throw new Error('session title not generated, panel = ' + JSON.stringify(panelTitles.slice(0, 3)));
    }
    await shot(page, '24-i1-session-title');

    // ── 5. stats 可观测接口：带登录态 fetch，断言 token/耗时数据存在
    const stats = await page.evaluate(async () => {
      const token = localStorage.getItem('hm-dianping-token') || '';
      const resp = await fetch('/ai/agent/stats', { headers: { authorization: token } });
      return { status: resp.status, body: await resp.json() };
    });
    const s = stats.body || {};
    console.log('[i1-4] stats http =', stats.status, ', count =', s.count, ', totalTokens =', s.totalTokens,
      ', avgDurationMs =', s.avgDurationMs, ', p95 =', s.p95DurationMs, ', byType =', JSON.stringify(s.countByType));
    if (stats.status !== 200 || !(s.count >= 3) || !(s.totalTokens > 0) || !(s.avgDurationMs > 0)) {
      throw new Error('stats assertion failed: ' + JSON.stringify(s).slice(0, 300));
    }
    await shot(page, '25-i1-stats-verified');

    console.log('FLOW6 DONE');
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error('FLOW6 FAIL:', e.message); process.exit(1); });
