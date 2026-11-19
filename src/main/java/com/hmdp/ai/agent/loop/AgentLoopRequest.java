package com.hmdp.ai.agent.loop;

import lombok.Data;
import org.springframework.ai.chat.messages.Message;

import java.util.ArrayList;
import java.util.List;

@Data
public class AgentLoopRequest {

    private String prompt;

    private Double x;

    private Double y;

    private Long shopId;

    private Integer topK;

    /**
     * 可观测：业务入口类型标签（chat / recommend / shop-insight），
     * 仅用于 AI 调用统计归类，不影响推理行为。
     */
    private String requestType;

    private List<Message> historyMessages = new ArrayList<>();
}