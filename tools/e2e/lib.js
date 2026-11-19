const puppeteer = require('puppeteer-core');
const { execSync } = require('child_process');

const BASE = process.env.E2E_BASE || 'http://localhost:8083';
const EDGE = process.env.E2E_EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PROFILE_DIR = require('path').join(__dirname, 'profile');
// 截图输出目录：默认本仓库 gui-test-screenshots/i1，可用 E2E_SHOT_DIR 覆盖（如回归 p1 时指到 p1/）
const SHOT_DIR = process.env.E2E_SHOT_DIR
  || require('path').join(__dirname, '..', '..', 'gui-test-screenshots', 'i1');
require('fs').mkdirSync(SHOT_DIR, { recursive: true });
const PHONE = process.env.E2E_PHONE || '13800001234';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launch() {
  return puppeteer.launch({
    executablePath: EDGE,
    headless: true,
    userDataDir: PROFILE_DIR,
    defaultViewport: { width: 1440, height: 900 },
    args: ['--window-size=1440,900', '--lang=zh-CN', '--disable-gpu']
  });
}

async function shot(page, name) {
  await page.screenshot({ path: `${SHOT_DIR}/${name}.png` });
  console.log(`[shot] ${name}.png`);
}

// 在 DOM 里按可见文本找 button/span 并点击（通过 evaluate 内 click 触发）
async function clickByText(page, text, { scope = 'button', exact = false, index = 0 } = {}) {
  return page.evaluate(({ text, scope, exact, index }) => {
    const nodes = [...document.querySelectorAll(scope)];
    const hits = nodes.filter((n) => {
      const t = (n.textContent || '').trim();
      return exact ? t === text : t.includes(text);
    });
    const el = hits[index];
    if (!el) return false;
    el.click();
    return true;
  }, { text, scope, exact, index });
}

async function hasText(page, text) {
  return page.evaluate((t) => document.body.textContent.includes(t), text);
}

// 完整 UI 登录：填手机号 → 发送验证码 → Redis 读码 → 填码 → 提交
async function login(page) {
  await page.goto(`${BASE}/#/`, { waitUntil: 'domcontentloaded' });
  await sleep(1500);
  const token = await page.evaluate(() => localStorage.getItem('hm-dianping-token'));
  if (token && await page.evaluate(() => document.body.textContent.includes('user_'))) {
    console.log('[login] already logged in');
    return false;
  }

  await clickByText(page, '点击登录');
  await sleep(700);
  await page.waitForSelector('.el-dialog', { timeout: 5000 });

  await page.type('.el-dialog input[placeholder="请输入手机号"]', PHONE);
  await sleep(300);
  await clickByText(page, '发送验证码', { scope: '.el-dialog button' });
  await sleep(1200);
  const code = execSync('redis-cli -h 127.0.0.1 -p 6379 GET login:code:' + PHONE)
    .toString().trim();
  if (!/^\d{6}$/.test(code)) {
    throw new Error('failed to read verification code from redis: ' + code);
  }
  console.log('[login] code =', code);
  await page.type('.el-dialog input[placeholder="请输入验证码"]', code);
  await clickByText(page, '登录', { scope: '.el-dialog button', exact: true });
  await page.waitForFunction(
    () => localStorage.getItem('hm-dianping-token'),
    { timeout: 10000 }
  );
  await sleep(800);
  console.log('[login] ok');
  return true;
}

module.exports = { BASE, sleep, launch, shot, clickByText, hasText, login, PHONE, SHOT_DIR };
