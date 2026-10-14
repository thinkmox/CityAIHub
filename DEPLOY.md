# CityAIHub 部署指南

## 0. 组件清单与端口

| 组件 | 版本（本地实测） | 端口 | 说明 |
|---|---|---|---|
| 后端 Spring Boot | 3.2.4 / Java 17 | 8083 | `target/hm-dianping-0.0.1-SNAPSHOT.jar` |
| 前端 Vue3 + Vite | node 20 | — | `npm run build` 产物输出到 `src/main/resources/static`，随 jar 一起发布 |
| MySQL | 8.0.36 | 3306 | 库名 `hm-dianping`，root/123456 |
| Redis | 本机已有服务 | 6379 | yaml 期望密码 `123456` |
| RocketMQ | 5.3.2 | 9876 / 10909-10911 | namesrv + broker |
| Milvus | v2.6.11 | 19530 / 9091 | standalone：外挂 etcd + 本地存储（**不需要 minio**） |
| AI 模型 | DashScope / OpenAI 兼容端点 | — | `SPRING_AI_OPENAI_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode`（**不带 /v1**，Spring AI 自动拼 `/v1/chat/completions`）+ 对应的 `SPRING_AI_OPENAI_API_KEY`。备选 `/apps/anthropic` 风格是 Anthropic 协议，需换 spring-ai-anthropic 依赖，不可直接迁移 |

> 注意：本地 Windows 的 MySQL80 服务数据目录权限归服务账户所有，普通用户无法直接 `mysqld` 启动，
> `net start` 需要管理员。所以本地统一用 Docker 跑 MySQL；Redis 复用本机已装的服务。

## 1. 本地部署（Windows + Docker Desktop）

```bash
# 1) 基础设施：生成 broker.conf(填本机IP) -> compose up -> 导入两个 SQL
bash deploy/local-up.sh

# 2) 构建
mvn -DskipTests package          # 后端 fat jar
cd frontend-vue && npm install && npm run build   # 前端打进 static，再重新 mvn package
mvn -DskipTests package

# 3) 启动（或双击 deploy/app-start.bat）
SPRING_AI_OPENAI_API_KEY=<DashScope-Key> \
SPRING_DATA_REDIS_PASSWORD= \
java -jar target/hm-dianping-0.0.1-SNAPSHOT.jar

# 4) 停止基础设施
bash deploy/local-down.sh
```

访问 <http://localhost:8083> 即前端首页（静态资源由 Spring Boot 托管）。

### 本地 vs yaml 的两处偏差（仅本机，不影响服务器）

1. **Redis 无密码**：本机 Redis 服务未设 `requirepass`，而 yaml 写的是 `123456`。
   部署时用环境变量 `SPRING_DATA_REDIS_PASSWORD=` 覆盖为空；
   （改回一致的做法：`redis-cli CONFIG SET requirepass 123456` 后去掉覆盖变量。）
2. **AI Key**：密钥统一走本地不入库的 `deploy/secrets.local.env`（见下节「密钥管理」），
   双击 `deploy/app-start.bat` 自动注入；手工启动时自行 `set` 环境变量。

## 1.1 密钥管理

本项目所有外部 API 密钥均通过环境变量或本地未入库文件注入，不提交至版本控制：

- **真实密钥只放 `deploy/secrets.local.env`**（`.gitignore` 已排除，永不入库）。
  首次使用：复制 `deploy/secrets.example.env` 为 `deploy/secrets.local.env` 并填入真实 Key，
  格式 `KEY=VALUE` 一行一条，UTF-8 **无 BOM**，`#` 开头行忽略。`app-start.bat` 启动时
  逐行注入进程环境变量。注意 `app-start.bat` 本身为 **GBK 编码**（Windows 中文控制台
  原生编码，UTF-8 中文字节会被 cmd 按 GBK 误析出 `&` 等元字符破坏整行解析），改动时勿转存 UTF-8。
- **密钥轮换**：在模型服务控制台重置 API Key 后，将新值更新至 `deploy/secrets.local.env`
  并重启后端即可生效。
- **MySQL/Redis 本地口令**：`123456` 为本地 Docker 实例开发口令，compose 不对公网暴露；
  服务器部署时必须另设强口令（见 §2 服务器步骤）。
