package com.hourglass.wecom;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AppLimits;
import com.hourglass.common.Ids;
import com.hourglass.entity.WeComCorp;
import com.hourglass.entity.WeComMsgLog;
import com.hourglass.entity.WeComUserBind;
import com.hourglass.mapper.WeComCorpMapper;
import com.hourglass.mapper.WeComMsgLogMapper;
import com.hourglass.service.PlatformSettingKey;
import com.hourglass.service.PlatformSettings;
import com.hourglass.service.UserNotificationPreferenceService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 企微应用消息：入队 + 定时发送（不阻塞业务线程）。
 *
 * <p>多企业下同一空间的通知要按接收人绑定的企业分别发：甲方成员走甲方应用，
 * 供应商成员走供应商应用，绝不把所有 userid 丢给同一家的 token。
 */
@Service
public class WeComNotifyService {

    private static final Logger log = LoggerFactory.getLogger(WeComNotifyService.class);

    /** 发送记录保留天数；字段初始值保证单测直接 new 时也可用 */
    @Value("${app.wecom.msg-retain-days:" + AppLimits.WECOM_MSG_RETAIN_DAYS + "}")
    private int msgRetainDaysDefault = AppLimits.WECOM_MSG_RETAIN_DAYS;

    /** 平台设置里的保留天数优先；脱离 Spring 的单测未注入时退回字段默认值 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private PlatformSettings platformSettings;

    /** 全局站点根地址（含 context-path）；企业未配回调根地址时，消息卡片链接回退到这里 */
    @Value("${app.site.base-url:}")
    private String siteBaseUrl = "";

    /** 兼容只配置了邮件站点地址的旧部署 */
    @Value("${app.mail.base-url:}")
    private String mailBaseUrl = "";

    private int msgRetainDays() {
        return platformSettings == null
                ? msgRetainDaysDefault
                : platformSettings.getInt(PlatformSettingKey.WECOM_MSG_RETAIN_DAYS);
    }

    /** 事件偏好企微白名单单一来源（UserNotificationPreferenceService）；这里保留静态入口给调用方判断 */
    public static boolean pushable(String eventType) {
        return UserNotificationPreferenceService.wecomSupported(eventType);
    }

    private final WeComMsgLogMapper msgMapper;
    private final WeComCorpMapper corpMapper;
    private final WeComCorpService corpService;
    private final WeComBindingService bindingService;
    private final WeComTokenService tokenService;
    private final WeComApiClient api;
    private final WeComProperties props;
    private final ObjectMapper json;

    public WeComNotifyService(WeComMsgLogMapper msgMapper, WeComCorpMapper corpMapper,
                              WeComCorpService corpService, WeComBindingService bindingService,
                              WeComTokenService tokenService, WeComApiClient api,
                              WeComProperties props, ObjectMapper json) {
        this.msgMapper = msgMapper;
        this.corpMapper = corpMapper;
        this.corpService = corpService;
        this.bindingService = bindingService;
        this.tokenService = tokenService;
        this.api = api;
        this.props = props;
        this.json = json;
    }

    /** 按接收人绑定的企业分别入队；只发当前空间启用的企业 */
    /** @return 实际入队的消息条数；调用方据此判断该人是否真的收到 */
    public int enqueueForUser(String workspaceId, String userId, String eventType,
                              String title, String body, String path) {
        if (!props.isEnabled() || workspaceId == null || userId == null) {
            return 0;
        }
        int queued = 0;
        try {
            List<WeComUserBind> binds = bindingService.listForUser(userId);
            for (WeComUserBind bind : binds) {
                if (!"active".equals(bind.getStatus())) {
                    continue;
                }
                if (!corpService.enabledForWorkspace(workspaceId, bind.getCorpId())) {
                    continue;
                }
                WeComCorp corp = corpMapper.selectByCorpId(bind.getCorpId());
                if (corp == null || !"active".equals(corp.getStatus())) {
                    continue;
                }
                enqueue(corp, workspaceId, bind.getWecomUserid(), eventType, title, body, path);
                queued++;
            }
        } catch (Exception e) {
            /* 通知失败不能影响主业务 */
            log.warn("企微消息入队失败（user={} event={}）：{}", userId, eventType, e.getMessage());
        }
        return queued;
    }

