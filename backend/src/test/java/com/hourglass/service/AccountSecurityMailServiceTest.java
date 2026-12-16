package com.hourglass.service;

import com.hourglass.entity.AppUser;
import org.junit.jupiter.api.Test;

import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

class AccountSecurityMailServiceTest {

    private final MailDeliveryService deliveries = mock(MailDeliveryService.class);
    private final com.hourglass.wecom.WeComNotifyService wecom =
            mock(com.hourglass.wecom.WeComNotifyService.class);
    private final AccountSecurityMailService service = new AccountSecurityMailService(deliveries, wecom);

    @Test
    void passwordResetNotifiesRegisteredEmail() {
        service.passwordReset(user("u2@example.com"));

        verify(deliveries).enqueue(eq("u2@example.com"), eq("你的登录密码已被管理员重置"),
                anyString(), eq(AccountSecurityMailService.EVENT_TYPE), isNull(), isNull());
    }

    @Test
    void passwordChangedNotifiesRegisteredEmail() {
        service.passwordChanged(user("u2@example.com"));

        verify(deliveries).enqueue(eq("u2@example.com"), eq("你的登录密码已修改"),
                anyString(), eq(AccountSecurityMailService.EVENT_TYPE), isNull(), isNull());
    }

    @Test
    void emailChangeNotifiesOldAndNewMailbox() {
        service.emailChanged(user("new@example.com"), "old@example.com", "new@example.com");

        verify(deliveries).enqueue(eq("old@example.com"), eq("你的登录邮箱已变更"),
                anyString(), eq(AccountSecurityMailService.EVENT_TYPE), isNull(), isNull());
        verify(deliveries).enqueue(eq("new@example.com"), eq("你的登录邮箱已变更"),
                anyString(), eq(AccountSecurityMailService.EVENT_TYPE), isNull(), isNull());
        verify(wecom, org.mockito.Mockito.times(1)).enqueueForUserAccount(eq("U1"),
                eq(AccountSecurityMailService.EVENT_TYPE), eq("你的登录邮箱已变更"),
                anyString(), eq("/login.html"));
    }

    @Test
    void emailRemovedOnlyNotifiesOldMailbox() {
        service.emailChanged(user(null), "old@example.com", null);

        verify(deliveries).enqueue(eq("old@example.com"), eq("你的登录邮箱已变更"),
                anyString(), eq(AccountSecurityMailService.EVENT_TYPE), isNull(), isNull());
        verify(deliveries, never()).enqueue(isNull(), anyString(), anyString(), anyString(), isNull(), isNull());
    }

    @Test
    void passwordResetAlsoNotifiesWecomAccount() {
        service.passwordReset(user("u2@example.com"));

        verify(wecom).enqueueForUserAccount(eq("U1"), eq(AccountSecurityMailService.EVENT_TYPE),
                eq("你的登录密码已被管理员重置"), anyString(), eq("/login.html"));
    }

    @Test
    void userWithoutEmailIsHandedToOutboxFilter() {
        service.passwordReset(user(null));

        verify(deliveries).enqueue(isNull(), eq("你的登录密码已被管理员重置"),
                anyString(), eq(AccountSecurityMailService.EVENT_TYPE), isNull(), isNull());
    }

    @Test
    void welcomeNotifiesRegisteredEmail() {
        service.welcome(user("new@example.com"));

        verify(deliveries).enqueue(eq("new@example.com"), eq("你的账号已创建"),
                anyString(), eq(AccountSecurityMailService.EVENT_TYPE), isNull(), isNull());
    }

    @Test
    void welcomeIncludesLoginLinkWhenBaseUrlConfigured() {
        org.springframework.test.util.ReflectionTestUtils.setField(service, "mailBaseUrl", "https://host/hourglass");
        org.mockito.ArgumentCaptor<String> body = org.mockito.ArgumentCaptor.forClass(String.class);

        service.welcome(user("new@example.com"));

        verify(deliveries).enqueue(eq("new@example.com"), eq("你的账号已创建"),
                body.capture(), eq(AccountSecurityMailService.EVENT_TYPE), isNull(), isNull());
        org.junit.jupiter.api.Assertions.assertTrue(body.getValue()
                .endsWith("登录地址：https://host/hourglass/login.html"));
    }

    @Test
    void passwordResetIncludesLoginLinkWhenBaseUrlConfigured() {
        org.springframework.test.util.ReflectionTestUtils.setField(service, "mailBaseUrl", "https://host/hourglass");
        org.mockito.ArgumentCaptor<String> body = org.mockito.ArgumentCaptor.forClass(String.class);

        service.passwordReset(user("u2@example.com"));

        verify(deliveries).enqueue(eq("u2@example.com"), eq("你的登录密码已被管理员重置"),
                body.capture(), eq(AccountSecurityMailService.EVENT_TYPE), isNull(), isNull());
        org.junit.jupiter.api.Assertions.assertTrue(body.getValue()
                .endsWith("登录地址：https://host/hourglass/login.html"));
    }

    @Test
    void passwordChangedIncludesLoginLinkWhenBaseUrlConfigured() {
        org.springframework.test.util.ReflectionTestUtils.setField(service, "mailBaseUrl", "https://host/hourglass");
        org.mockito.ArgumentCaptor<String> body = org.mockito.ArgumentCaptor.forClass(String.class);

        service.passwordChanged(user("u2@example.com"));

        verify(deliveries).enqueue(eq("u2@example.com"), eq("你的登录密码已修改"),
                body.capture(), eq(AccountSecurityMailService.EVENT_TYPE), isNull(), isNull());
        org.junit.jupiter.api.Assertions.assertTrue(body.getValue()
                .endsWith("登录地址：https://host/hourglass/login.html"));
    }

    @Test
    void emailChangeIncludesLoginLinkWhenBaseUrlConfigured() {
        org.springframework.test.util.ReflectionTestUtils.setField(service, "mailBaseUrl", "https://host/hourglass");
        org.mockito.ArgumentCaptor<String> body = org.mockito.ArgumentCaptor.forClass(String.class);

        service.emailChanged(user("new@example.com"), "old@example.com", "new@example.com");

        verify(deliveries).enqueue(eq("new@example.com"), eq("你的登录邮箱已变更"),
                body.capture(), eq(AccountSecurityMailService.EVENT_TYPE), isNull(), isNull());
        org.junit.jupiter.api.Assertions.assertTrue(body.getValue()
                .endsWith("登录地址：https://host/hourglass/login.html"));
    }

    private AppUser user(String email) {
        AppUser u = new AppUser();
        u.setId("U1");
        u.setEmail(email);
        return u;
    }
}
