# 秒杀链路最小并发验证记录

> 目的：证明秒杀链路在并发下**不超卖、不少卖、账目一致**。
> 本记录侧重正确性验证，完整多场景压测数据见 `docs/benchmark-report.md`。
> 验证时间：2026-11-12，环境：本地 Docker（MySQL/RocketMQ 容器）+ 本机 Redis + 本地 jar。

## 1. 被验证的链路

```
POST /voucher-order/seckill/{id}（双层限流：全局 1000 QPS + 单用户 1 次/分钟）
  → Redis Lua 预扣库存 + 一人一单去重（seckill.lua）
  → RocketMQ 异步落库（seckill-order-topic → createVoucherOrder：订单入库 + DB 扣库存）
  → 30 秒延迟消息（order-timeout-topic，seckill.close-seconds 可配）
  → 未支付订单自动关闭 + DB/Redis 库存回补 + 去重集清理
```

## 2. 验证方法

bash 并发 curl（无需 JMeter），步骤与命令可复现：

```bash
# 1) 把库存调小到 5：小库存 + 大并发才能真正证明"不超卖"
#    （100 库存打 20 个请求全部成功，说明不了任何问题）
docker exec cityai-mysql mysql -uroot -p123456 -e \
  "UPDATE tb_seckill_voucher SET stock=5 WHERE voucher_id=9;" hm-dianping
redis-cli SET seckill:stock:9 5
redis-cli DEL seckill:order:9

# 2) 造 20 个真实登录用户（走真实验证码登录，不是伪造 token）
for i in $(seq 1 20); do
  P=$(printf "139%08d" "$i")                 # 13900000001 ~ 13900000020
  curl -s -X POST "http://localhost:8083/user/code?phone=$P" > /dev/null
  C=$(redis-cli GET "login:code:$P" | tr -d '\r\n')
  T=$(curl -s -X POST -H "Content-Type: application/json" \
      -d "{\"phone\":\"$P\",\"code\":\"$C\"}" \
      "http://localhost:8083/user/login" | grep -oP '(?<="data":")[^"]+')
  echo "$T" >> /tmp/tokens.txt
done

# 3) 20 路并发同时抢同一张券（voucher_id=9）
i=0
while read -r T; do
  i=$((i+1))
  ( curl -s -H "authorization: $T" -X POST \
    "http://localhost:8083/voucher-order/seckill/9" > /tmp/sec_$i.json ) &
done < /tmp/tokens.txt
wait
```

## 3. 验证结果（2026-11-12 实测数据）

### 3.1 请求侧

| 指标 | 值 |
| --- | --- |
| 并发请求数 | 20（20 个不同登录用户，各 1 次） |
| 成功（返回订单号） | **5** |
| 失败"库存不足" | **15** |
| 其他失败/异常 | **0**（无超卖、无误杀、无限流污染） |

### 3.2 账目一致性（请求返回后立刻核查）

| 检查项 | 期望 | 实测 | 结论 |
| --- | --- | --- | --- |
| 成功订单数（tb_voucher_order，status=1） | = 成功数 5 | 5 | 一致 |
| DB 库存（tb_seckill_voucher.stock） | 5 − 5 = **0** | 0 | 一致 |
| Redis 预扣库存（seckill:stock:9） | **0** | 0 | 一致 |
| Redis 一人一单去重集（seckill:order:9） | 5 | 5 | 一致 |
| 同一用户多单（GROUP BY user_id HAVING c>1） | 0 行 | 0 行 | 无人超限 |

订单明细：5 个成功订单分属 user_id 1022~1026，每人恰好 1 单，全部 status=1（待支付）。

### 3.3 超时关单批量回补（同一批 5 个未支付订单）

30 秒后（`seckill.close-seconds: 30`，RocketMQ 延迟消息）：

| 检查项 | 期望 | 实测 |
| --- | --- | --- |
| 5 个订单状态 | 全部 1 → 4（已关闭） | 5 单全部 status=4 |
| DB 库存回补 | 0 → 5 | 5 |
| Redis 库存回补 | 0 → 5 | 5 |
| 关单日志 | 5 条"订单超时已关闭" | 5 条 |

单笔 GUI 演示链路同样已验证：抢券（异步落库 toast）→ 不支付 → 30 秒后订单自动变
"已关闭"、库存 100→99→100 回补，前端"查状态"实时可见。

## 4. 结论

- Lua 预扣 + 一人一单 + MQ 异步落库 + 乐观扣减（`stock = stock - 1 WHERE stock > 0`）
  在并发下账目自洽：**请求成功数 = DB 订单数 = 库存扣减数，无一单超卖、无一人多单**。
- 超时关单在单笔与批量场景下均正确回补 DB 与 Redis 库存。
- 更多并发与吞吐测试见 `docs/benchmark-report.md`。

## 5. 复现注意

- 测试用户走真实验证码登录创建，phone 必须是合法 11 位（`139%08d`）。
- 重新跑之前把库存改小并用 redis-cli 重置 `seckill:stock:{id}`、`DEL seckill:order:{id}`。
- 跑完恢复演示数据：重新导入 `src/main/resources/db/seckill-demo.sql`，
  再 `redis-cli SET seckill:stock:9 100`。
- 应用重启时 `SeckillStockInitializer` 会用 DB 库存覆盖 Redis 库存 key，可代替手工重置。