    /** 账号级消息（无空间归属，如密码/邮箱变更）：推给该用户所有启用企业的有效绑定 */
    public int enqueueForUserAccount(String userId, String eventType, String title, String body, String path) {
        if (!props.isEnabled() || userId == null) {
            return 0;
        }
        int queued = 0;
        try {
            List<WeComUserBind> binds = bindingService.listForUser(userId);
            for (WeComUserBind bind : binds) {
                if (!"active".equals(bind.getStatus())) {
                    continue;
                }
                WeComCorp corp = corpMapper.selectByCorpId(bind.getCorpId());
                if (corp == null || !"active".equals(corp.getStatus())) {
                    continue;
                }
                enqueue(corp, null, bind.getWecomUserid(), eventType, title, body, path);
                queued++;
            }
        } catch (Exception e) {
            log.warn("账号级企微消息入队失败（user={} event={}）：{}", userId, eventType, e.getMessage());
        }
        return queued;
    }

    public WeComMsgLog enqueue(WeComCorp corp, String workspaceId, String wecomUserId,
                               String eventType, String title, String body, String path) {
        String safeTitle = cutBytes(title, 128);
        String url = absoluteUrl(corp, path);
        boolean withLink = url != null && !url.isEmpty();
        Map<String, Object> payload = new LinkedHashMap<String, Object>();
        payload.put("touser", wecomUserId);
        payload.put("msgtype", withLink ? "textcard" : "text");
        if (withLink) {
            payload.put("title", safeTitle);
            payload.put("description", cutBytes(body, 512));
            payload.put("url", url);
        } else {
            payload.put("content", cutBytes(textContent(safeTitle, body), 2048));
        }

        WeComMsgLog row = new WeComMsgLog();
        row.setId(Ids.gen("WM"));
        row.setWorkspaceId(workspaceId);
        row.setCorpId(corp.getCorpId());
        row.setAgentId(corp.getAgentId());
        row.setEventType(cut(eventType, 64));
        row.setTouserText(cut(wecomUserId, 900));
        row.setMsgtype(withLink ? "textcard" : "text");
        row.setTitle(safeTitle);
        row.setPayloadJson(write(payload));
        row.setStatus("pending");
        row.setAttempts(0);
        row.setNextRetryAt(LocalDateTime.now());
        row.setCreatedAt(LocalDateTime.now());
        row.setUpdatedAt(LocalDateTime.now());
        msgMapper.insert(row);
        log.info("企微消息入队：id={} workspace={} corp={} event={} msgtype={}",
                row.getId(), workspaceId, corp.getCorpId(), row.getEventType(), row.getMsgtype());
        return row;
    }

    /** 手工重发：把已失败/未发出的记录重新排到队首 */
    public WeComMsgLog retry(String id) {
        WeComMsgLog row = msgMapper.selectById(id);
        if (row == null) {
            throw com.hourglass.common.AppException.notFound("消息记录不存在");
        }
        row.setStatus("pending");
        row.setAttempts(0);
        row.setNextRetryAt(LocalDateTime.now());
        row.setUpdatedAt(LocalDateTime.now());
        msgMapper.updateResult(row);
        log.info("企微消息手工重发：id={} workspace={} corp={} event={}",
                row.getId(), row.getWorkspaceId(), row.getCorpId(), row.getEventType());
        return row;
    }

    @Scheduled(fixedDelayString = "${app.wecom.retry-ms:60000}")
    public void sendPending() {
        if (!props.isEnabled()) {
            return;
        }
        List<WeComMsgLog> due = msgMapper.selectRetryDue(LocalDateTime.now(), 50);
        if (due.isEmpty()) {
            return;
        }
        long startedAt = System.currentTimeMillis();
        int success = 0;
        int partial = 0;
        int failed = 0;
        for (WeComMsgLog row : due) {
            try {
                sendOne(row);
            } catch (Exception e) {
                log.warn("企微消息发送异常（id={} workspace={} corp={} event={}）：{}",
                        row.getId(), row.getWorkspaceId(), row.getCorpId(), row.getEventType(),
                        safeReason(e.getMessage()), e);
                fail(row, -1, e.getMessage(), null);
            }
            if ("success".equals(row.getStatus())) {
                success++;
            } else if ("partial".equals(row.getStatus())) {
                partial++;
            } else {
                failed++;
            }
        }
        log.info("企微消息发送批次完成：扫描={} 成功={} 部分送达={} 失败={} 耗时={}ms",
                due.size(), success, partial, failed, System.currentTimeMillis() - startedAt);
    }

    @Scheduled(cron = "0 45 3 * * *")
    public void cleanup() {
        try {
            msgMapper.deleteOlderThan(LocalDateTime.now().minusDays(Math.max(1, msgRetainDays())));
        } catch (Exception ignored) {
            /* 清理失败不影响发送 */
        }
    }

