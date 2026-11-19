package com.hmdp.ai.service.impl;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hmdp.ai.agent.loop.AgentLoopExecution;
import com.hmdp.ai.agent.loop.AgentLoopExecutor;
import com.hmdp.ai.agent.loop.AgentLoopRequest;
import com.hmdp.ai.agent.loop.AgentLoopResult;
import com.hmdp.ai.agent.loop.AgentLoopStatus;
import com.hmdp.ai.agent.loop.ToolExecutionLog;
import com.hmdp.ai.agent.scene.AiAgentScene;
import com.hmdp.ai.config.AiAgentProperties;
import com.hmdp.ai.dto.AgentRecommendItem;
import com.hmdp.ai.dto.AgentRecommendRequest;
import com.hmdp.ai.dto.AgentRecommendResponse;
import com.hmdp.ai.dto.ConversationSummaryDTO;
import com.hmdp.ai.dto.IndexRebuildResponse;
import com.hmdp.ai.dto.MessageDTO;
import com.hmdp.ai.dto.ShopInsightResponse;
import com.hmdp.ai.dto.ShopToolDTO;
import com.hmdp.ai.memory.ConversationMemoryService;
import com.hmdp.ai.observability.AiCallStatsRecorder;
import com.hmdp.ai.rag.indexer.AiVectorIndexService;
import com.hmdp.ai.rag.retriever.AiRagRetriever;
import com.hmdp.ai.service.AiAgentService;
import com.hmdp.dto.CreateChatMessageRequest;
import com.hmdp.dto.CreateChatMessageResponse;
import com.hmdp.dto.UserDTO;
import com.hmdp.entity.Shop;
import com.hmdp.event.ChatMessageCreatedEvent;
import com.hmdp.service.ChatSseService;
import com.hmdp.service.IShopService;
import com.hmdp.utils.UserHolder;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Slf4j
@Service
@RequiredArgsConstructor
public class AiAgentServiceImpl implements AiAgentService {

    /** 会回填店铺卡片的工具：返回 List<ShopToolDTO> 或单个 ShopToolDTO */
    private static final Set<String> SHOP_LISTING_TOOLS = Set.of(
            "searchNearbyShops", "searchShopsByKeyword", "vectorSearchShopProfiles");

    private static final String SHOP_DETAIL_TOOL = "getShopDetail";

    /** payload 被 ManualToolAgentLoopExecutor 截断为 1200 字符后 JSON 可能不完整，用正则兜底 */
    private static final Pattern SHOP_ID_PATTERN = Pattern.compile("\"shopId\"\\s*:\\s*(\\d+)");

    private static final int DEFAULT_RECOMMEND_TOP_K = 3;

    private static final int MAX_RECOMMEND_TOP_K = 10;

    private static final String DEFAULT_ITEM_REASON = "Agent 工具检索命中，综合评分与语义相关性入选。";

    /** 与前端城市下拉（mock/data.js cityOptions）对齐 */
    private static final Set<String> KNOWN_CITIES = Set.of("北京", "上海", "广州", "深圳", "杭州");

    private static final String DEFAULT_CITY = "杭州";

    private final ConversationMemoryService conversationMemoryService;

    private final AiCallStatsRecorder aiCallStatsRecorder;

    private final AgentLoopExecutor agentLoopExecutor;

    private final AiVectorIndexService aiVectorIndexService;

    private final AiRagRetriever aiRagRetriever;

    private final IShopService shopService;

    private final ObjectMapper objectMapper;

    private final AiAgentProperties aiAgentProperties;

    private final ApplicationEventPublisher applicationEventPublisher;

    private final ChatSseService chatSseService;

    @Override
    @Transactional
    public ConversationSummaryDTO createConversation() {
        var conversation = conversationMemoryService.getOrCreateConversation(
                currentUserId(),
                null,
                null,
                AiAgentScene.MULTI_AGENT.name()
        );
        return ConversationSummaryDTO.from(conversation);
    }

    @Override
    @Transactional
    public CreateChatMessageResponse createChatMessage(CreateChatMessageRequest request) {
        Long userId = currentUserId();
        if (request == null || !StringUtils.hasText(request.getContent())) {
            throw new IllegalArgumentException("content 不能为空");
        }

        var conversation = conversationMemoryService.getOrCreateConversation(
                userId,
                request.getConversationId(),
                request.getContent(),
                AiAgentScene.MULTI_AGENT.name()
        );
        var chatMessage = conversationMemoryService.appendUserMessage(conversation.getId(), request.getContent());
        applicationEventPublisher.publishEvent(new ChatMessageCreatedEvent(
                userId,
                conversation.getId(),
                chatMessage.getId(),
                chatMessage.getContent(),
                request.getX(),
                request.getY()
        ));
        return CreateChatMessageResponse.builder()
                .conversationId(conversation.getId())
                .chatMessageId(chatMessage.getId())
                .build();
    }

    @Override
    public SseEmitter streamConversation(Long conversationId) {
        Long userId = currentUserId();
        conversationMemoryService.ensureConversationOwnership(userId, conversationId);
        return chatSseService.connect(userId, conversationId);
    }

