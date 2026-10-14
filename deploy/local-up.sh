#!/usr/bin/env bash
# CityAIHub 本地基础设施一键启动（Git Bash / 任意带 docker compose 的环境）
# 用法: bash deploy/local-up.sh
# 做三件事:
#   1. 生成 docker/rocketmq/broker.conf，把模板里的 __HOST_IP__ 替换为本机局域网 IPv4
#      （RocketMQ 客户端运行时会向 nameserver 查询 broker 地址，
#        broker 必须广播一个宿主机可达的 IP，容器内 IP 在宿主机上不可达）
#   2. docker compose up -d 启动 MySQL / RocketMQ / Milvus(etcd+minio)
#   3. 等健康检查通过后，把 src/main/resources/db 下两个 SQL 导入 hm-dianping 库
set -euo pipefail
cd "$(dirname "$0")/.."

HOST_IP="$(powershell -NoProfile -Command "(Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Sort-Object RouteMetric | Select-Object -First 1 | Get-NetIPAddress -ErrorAction SilentlyContinue).IPAddress" 2>/dev/null | tr -d '\r' | grep -E '^[0-9]+\.' | head -1)"
if [ -z "$HOST_IP" ]; then
  echo "[local-up] 无法检测本机 IPv4，请手动指定: HOST_IP=x.x.x.x bash deploy/local-up.sh"
  exit 1
fi
echo "[local-up] HOST_IP = $HOST_IP"

sed "s/__HOST_IP__/$HOST_IP/" docker/rocketmq/broker.template.conf > docker/rocketmq/broker.conf

echo "[local-up] docker compose up -d ..."
docker compose -f docker/docker-compose.yml up -d

echo "[local-up] 等待 MySQL 就绪 ..."
for i in $(seq 1 60); do
  if docker exec cityai-mysql mysqladmin ping -uroot -p123456 --silent 2>/dev/null; then break; fi
  sleep 2
done

echo "[local-up] 导入数据库 ..."
# hmdp.sql 含 '0000-00-00 00:00:00' 默认值，MySQL8 默认 sql_mode(NO_ZERO_DATE)会拒绝并中断导入
MYSQL_INIT=(--init-command="SET SESSION sql_mode='NO_ENGINE_SUBSTITUTION'")
docker exec cityai-mysql mysql -uroot -p123456 -e "CREATE DATABASE IF NOT EXISTS \`hm-dianping\` DEFAULT CHARSET utf8mb4;" 2>/dev/null
docker exec -i cityai-mysql mysql -uroot -p123456 --default-character-set=utf8mb4 "${MYSQL_INIT[@]}" hm-dianping < src/main/resources/db/hmdp.sql 2>/dev/null
docker exec -i cityai-mysql mysql -uroot -p123456 --default-character-set=utf8mb4 "${MYSQL_INIT[@]}" hm-dianping < src/main/resources/db/ai-agent.sql 2>/dev/null
docker exec cityai-mysql mysql -uroot -p123456 -e "SHOW TABLES" hm-dianping 2>/dev/null

echo "[local-up] 完成。Redis 使用本机已运行的实例 (127.0.0.1:6379, 密码 123456)。"