    private void sendOne(WeComMsgLog row) {
        WeComCorp corp = corpMapper.selectByCorpId(row.getCorpId());
        if (corp == null || !"active".equals(corp.getStatus())) {
            failWithLog(row, -1, "企业已停用或删除", null);
            return;
        }
        Map<?, ?> stored = read(row.getPayloadJson());
        if (stored == null) {
            failWithLog(row, -1, "消息内容丢失", null);
            return;
        }
        String touser = str(stored.get("touser"));
        String title = str(stored.get("title"));
        String description = str(stored.get("description"));
        String url = str(stored.get("url"));
        String msgtype = str(stored.get("msgtype"));
        Map<String, Object> payload = ("text".equals(msgtype) || url == null || url.isEmpty())
                ? api.text(touser, textContentOrStored(stored, title, description))
                : api.textcard(touser, title, description, url);
        payload.put("agentid", Integer.valueOf(parseAgent(corp.getAgentId())));

        long startedAt = System.currentTimeMillis();
        try {
            String token = tokenService.token(corp);
            WeComApiClient.SendResult result = api.sendMessage(token, payload);
            row.setAttempts(nz(row.getAttempts()) + 1);
            row.setErrcode(Integer.valueOf(result.getErrcode()));
            row.setErrmsg(cut(result.getErrmsg(), 250));
            row.setInvaliduser(cut(result.getInvalidUser(), 900));
            row.setMsgid(cut(result.getMsgId(), 64));
            row.setStatus(result.getInvalidUser() != null ? "partial" : "success");
            /* 无效成员重试也不会变有效：到次数上限就停，避免 partial 永久占队列 */
            row.setNextRetryAt(result.getInvalidUser() != null
                    && nz(row.getAttempts()) < props.getSendMaxAttempts() ? nextRetry(row) : null);
            row.setUpdatedAt(LocalDateTime.now());
            msgMapper.updateResult(row);
            long elapsed = System.currentTimeMillis() - startedAt;
            if (result.getInvalidUser() != null) {
                log.warn("企微消息部分送达：id={} workspace={} corp={} event={} msgtype={} msgid={} 无效成员数={} attempts={} 耗时={}ms",
                        row.getId(), row.getWorkspaceId(), row.getCorpId(), row.getEventType(),
                        row.getMsgtype(), result.getMsgId(), countUsers(result.getInvalidUser()),
                        nz(row.getAttempts()), elapsed);
            } else {
                log.info("企微消息发送成功：id={} workspace={} corp={} event={} msgtype={} msgid={} attempts={} 耗时={}ms",
                        row.getId(), row.getWorkspaceId(), row.getCorpId(), row.getEventType(),
                        row.getMsgtype(), result.getMsgId(), nz(row.getAttempts()), elapsed);
            }
        } catch (WeComApiException e) {
            if (e.tokenInvalid()) {
                tokenService.invalidate(corp.getCorpId());
            }
            failWithLog(row, e.getErrcode(), e.getMessage(), null);
        }
    }

    private void failWithLog(WeComMsgLog row, int errcode, String message, String invalidUser) {
        fail(row, errcode, message, invalidUser);
        log.warn("企微消息发送失败：id={} workspace={} corp={} event={} attempts={} errcode={} - {}",
                row.getId(), row.getWorkspaceId(), row.getCorpId(), row.getEventType(),
                nz(row.getAttempts()), errcode, safeReason(message));
    }

    private static int countUsers(String users) {
        if (users == null || users.trim().isEmpty()) {
            return 0;
        }
        int count = 0;
        for (String part : users.split("[|,，]")) {
            if (!part.trim().isEmpty()) {
                count++;
            }
        }
        return count;
    }

    private static String safeReason(String message) {
        if (message == null) {
            return "";
        }
        String m = message.replaceAll("https?://\\S+", "<url>").trim();
        return m.length() > 200 ? m.substring(0, 200) : m;
    }

    private void fail(WeComMsgLog row, int errcode, String message, String invalidUser) {
        int attempts = nz(row.getAttempts()) + 1;
        row.setAttempts(Integer.valueOf(attempts));
        row.setErrcode(Integer.valueOf(errcode));
        row.setErrmsg(cut(message, 250));
        row.setInvaliduser(cut(invalidUser, 900));
        LocalDateTime retryAt = attempts < props.getSendMaxAttempts() ? nextRetry(row) : null;
        row.setStatus("failed");
        row.setNextRetryAt(retryAt);
        row.setUpdatedAt(LocalDateTime.now());
        msgMapper.updateResult(row);
    }