    @Override
    public List<ConversationSummaryDTO> listConversations() {
        return conversationMemoryService.listConversations(currentUserId());
    }

    @Override
    public List<MessageDTO> listMessages(Long conversationId) {
        return conversationMemoryService.listMessages(currentUserId(), conversationId);
    }

    @Override
    public AgentRecommendResponse recommend(AgentRecommendRequest request) {
        AgentLoopRequest loopRequest = new AgentLoopRequest();
        loopRequest.setPrompt(request.getQuery());
        loopRequest.setX(request.getX());
        loopRequest.setY(request.getY());
        loopRequest.setTopK(request.getTopK());
        loopRequest.setRequestType("recommend");
        AgentLoopResult loopResult = agentLoopExecutor.execute(loopRequest);

        // x/y 缺失时按城市词兜底（显式 city 优先，其次 query 城市词，缺省杭州——数据集店铺集中在杭州）
        String city = resolveCity(request);
        AgentRecommendResponse response = new AgentRecommendResponse();
        response.setScene(AiAgentScene.MULTI_AGENT.name());
        response.setQuery(request.getQuery());
        response.setSummary(buildAgentLoopReply(loopResult.getAgentLoopExecution()));
        if (request.getX() == null || request.getY() == null) {
            response.setMissingInfoNotice(String.format("未提供精确定位，已按 %s 为你推荐热门店铺。", city));
        }
        response.setItems(buildRecommendItems(request, loopResult, response.getSummary(), city));
        return response;
    }

    @Override
    public ShopInsightResponse analyzeShop(Long shopId) {
        AgentLoopRequest loopRequest = new AgentLoopRequest();
        loopRequest.setPrompt("请分析店铺ID=" + shopId + " 的真实评价，重点关注招牌菜、环境和服务");
        loopRequest.setShopId(shopId);
        loopRequest.setRequestType("shop-insight");
        AgentLoopResult loopResult = agentLoopExecutor.execute(loopRequest);

        ShopInsightResponse response = new ShopInsightResponse();
        response.setShopId(shopId);
        response.setSummary(buildAgentLoopReply(loopResult.getAgentLoopExecution()));
        response.setSampleSize(0);
        response.setSampleSizeNotice("当前结果由 ReAct Agent 生成，未走固定样本分析链路。");
        return response;
    }

    @Override
    public Map<String, Object> getAiCallStats() {
        return aiCallStatsRecorder.snapshot();
    }

    @Override
    public IndexRebuildResponse rebuildAll() {
        return aiVectorIndexService.rebuildAll();
    }

    @Override
    public IndexRebuildResponse rebuildShop(Long shopId) {
        return aiVectorIndexService.rebuildShop(shopId);
    }

    private Long currentUserId() {
        UserDTO user = UserHolder.getUser();
        if (user == null || user.getId() == null) {
            throw new IllegalStateException("当前未登录");
        }
        return user.getId();
    }

    private String buildAgentLoopReply(AgentLoopExecution execution) {
        if (execution == null) {
            return "抱歉，当前多轮推理没有产生可用结果，请稍后重试。";
        }
        if (StringUtils.hasText(execution.getFinalAnswer())) {
            return execution.getFinalAnswer();
        }
        if (execution.getStatus() == AgentLoopStatus.ERROR && StringUtils.hasText(execution.getErrorMessage())) {
            return "抱歉，多轮推理过程中出现错误：" + execution.getErrorMessage();
        }
        return "抱歉，当前多轮推理没有产生可用结果，请稍后重试。";
    }

    /**
     * 把 AgentLoop 工具调用日志里出现过的店铺回填为结构化卡片。
     * 按工具调用顺序收集 shopId 并去重，截断到 topK 后回查店铺详情填充卡片；
     * 工具日志没有任何 shopId 时走一次店铺画像向量检索兜底，保证卡片不为空。
     * summary 仍用 LLM finalAnswer，卡片与文本互补。
     */
    private List<AgentRecommendItem> buildRecommendItems(AgentRecommendRequest request,
                                                         AgentLoopResult loopResult,
                                                         String summary,
                                                         String city) {
        int topK = normalizeTopK(request.getTopK());
        List<Long> shopIds = extractShopIdsFromToolLogs(loopResult);
        if (shopIds.isEmpty()) {
            shopIds = fallbackVectorShopIds(buildFallbackQuery(request.getQuery(), city), topK);
        }
        if (shopIds.isEmpty()) {
            return List.of();
        }
        // 保序去重 + 截断到 topK，同时回查详情（查不到的丢弃）
        Map<Long, Shop> shops = new LinkedHashMap<>();
        for (Long shopId : shopIds) {
            if (shops.size() >= topK) {
                break;
            }
            if (shopId == null || shops.containsKey(shopId)) {
                continue;
            }
            Shop shop = shopService.getById(shopId);
            if (shop != null) {
                shops.put(shopId, shop);
            }
        }
        return shops.values().stream().map(shop -> toRecommendItem(shop, summary)).toList();
    }

