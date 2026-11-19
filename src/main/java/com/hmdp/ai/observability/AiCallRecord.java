package com.hmdp.ai.observability;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/**
 * 单次 AI 调用（一次 AgentLoop 执行）的可观测记录。
 * 每跳耗时在 ManualToolAgentLoopExecutor 内采集，执行结束统一入 ring buffer。
 */
@Data
public class AiCallRecord {

    /** 业务入口类型：chat / recommend / shop-insight */
    private String requestType;

    private long startEpochMs;

    private long durationMs;

    /** AgentLoop 实际执行步数 */
    private int totalSteps;

    /** 每跳（chatModel.call）耗时毫秒列表 */
    private List<Long> hopDurationsMs = new ArrayList<>();

    private long promptTokens;

    private long completionTokens;

    private long totalTokens;

    /** 通过 terminate 工具主动终止 */
    private boolean terminatedByTool;

    /** 未正常完成（模型失败/空响应/超步数），视为降级 */
    private boolean degraded;

    private String errorMessage;
}
