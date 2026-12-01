package com.hourglass.service;

import com.hourglass.common.AiCrypto;
import com.hourglass.entity.MailSetting;
import org.junit.jupiter.api.Test;
import org.springframework.mail.javamail.JavaMailSenderImpl;

import javax.mail.BodyPart;
import javax.mail.Multipart;
import javax.mail.internet.InternetAddress;
import javax.mail.internet.MimeMessage;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;

class SmtpMailServiceTest {

    private final MailSettingService settingService = mock(MailSettingService.class);
    private final AiCrypto crypto = mock(AiCrypto.class);
    private final SmtpMailService service = new SmtpMailService(settingService, crypto, "沙漏");

    @Test
    void fromHeaderKeepsMailAddressAndAddsDisplayName() throws Exception {
        MailSetting s = new MailSetting();
        s.setPort(465);
        JavaMailSenderImpl sender = service.createSender(s, "pwd");

        MimeMessage message = service.buildMessage(sender, "operations_service@orientfutures.com",
                "someone@example.com", "测试主题", "测试正文");

        InternetAddress from = (InternetAddress) message.getFrom()[0];
        assertEquals("operations_service@orientfutures.com", from.getAddress());
        assertEquals("沙漏", from.getPersonal());
    }

    @Test
    void blankFromNameKeepsBareAddress() throws Exception {
        SmtpMailService plain = new SmtpMailService(settingService, crypto, "  ");
        JavaMailSenderImpl sender = plain.createSender(new MailSetting(), "pwd");

        MimeMessage message = plain.buildMessage(sender, "operations_service@orientfutures.com",
                "someone@example.com", "s", "b");

        InternetAddress from = (InternetAddress) message.getFrom()[0];
        assertEquals("operations_service@orientfutures.com", from.getAddress());
    }

    @Test
    void messageIncludesPlainTextAndClickableHtmlLink() throws Exception {
        JavaMailSenderImpl sender = service.createSender(new MailSetting(), "pwd");
        String body = "正文\n\n打开工作项：https://host/hourglass/#/go?kind=task&id=K1&ws=W1";

        MimeMessage message = service.buildMessage(sender, "operations_service@orientfutures.com",
                "someone@example.com", "测试主题", body);

        assertTrue(message.isMimeType("multipart/alternative"));
        Multipart content = (Multipart) message.getContent();
        assertEquals(2, content.getCount());
        BodyPart text = content.getBodyPart(0);
        BodyPart html = content.getBodyPart(1);
        assertTrue(text.getContentType().startsWith("text/plain"));
        assertEquals(body, text.getContent());
        assertTrue(html.getContentType().startsWith("text/html"));
        String htmlText = (String) html.getContent();
        assertTrue(htmlText.contains("<a href=\"https://host/hourglass/#/go?kind=task&amp;id=K1&amp;ws=W1\""));
        assertTrue(htmlText.contains("正文<br><br>打开工作项："));
    }

    @Test
    void htmlBodyEscapesUserContentAndTrimsTrailingUrlPunctuation() throws Exception {
        JavaMailSenderImpl sender = service.createSender(new MailSetting(), "pwd");
        String body = "查看 https://host/page，<script>alert('x')</script>";

        MimeMessage message = service.buildMessage(sender, "operations_service@orientfutures.com",
                "someone@example.com", "测试主题", body);

        Multipart content = (Multipart) message.getContent();
        String html = (String) content.getBodyPart(1).getContent();
        assertTrue(html.contains("<a href=\"https://host/page\""));
        assertTrue(html.contains("，&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;"));
        assertTrue(!html.contains("<script>"));
    }

    @Test
    void mapsSenderMismatchToActionableMessage() {
        Exception e = new RuntimeException("nested",
                new RuntimeException("501 mail from address must be same as authorization user"));

        assertEquals("发件人邮箱必须与 SMTP 用户名一致（501 mail from address must be same as authorization user）",
                SmtpMailService.errorMessage(e));
    }
}
