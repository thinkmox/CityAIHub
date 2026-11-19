// flow4b: markdown 强制格式回答 / 快捷场景③④ / 回到底部（溢出）/ XSS 净化注入验证
const { launch, sleep, shot, clickByText, login } = require('./lib');

(async () => {
  const browser = await launch();
  const page = await browser.newPage();
  await page.setCacheEnabled(false);
  try {
    await login(page);
    await page.goto('http://localhost:8083/#/ai-assistant', { waitUntil: 'domcontentloaded' });
    await sleep(1500);

    // ── 1. 强制 markdown 格式的自由对话 → 验证标题/加粗/列表/代码渲染
    const editor = await page.$('.ai-editor textarea');
    await editor.type('请严格用 markdown 格式回答：包含一个### 三级标题、一处**加粗**、一个1. 2. 3.编号列表和一行`代码片段`，主题是三款火锅蘸料配方');
    await clickByText(page, '发送', { scope: '.ai-editor button' });
    // 等流式结束（caret 消失）或超时
    const start = Date.now();
    while (Date.now() - start < 120000) {
      const busy = await page.evaluate(() =>
        Boolean(document.querySelector('.stream-caret') || document.querySelector('.typing-dots')));
      if (!busy) break;
      await sleep(500);
    }
    await sleep(600);
    const md = await page.evaluate(() => {
      const bodies = [...document.querySelectorAll('.md-body')];
      const last = bodies[bodies.length - 1];
      return {
        h: last ? last.querySelectorAll('h1,h2,h3,h4').length : 0,
        strong: last ? last.querySelectorAll('strong').length : 0,
        list: last ? last.querySelectorAll('ul li, ol li').length : 0,
        code: last ? last.querySelectorAll('code').length : 0,
        text: last?.textContent.slice(0, 60)
      };
    });
    console.log('[markdown]', JSON.stringify(md));
    if (!md.h && !md.strong && !md.list) throw new Error('markdown not rendered: ' + JSON.stringify(md));
    await shot(page, '12-ai-markdown-rendered');

    // ── 2. 补齐快捷场景③④（预订建议/推荐商家菜品）
    await clickByText(page, '预订建议', { scope: '.scene-card' });
    const s3 = await page.waitForFunction(
      () => document.body.textContent.includes('餐厅预订建议'),
      { timeout: 4000 }
    ).then(() => true).catch(() => false);
    console.log('[scene3] prompt fired =', s3);
    if (s3) {
      const st = Date.now();
      while (Date.now() - st < 120000) {
        const busy = await page.evaluate(() =>
          Boolean(document.querySelector('.stream-caret') || document.querySelector('.typing-dots')));
        if (!busy) break;
        await sleep(500);
      }
    }
    await sleep(400);

    const s4State = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('.scene-card')];
      const card = cards.find((c) => c.textContent.includes('推荐商家菜品'));
      return { found: Boolean(card), disabled: card?.disabled ?? null };
    });
    console.log('[scene4] card state =', JSON.stringify(s4State));
    await clickByText(page, '推荐商家菜品', { scope: '.scene-card' });
    const s4 = await page.waitForFunction(
      () => document.body.textContent.includes('这家店什么菜好吃'),
      { timeout: 4000 }
    ).then(() => true).catch(() => false);
    console.log('[scene4] prompt fired =', s4);
    if (s4) {
      const st = Date.now();
      while (Date.now() - st < 120000) {
        const busy = await page.evaluate(() =>
          Boolean(document.querySelector('.stream-caret') || document.querySelector('.typing-dots')));
        if (!busy) break;
        await sleep(500);
      }
    }

    const userMsgs = await page.evaluate(() =>
      [...document.querySelectorAll('.ai-bubble-row.user .md-body')].map((m) => m.textContent.trim().slice(0, 20)));
    console.log('[scenes] user messages:', JSON.stringify(userMsgs));

    // ── 3. 回到底部按钮：消息足够多时向上滚动出现
    const overflow = await page.evaluate(() => {
      const list = document.querySelector('.chat-list');
      return { scrollH: list.scrollHeight, clientH: list.clientHeight };
    });
    console.log('[back-bottom] overflow =', overflow.scrollH > overflow.clientH, JSON.stringify(overflow));
    if (overflow.scrollH > overflow.clientH) {
      await page.evaluate(() => { document.querySelector('.chat-list').scrollTop = 0; });
      await sleep(700);
      const shown = await page.evaluate(() => Boolean(document.querySelector('.back-bottom-btn')));
      console.log('[back-bottom] shown after scroll up =', shown);
      if (shown) {
        await page.evaluate(() => document.querySelector('.back-bottom-btn').click());
        await sleep(900);
        const backAtBottom = await page.evaluate(() => {
          const list = document.querySelector('.chat-list');
          return list.scrollHeight - list.scrollTop - list.clientHeight < 120;
        });
        console.log('[back-bottom] click returns to bottom =', backAtBottom);
        await shot(page, '17-ai-back-bottom');
      }
    }

    // ── 4. XSS 净化验证：向持久化注入含 script 的 AI 消息后刷新
    // 注意：history 里必须有 user 消息才会进入消息渲染分支（否则显示欢迎卡）
    await page.evaluate(() => {
      window.__xssExecuted = false;
      const token = localStorage.getItem('hm-dianping-token') || '';
      const key = `hm-dianping-ai-store:${token}`;
      const raw = JSON.parse(localStorage.getItem(key) || '{"history":[]}');
      raw.history.push(
        { id: 999999000, role: 'user', content: '测试问题', status: 'done' },
        {
          id: 999999001,
          role: 'assistant',
          content: '### 应该渲染的标题\n<script>window.__xssExecuted = true;</script><img src=x onerror="window.__xssExecuted = true">**加粗文字**也应该渲染',
          status: 'done'
        }
      );
      localStorage.setItem(key, JSON.stringify(raw));
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await sleep(1500);
    const xss = await page.evaluate(() => {
      const body = [...document.querySelectorAll('.md-body')].find((b) => b.textContent.includes('应该渲染的标题'));
      const img = body?.querySelector('img');
      return {
        bundle: document.querySelector('script[src*="index-"]')?.src.split('/').pop(),
        xssExecuted: window.__xssExecuted === true,
        scriptTag: Boolean(body?.querySelector('script')),
        imgOnError: img ? (img.getAttribute('onerror') != null) : false,
        h3: Boolean(body?.querySelector('h3')),
        strong: Boolean(body?.querySelector('strong'))
      };
    });
    console.log('[xss]', JSON.stringify(xss));
    if (xss.xssExecuted || xss.scriptTag || xss.imgOnError) throw new Error('XSS NOT sanitized: ' + JSON.stringify(xss));
    if (!xss.h3 || !xss.strong) throw new Error('markdown broken after sanitize');
    await shot(page, '18-ai-xss-sanitized');

    console.log('FLOW4B DONE');
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error('FLOW4B FAIL:', e.message); process.exit(1); });