    /** 城市解析——显式 city 优先，其次 query 中的城市词，缺省杭州（数据集店铺集中在杭州） */
    private String resolveCity(AgentRecommendRequest request) {
        if (request != null && StringUtils.hasText(request.getCity())) {
            return request.getCity().trim();
        }
        String query = request == null ? null : request.getQuery();
        if (StringUtils.hasText(query)) {
            for (String known : KNOWN_CITIES) {
                if (query.contains(known)) {
                    return known;
                }
            }
        }
        return DEFAULT_CITY;
    }

    /** 兜底检索 query：不含城市词时把解析出的城市拼进向量检索，做城市语义加权 */
    private String buildFallbackQuery(String query, String city) {
        if (!StringUtils.hasText(query)) {
            return city + " 美食推荐";
        }
        for (String known : KNOWN_CITIES) {
            if (query.contains(known)) {
                return query;
            }
        }
        return city + " " + query;
    }

    /** 兜底：店铺画像向量检索取候选（低阈值，语义是取 topK 候选而非严格过滤）；
     * AI 依赖故障（embedding 不可用等）时返回空，不拖垮整个推荐请求 */
    private List<Long> fallbackVectorShopIds(String query, int topK) {
        try {
            return aiRagRetriever.searchShopProfiles(query, topK, 0.2).stream()
                    .map(ShopToolDTO::getShopId)
                    .filter(java.util.Objects::nonNull)
                    .toList();
        } catch (Exception ex) {
            log.warn("推荐卡片向量兜底检索失败，本次返回空卡片列表：{}", ex.getMessage());
            return List.of();
        }
    }

    private AgentRecommendItem toRecommendItem(Shop shop, String summary) {
        AgentRecommendItem item = new AgentRecommendItem();
        item.setShopId(shop.getId());
        item.setShopName(shop.getName());
        item.setArea(shop.getArea());
        item.setAddress(shop.getAddress());
        item.setAvgPrice(shop.getAvgPrice());
        item.setRating(shop.getScore() == null ? null : shop.getScore() / 10.0);
        item.setComments(shop.getComments());
        item.setSold(shop.getSold());
        item.setOpenHours(shop.getOpenHours());
        item.setDistanceMeters(shop.getDistance());
        item.setReason(buildItemReason(summary, shop.getName()));
        return item;
    }

    /** reason 优先取 summary 中提到该店的句子（比较时忽略空白差异），取不到用默认文案 */
    private String buildItemReason(String summary, String shopName) {
        if (!StringUtils.hasText(summary) || !StringUtils.hasText(shopName)) {
            return DEFAULT_ITEM_REASON;
        }
        String compactName = shopName.replaceAll("\\s+", "");
        String compactSummary = summary.replaceAll("\\s+", "");
        if (!compactSummary.contains(compactName)) {
            return DEFAULT_ITEM_REASON;
        }
        for (String sentence : summary.split("(?<=。)|(?<=！)|(?<=？)|\\n")) {
            String trimmed = sentence.trim();
            if (trimmed.replaceAll("\\s+", "").contains(compactName)) {
                return trimmed.length() > 120 ? trimmed.substring(0, 120) + "..." : trimmed;
            }
        }
        return DEFAULT_ITEM_REASON;
    }

    private int normalizeTopK(Integer topK) {
        if (topK == null || topK < 1) {
            return DEFAULT_RECOMMEND_TOP_K;
        }
        return Math.min(topK, MAX_RECOMMEND_TOP_K);
    }

    private List<Long> extractShopIdsFromToolLogs(AgentLoopResult loopResult) {
        if (loopResult == null || loopResult.getToolLogs() == null) {
            return List.of();
        }
        List<Long> shopIds = new ArrayList<>();
        for (ToolExecutionLog toolLog : loopResult.getToolLogs()) {
            if (!isShopTool(toolLog.getToolName())) {
                continue;
            }
            extractShopIds(toolLog.getPayload(), shopIds);
        }
        return shopIds;
    }

    private boolean isShopTool(String toolName) {
        return SHOP_DETAIL_TOOL.equals(toolName) || SHOP_LISTING_TOOLS.contains(toolName);
    }

    private void extractShopIds(Object payload, List<Long> out) {
        if (payload == null) {
            return;
        }
        String text = payload instanceof String s ? s : String.valueOf(payload);
        if (!StringUtils.hasText(text)) {
            return;
        }
        String trimmed = text.trim();
        try {
            collectShopIds(objectMapper.readTree(trimmed), out);
            return;
        } catch (Exception ignored) {
            // payload 被 1200 字符截断时 JSON 解析失败，走正则兜底
        }
        Matcher matcher = SHOP_ID_PATTERN.matcher(trimmed);
        while (matcher.find()) {
            out.add(Long.parseLong(matcher.group(1)));
        }
    }

    private void collectShopIds(JsonNode node, List<Long> out) {
        if (node.isArray()) {
            for (JsonNode child : node) {
                collectShopIds(child, out);
            }
            return;
        }
        if (node.isObject()) {
            JsonNode id = node.get("shopId");
            if (id != null && id.canConvertToLong()) {
                out.add(id.asLong());
            }
        }
    }
}
