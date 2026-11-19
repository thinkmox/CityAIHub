// flow7: 密钥注入运行时验收 —— secrets.local.env 注入的新 Key 生效：UI 发一条 AI 对话，断言真实 LLM 回复且无鉴权错误
const { BASE, launch, sleep, shot, clickByText, login } = require('./lib');

async function waitGone(page, selector, timeoutMs = 150000) {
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

    const editor = await page.$('.ai-editor textarea');
    await editor.type('你好，请用一句话介绍杭州的特色美食');
    await clickByText(page, '发送', { scope: '.ai-editor button' });
    const started = await waitGone(page, '.welcome-card', 10000);
    console.log('[i0] editor accepted message, welcome gone =', started);
    const done = (await waitGone(page, '.typing-dots', 150000)) && (await waitGone(page, '.stream-caret', 150000));
    console.log('[i0] reply finished =', done);
    await sleep(800);

    const result = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.ai-bubble-row.assistant .md-body')];
      const last = rows[rows.length - 1];
      const text = last ? last.textContent.trim() : '';
      return {
        replyLen: text.length,
        replyHead: text.slice(0, 60),
        hasAuthError: /Invalid API|鉴权失败|Access Denied/i.test(document.body.textContent),
        hasServerError: document.body.textContent.includes('服务器异常')
      };
    });
    console.log('[i0]', JSON.stringify({ ...result, replyHead: result.replyHead }));
    if (!done || result.replyLen < 10 || result.hasAuthError || result.hasServerError) {
      throw new Error('secrets key acceptance failed: ' + JSON.stringify(result));
    }
    await shot(page, '26-i0-secrets-key-works');
    console.log('FLOW7 DONE');
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error('FLOW7 FAIL:', e.message); process.exit(1); });
