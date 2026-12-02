package com.hourglass.config;

import com.hourglass.service.PlatformSettingKey;
import com.hourglass.service.PlatformSettings;
import org.apache.http.impl.client.CloseableHttpClient;
import org.springframework.http.client.HttpComponentsClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestTemplate;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 出站请求模板：连接池共用，超时按平台设置实时取值。
 *
 * <p>推送、企微、Git 三组超时可在「设置 → 平台 → 运行与限制」里改，保存即生效，
 * 因此不能像以前那样在启动时固定。按「连接:读取」缓存模板，参数不变时复用同一份。
 * 与 AI 一致：禁用自动重试与重定向（webhook 是用户填的外部地址，跟随 302 会绕过内网校验）。
 */
@Component
public class OutboundTemplates {

    private final CloseableHttpClient client;
    private final PlatformSettings settings;
    private final Map<String, RestTemplate> cache = new ConcurrentHashMap<String, RestTemplate>();

    public OutboundTemplates(CloseableHttpClient outboundHttpClient, PlatformSettings settings) {
        this.client = outboundHttpClient;
        this.settings = settings;
    }

    /** 群机器人 / 提醒推送：默认连接 2s、读 3s，不能拖住提醒扫描线程 */
    public RestTemplate webhook() {
        return template(PlatformSettingKey.NOTIFY_CONNECT_TIMEOUT_MS,
                PlatformSettingKey.NOTIFY_READ_TIMEOUT_MS);
    }

    /** 企业微信接口（gettoken / auth/getuserinfo / message/send）：默认 3s / 10s */
    public RestTemplate wecom() {
        return template(PlatformSettingKey.WECOM_CONNECT_TIMEOUT_MS,
                PlatformSettingKey.WECOM_READ_TIMEOUT_MS);
    }

    /** GitLab 只读同步：默认 5s / 30s；分页可能较大，但不应无限等待 */
    public RestTemplate git() {
        return template(PlatformSettingKey.GIT_CONNECT_TIMEOUT_MS,
                PlatformSettingKey.GIT_READ_TIMEOUT_MS);
    }

    private RestTemplate template(PlatformSettingKey connectKey, PlatformSettingKey readKey) {
        int connectMs = settings.getInt(connectKey);
        int readMs = settings.getInt(readKey);
        String cacheKey = connectMs + ":" + readMs;
        RestTemplate cached = cache.get(cacheKey);
        if (cached != null) {
            return cached;
        }
        if (cache.size() > 8) {
            cache.clear();
        }
        return cache.computeIfAbsent(cacheKey, key -> {
            HttpComponentsClientHttpRequestFactory f = new HttpComponentsClientHttpRequestFactory(client);
            f.setConnectTimeout(connectMs);
            f.setReadTimeout(readMs);
            return new RestTemplate(f);
        });
    }
}
