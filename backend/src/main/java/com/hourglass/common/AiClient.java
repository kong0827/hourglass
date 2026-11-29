package com.hourglass.common;

import com.hourglass.dto.AiConfig;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.client.ClientHttpRequest;
import org.springframework.http.client.ClientHttpResponse;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.util.StreamUtils;
import org.springframework.web.client.HttpStatusCodeException;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.ResponseExtractor;
import org.springframework.web.client.RestTemplate;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

/**
 * 调用 OpenAI 兼容的 /chat/completions。
 *
 * <p>为什么不给每个厂商写一个 Client：DeepSeek / 通义 / Kimi / 智谱 / 混元 / OpenAI / Ollama
 * 都兼容这套协议，差异只在 baseUrl、model 和"支不支持 response_format"。所以只维护一个实现，
 * 换厂商对业务层完全透明。
 *
 * <p>两个刻意的设计：
 * <ul>
 *   <li><b>response_format 自动降级</b>：先按 JSON 模式请求，上游 400 就去掉重试一次 ——
 *       不能因为某家不支持 JSON 模式就整个功能不可用。</li>
 *   <li><b>错误信息翻译成人话</b>：401 说 key 无效、429 说额度/频率、超时说模型太慢，
 *       而不是把上游的英文 JSON 原样丢到界面上。</li>
 * </ul>
 */
@Component
public class AiClient {

    private static final Logger log = LoggerFactory.getLogger(AiClient.class);

    /** 同时只允许 2 个上游请求：慢模型不能把 Tomcat 线程和连接堆满 */
    private static final java.util.concurrent.Semaphore AI_SLOTS = new java.util.concurrent.Semaphore(2);
    /**
     * 总预算默认 150 秒（含可能的 JSON 模式降级重试）：
     * 首轮已经用掉读超时的 2/3 时不再重试，避免两轮读超时顶到上游网关边界。
     * 读超时与总预算可由 app.ai.read-timeout-ms 调整；调大时须同步调大
     * app.ai.stream-timeout-ms 与 nginx 对 /api/ai/ 的 read timeout。
     */
    @Value("${app.ai.read-timeout-ms:90000}")
    private long aiReadTimeoutMs = 90000;

    private final ObjectMapper om = new ObjectMapper();
    private final RestTemplate rt;
    @Value("${app.ai.allow-private-network:false}")
    private boolean allowPrivateNetwork;

    public AiClient(@Qualifier("aiRestTemplate") RestTemplate rt) {
        this.rt = rt;
    }

    /** 总预算：默认 150 秒；读超时调大时同步增加，保留 60 秒给重试与序列化 */
    private long totalBudgetMs() {
        return Math.max(150000L, aiReadTimeoutMs + 60000L);
    }

    /** 首轮用掉读超时的 2/3 后不再重试，避免两轮读超时顶到上游网关边界 */
    private long retryDeadlineMs() {
        return Math.max(60000L, aiReadTimeoutMs * 2L / 3L);
    }

    private String timeoutMessage() {
        long seconds = Math.max(1L, Math.round(aiReadTimeoutMs / 1000.0));
        return "AI 服务响应超时（已等待 " + seconds + " 秒）";
    }

    /** 调用结果：正文 + 用量（用于在界面上说明"这次用了多少 token"） */
    public static class Reply {
        public String content;
        public String model;
        public int promptTokens;
        public int completionTokens;
        public boolean jsonModeUsed;
        /** 请求了 JSON 模式但上游不支持、已去掉 response_format 重试 */
        public boolean jsonFallback;
        /** 本次消耗的是团队额度还是个人额度 */
        public String sourceLabel;
    }