- **防复发扫描**：`bash deploy/check-secrets.sh` 扫描工作树中的硬编码密钥
  （`sk-ws-*` / 通用 `sk-*` 模式），命中即非零退出。可选挂 pre-commit：
  在 `.git/hooks/pre-commit` 写入一行 `bash deploy/check-secrets.sh` 并 `chmod +x`。

### 已验证的功能（2026-11-12 本地实测）

- 首页/静态资源 200；分类、店铺分页、店铺详情、博客热榜 200
- `POST /user/code` 验证码写入 Redis（`login:code:<phone>`）✓
- Milvus 三个向量集合自动建好：`knowledge_vector` / `shop_profile_vector` / `blog_review_vector`
- RocketMQ broker 注册成功，广播地址为本机 IP（`brokerIP1` 由 `deploy/local-up.sh` 自动生成）
- MySQL 12 张表导入成功（`hmdp.sql` 含零日期默认值，需以 `--init-command="SET SESSION sql_mode=''"` 导入——脚本已处理）

### 踩坑记录

- **minio 旧镜像下架**：Milvus 官方 compose 里的 `minio/minio:RELEASE.2023-03-20...` 已无法拉取。
  解法：`COMMON_STORAGETYPE=local`，直接用本地盘做对象存储，minio 整个省掉。
- **Milvus 2.6.11 嵌入式 etcd**：`ETCD_USE_EMBED=true` 在该版本容器里会
  `panic: embedded etcd can not be used under distributed mode`。解法：外挂 etcd 容器。
- **RocketMQ broker 广播地址**：容器里 broker 默认注册容器内 IP，宿主机上的 Java 客户端连不上。
  `deploy/local-up.sh` 会检测本机局域网 IP 写进 `broker.conf` 的 `brokerIP1`。

## 2. 服务器部署资源预估与步骤

### 实测资源占用（空闲态，数据量小）

| 进程 | 内存 |
|---|---|
| Milvus standalone | ~130MB（有数据后随 mmap 增长，通常 0.5~2GB） |
| RocketMQ broker | ~790MB（已限 Xmx768m） |
| RocketMQ namesrv | ~310MB（已限 Xmx512m） |
| MySQL | ~410MB |
| 后端 Java | ~615MB（建议服务器限 Xmx1g） |
| etcd | ~20MB |
| Redis | ~12MB |
| **合计** | **~2.3GB 空闲，峰值 3.5~5GB** |

镜像磁盘占用 ~7.1GB，数据卷随业务增长（初始 ~0.4GB）。

### 机型建议

1. **推荐配置：4C8G**，40GB 及以上系统盘，可完整承载全栈组件并保留充足余量。
2. **4C4G 机器**：全栈峰值存在 OOM 风险，若需在 4G 机器运行，可关闭 Milvus（AI RAG 与店铺画像功能降级）或配置适量 swap。

### 服务器落地步骤（Ubuntu + Docker 示例）

```bash
# 1) 装 Java（其余组件用 Docker）
sudo apt update && sudo apt install -y openjdk-17-jre-headless

# 2) 基础设施
git clone https://github.com/thinkmox/CityAIHub.git /opt/cityaihub/src && cd /opt/cityaihub/src
#    服务器上 brokerIP1 应写服务器内网/宿主机 IP（同机部署写 127.0.0.1 即可）
HOST_IP=127.0.0.1 bash deploy/local-up.sh

# 3) Redis（如果用宿主机 Redis 而不是容器）：设置强密码并通过环境变量注入
sudo apt install -y redis-server

# 4) 后端 + 前端（前端 build 后重新 package，jar 自带静态资源）
mvn -DskipTests package
sudo cp target/hm-dianping-0.0.1-SNAPSHOT.jar /opt/cityaihub/
sudo cp deploy/cityaihub.service /etc/systemd/system/   # 填入真实环境变量与强口令
sudo systemctl enable --now cityaihub

# 5) 反向代理（推荐 nginx：对外只开 80/443）
#    /      -> 静态文件（或直接 proxy 到 8083 由 Spring 托管）
#    /api/  -> http://127.0.0.1:8083/ （重写去掉 /api 前缀；SSE 需要 proxy_buffering off）
```

### 安全组 / 防火墙

只对外放行 `22 / 80 / 443`；`3306 / 6379 / 9876 / 10909-10911 / 19530 / 8083 / 9091`
一律只听内网或走 Docker 网络，不暴露公网（Milvus、RocketMQ 都没有内建鉴权）。
