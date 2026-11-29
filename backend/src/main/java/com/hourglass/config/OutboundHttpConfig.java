package com.hourglass.config;

import org.apache.http.impl.client.CloseableHttpClient;
import org.apache.http.impl.client.HttpClients;
import org.apache.http.impl.conn.PoolingHttpClientConnectionManager;
import org.apache.http.client.config.RequestConfig;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.client.HttpComponentsClientHttpRequestFactory;
import org.springframework.web.client.RestTemplate;

import java.util.concurrent.TimeUnit;

/**
 * 出站 HTTP（AI 上游 / 群机器人 webhook）共用一条连接池。
 *
 * <p>此前每次请求都新建连接、用完即关：AI 长请求与提醒推送并发时容易堆积 TIME_WAIT，
 * 也无法复用 TLS 握手。这里按「一个池 + 两套超时」提供 RestTemplate：
 * <ul>
 *   <li>aiRestTemplate：连接 10s / 读 90s（与 AiClient 的总预算一致）；</li>
 *   <li>webhookRestTemplate：连接 2s / 读 3s（提醒推送不能拖住扫描线程）。</li>
 *   <li>wecomRestTemplate：连接 3s / 读 10s；</li>
 *   <li>gitRestTemplate：连接 5s / 读 30s。</li>
 * </ul>
 * 四组超时都可由 app.*.connect-timeout-ms / read-timeout-ms 覆盖（见 application.yml），
 * 默认值与升级前一致。两者都禁用自动重试与重定向：webhook 地址是用户填写的外部地址，
 * 跟随 302 会绕过内网校验。
 */
@Configuration
public class OutboundHttpConfig {

    /* 出站超时（毫秒）：内网慢模型 / 慢 GitLab / 代理链路可调大，公网环境可收紧 */
    @Value("${app.ai.connect-timeout-ms:10000}")
    private int aiConnectTimeoutMs = 10000;
    @Value("${app.ai.read-timeout-ms:90000}")
    private int aiReadTimeoutMs = 90000;
    @Value("${app.notify.connect-timeout-ms:2000}")
    private int notifyConnectTimeoutMs = 2000;
    @Value("${app.notify.read-timeout-ms:3000}")
    private int notifyReadTimeoutMs = 3000;
    @Value("${app.wecom.connect-timeout-ms:3000}")
    private int wecomConnectTimeoutMs = 3000;
    @Value("${app.wecom.read-timeout-ms:10000}")
    private int wecomReadTimeoutMs = 10000;
    @Value("${app.git.connect-timeout-ms:5000}")
    private int gitConnectTimeoutMs = 5000;
    @Value("${app.git.read-timeout-ms:30000}")
    private int gitReadTimeoutMs = 30000;

    @Bean(destroyMethod = "close")
    public CloseableHttpClient outboundHttpClient() {
        PoolingHttpClientConnectionManager cm = new PoolingHttpClientConnectionManager();
        cm.setMaxTotal(24);
        cm.setDefaultMaxPerRoute(12);
        /* 复用前校验空闲连接，避免拿到被上游断开的连接 */
        cm.setValidateAfterInactivity(2000);
        return HttpClients.custom()
                .setConnectionManager(cm)
                .evictIdleConnections(30, TimeUnit.SECONDS)
                .evictExpiredConnections()
                .disableAutomaticRetries()
                .setDefaultRequestConfig(RequestConfig.custom()
                        .setConnectTimeout(5000)
                        .setConnectionRequestTimeout(2000)
                        .setSocketTimeout(45000)
                        .setRedirectsEnabled(false)
                        .build())
                .build();
    }

    @Bean
    public RestTemplate aiRestTemplate(CloseableHttpClient outboundHttpClient) {
        HttpComponentsClientHttpRequestFactory f =
                new HttpComponentsClientHttpRequestFactory(outboundHttpClient);
        f.setConnectTimeout(aiConnectTimeoutMs);
        f.setReadTimeout(aiReadTimeoutMs);
        return new RestTemplate(f);
    }

    @Bean
    public RestTemplate webhookRestTemplate(CloseableHttpClient outboundHttpClient) {
        HttpComponentsClientHttpRequestFactory f =
                new HttpComponentsClientHttpRequestFactory(outboundHttpClient);
        f.setConnectTimeout(notifyConnectTimeoutMs);
        f.setReadTimeout(notifyReadTimeoutMs);
        return new RestTemplate(f);
    }

    /** 企业微信接口（gettoken / auth/getuserinfo / message/send）：连接 3s / 读 10s */
    @Bean
    public RestTemplate wecomRestTemplate(CloseableHttpClient outboundHttpClient) {
        HttpComponentsClientHttpRequestFactory f =
                new HttpComponentsClientHttpRequestFactory(outboundHttpClient);
        f.setConnectTimeout(wecomConnectTimeoutMs);
        f.setReadTimeout(wecomReadTimeoutMs);
        return new RestTemplate(f);
    }

    /** GitLab 只读同步：连接 5s / 读 30s；分页可能较大，但不应无限等待 */
    @Bean
    public RestTemplate gitRestTemplate(CloseableHttpClient outboundHttpClient) {
        HttpComponentsClientHttpRequestFactory f =
                new HttpComponentsClientHttpRequestFactory(outboundHttpClient);
        f.setConnectTimeout(gitConnectTimeoutMs);
        f.setReadTimeout(gitReadTimeoutMs);
        return new RestTemplate(f);
    }
}
