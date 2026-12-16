package com.hourglass.wecom;

import com.hourglass.common.AppException;
import com.hourglass.entity.WeComCorp;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class WeComOAuthServiceTest {

    private final WeComCorp corp = corp("ww_alpha", "100001", "https://pm.alpha.com/hourglass");

    @Test
    void authorizeUrlCarriesCorpAppAndAgent() {
        WeComOAuthService service = service();
        String url = service.authorizeUrl(corp, "state-1");

        assertTrue(url.startsWith("https://open.weixin.qq.com/connect/oauth2/authorize?"));
        assertTrue(url.contains("appid=ww_alpha"));
        assertTrue(url.contains("agentid=100001"));
        assertTrue(url.contains("state=state-1"));
        /* redirect_uri 必须整串编码，否则回调地址里的路径会被企微截断 */
        assertTrue(url.contains("redirect_uri=https%3A%2F%2Fpm.alpha.com%2Fhourglass%2Fwecom%2Fcallback"));
        assertTrue(url.endsWith("#wechat_redirect"));
    }

    @Test
    void differentCorpsPointToTheirOwnCallbackDomain() {
        WeComOAuthService service = service();
        String a = service.authorizeUrl(corp, "s1");
        String b = service.authorizeUrl(corp("ww_beta", "200002", "https://pm.beta.com/hourglass"), "s2");

        assertTrue(a.contains("ww_alpha"));
        assertTrue(a.contains("pm.alpha.com"));
        assertTrue(b.contains("ww_beta"));
        assertTrue(b.contains("pm.beta.com"));
    }

    @Test
    void pushOnlyCorpCannotAuthorize() {
        WeComOAuthService service = service();
        WeComCorp pushOnly = corp("ww_gamma", "300003", null);

        assertThrows(AppException.class, () -> service.authorizeUrl(pushOnly, "s1"));
    }

    @Test
    void entryRedirectsPushOnlyCorpToLoginWithReason() throws Exception {
        WeComProperties props = mock(WeComProperties.class);
        WeComCorpService corpService = mock(WeComCorpService.class);
        when(props.isEnabled()).thenReturn(true);
        when(props.getLoginPage()).thenReturn("/login.html");
        WeComCorp pushOnlyCorp = corp("ww_gamma", "300003", null);
        pushOnlyCorp.setStatus("active");
        when(corpService.findByKey("gamma")).thenReturn(pushOnlyCorp);
        WeComOAuthService service = new WeComOAuthService(props, corpService,
                mock(WeComStateService.class), mock(WeComApiClient.class), mock(WeComTokenService.class),
                mock(WeComBindingService.class), mock(WeComSessionService.class));
        MockHttpServletRequest req = new MockHttpServletRequest();
        MockHttpServletResponse resp = new MockHttpServletResponse();

        service.entry("gamma", "/", false, req, resp);

        assertEquals(302, resp.getStatus());
        assertEquals("/login.html?reason=wecom_push_only", resp.getHeader("Location"));
    }

    private WeComOAuthService service() {
        return new WeComOAuthService(mock(WeComProperties.class), mock(WeComCorpService.class),
                mock(WeComStateService.class), mock(WeComApiClient.class), mock(WeComTokenService.class),
                mock(WeComBindingService.class), mock(WeComSessionService.class));
    }

    private static WeComCorp corp(String corpId, String agentId, String base) {
        WeComCorp c = new WeComCorp();
        c.setCorpId(corpId);
        c.setAgentId(agentId);
        c.setCorpName(corpId);
        c.setCallbackBaseUrl(base);
        return c;
    }
}