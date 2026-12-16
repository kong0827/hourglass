package com.hourglass.wecom;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.config.OutboundTemplates;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 企业微信服务端接口（按企业传参，不持有任何企业状态）。
 * 出站只走固定域名 api-base-url，不接受用户填写的任意地址。
 */
@Component
public class WeComApiClient {

    private static final Logger log = LoggerFactory.getLogger(WeComApiClient.class);

    private final OutboundTemplates templates;
    private final ObjectMapper json;
    private final WeComProperties props;

    public WeComApiClient(OutboundTemplates templates, ObjectMapper json, WeComProperties props) {
        this.templates = templates;
        this.json = json;
        this.props = props;
    }

    public TokenResult getToken(String corpId, String secret) {
        long startedAt = System.currentTimeMillis();
        try {
            String url = props.getApiBaseUrl() + "/cgi-bin/gettoken?corpid=" + enc(corpId)
                    + "&corpsecret=" + enc(secret);
            JsonNode node = get(url);
            requireOk(node);
            String token = text(node, "access_token");
            if (token == null) {
                throw new WeComApiException(-1, "gettoken 未返回 access_token");
            }
            TokenResult result = new TokenResult(token, node.path("expires_in").asInt(7200));
            log.info("企微接口调用成功：api=gettoken corp={} host={} expiresIn={} 耗时={}ms",
                    corpId, host(), result.getExpiresIn(), elapsed(startedAt));
            return result;
        } catch (RuntimeException e) {
            logFailure("gettoken", "corp=" + corpId, startedAt, e);
            throw e;
        }
    }

    /** snsapi_base 授权：code 换成员身份；非企业成员时 userid 为空 */
    public UserInfo getUserByCode(String token, String code) {
        long startedAt = System.currentTimeMillis();
        try {
            String url = props.getApiBaseUrl() + "/cgi-bin/auth/getuserinfo?access_token=" + enc(token)
                    + "&code=" + enc(code);
            JsonNode node = get(url);
            requireOk(node);
            UserInfo info = new UserInfo(
                    text(node, "userid"),
                    text(node, "UserId"),
                    text(node, "openid"),
                    text(node, "deviceId"));
            log.info("企微接口调用成功：api=getuserinfo host={} 命中成员={} 耗时={}ms",
                    host(), info.effectiveUserId() != null, elapsed(startedAt));
            return info;
        } catch (RuntimeException e) {
            logFailure("getuserinfo", null, startedAt, e);
            throw e;
        }
    }

    public SendResult sendMessage(String token, Map<String, Object> payload) {
        long startedAt = System.currentTimeMillis();
        try {
            String url = props.getApiBaseUrl() + "/cgi-bin/message/send?access_token=" + enc(token);
            HttpHeaders headers = new HttpHeaders();
            headers.setContentType(MediaType.APPLICATION_JSON);
            ResponseEntity<String> resp = templates.wecom().postForEntity(url,
                    new HttpEntity<Map<String, Object>>(payload, headers), String.class);
            JsonNode node = parse(resp.getBody());
            requireOk(node);
            SendResult result = new SendResult(
                    node.path("errcode").asInt(0),
                    text(node, "errmsg"),
                    text(node, "invaliduser"),
                    text(node, "msgid"));
            log.info("企微接口调用成功：api=message/send host={} msgtype={} errcode={} msgid={} 耗时={}ms",
                    host(), payload == null ? null : payload.get("msgtype"), result.getErrcode(),
                    result.getMsgId(), elapsed(startedAt));
            return result;
        } catch (RuntimeException e) {
            logFailure("message/send", payload == null ? null : "msgtype=" + payload.get("msgtype"),
                    startedAt, e);
            throw e;
        }
    }

    private void logFailure(String api, String extra, long startedAt, RuntimeException e) {
        String reason = e instanceof WeComApiException
                ? "errcode=" + ((WeComApiException) e).getErrcode() + " " + safeMessage(e)
                : e.getClass().getSimpleName() + " " + safeMessage(e);
        log.warn("企微接口调用失败：api={}{} host={} 耗时={}ms - {}",
                api, extra == null || extra.isEmpty() ? "" : " " + extra, host(), elapsed(startedAt), reason);
    }

    private static long elapsed(long startedAt) {
        return System.currentTimeMillis() - startedAt;
    }