    /**
     * @param wantJson 是否按 JSON 模式请求（不支持会自动降级重试，业务层无需关心）
     * @throws AppException 配置问题返回 400，上游失败返回 502/504，并发占满返回 429
     */
    public Reply chat(AiConfig cfg, String systemPrompt, String userPrompt, boolean wantJson) {
        if (!cfg.usable()) {
            throw AppException.badRequest(cfg.shared()
                    ? cfg.getSourceLabel() + " 配置不完整：请联系平台管理员"
                    : "AI 配置不完整：请先在「个人设置 → AI 设置」里填好模型和 API Key");
        }
        String url = endpoint(cfg.getBaseUrl());
        try {
            OutboundUrlGuard.validate(cfg.getBaseUrl(), allowPrivateNetwork || "ollama".equals(cfg.getProvider()));
        } catch (IllegalArgumentException e) {
            throw AppException.badRequest(e.getMessage());
        }

        if (!AI_SLOTS.tryAcquire()) {
            throw new AppException(429, "AI 正忙（全平台同时最多 2 个生成任务，团队共用），请稍后再试");
        }
        try {
            return call(cfg, url, systemPrompt, userPrompt, wantJson);
        } finally {
            AI_SLOTS.release();
        }
    }

    /**
     * 流式调用：上游按 SSE 逐段返回，onDelta 收到原始增量文本。
     * 不支持的厂商若直接返回整段 JSON，会退化成一次回调，调用方无需区分。
     */
    public Reply chatStream(AiConfig cfg, String systemPrompt, String userPrompt, Consumer<String> onDelta) {
        if (!cfg.usable()) {
            throw AppException.badRequest(cfg.shared()
                    ? cfg.getSourceLabel() + " 配置不完整：请联系平台管理员"
                    : "AI 配置不完整：请先在「个人设置 → AI 设置」里填好模型和 API Key");
        }
        String url = endpoint(cfg.getBaseUrl());
        try {
            OutboundUrlGuard.validate(cfg.getBaseUrl(), allowPrivateNetwork || "ollama".equals(cfg.getProvider()));
        } catch (IllegalArgumentException e) {
            throw AppException.badRequest(e.getMessage());
        }
        if (!AI_SLOTS.tryAcquire()) {
            throw new AppException(429, "AI 正忙（全平台同时最多 2 个生成任务，团队共用），请稍后再试");
        }
        try {
            return callStream(cfg, url, systemPrompt, userPrompt, onDelta);
        } finally {
            AI_SLOTS.release();
        }
    }

    private Reply callStream(AiConfig cfg, String url, String systemPrompt, String userPrompt,
                             Consumer<String> onDelta) {
        long startedAt = System.currentTimeMillis();
        List<Map<String, String>> messages = new ArrayList<Map<String, String>>();
        if (systemPrompt != null && !systemPrompt.isEmpty()) {
            messages.add(msg("system", systemPrompt));
        }
        messages.add(msg("user", userPrompt));
        try {
            Reply reply = doStream(cfg, url, messages, onDelta);
            logReply(cfg, url, reply, false, System.currentTimeMillis() - startedAt);
            return reply;
        } catch (HttpStatusCodeException e) {
            String detail = upstreamMessage(e.getResponseBodyAsString(StandardCharsets.UTF_8));
            log.warn("AI 流式上游返回 {}：model={} detail={}", e.getRawStatusCode(), cfg.getModel(), brief(detail));
            throw new AppException(502, errorMessage(e.getRawStatusCode(),
                    e.getResponseBodyAsString(StandardCharsets.UTF_8),
                    cfg.shared() ? cfg.getSourceLabel() : null), e);
        } catch (ResourceAccessException e) {
            log.warn("AI 流式连接失败：model={} {}：{}", cfg.getModel(),
                    e.getClass().getSimpleName(), brief(String.valueOf(e.getMessage())));
            throw new AppException(504, timeoutMessage() + "，请检查网络或换更快的模型", e);
        } catch (AppException e) {
            throw e;
        } catch (RuntimeException e) {
            throw new AppException(502, "AI 请求失败（" + e.getClass().getSimpleName()
                    + "）：请检查接口地址格式与网络连通性", e);
        }
    }

