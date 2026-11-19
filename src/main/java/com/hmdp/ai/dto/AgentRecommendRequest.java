package com.hmdp.ai.dto;

import lombok.Data;

@Data
public class AgentRecommendRequest {

    private String query;

    private Double x;

    private Double y;

    private Integer topK;

    /**
     * 可选：用户所选城市（前端 userStore.city 透传）。
     * x/y 缺失时用于定位兜底文案与向量检索城市加权；不传则从 query 里提取，再缺省杭州。
     */
    private String city;
}
