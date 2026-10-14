#!/usr/bin/env bash
# 停掉本地基础设施容器（数据卷保留，重新 up 不丢数据）
set -euo pipefail
cd "$(dirname "$0")/.."
docker compose -f docker/docker-compose.yml down
echo "[local-down] 已停止。彻底清空数据请加 -v: docker compose -f docker/docker-compose.yml down -v"
