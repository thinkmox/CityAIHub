# tools/e2e — GUI 回归走查脚本

基于 Puppeteer 的前端黑盒回归走查脚本：DOM 断言 + `evaluate` 内点击交互，
截图输出到 `gui-test-screenshots/`（本地产物目录，不入库）。

## 依赖

- 本机 Microsoft Edge（默认路径 `C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe`，
  不同路径用 `E2E_EDGE` 环境变量覆盖）
- Redis 本机运行（登录走 UI 全流程：验证码写 Redis 后脚本用 `redis-cli` 读码回填）
- 后端已启动（默认 `http://localhost:8083`，`E2E_BASE` 可覆盖）：
  `bash deploy/local-up.sh` → `mvn -DskipTests package` → 双击 `deploy/app-start.bat`
  （或手工注入 Key 后 `java -jar target/hm-dianping-0.0.1-SNAPSHOT.jar`）

```bash
cd tools/e2e
npm install          # 只装 puppeteer-core（不下载浏览器）
node flow1-login.js  # 逐个跑
```

## 环境变量

| 变量 | 默认 | 说明 |
|---|---|---|
| `E2E_BASE` | `http://localhost:8083` | 后端地址 |
| `E2E_EDGE` | x86 Edge 安装路径 | 浏览器可执行文件 |
| `E2E_SHOT_DIR` | `<repo>/gui-test-screenshots/i1` | 截图输出目录 |
| `E2E_PHONE` | `13800001234` | 登录手机号 |

## 流水清单

| 脚本 | 覆盖 |
|---|---|
| `flow1-login.js` | UI 登录（验证码回填）+ 登录态首页 |
| `flow2b-skeleton.js` | 首页骨架屏 |
| `flow2-shop-pay.js` | 优惠券购买 + 支付后自动刷新 |
| `flow3-seckill.js` | 秒杀下单 + 关单（依赖 voucher id=9 手工数据，见 DEPLOY 踩坑） |
| `flow4-ai.js` | AI 四场景：自由对话流式/推荐/问答/目标规划 |
| `flow4b-ai-extra.js` | AI 编辑器三态/停止生成/快捷指令/回到底部（尾部 XSS 段为单行 payload 边界用例，正式门禁以 flow4c 为准） |
| `flow4c-xss.js` | markdown XSS 净化 |
| `flow5-drawer-orders.js` | 抽屉品牌化 + 个人页订单 |
| `flow5b-orders.js` | 订单列表刷新 |
| `flow6-ai-i1.js` | AI 深度链路：真实推荐卡片/城市切换兜底文案/会话标题自动生成/stats 可观测 |
| `flow7-i0-key.js` | 密钥注入运行时验收：`secrets.local.env` 注入 Key 生效（UI 发 AI 对话断言真实回复） |

截图命名 `NN-场景.png`，与各 flow 内 `shot()` 调用一一对应；登录态复用本目录
`profile/`（Edge userDataDir，gitignore），卡登录时删掉该目录重跑即可。
