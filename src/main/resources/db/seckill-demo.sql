-- 秒杀演示种子数据：为 shop_id=1 注入一条当前时间可抢的秒杀券
-- 设计要点：
--   1. 时间用数据库 NOW() 偏移写（begin=now-1天，end=now+7天），避免硬编码过期，
--      也不依赖时区配置（本地容器 MySQL 为 UTC，宿主机为 UTC+8，一天以上的余量均可覆盖）
--   2. 先删后插，可重复导入；每次导入都会把库存重置回 100
--   3. 应用启动时 SeckillStockInitializer 会把 DB 库存覆盖写入 Redis（seckill:stock:{id}），
--      若同一用户重复抢同一张券被"不能重复下单"拦住，重启应用/重导入本文件即可重置演示状态
--      （如需彻底重置可再执行 redis-cli DEL seckill:order:9）
--
-- 导入方式（参考 deploy/local-up.sh，容器名 cityai-mysql，root/123456，库 hm-dianping）：
--   docker exec -i cityai-mysql mysql -uroot -p123456 \
--     --init-command="SET SESSION sql_mode='NO_ENGINE_SUBSTITUTION'" \
--     hm-dianping < src/main/resources/db/seckill-demo.sql

USE `hm-dianping`;

-- 清理旧秒杀演示数据，保证演示环境干净（普通券 type=0 不受影响）
DELETE FROM `tb_seckill_voucher`;
DELETE FROM `tb_voucher` WHERE `type` = 1;

-- 秒杀券本体：shop_id=1（103茶餐厅），支付 9900 分抵扣 10000 分，type=1 秒杀券，status=1 上架
INSERT INTO `tb_voucher`
    (`id`, `shop_id`, `title`, `sub_title`, `rules`, `pay_value`, `actual_value`, `type`, `status`)
VALUES
    (9, 1, '103茶餐厅秒杀专享券', '限时秒杀 · 库存有限 · 手慢无', '每人限抢一单；未支付订单 30 秒后自动关闭并回补库存', 9900, 10000, 1, 1);

-- 秒杀配置：库存 100，秒杀窗口从一天前到七天后，导入即可抢
INSERT INTO `tb_seckill_voucher`
    (`voucher_id`, `stock`, `begin_time`, `end_time`)
VALUES
    (9, 100, NOW() - INTERVAL 1 DAY, NOW() + INTERVAL 7 DAY);