    private Reply doStream(AiConfig cfg, String url, final List<Map<String, String>> messages,
                           final Consumer<String> onDelta) {
        final Map<String, Object> body = new LinkedHashMap<String, Object>();
        body.put("model", cfg.getModel());
        body.put("messages", messages);
        body.put("temperature", 0.2);
        body.put("stream", true);
        body.put("stream_options", Collections.<String, Object>singletonMap("include_usage", true));
        Map<String, Object> fmt = new LinkedHashMap<String, Object>();
        fmt.put("type", "json_object");
        body.put("response_format", fmt);

        return rt.execute(url, HttpMethod.POST, new org.springframework.web.client.RequestCallback() {
            @Override
            public void doWithRequest(ClientHttpRequest request) throws IOException {
                request.getHeaders().setContentType(MediaType.APPLICATION_JSON);
                if (cfg.getApiKey() != null && !cfg.getApiKey().isEmpty()) {
                    request.getHeaders().set("Authorization", "Bearer " + cfg.getApiKey());
                }
                om.writeValue(request.getBody(), body);
            }
        }, new ResponseExtractor<Reply>() {
            @Override
            public Reply extractData(ClientHttpResponse response) throws IOException {
                MediaType ct = response.getHeaders().getContentType();
                /* 部分中转或旧版本服务忽略 stream 参数，直接回整段 JSON：按非流式处理 */
                if (ct != null && !ct.isCompatibleWith(MediaType.TEXT_EVENT_STREAM)
                        && ct.isCompatibleWith(MediaType.APPLICATION_JSON)) {
                    String raw = StreamUtils.copyToString(response.getBody(), StandardCharsets.UTF_8);
                    Reply r = parseCompletion(cfg, raw, true);
                    if (onDelta != null && r.content != null && !r.content.isEmpty()) {
                        onDelta.accept(r.content);
                    }
                    return r;
                }
                return readStream(cfg, response.getBody(), onDelta);
            }
        });
    }

    private Reply readStream(AiConfig cfg, InputStream in, Consumer<String> onDelta) throws IOException {
        BufferedReader reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
        StringBuilder content = new StringBuilder();
        int promptTokens = 0;
        int completionTokens = 0;
        String model = cfg.getModel();
        String line;
        while ((line = reader.readLine()) != null) {
            String t = line.trim();
            if (t.isEmpty() || t.startsWith(":") || t.startsWith("event:") || t.startsWith("id:")) {
                continue;
            }
            if (!t.startsWith("data:")) {
                continue;
            }
            String data = t.substring(5).trim();
            if ("[DONE]".equals(data)) {
                break;
            }
            JsonNode root;
            try {
                root = om.readTree(data);
            } catch (Exception ignored) {
                /* 心跳或厂商私有行：跳过，不因一行坏数据中断整段回答 */
                continue;
            }
            if (root.path("error").isObject()) {
                throw new AppException(502, "AI 服务返回错误：" + brief(upstreamMessage(data)));
            }
            model = root.path("model").asText(model);
            JsonNode usage = root.path("usage");
            if (usage.isObject()) {
                promptTokens = usage.path("prompt_tokens").asInt(promptTokens);
                completionTokens = usage.path("completion_tokens").asInt(completionTokens);
            }
            JsonNode delta = root.path("choices").path(0).path("delta").path("content");
            if (delta.isTextual()) {
                String s = delta.asText();
                if (!s.isEmpty()) {
                    content.append(s);
                    if (onDelta != null) {
                        onDelta.accept(s);
                    }
                }
            }
        }
        if (content.length() == 0) {
            throw new AppException(502, "AI 返回了空内容");
        }
        Reply r = new Reply();
        r.content = content.toString();
        r.model = model;
        r.promptTokens = promptTokens;
        r.completionTokens = completionTokens;
        r.jsonModeUsed = true;
        r.sourceLabel = cfg.usageLabel();
        return r;
    }

