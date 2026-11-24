-- 压测造数/重置：秒杀券 voucher_id=101，库存 100 张，时间窗覆盖压测期
-- 用法：docker exec -i cityai-mysql mysql -uroot -p123456 hm-dianping < seed/seckill-voucher.sql
-- 同时清理 Redis 预扣状态（见 seed/reset-redis.sh）

DELETE FROM tb_voucher_order WHERE voucher_id = 101;
DELETE FROM tb_seckill_voucher WHERE voucher_id = 101;
DELETE FROM tb_voucher WHERE id = 100;

INSERT INTO tb_voucher (id, shop_id, title, sub_title, rules, pay_value, actual_value, type, status, create_time, update_time)
VALUES (101, 1, '压测秒杀券', '压测专用', '无', 9900, 100, 1, 1, NOW(), NOW());

INSERT INTO tb_seckill_voucher (voucher_id, stock, begin_time, end_time, create_time, update_time)
VALUES (101, 100, NOW() - INTERVAL 1 HOUR, NOW() + INTERVAL 1 DAY, NOW(), NOW());
