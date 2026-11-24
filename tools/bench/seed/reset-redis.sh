#!/usr/bin/env bash
# 秒杀压测 Redis 状态重置（与 seed/seckill-voucher.sql 配套）
redis-cli DEL seckill:stock:100 seckill:order:100
# 清理可能残留的 pending 标记
for k in $(redis-cli --scan --pattern "seckill:order:pending:*" 2>/dev/null); do redis-cli DEL "$k"; done
echo "redis seckill state reset"