    /** 非流式响应解析抽出来，流式中转返回整段 JSON 时复用 */
    private Reply parseCompletion(AiConfig cfg, String raw, boolean jsonMode) {
        try {
            JsonNode root = om.readTree(raw == null ? "{}" : raw);
            JsonNode choice = root.path("choices").path(0);
            String content = choice.path("message").path("content").asText("");
            if (content == null || content.trim().isEmpty()) {
                String why = choice.path("finish_reason").asText("");
                throw new AppException(502, "length".equals(why)
                        ? "模型输出被截断（超出最大 token），请减少需求篇幅或换长上下文模型"
                        : "AI 返回了空内容" + (why.isEmpty() ? "" : "（finish_reason=" + why + "）"));
            }
            Reply r = new Reply();
            r.content = content;
            r.model = root.path("model").asText(cfg.getModel());
            r.promptTokens = root.path("usage").path("prompt_tokens").asInt(0);
            r.completionTokens = root.path("usage").path("completion_tokens").asInt(0);
            r.jsonModeUsed = jsonMode;
            r.sourceLabel = cfg.usageLabel();
            return r;
        } catch (AppException e) {
            throw e;
        } catch (Exception e) {
            throw new AppException(502, "AI 返回内容解析失败：" + brief(raw), e);
        }
    }

    private Reply call(AiConfig cfg, String url, String systemPrompt, String userPrompt, boolean wantJson) {
        long startedAt = System.currentTimeMillis();
        List<Map<String, String>> messages = new ArrayList<Map<String, String>>();
        if (systemPrompt != null && !systemPrompt.isEmpty()) {
            messages.add(msg("system", systemPrompt));
        }
        messages.add(msg("user", userPrompt));

        try {
            Reply reply = doCall(cfg, url, messages, wantJson);
            logReply(cfg, url, reply, false, System.currentTimeMillis() - startedAt);
            return reply;
        } catch (HttpStatusCodeException e) {
            String detail = upstreamMessage(e.getResponseBodyAsString(StandardCharsets.UTF_8));
            log.warn("AI 上游返回 {}：model={} detail={}", e.getRawStatusCode(), cfg.getModel(), brief(detail));
            /* JSON 模式不被支持：去掉 response_format 再试一次，其余错误照常抛 */
            if (wantJson && e.getRawStatusCode() == 400) {
                long used = System.currentTimeMillis() - startedAt;
                if (used > retryDeadlineMs() || totalBudgetMs() - used < 30000L) {
                    throw new AppException(504, "AI 首轮响应过慢（已用 " + (used / 1000)
                            + " 秒），为避免代理超时未再重试；请稍后重试或换更快的模型", e);
                }
                Reply r = doCall(cfg, url, messages, false);
                r.jsonFallback = true;
                logReply(cfg, url, r, true, System.currentTimeMillis() - startedAt);
                return r;
            }
            throw new AppException(502, errorMessage(e.getRawStatusCode(),
                    e.getResponseBodyAsString(StandardCharsets.UTF_8),
                    cfg.shared() ? cfg.getSourceLabel() : null), e);
        } catch (ResourceAccessException e) {
            /* 只记类名会把 connect refused / unknown host / read timeout 等根因全吞掉，排障时无法区分 */
            log.warn("AI 上游连接失败：model={} {}：{}", cfg.getModel(),
                    e.getClass().getSimpleName(), brief(String.valueOf(e.getMessage())));
            throw new AppException(504, timeoutMessage() + "，请检查网络或换更快的模型", e);
        } catch (AppException e) {
            throw e;
        } catch (RuntimeException e) {
            /* baseUrl 写错等底层异常可能把完整地址（含内部主机名）带到界面：统一包装成可读提示 */
            throw new AppException(502, "AI 请求失败（" + e.getClass().getSimpleName()
                    + "）：请检查接口地址格式与网络连通性", e);
        }
    }

    /** 外部调用留痕：只记模型、目标主机、耗时与 token，不落 Key 和完整地址 */
    private static void logReply(AiConfig cfg, String url, Reply r, boolean fallback, long elapsedMs) {
        log.info("AI 调用完成：model={} host={} json={}{} 耗时={}ms tokens={}+{}",
                cfg.getModel(), host(url), r.jsonModeUsed,
                fallback ? "（JSON 模式降级重试）" : "", elapsedMs, r.promptTokens, r.completionTokens);
    }

