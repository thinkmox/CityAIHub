// flow4: AI 页面端到端走查 —— 欢迎空态/空内容禁用/四快捷按钮/等待态/流式态/markdown/推荐卡/停止/回到底部/375移动端/会话面板/XSS净化
const { launch, sleep, shot, clickByText, login } = require('./lib');

async function waitForState(page, selector, timeoutMs = 40000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const found = await page.evaluate((sel) => Boolean(document.querySelector(sel)), selector);
    if (found) return true;
    await sleep(250);
  }
  return false;
}

async function waitGone(page, selector, timeoutMs = 90000) {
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
    await page.goto('http://localhost:8083/#/ai-assistant', { waitUntil: 'domcontentloaded' });
    // 清空本 token 的 AI 窗口持久化，回到空会话欢迎态
    await page.evaluate(() => {
      const token = localStorage.getItem('hm-dianping-token') || '';
      localStorage.removeItem(`hm-dianping-ai-store:${token}`);
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await sleep(1500);

    // ── 1. 空会话欢迎卡 + 空内容发送禁用
    const welcome = await page.evaluate(() => ({
      welcomeCard: Boolean(document.querySelector('.welcome-card')),
      sendDisabled: document.querySelector('.send-btn')?.disabled ?? null,
      wordCount: document.querySelector('.word-count')?.textContent.trim(),
      toolbar: document.querySelector('.chat-toolbar strong')?.textContent.trim(),
      quickCards: document.querySelectorAll('.scene-card').length
    }));
    console.log('[welcome]', JSON.stringify(welcome));
    if (!welcome.welcomeCard || welcome.sendDisabled !== true || welcome.wordCount !== '0/500') {
      throw new Error('welcome card / empty-send disabled assertion failed: ' + JSON.stringify(welcome));
    }
    await shot(page, '08-ai-welcome-empty');

    // ── 2. 快捷指令①：推荐附近美食（真实 LLM 链路）→ 等待态 → 文本回答
    await clickByText(page, '推荐附近美食', { scope: '.scene-card' });
    const sawWaiting = await waitForState(page, '.typing-dots', 15000);
    console.log('[waiting] typing dots =', sawWaiting);
    if (sawWaiting) await shot(page, '09-ai-waiting-typing');
    const dotsGone = await waitGone(page, '.typing-dots', 150000);
    console.log('[live-recommend] done =', dotsGone, ', last bubble has LLM text =',
      await page.evaluate(() => document.body.textContent.includes('推荐')));
    await sleep(500);

    // ── 2b. 推荐卡片完成态（§1.4）：stub recommend 接口返回结构化 items，验证前端渲染链路
    await page.setRequestInterception(true);
    await page.on('request', (req) => {
      if (req.url().includes('/ai/agent/recommend') && req.method() === 'POST') {
        req.respond({
          status: 200,
          contentType: 'application/json',
          headers: { authorization: '' },
          body: JSON.stringify({
            success: true,
            data: {
              summary: '结合你的位置，为你挑了 3 家口碑不错的店铺：',
              items: [
                { shopId: 1, shopName: '103茶餐厅', rating: 4.8, avgPrice: 108, reason: '手切鲜羊肉配麻酱小料是招牌，排队王但翻台快，适合朋友聚餐。' },
                { shopId: 4, shopName: '小筑里·神秘浪漫花园餐厅', rating: 4.6, avgPrice: 88, reason: '花园环境拍照出片，战斧牛排和意面是必点。' },
                { shopId: 10, shopName: '马场 coffee', rating: 4.5, avgPrice: 45, reason: '安静咖啡甜品店，下午茶蛋糕口感在线。' }
              ]
            }
          })
        });
      } else {
        req.continue();
      }
    });
    await clickByText(page, '推荐附近美食', { scope: '.scene-card' });
    const cardsOk = await waitForState(page, '.shop-card', 20000);
    console.log('[cards] recommend cards =', cardsOk);
    if (!cardsOk) throw new Error('recommend cards not rendered');
    await sleep(600);
    const cardInfo = await page.evaluate(() => ({
      count: document.querySelectorAll('.shop-card').length,
      emojis: [...document.querySelectorAll('.card-emoji')].map((e) => e.textContent),
      scoreChips: [...document.querySelectorAll('.score-chip')].map((e) => e.textContent.trim()),
      hasReason: Boolean(document.querySelector('.card-reason')),
      hasDegraded: document.body.textContent.includes('已切换降级回答')
    }));
    console.log('[cards]', JSON.stringify(cardInfo));
    await shot(page, '10-ai-recommend-cards');

    // 卡片点击跳转店铺详情（有 shopId 时）
    await page.evaluate(() => document.querySelector('.shop-card').click());
    await page.waitForFunction(() => location.hash.includes('/shop/'), { timeout: 8000 });
    console.log('[cards] click-through to', await page.evaluate(() => location.hash));
    await page.goBack({ waitUntil: 'domcontentloaded' });
    await sleep(1200);

    // ── 3. 快捷指令②：解答美食问题 → 流式光标 → markdown 渲染
    await clickByText(page, '解答美食问题', { scope: '.scene-card' });
    const sawCaret = await waitForState(page, '.stream-caret', 30000);
    console.log('[stream] caret =', sawCaret);
    if (sawCaret) await shot(page, '11-ai-streaming-caret');

    const mdDone = await waitGone(page, '.stream-caret', 90000);
    console.log('[stream] finished =', mdDone);
    await sleep(500);
    const mdInfo = await page.evaluate(() => {
      const bodies = [...document.querySelectorAll('.md-body')];
      const last = bodies[bodies.length - 1];
      return {
        bodies: bodies.length,
        h: last ? last.querySelectorAll('h1,h2,h3,h4').length : 0,
        strong: last ? last.querySelectorAll('strong').length : 0,
        list: last ? last.querySelectorAll('ul li, ol li').length : 0,
        code: last ? last.querySelectorAll('code').length : 0,
        scriptTags: document.querySelectorAll('.md-body script').length
      };
    });
    console.log('[markdown]', JSON.stringify(mdInfo));
    await shot(page, '12-ai-markdown-rendered');

    // ── 4. 快捷指令③④：预订建议 + 推荐商家菜品（无店铺上下文时走自由问答）
    await clickByText(page, '预订建议', { scope: '.scene-card' });
    await waitGone(page, '.stream-caret', 90000) || await waitGone(page, '.typing-dots', 90000);
    console.log('[scene3] done');
    await sleep(400);

    await clickByText(page, '推荐商家菜品', { scope: '.scene-card' });
    await sleep(1000);
    await waitGone(page, '.typing-dots', 90000) && await waitGone(page, '.stream-caret', 90000);
    console.log('[scene4] done');
    const fourScenes = await page.evaluate(() => {
      const userMsgs = [...document.querySelectorAll('.ai-bubble-row.user .md-body')];
      return userMsgs.map((m) => m.textContent.trim().slice(0, 18));
    });
    console.log('[scenes] user messages:', JSON.stringify(fourScenes));

    // ── 5. 自由对话 + 流式停止（stopGeneration）
    const editor = await page.$('.ai-editor textarea');
    await editor.type('请用600字详细介绍北京铜锅涮肉的吃法讲究');
    await clickByText(page, '发送', { scope: '.ai-editor button' });
    await waitForState(page, '.stream-caret', 40000);
    const stopVisible = await page.evaluate(() => Boolean(document.querySelector('.stop-btn')));
    console.log('[stop] stop button visible while streaming =', stopVisible);
    await shot(page, '13-ai-stop-button');
    await clickByText(page, '停止', { scope: '.ai-editor button' });
    const stopped = await page.waitForFunction(
      () => document.body.textContent.includes('已停止生成'),
      { timeout: 10000 }
    );
    console.log('[stop] landed with 停止生成 =', Boolean(stopped));
    await sleep(500);
    await shot(page, '14-ai-stopped');

    // ── 6. 回到底部按钮（消息超过一屏后向上滚动出现）
    const backBtn = await page.evaluate(() => {
      const list = document.querySelector('.chat-list');
      list.scrollTop = 0;
      return Boolean(document.querySelector('.back-bottom-btn'));
    });
    await sleep(600);
    const backBtnShown = await page.evaluate(() => Boolean(document.querySelector('.back-bottom-btn')));
    console.log('[back-bottom] shown after scroll up =', backBtnShown, '(initial=', backBtn, ')');

    // ── 7. 会话面板 active 渐变条 + 计数
    const convPanel = await page.evaluate(() => ({
      title: document.querySelector('.panel-title strong')?.textContent.trim(),
      items: document.querySelectorAll('.conversation-item').length,
      activeItems: document.querySelectorAll('.conversation-item.active').length,
      activeBg: document.querySelector('.conversation-item.active') ? getComputedStyle(document.querySelector('.conversation-item.active')).background.includes('linear-gradient') : false
    }));
    console.log('[panel]', JSON.stringify(convPanel));
    await shot(page, '15-ai-conversation-panel');

    // ── 8. 375px 移动端走查
    await page.setViewport({ width: 375, height: 812 });
    await sleep(800);
    const mobile = await page.evaluate(() => {
      const panel = document.querySelector('.chat-panel');
      return {
        chatFirst: panel && getComputedStyle(panel).order === '-1',
        layoutCols: getComputedStyle(document.querySelector('.ai-layout')).gridTemplateColumns
      };
    });
    console.log('[mobile375]', JSON.stringify(mobile));
    await shot(page, '16-ai-mobile-375');
    await page.setViewport({ width: 1440, height: 900 });
    await sleep(600);

    console.log('FLOW4 DONE');
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error('FLOW4 FAIL:', e.message); process.exit(1); });
