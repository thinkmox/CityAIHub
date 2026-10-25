package com.hmdp.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * 秒杀演示相关配置
 */
@Data
@Component
@ConfigurationProperties(prefix = "seckill")
public class SeckillProperties {

    /**
     * 下单后未支付的自动关单秒数（RocketMQ 5.x 支持任意精度延迟消息）
     */
    private long closeSeconds = 30;
}
