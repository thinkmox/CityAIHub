@echo off
rem CityAIHub 本地启动（双击运行）——本文件必须保持 GBK 编码（Windows 中文控制台原生），
rem 改动时勿转存为 UTF-8：cmd 按 GBK 解析，UTF-8 中文字节会产生 & 等元字符破坏整行解析。
rem 前置条件: bash deploy/local-up.sh 已执行过（MySQL/RocketMQ/Milvus 容器在跑）
rem   * API Key 等敏感配置统一从 deploy\secrets.local.env 读取（.gitignore 已排除，不入库）；
rem     首次使用先复制 deploy\secrets.example.env 为 deploy\secrets.local.env 并填入真实 Key
rem   * AI 走 DashScope OpenAI 兼容端点，base-url 不带 /v1，Spring AI 自动拼接
rem   * 本机 Redis 未设密码，下面置空覆盖 yaml 默认；有密码的环境写在 secrets.local.env
setlocal
cd /d "%~dp0.."
set "SPRING_AI_OPENAI_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode"
set "SPRING_DATA_REDIS_PASSWORD="
set "SECRETS=%~dp0secrets.local.env"
if not exist "%SECRETS%" (
  echo [CityAIHub] 缺少密钥文件: %SECRETS%
  echo [CityAIHub] 请复制 deploy/secrets.example.env 为 deploy/secrets.local.env 并填入真实 API Key
  pause
  exit /b 1
)
for /f "usebackq eol=# tokens=1,* delims==" %%a in ("%SECRETS%") do set "%%a=%%b"
java -jar target\hm-dianping-0.0.1-SNAPSHOT.jar
pause
endlocal