    /** 地址里含 corpsecret/access_token/code，日志只保留 scheme://host[:port] */
    private String host() {
        try {
            URI u = URI.create(props.getApiBaseUrl());
            if (u.getHost() == null || u.getScheme() == null) {
                return "<host>";
            }
            return u.getScheme() + "://" + u.getHost() + (u.getPort() > 0 ? ":" + u.getPort() : "");
        } catch (RuntimeException ignored) {
            return "<host>";
        }
    }

    private static String safeMessage(Throwable e) {
        String m = e.getMessage();
        if (m == null || m.trim().isEmpty()) {
            return "";
        }
        m = m.replaceAll("https?://\\S+", "<url>");
        return m.length() > 200 ? m.substring(0, 200) : m;
    }

    public Map<String, Object> textcard(String toUser, String title, String description, String url) {
        Map<String, Object> textcard = new LinkedHashMap<String, Object>();
        textcard.put("title", title);
        textcard.put("description", description == null ? "" : description);
        if (url != null && !url.isEmpty()) {
            textcard.put("url", url);
            textcard.put("btntxt", "查看详情");
        }
        Map<String, Object> payload = new LinkedHashMap<String, Object>();
        payload.put("touser", toUser);
        payload.put("msgtype", "textcard");
        payload.put("agentid", null);
        payload.put("textcard", textcard);
        return payload;
    }

    public Map<String, Object> text(String toUser, String content) {
        Map<String, Object> text = new LinkedHashMap<String, Object>();
        text.put("content", content);
        Map<String, Object> payload = new LinkedHashMap<String, Object>();
        payload.put("touser", toUser);
        payload.put("msgtype", "text");
        payload.put("text", text);
        return payload;
    }

    private JsonNode get(String url) {
        ResponseEntity<String> resp = templates.wecom().getForEntity(url, String.class);
        return parse(resp.getBody());
    }

    private JsonNode parse(String body) {
        if (body == null || body.trim().isEmpty()) {
            throw new WeComApiException(-1, "企微接口返回空内容");
        }
        try {
            return json.readTree(body);
        } catch (Exception e) {
            throw new WeComApiException(-1, "企微接口返回非 JSON");
        }
    }

    private static void requireOk(JsonNode node) {
        int errcode = node.path("errcode").asInt(0);
        if (errcode != 0) {
            throw new WeComApiException(errcode, node.path("errmsg").asText(""));
        }
    }

    private static String text(JsonNode node, String field) {
        JsonNode v = node.get(field);
        if (v == null || v.isNull()) {
            return null;
        }
        String s = v.asText();
        return s == null || s.trim().isEmpty() ? null : s.trim();
    }

    private static String enc(String value) {
        try {
            return java.net.URLEncoder.encode(value == null ? "" : value, "UTF-8");
        } catch (Exception e) {
            return "";
        }
    }

    public static class TokenResult {
        private final String token;
        private final int expiresIn;

        public TokenResult(String token, int expiresIn) {
            this.token = token;
            this.expiresIn = expiresIn;
        }

        public String getToken() {
            return token;
        }

        public int getExpiresIn() {
            return expiresIn;
        }
    }

    public static class UserInfo {
        private final String userId;
        private final String userIdCamel;
        private final String openId;
        private final String deviceId;

        public UserInfo(String userId, String userIdCamel, String openId, String deviceId) {
            this.userId = userId;
            this.userIdCamel = userIdCamel;
            this.openId = openId;
            this.deviceId = deviceId;
        }

        /** 不同接口版本返回 userid / UserId，取到哪个用哪个 */
        public String effectiveUserId() {
            return userId != null ? userId : userIdCamel;
        }

        public String getOpenId() {
            return openId;
        }

        public String getDeviceId() {
            return deviceId;
        }
    }

    public static class SendResult {
        private final int errcode;
        private final String errmsg;
        private final String invalidUser;
        private final String msgId;

        public SendResult(int errcode, String errmsg, String invalidUser, String msgId) {
            this.errcode = errcode;
            this.errmsg = errmsg;
            this.invalidUser = invalidUser;
            this.msgId = msgId;
        }

        public int getErrcode() {
            return errcode;
        }

        public String getErrmsg() {
            return errmsg;
        }

        public String getInvalidUser() {
            return invalidUser;
        }

        public String getMsgId() {
            return msgId;
        }
    }
}