    private static String host(String url) {
        try {
            String host = java.net.URI.create(url).getHost();
            return host == null ? "-" : host;
        } catch (RuntimeException ignored) {
            return "-";
        }
    }

    private Reply doCall(AiConfig cfg, String url, List<Map<String, String>> messages, boolean json) {
        HttpHeaders h = new HttpHeaders();
        h.setContentType(MediaType.APPLICATION_JSON);
        if (cfg.getApiKey() != null && !cfg.getApiKey().isEmpty()) {
            h.set("Authorization", "Bearer " + cfg.getApiKey());
        }

        Map<String, Object> body = new LinkedHashMap<String, Object>();
        body.put("model", cfg.getModel());
        body.put("messages", messages);
        body.put("temperature", 0.2);
        body.put("stream", false);
        if (json) {
            Map<String, Object> fmt = new LinkedHashMap<String, Object>();
            fmt.put("type", "json_object");
            body.put("response_format", fmt);
        }

        ResponseEntity<String> resp = rt.exchange(url, HttpMethod.POST,
                new HttpEntity<Object>(body, h), String.class);

        String raw = resp.getBody();
        try {
            JsonNode root = om.readTree(raw == null ? "{}" : raw);
            JsonNode choice = root.path("choices").path(0);
            String content = choice.path("message").path("content").asText("");
            Reply r = new Reply();
            r.content = content;
            r.model = root.path("model").asText(cfg.getModel());
            r.promptTokens = root.path("usage").path("prompt_tokens").asInt(0);
            r.completionTokens = root.path("usage").path("completion_tokens").asInt(0);
            r.jsonModeUsed = json;
            r.sourceLabel = cfg.usageLabel();
            if (content == null || content.trim().isEmpty()) {
                String why = choice.path("finish_reason").asText("");
                throw new AppException(502, "length".equals(why)
                        ? "模型输出被截断（超出最大 token），请减少需求篇幅或换长上下文模型"
                        : "AI 返回了空内容" + (why.isEmpty() ? "" : "（finish_reason=" + why + "）"));
            }
            return r;
        } catch (AppException e) {
            throw e;
        } catch (Exception e) {
            throw new AppException(502, "AI 返回内容解析失败：" + brief(raw), e);
        }
    }

    /** baseUrl 允许用户填 /v1 或直接填完整地址，这里统一收口 */
    public static String endpoint(String baseUrl) {
        String b = baseUrl == null ? "" : baseUrl.trim();
        while (b.endsWith("/")) {
            b = b.substring(0, b.length() - 1);
        }
        if (b.endsWith("/chat/completions")) {
            return b;
        }
        return b + "/chat/completions";
    }

    private static Map<String, String> msg(String role, String content) {
        Map<String, String> m = new LinkedHashMap<String, String>();
        m.put("role", role);
        m.put("content", content);
        return m;
    }

    /** 把上游错误翻译成用户能自己动手解决的话 */
    static String errorMessage(int code, String body) {
        return errorMessage(code, body, null);
    }

