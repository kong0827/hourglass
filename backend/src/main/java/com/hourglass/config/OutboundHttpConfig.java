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
 * 出站 HTTP 共用一条连接池。
 *
 * <p>此前每次请求都新建连接、用完即关：AI 长请求与提醒推送并发时容易堆积 TIME_WAIT，
 * 也无法复用 TLS 握手。这里只提供连接池与 AI 的请求模板：
 * <ul>
 *   <li>aiRestTemplate：连接 10s / 读 90s（AiClient 会按运行时设置再派生超时）；</li>
 * </ul>
 * 推送 / 企微 / Git 的超时可在「设置 → 平台 → 运行与限制」里改，统一由
 * {@link OutboundTemplates} 按请求构建，因此这里不再固定它们的模板。
 * 两者都禁用自动重试与重定向：webhook 地址是用户填写的外部地址，
 * 跟随 302 会绕过内网校验。
 */
@Configuration
public class OutboundHttpConfig {

    /* AI 出站超时（毫秒）：内网慢模型 / 慢 GitLab / 代理链路可调大，公网环境可收紧 */
    @Value("${app.ai.connect-timeout-ms:10000}")
    private int aiConnectTimeoutMs = 10000;
    @Value("${app.ai.read-timeout-ms:90000}")
    private int aiReadTimeoutMs = 90000;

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
}