    private LocalDateTime nextRetry(WeComMsgLog row) {
        int attempts = Math.max(1, nz(row.getAttempts()));
        long delay = (long) props.getSendRetryBackoffSeconds() * attempts;
        return LocalDateTime.now().plusSeconds(Math.max(30, delay));
    }

    private String absoluteUrl(WeComCorp corp, String path) {
        String target = path == null ? "" : path.trim();
        if (target.isEmpty()) {
            return null;
        }
        if (target.startsWith("http://") || target.startsWith("https://")) {
            return target;
        }
        if (!target.startsWith("/")) {
            target = "/" + target;
        }
        String base = corp == null ? null : trimBaseUrl(corp.getCallbackBaseUrl());
        if (base != null) {
            String entry = entryUrl(base, corp, target);
            if (entry != null) {
                return entry;
            }
        }
        if (base == null) {
            base = trimBaseUrl(siteBaseUrl);
        }
        if (base == null) {
            base = trimBaseUrl(mailBaseUrl);
        }
        return base == null ? null : base + target;
    }

    /**
     * 开通免登的企业：消息卡片先走企微免登入口，授权后跳回原站内路径。
     * /login* 等不能作为 target 的路径（如账号安全提醒）仍用直链。
     */
    private static String entryUrl(String base, WeComCorp corp, String target) {
        if (corp == null || WeComCorpService.pushOnly(corp) || !WeComSafePath.allows(target)) {
            return null;
        }
        String key = corp.getCorpKey() == null ? "" : corp.getCorpKey().trim();
        if (key.isEmpty()) {
            return null;
        }
        return base + "/wecom/entry?c=" + urlEncode(key) + "&target=" + urlEncode(target);
    }

    private static String urlEncode(String value) {
        try {
            return java.net.URLEncoder.encode(value, "UTF-8");
        } catch (Exception e) {
            return "";
        }
    }

    private static String trimBaseUrl(String raw) {
        String value = raw == null ? "" : raw.trim();
        while (value.endsWith("/")) {
            value = value.substring(0, value.length() - 1);
        }
        return value.isEmpty() ? null : value;
    }

    private static String textContentOrStored(Map<?, ?> stored, String title, String description) {
        String content = str(stored.get("content"));
        return content == null || content.isEmpty() ? textContent(title, description) : content;
    }

    private static String textContent(String title, String body) {
        String t = title == null ? "" : title;
        String b = body == null ? "" : body;
        if (t.isEmpty()) {
            return b;
        }
        return b.isEmpty() ? t : t + "\n" + b;
    }

    private String write(Map<String, Object> value) {
        try {
            return json.writeValueAsString(value);
        } catch (Exception e) {
            return null;
        }
    }

    private Map<?, ?> read(String value) {
        if (value == null || value.trim().isEmpty()) {
            return null;
        }
        try {
            return json.readValue(value, LinkedHashMap.class);
        } catch (Exception e) {
            return null;
        }
    }

    private static int parseAgent(String agentId) {
        try {
            return Integer.parseInt(agentId == null ? "0" : agentId.trim());
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    private static int nz(Integer v) {
        return v == null ? 0 : v.intValue();
    }

    private static String str(Object v) {
        return v == null ? null : String.valueOf(v);
    }

    private static String cut(String value, int max) {
        if (value == null) {
            return null;
        }
        String s = value.trim();
        return s.length() > max ? s.substring(0, max) : s;
    }

    /** 企微接口按 UTF-8 字节限制长度（标题 128、卡片描述 512、文本 2048），中文不能用字符数截断 */
    private static String cutBytes(String value, int maxBytes) {
        if (value == null) {
            return null;
        }
        String s = value.trim();
        if (s.getBytes(java.nio.charset.StandardCharsets.UTF_8).length <= maxBytes) {
            return s;
        }
        StringBuilder out = new StringBuilder();
        int bytes = 0;
        for (int i = 0; i < s.length(); ) {
            int cp = s.codePointAt(i);
            int len = cp < 0x80 ? 1 : (cp < 0x800 ? 2 : (cp < 0x10000 ? 3 : 4));
            if (bytes + len > maxBytes) {
                break;
            }
            out.appendCodePoint(cp);
            bytes += len;
            i += Character.charCount(cp);
        }
        return out.toString();
    }
}