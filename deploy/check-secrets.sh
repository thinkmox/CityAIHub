#!/usr/bin/env bash
# 密钥泄漏扫描守卫：扫描 git 跟踪的工作树文件中的硬编码密钥。
# 用法: bash deploy/check-secrets.sh
# 退出码: 0=通过; 1=发现疑似泄漏（打印 文件:行号:内容）
# 范围说明: git grep 扫描当前工作树；如曾发生泄漏请立即在服务商控制台重置密钥。
set -uo pipefail
cd "$(git rev-parse --show-toplevel)" || exit 1

# 白名单：模板占位符 / 本地真实密钥（不入库，防御性排除）/ 本脚本自身
WHITELIST=(
  'deploy/secrets.example.env'
  'deploy/secrets.local.env'
  'deploy/check-secrets.sh'
)
# 正则说明：sk- 前面必须是非字母数字（排除 CSS/JS 里的 mask-xxx、task-xxx 误报）；
# 第一条针对百炼工作空间 Key（容忍 . _ - ），第二条兜底通用 20+ 位 sk- Key
PATTERNS=(
  '(^|[^A-Za-z0-9])sk-ws-[A-Za-z0-9._-]{10,}'
  '(^|[^A-Za-z0-9])sk-[A-Za-z0-9]{20,}'
)

hits=0
for p in "${PATTERNS[@]}"; do
  while IFS= read -r line; do
    [ -z "$line" ] && continue
    file="${line%%:*}"
    skip=0
    for w in "${WHITELIST[@]}"; do
      [[ "$file" == "$w" ]] && { skip=1; break; }
    done
    if [ "$skip" -eq 0 ]; then
      echo "[疑似密钥泄漏] $line"
      hits=1
    fi
  done < <(git grep -nE "$p" -- . 2>/dev/null)
done

if [ "$hits" -ne 0 ]; then
  echo ""
  echo "扫描未通过：请把上述位置的密钥移出代码，改用 deploy/secrets.local.env 本地注入。"
  exit 1
fi
echo "密钥扫描通过：工作树未发现硬编码密钥。"
exit 0