    /**
     * @param sharedLabel 共享来源的展示名（团队 AI / 本空间 AI）；个人配置传 null。
     *                    共享 Key 出问题时提示找管理员，而不是让成员去个人设置改自己的 Key。
     */
    static String errorMessage(int code, String body, String sharedLabel) {
        String detail = upstreamMessage(body);
        boolean shared = sharedLabel != null && !sharedLabel.isEmpty();
        if (quotaExhausted(body)) {
            return shared
                    ? sharedLabel + " 的账户额度不足（" + code + "）：请联系平台管理员充值或更换 Key" + suffix(detail)
                    : "厂商账户额度不足（" + code + "）：请到厂商控制台充值或关闭「仅使用免费额度」模式，"
                    + "也可以换一个有额度的模型/账号" + suffix(detail);
        }
        switch (code) {
            case 401:
            case 403:
                return shared
                        ? sharedLabel + " 的 API Key 无效或没有权限（" + code + "）：请联系平台管理员检查配置"
                        + suffix(detail)
                        : "API Key 无效或没有权限（" + code + "）：请到「个人设置 → AI 设置」检查 Key" + suffix(detail);
            case 404:
                return (shared ? sharedLabel + "：" : "") + "接口地址不存在（404）：baseUrl 或模型名不对"
                        + suffix(detail);
            case 429:
                return shared
                        ? sharedLabel + " 请求过于频繁（429）：请稍后再试；如持续出现请联系平台管理员"
                        + suffix(detail)
                        : "请求过于频繁（429）：稍后再试，或检查厂商账户的并发与额度限制" + suffix(detail);
            case 400:
                return (shared ? sharedLabel + "：" : "")
                        + "请求被拒绝（400）：多半是模型名不支持或该模型不支持 JSON 输出" + suffix(detail);
            default:
                return (shared ? sharedLabel + " " : "") + "AI 服务返回错误（" + code + "）" + suffix(detail);
        }
    }

    /** 额度用尽各厂商写法不同，统一点明，避免被误判成 Key 或频率问题 */
    static boolean quotaExhausted(String body) {
        if (body == null || body.isEmpty()) {
            return false;
        }
        String b = body.toLowerCase();
        return b.contains("insufficient_quota")
                || b.contains("free quota exhausted")
                || b.contains("quota exhausted")
                || b.contains("arrearage")
                || b.contains("额度已用完")
                || b.contains("余额不足")
                || b.contains("欠费");
    }

    /** 从上游 JSON 里挖出 error.message 或 message，挖不到就截一段原文 */
    public static String upstreamMessage(String body) {
        if (body == null || body.isEmpty()) {
            return "";
        }
        try {
            JsonNode root = new ObjectMapper().readTree(body);
            JsonNode err = root.path("error");
            if (err.isObject()) {
                String m = err.path("message").asText("");
                if (!m.isEmpty()) {
                    return m;
                }
            }
            String m2 = root.path("message").asText("");
            if (!m2.isEmpty()) {
                return m2;
            }
        } catch (Exception ignored) {
            /* 不是 JSON 就走下面的截断 */
        }
        return brief(body);
    }

    private static String suffix(String detail) {
        return detail == null || detail.isEmpty() ? "" : "（上游：" + detail + "）";
    }

    private static String brief(String s) {
        if (s == null) {
            return "";
        }
        String t = s.replaceAll("\\s+", " ").trim();
        return t.length() > 180 ? t.substring(0, 180) + "…" : t;
    }

    // ==================== JSON 宽容解析 ====================

    /**
     * 从模型输出里抽出 JSON 对象。
     * 即使走的是 JSON 模式，也有模型会裹一层 ```json 围栏或加一句"好的，以下是结果"，所以这里不做假设。
     * 解析不出来时抛带片段的消息，方便用户反馈给模型重试。
     */
    public static JsonNode extractJson(ObjectMapper mapper, String content) {
        if (content == null || content.trim().isEmpty()) {
            throw new AppException(502, "AI 返回内容为空");
        }
        String s = content.trim();
        /* 去掉 ```json ... ``` 围栏 */
        if (s.startsWith("```")) {
            int nl = s.indexOf('\n');
            if (nl > 0) {
                s = s.substring(nl + 1);
            }
            int end = s.lastIndexOf("```");
            if (end >= 0) {
                s = s.substring(0, end);
            }
            s = s.trim();
        }
        int st = s.indexOf('{');
        int en = s.lastIndexOf('}');
        if (st >= 0 && en > st) {
            s = s.substring(st, en + 1);
        }
        try {
            return mapper.readTree(s);
        } catch (Exception e) {
            throw new AppException(502, "AI 返回的不是合法 JSON，请重试一次（片段：" + brief(s) + "）", e);
        }
    }
}
