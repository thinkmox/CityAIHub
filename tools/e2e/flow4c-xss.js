// flow4c: XSS 净化独立验证 + 回到底部按钮复验
const { launch, sleep, shot, login } = require('./lib');

(async () => {
  const browser = await launch();
  const page = await browser.newPage();
  await page.setCacheEnabled(false);
  try {
    await login(page);
    await page.goto('http://localhost:8083/#/ai-assistant', { waitUntil: 'domcontentloaded' });
    await sleep(1200);

    // XSS：注入含 script/onerror 的 AI 消息（块间空行，保证 markdown 正常分块）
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
          content: '### 应该渲染的标题\n\n<script>window.__xssExecuted = true;</script>\n\n<img src=x onerror="window.__xssExecuted = true">\n\n**加粗文字**也应该渲染',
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
        xssExecuted: window.__xssExecuted === true,
        scriptTag: Boolean(body?.querySelector('script')),
        imgOnError: img ? img.getAttribute('onerror') != null : false,
        imgSrc: img?.getAttribute('src'),
        h3: Boolean(body?.querySelector('h3')),
        strong: Boolean(body?.querySelector('strong'))
      };
    });
    console.log('[xss]', JSON.stringify(xss));
    if (xss.xssExecuted || xss.scriptTag || xss.imgOnError) throw new Error('XSS NOT sanitized: ' + JSON.stringify(xss));
    if (!xss.h3 || !xss.strong) throw new Error('markdown broken after sanitize');
    await shot(page, '18-ai-xss-sanitized');

    // 清掉注入消息，恢复正常历史
    await page.evaluate(() => {
      const token = localStorage.getItem('hm-dianping-token') || '';
      const key = `hm-dianping-ai-store:${token}`;
      const raw = JSON.parse(localStorage.getItem(key));
      raw.history = raw.history.filter((m) => m.id !== 999999000 && m.id !== 999999001);
      localStorage.setItem(key, JSON.stringify(raw));
    });

    // 回到底部：向上滚动后出现圆钮，点击回底部
    await page.reload({ waitUntil: 'domcontentloaded' });
    await sleep(2500);
    // 等消息真正渲染出来
    await page.waitForFunction(() => document.querySelectorAll('.ai-bubble-row').length > 2, { timeout: 10000 });
    await sleep(800);
    const overflow = await page.evaluate(() => {
      const list = document.querySelector('.chat-list');
      return list.scrollHeight > list.clientHeight;
    });
    if (overflow) {
      await page.evaluate(() => { document.querySelector('.chat-list').scrollTop = 0; });
      await sleep(1000);
      const shown = await page.evaluate(() => Boolean(document.querySelector('.back-bottom-btn')));
      console.log('[back-bottom] shown after scroll up =', shown);
      if (shown) {
        await page.evaluate(() => document.querySelector('.back-bottom-btn').click());
        await sleep(1800);
        const backAtBottom = await page.evaluate(() => {
          const list = document.querySelector('.chat-list');
          return list.scrollHeight - list.scrollTop - list.clientHeight < 200;
        });
        console.log('[back-bottom] click returns to bottom =', backAtBottom);
        if (!backAtBottom) throw new Error('back-bottom click did not return to bottom');
        await shot(page, '17-ai-back-bottom');
      }
    } else {
      throw new Error('chat list does not overflow, cannot test back-bottom');
    }

    console.log('FLOW4C DONE');
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error('FLOW4C FAIL:', e.message); process.exit(1); });
