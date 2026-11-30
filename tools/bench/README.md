# tools/bench — 全链路压测器

自研 asyncio + aiohttp 并发压测器，不引入 JMeter 等外部工具。见 `bench.py` 文件头
docstring 的场景与用法说明；结果 JSON 落盘 `results/`（含分场景延迟分布与断言输出）。

```bash
pip install aiohttp            # 唯一依赖
python bench.py prepare-tokens --start 13800010000 --count 1000   # 批量登录备 token
python bench.py seckill --voucher-id 101 --tokens results/tokens-*.json
python bench.py verify-seckill --voucher-id 101 --expect-success 100 --phase pre-close
python bench.py rate-limit --token <T> --total 80 --expect-allow 60
python bench.py login --start 13800030000 --count 500 --concurrency 500
python bench.py shop --shop-id 1 --count 200
python bench.py bloom --id-base 999900000 --count 1000   # 布隆拦截率与误判实测
```

配套造数：`seed/seckill-voucher.sql`（秒杀券 101，库存 100）+
`seed/reset-redis.sh`（清 Redis 预扣状态）。压测报告见 `docs/benchmark-report.md`。

环境注意：本机单机自压（客户端与服务端同机，数字用于相对比较与正确性验证）；
RocketMQ broker 广播 IP 漂移会导致秒杀 MQ 发送超时（更新 `docker/rocketmq/broker.conf`
的 brokerIP1 后必须 `docker restart cityai-rocketmq-broker`）。
