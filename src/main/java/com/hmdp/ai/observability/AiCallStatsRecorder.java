package com.hmdp.ai.observability;

import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Deque;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentLinkedDeque;
import java.util.concurrent.atomic.AtomicLong;

/**
 * AI 调用统计的内存 ring buffer（容量 {@value #CAPACITY}），不引新组件。
 * 可选 Redis 持久化顺延，不在本期。
 */
@Component
public class AiCallStatsRecorder {

    private static final int CAPACITY = 100;

    private final Deque<AiCallRecord> records = new ConcurrentLinkedDeque<>();

    private final AtomicLong overflowDiscarded = new AtomicLong();

    public void record(AiCallRecord record) {
        if (record == null) {
            return;
        }
        records.addFirst(record);
        while (records.size() > CAPACITY) {
            records.pollLast();
            overflowDiscarded.incrementAndGet();
        }
    }

    public Map<String, Object> snapshot() {
        List<AiCallRecord> all = new ArrayList<>(records);
        Map<String, Object> snapshot = new LinkedHashMap<>();
        snapshot.put("capacity", CAPACITY);
        snapshot.put("count", all.size());
        snapshot.put("overflowDiscarded", overflowDiscarded.get());
        if (all.isEmpty()) {
            return snapshot;
        }

        List<Long> durations = all.stream().map(AiCallRecord::getDurationMs).sorted().toList();
        snapshot.put("avgDurationMs", Math.round(durations.stream().mapToLong(Long::longValue).average().orElse(0)));
        snapshot.put("p95DurationMs", durations.get((int) Math.max(Math.ceil(durations.size() * 0.95) - 1, 0)));
        snapshot.put("maxDurationMs", durations.get(durations.size() - 1));

        long promptTokens = all.stream().mapToLong(AiCallRecord::getPromptTokens).sum();
        long completionTokens = all.stream().mapToLong(AiCallRecord::getCompletionTokens).sum();
        snapshot.put("promptTokens", promptTokens);
        snapshot.put("completionTokens", completionTokens);
        snapshot.put("totalTokens", promptTokens + completionTokens);

        long degraded = all.stream().filter(AiCallRecord::isDegraded).count();
        long terminatedByTool = all.stream().filter(AiCallRecord::isTerminatedByTool).count();
        double total = all.size();
        snapshot.put("degradedRate", Math.round(degraded / total * 10000.0) / 10000.0);
        snapshot.put("terminatedByToolRate", Math.round(terminatedByTool / total * 10000.0) / 10000.0);

        Map<String, Long> byType = new LinkedHashMap<>();
        all.stream().map(AiCallRecord::getRequestType).sorted(Comparator.naturalOrder())
                .forEach(type -> byType.merge(type == null ? "unknown" : type, 1L, Long::sum));
        snapshot.put("countByType", byType);

        // 近 10 条明细（新→旧）
        snapshot.put("recent", all.subList(0, Math.min(10, all.size())));
        return snapshot;
    }
}
