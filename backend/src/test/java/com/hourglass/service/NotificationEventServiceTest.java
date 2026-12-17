package com.hourglass.service;

import com.hourglass.dto.NotificationPreferenceItem;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.AppNotificationMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import com.hourglass.wecom.WeComNotifyService;
import org.junit.jupiter.api.Test;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class NotificationEventServiceTest {

    private final UserNotificationPreferenceService preferences = mock(UserNotificationPreferenceService.class);
    private final AppNotificationService inApp = mock(AppNotificationService.class);
    private final UserMapper users = mock(UserMapper.class);
    private final WorkspaceMemberMapper members = mock(WorkspaceMemberMapper.class);
    private final MailDeliveryService deliveries = mock(MailDeliveryService.class);
    private final ProjectAccessService projectAccess = mock(ProjectAccessService.class);
    private final com.hourglass.mapper.WorkspaceMapper workspaces = mock(com.hourglass.mapper.WorkspaceMapper.class);
    private final WeComNotifyService wecom = mock(WeComNotifyService.class);
    private final NotificationEventService service = new NotificationEventService(preferences, inApp, users, members,
            deliveries, projectAccess, workspaces, wecom);

    @Test
    void preferenceControlsBothChannels() {
        when(members.selectMember("W1", "U1")).thenReturn(mock(WorkspaceMember.class));
        when(projectAccess.canView(anyString(), anyString(), any())).thenReturn(true);
        when(preferences.get("U1", UserNotificationPreferenceService.TASK_ASSIGNED))
                .thenReturn(new NotificationPreferenceItem(UserNotificationPreferenceService.TASK_ASSIGNED, true, true));
        AppUser user = new AppUser();
        user.setEmail("u1@example.com");
        when(users.selectById("U1")).thenReturn(user);

        service.notify("U1", "W1", UserNotificationPreferenceService.TASK_ASSIGNED,
                "assigned", "body", "K1");

        verify(inApp).pushImmediate("U1", "W1", UserNotificationPreferenceService.TASK_ASSIGNED,
                "assigned", "body", "K1", null, null, null, null);
        verify(deliveries).enqueue("u1@example.com", "assigned", "body",
                UserNotificationPreferenceService.TASK_ASSIGNED, "K1", "W1");
    }

    @Test
    void docCommentDigestRoutesInAppThroughDigestEntry() {
        when(members.selectMember("W1", "U1")).thenReturn(mock(WorkspaceMember.class));
        when(projectAccess.canView(anyString(), anyString(), any())).thenReturn(true);
        when(preferences.get("U1", UserNotificationPreferenceService.TASK_COMMENT))
                .thenReturn(new NotificationPreferenceItem(UserNotificationPreferenceService.TASK_COMMENT, true, false));

        service.notifyDocCommentDigest("U1", "W1", UserNotificationPreferenceService.TASK_COMMENT,
                "文档「设计稿」有新评论", "张三：请看", "doc", "D1", "C1", "R1", "设计稿", "张三");

        /* 站内走聚合入口；邮件仍按单条评论由后续渠道逻辑决定 */
        verify(inApp).pushDocCommentDigest("U1", "W1", UserNotificationPreferenceService.TASK_COMMENT,
                "文档「设计稿」有新评论", "设计稿", "张三", "张三：请看", "doc", "D1", "C1", "R1");
        verify(inApp, never()).pushImmediate("U1", "W1", UserNotificationPreferenceService.TASK_COMMENT,
                "文档「设计稿」有新评论", "张三：请看", null, "doc", "D1", "R1", "C1");
    }

    @Test
    void watcherCommentUsesWatchPreferenceButCommentNotificationType() {
        when(members.selectMember("W1", "U1")).thenReturn(mock(WorkspaceMember.class));
        when(projectAccess.canView(anyString(), anyString(), any())).thenReturn(true);
        when(preferences.get("U1", UserNotificationPreferenceService.DOC_WATCH))
                .thenReturn(new NotificationPreferenceItem(UserNotificationPreferenceService.DOC_WATCH, true, false));

        service.notifyDocCommentDigest("U1", "W1", UserNotificationPreferenceService.DOC_WATCH,
                "文档「设计稿」有新评论", "张三：请看", "doc", "D1", "C1", "R1", "设计稿", "张三");

        verify(inApp).pushDocCommentDigest("U1", "W1", UserNotificationPreferenceService.TASK_COMMENT,
                "文档「设计稿」有新评论", "设计稿", "张三", "张三：请看", "doc", "D1", "C1", "R1");
    }

    @Test
    void workspaceInAppSwitchOffKeepsEmailButSkipsNotificationCenter() {
        when(members.selectMember("W1", "U1")).thenReturn(mock(WorkspaceMember.class));
        when(projectAccess.canView(anyString(), anyString(), any())).thenReturn(true);
        when(preferences.get("U1", UserNotificationPreferenceService.TASK_UPDATED))
                .thenReturn(new NotificationPreferenceItem(UserNotificationPreferenceService.TASK_UPDATED, true, true));
        AppUser user = new AppUser();
        user.setEmail("u1@example.com");
        when(users.selectById("U1")).thenReturn(user);
        com.hourglass.entity.Workspace ws = new com.hourglass.entity.Workspace();
        ws.setNotifyInAppEnabled(Boolean.FALSE);
        when(workspaces.selectById("W1")).thenReturn(ws);

        service.notify("U1", "W1", UserNotificationPreferenceService.TASK_UPDATED,
                "updated", "body", "K1");

        verify(deliveries).enqueue("u1@example.com", "updated", "body",
                UserNotificationPreferenceService.TASK_UPDATED, "K1", "W1");
        verifyNoInteractions(inApp);
    }

    @Test
    void disabledChannelsDoNothing() {
        when(members.selectMember("W1", "U1")).thenReturn(mock(WorkspaceMember.class));
        when(preferences.get("U1", UserNotificationPreferenceService.TASK_UPDATED))
                .thenReturn(new NotificationPreferenceItem(UserNotificationPreferenceService.TASK_UPDATED, false, false));

        service.notify("U1", "W1", UserNotificationPreferenceService.TASK_UPDATED,
                "updated", "body", "K1");

        verifyNoInteractions(inApp, users, deliveries);
    }

    @Test
    void hiddenProjectDoesNotReceiveNotification() {
        when(members.selectMember("W1", "U1")).thenReturn(mock(WorkspaceMember.class));
        when(projectAccess.canView("W1", "U1", "R1")).thenReturn(false);

        service.notify("U1", "W1", UserNotificationPreferenceService.TASK_UPDATED,
                "updated", "body", "K1", "R1");

        verifyNoInteractions(preferences, inApp, users, deliveries);
    }

    @Test
    void formerWorkspaceMemberDoesNotReceiveWorkspaceContent() {
        service.notify("U1", "W1", UserNotificationPreferenceService.TASK_UPDATED,
                "updated", "body", "K1");

        verifyNoInteractions(preferences, inApp, users, deliveries);
    }

    @Test
    void systemNotificationSkipsMembershipAndPreferenceChecks() {
        AppUser user = new AppUser();
        user.setEmail("u1@example.com");
        when(users.selectById("U1")).thenReturn(user);

        service.notifySystem("U1", "W1", NotificationEventService.MEMBER_REMOVED,
                "removed", "body", null);

        verify(inApp).pushImmediate("U1", "W1", NotificationEventService.MEMBER_REMOVED,
                "removed", "body", null, null, null);
        verify(deliveries).enqueue("u1@example.com", "removed", "body",
                NotificationEventService.MEMBER_REMOVED, null, "W1");
        verify(wecom).enqueueForUser("W1", "U1", NotificationEventService.MEMBER_REMOVED,
                "removed", "body", null);
        verifyNoInteractions(preferences, projectAccess, members);
    }

    @Test
    void systemActorPrefixesMailButKeepsInAppBody() {
        AppUser recipient = new AppUser();
        recipient.setEmail("u1@example.com");
        when(users.selectById("U1")).thenReturn(recipient);
        AppUser actor = new AppUser();
        actor.setDisplayName("王五");
        when(users.selectById("U2")).thenReturn(actor);

        service.notifySystemActor("U2", "U1", "W1", NotificationEventService.MEMBER_REMOVED,
                "removed", "body", null);

        /* 被移出空间的人已无权进入空间，邮件是唯一可追溯凭证；站内正文仍保持一句话 */
        verify(inApp).pushImmediate("U1", "W1", NotificationEventService.MEMBER_REMOVED,
                "removed", "body", null, null, null);
        verify(deliveries).enqueue("u1@example.com", "removed", "操作人：王五\n\nbody",
                NotificationEventService.MEMBER_REMOVED, null, "W1");
        verify(wecom).enqueueForUser("W1", "U1", NotificationEventService.MEMBER_REMOVED,
                "removed", "操作人：王五\n\nbody", null);
        verifyNoInteractions(preferences, projectAccess, members);
    }

    @Test
    void emailCarriesTaskDeepLinkWhenBaseUrlConfigured() {
        org.springframework.test.util.ReflectionTestUtils.setField(service, "mailBaseUrl", "https://host/hourglass");
        when(members.selectMember("W1", "U1")).thenReturn(mock(WorkspaceMember.class));
        when(projectAccess.canView(anyString(), anyString(), any())).thenReturn(true);
        when(preferences.get("U1", UserNotificationPreferenceService.TASK_COMMENT))
                .thenReturn(new NotificationPreferenceItem(UserNotificationPreferenceService.TASK_COMMENT, false, true));
        AppUser user = new AppUser();
        user.setEmail("u1@example.com");
        when(users.selectById("U1")).thenReturn(user);

        service.notify("U1", "W1", UserNotificationPreferenceService.TASK_COMMENT,
                "comment", "body", "K1");

        org.mockito.ArgumentCaptor<String> body = org.mockito.ArgumentCaptor.forClass(String.class);
        verify(deliveries).enqueue(org.mockito.ArgumentMatchers.eq("u1@example.com"),
                org.mockito.ArgumentMatchers.eq("comment"), body.capture(),
                org.mockito.ArgumentMatchers.eq(UserNotificationPreferenceService.TASK_COMMENT),
                org.mockito.ArgumentMatchers.eq("K1"), org.mockito.ArgumentMatchers.eq("W1"));
        org.junit.jupiter.api.Assertions.assertTrue(body.getValue()
                .endsWith("打开工作项：https://host/hourglass/#/go?kind=task&id=K1&ws=W1&type=task_comment"));
    }

    @Test
    void linkedEmailCarriesObjectTypeAndWorkspace() {
        org.springframework.test.util.ReflectionTestUtils.setField(service, "mailBaseUrl", "https://host/hourglass/");
        when(members.selectMember("W1", "U1")).thenReturn(mock(WorkspaceMember.class));
        when(projectAccess.canView(anyString(), anyString(), any())).thenReturn(true);
        when(preferences.get("U1", UserNotificationPreferenceService.DEMAND_STATUS))
                .thenReturn(new NotificationPreferenceItem(UserNotificationPreferenceService.DEMAND_STATUS, false, true));
        AppUser user = new AppUser();
        user.setEmail("u1@example.com");
        when(users.selectById("U1")).thenReturn(user);

        service.notifyLinked("U1", "W1", UserNotificationPreferenceService.DEMAND_STATUS,
                "需求已更新", "正文", "demand", "R1", null);

        verify(deliveries).enqueue("u1@example.com", "需求已更新",
                "正文\n\n打开需求：https://host/hourglass/#/go?kind=demand&id=R1&ws=W1&type=demand_status",
                UserNotificationPreferenceService.DEMAND_STATUS, "R1", "W1");
    }

    @Test
    void docCommentLinkCarriesCommentIdToMailAndInApp() {
        org.springframework.test.util.ReflectionTestUtils.setField(service, "mailBaseUrl", "https://host/hourglass");
        when(members.selectMember("W1", "U1")).thenReturn(mock(WorkspaceMember.class));
        when(projectAccess.canView(anyString(), anyString(), any())).thenReturn(true);
        when(preferences.get("U1", UserNotificationPreferenceService.TASK_COMMENT))
                .thenReturn(new NotificationPreferenceItem(UserNotificationPreferenceService.TASK_COMMENT, true, true));
        AppUser user = new AppUser();
        user.setEmail("u1@example.com");
        when(users.selectById("U1")).thenReturn(user);

        service.notifyLinkedRef("U1", "W1", UserNotificationPreferenceService.TASK_COMMENT,
                "文档有新评论", "正文", "doc", "D1", "C1", "R1");

        verify(inApp).pushImmediate("U1", "W1", UserNotificationPreferenceService.TASK_COMMENT,
                "文档有新评论", "正文", null, "doc", "D1", "R1", "C1");
        verify(deliveries).enqueue("u1@example.com", "文档有新评论",
                "正文\n\n打开文档：https://host/hourglass/#/go?kind=doc&id=D1&ws=W1&type=task_comment&sub=C1",
                UserNotificationPreferenceService.TASK_COMMENT, "D1", "W1");
    }

    @Test
    void summaryEmailCanOpenPageWithoutObjectId() {
        org.springframework.test.util.ReflectionTestUtils.setField(service, "mailBaseUrl", "https://host/hourglass");
        when(members.selectMember("W1", "U1")).thenReturn(mock(WorkspaceMember.class));
        when(projectAccess.canView(anyString(), anyString(), any())).thenReturn(true);
        when(preferences.get("U1", UserNotificationPreferenceService.DAILY_DIGEST))
                .thenReturn(new NotificationPreferenceItem(UserNotificationPreferenceService.DAILY_DIGEST, false, true));
        AppUser user = new AppUser();
        user.setEmail("u1@example.com");
        when(users.selectById("U1")).thenReturn(user);

        service.notifySummary("U1", "W1", UserNotificationPreferenceService.DAILY_DIGEST,
                "weekly_report", "周报", "正文", "mywork", null, false);

        verify(deliveries).enqueue("u1@example.com", "周报",
                "正文\n\n打开我的工作：https://host/hourglass/#/go?kind=mywork&ws=W1&type=weekly_report",
                UserNotificationPreferenceService.DAILY_DIGEST, null, "W1");
    }

    @Test
    void linkSuffixEncodesQueryValues() {
        org.springframework.test.util.ReflectionTestUtils.setField(service, "mailBaseUrl", "https://host/hourglass/");

        String suffix = service.linkSuffix("W 1", "version_report", "R/1", "version_report");

        org.junit.jupiter.api.Assertions.assertEquals(
                "\n\n打开发布说明：https://host/hourglass/#/go?kind=version_report&id=R/1&ws=W%201&type=version_report",
                suffix);
    }

    @Test
    void linkLabelCoversSecondaryKinds() {
        org.springframework.test.util.ReflectionTestUtils.setField(service, "mailBaseUrl", "https://host/hourglass");

        /* 分支/项目/空间/成员/我的工作都要给具体动作名，不能退化成笼统的「打开页面」 */
        org.junit.jupiter.api.Assertions.assertTrue(
                service.linkSuffix("W1", "branch", "B1", "branch_status").startsWith("\n\n打开分支："));
        org.junit.jupiter.api.Assertions.assertTrue(
                service.linkSuffix("W1", "project", "P1", "project_access").startsWith("\n\n打开项目："));
        org.junit.jupiter.api.Assertions.assertTrue(
                service.linkSuffix("W1", "workspace", "W1", "member_role").startsWith("\n\n打开空间设置："));
        org.junit.jupiter.api.Assertions.assertTrue(
                service.linkSuffix("W1", "member", "U1", "member_role").startsWith("\n\n打开成员设置："));
        org.junit.jupiter.api.Assertions.assertTrue(
                service.linkSuffix("W1", "mywork", null, "weekly_report").startsWith("\n\n打开我的工作："));
    }

    @Test
    void mailOverrideKeepsInAppShortAndEnrichesEmail() {
        org.springframework.test.util.ReflectionTestUtils.setField(service, "mailBaseUrl", "https://host/hourglass");
        when(members.selectMember("W1", "U1")).thenReturn(mock(WorkspaceMember.class));
        when(projectAccess.canView(anyString(), anyString(), any())).thenReturn(true);
        when(preferences.get("U1", UserNotificationPreferenceService.TASK_ASSIGNED))
                .thenReturn(new NotificationPreferenceItem(UserNotificationPreferenceService.TASK_ASSIGNED, true, true));
        AppUser user = new AppUser();
        user.setEmail("u1@example.com");
        when(users.selectById("U1")).thenReturn(user);

        service.notifyWithMail("U1", "W1", UserNotificationPreferenceService.TASK_ASSIGNED,
                "任务负责人变更：修复登录超时", "任务「修复登录超时」已指派给你", "K1", null,
                "王五 把「修复登录超时」转派给你",
                "王五 把工作项转派给你：\n\n标题：修复登录超时");

        /* 站内保持一句话，邮件换成带详情的新文案，深链仍追加在邮件末尾 */
        verify(inApp).pushImmediate("U1", "W1", UserNotificationPreferenceService.TASK_ASSIGNED,
                "任务负责人变更：修复登录超时", "任务「修复登录超时」已指派给你", "K1", null, null, null, null);
        verify(deliveries).enqueue("u1@example.com", "王五 把「修复登录超时」转派给你",
                "王五 把工作项转派给你：\n\n标题：修复登录超时\n\n打开工作项：https://host/hourglass/#/go?kind=task&id=K1&ws=W1&type=task_assigned",
                UserNotificationPreferenceService.TASK_ASSIGNED, "K1", "W1");
    }

    @Test
    void emailWithoutBaseUrlKeepsPlainBody() {
        when(members.selectMember("W1", "U1")).thenReturn(mock(WorkspaceMember.class));
        when(projectAccess.canView(anyString(), anyString(), any())).thenReturn(true);
        when(preferences.get("U1", UserNotificationPreferenceService.TASK_COMMENT))
                .thenReturn(new NotificationPreferenceItem(UserNotificationPreferenceService.TASK_COMMENT, false, true));
        AppUser user = new AppUser();
        user.setEmail("u1@example.com");
        when(users.selectById("U1")).thenReturn(user);

        service.notify("U1", "W1", UserNotificationPreferenceService.TASK_COMMENT,
                "comment", "body", "K1");

        verify(deliveries).enqueue("u1@example.com", "comment", "body",
                UserNotificationPreferenceService.TASK_COMMENT, "K1", "W1");
    }

    @Test
    void mentionUsesCommentPreferenceButWritesMentionType() {
        when(members.selectMember("W1", "U1")).thenReturn(mock(WorkspaceMember.class));
        when(projectAccess.canView("W1", "U1", "R1")).thenReturn(true);
        when(preferences.get("U1", UserNotificationPreferenceService.TASK_COMMENT))
                .thenReturn(new NotificationPreferenceItem(UserNotificationPreferenceService.TASK_COMMENT, true, false));

        service.notifyMention("U1", "W1", "「Task」提到了你", "body", "K1", "R1");

        /* 偏好仍读评论开关，站内类型写成 task_mention，供「提及我」筛选命中 */
        verify(inApp).pushImmediate("U1", "W1", NotificationEventService.MENTION_TYPE,
                "「Task」提到了你", "body", "K1", null, null, "R1", null);
        verify(deliveries, never()).enqueue(anyString(), anyString(), anyString(), anyString(), anyString(), anyString());
    }

    @Test
    void wecomIsIndependentChannelAndSurvivesOffInAppAndEmail() {
        when(members.selectMember("W1", "U1")).thenReturn(mock(WorkspaceMember.class));
        when(projectAccess.canView(anyString(), anyString(), any())).thenReturn(true);
        when(preferences.get("U1", UserNotificationPreferenceService.TASK_ASSIGNED))
                .thenReturn(new NotificationPreferenceItem(UserNotificationPreferenceService.TASK_ASSIGNED,
                        false, false, true));

        service.notify("U1", "W1", UserNotificationPreferenceService.TASK_ASSIGNED,
                "assigned", "body", "K1");

        /* 站内与邮件都关，企微仍按自己的开关入队；链接与邮件同用 #/go 深链 */
        verify(wecom).enqueueForUser("W1", "U1", UserNotificationPreferenceService.TASK_ASSIGNED,
                "assigned", "body", "/#/go?kind=task&id=K1&ws=W1&type=task_assigned");
        verifyNoInteractions(inApp, users, deliveries);
    }

    @Test
    void wecomSwitchOffSkipsEnqueueWhileInAppStillDelivers() {
        when(members.selectMember("W1", "U1")).thenReturn(mock(WorkspaceMember.class));
        when(projectAccess.canView(anyString(), anyString(), any())).thenReturn(true);
        when(preferences.get("U1", UserNotificationPreferenceService.TASK_ASSIGNED))
                .thenReturn(new NotificationPreferenceItem(UserNotificationPreferenceService.TASK_ASSIGNED,
                        true, false, false));

        service.notify("U1", "W1", UserNotificationPreferenceService.TASK_ASSIGNED,
                "assigned", "body", "K1");

        verify(inApp).pushImmediate(anyString(), anyString(), anyString(), anyString(), anyString(),
                anyString(), any(), any(), any(), any());
        verifyNoInteractions(wecom);
    }

    @Test
    void wecomNeverEnqueuesForNonPushableEvents() {
        when(members.selectMember("W1", "U1")).thenReturn(mock(WorkspaceMember.class));
        when(projectAccess.canView(anyString(), anyString(), any())).thenReturn(true);
        when(preferences.get("U1", UserNotificationPreferenceService.DAILY_DIGEST))
                .thenReturn(new NotificationPreferenceItem(UserNotificationPreferenceService.DAILY_DIGEST,
                        true, false, true));

        service.notify("U1", "W1", UserNotificationPreferenceService.DAILY_DIGEST,
                "digest", "body", "K1");

        verifyNoInteractions(wecom);
    }

    @Test
    void mailOverrideAlsoAppliesToWecomTitleAndBody() {
        when(members.selectMember("W1", "U1")).thenReturn(mock(WorkspaceMember.class));
        when(projectAccess.canView(anyString(), anyString(), any())).thenReturn(true);
        when(preferences.get("U1", UserNotificationPreferenceService.TASK_ASSIGNED))
                .thenReturn(new NotificationPreferenceItem(UserNotificationPreferenceService.TASK_ASSIGNED,
                        false, false, true));

        service.notifyWithMail("U1", "W1", UserNotificationPreferenceService.TASK_ASSIGNED,
                "站内标题", "站内正文", "K1", null, "邮件标题", "邮件正文");

        verify(wecom).enqueueForUser("W1", "U1", UserNotificationPreferenceService.TASK_ASSIGNED,
                "邮件标题", "邮件正文", "/#/go?kind=task&id=K1&ws=W1&type=task_assigned");
    }

    @Test
    void taskRemindWecomLinkUsesTaskIdAndGoPath() {
        when(preferences.get("U1", UserNotificationPreferenceService.SCHEDULED_REMINDER))
                .thenReturn(new NotificationPreferenceItem(
                        UserNotificationPreferenceService.SCHEDULED_REMINDER, true, false, true));
        AppUser user = new AppUser();
        user.setEmail("u1@example.com");
        when(users.selectById("U1")).thenReturn(user);

        service.pushTaskRemindChannels("U1", "W1", "任务到期提醒", "正文", "task", "K1", "R1");

        /* 任务提醒链接必须是任务 ID 而不是所属项目 reqId，且与邮件同用 #/go 深链 */
        verify(wecom).enqueueForUser("W1", "U1", UserNotificationPreferenceService.SCHEDULED_REMINDER,
                "任务到期提醒", "正文",
                "/#/go?kind=task&id=K1&ws=W1&type=scheduled_reminder");
    }

    @Test
    void scheduledReminderWecomLinkCarriesWorkspaceAndType() {
        when(members.selectMember("W1", "U1")).thenReturn(mock(WorkspaceMember.class));
        when(projectAccess.canView("W1", "U1", "D1")).thenReturn(true);
        when(preferences.get("U1", UserNotificationPreferenceService.SCHEDULED_REMINDER))
                .thenReturn(new NotificationPreferenceItem(
                        UserNotificationPreferenceService.SCHEDULED_REMINDER, true, false, true));

        service.notifyReminder("U1", "W1", "文档提醒", "正文", "doc", "D1", "P1", null, false, true);

        verify(wecom).enqueueForUser("W1", "U1", UserNotificationPreferenceService.SCHEDULED_REMINDER,
                "文档提醒", "正文",
                "/#/go?kind=doc&id=D1&ws=W1&type=scheduled_reminder");
    }

    @Test
    void actorNotificationPrefixesMailBodyButKeepsInAppBody() {
        org.springframework.test.util.ReflectionTestUtils.setField(service, "mailBaseUrl", "https://host/hourglass");
        when(members.selectMember("W1", "U1")).thenReturn(mock(WorkspaceMember.class));
        when(projectAccess.canView(anyString(), anyString(), any())).thenReturn(true);
        when(preferences.get("U1", UserNotificationPreferenceService.TASK_UPDATED))
                .thenReturn(new NotificationPreferenceItem(UserNotificationPreferenceService.TASK_UPDATED, true, true));
        AppUser recipient = new AppUser();
        recipient.setEmail("u1@example.com");
        when(users.selectById("U1")).thenReturn(recipient);
        AppUser actor = new AppUser();
        actor.setDisplayName("王五");
        when(users.selectById("U2")).thenReturn(actor);

        service.notifyActor("U2", "U1", "W1", UserNotificationPreferenceService.TASK_UPDATED,
                "updated", "body", "K1", null);

        /* 站内正文只有两行，保持原样；邮件首行补操作人，深链仍在末尾 */
        verify(inApp).pushImmediate("U1", "W1", UserNotificationPreferenceService.TASK_UPDATED,
                "updated", "body", "K1", null, null, null, null);
        verify(deliveries).enqueue("u1@example.com", "updated",
                "操作人：王五\n\nbody\n\n打开工作项：https://host/hourglass/#/go?kind=task&id=K1&ws=W1&type=task_updated",
                UserNotificationPreferenceService.TASK_UPDATED, "K1", "W1");
    }

    @Test
    void linkedActorPrefixAppliesToNonTaskMail() {
        org.springframework.test.util.ReflectionTestUtils.setField(service, "mailBaseUrl", "https://host/hourglass");
        when(members.selectMember("W1", "U1")).thenReturn(mock(WorkspaceMember.class));
        when(projectAccess.canView(anyString(), anyString(), any())).thenReturn(true);
        when(preferences.get("U1", UserNotificationPreferenceService.DEMAND_STATUS))
                .thenReturn(new NotificationPreferenceItem(UserNotificationPreferenceService.DEMAND_STATUS, false, true));
        AppUser recipient = new AppUser();
        recipient.setEmail("u1@example.com");
        when(users.selectById("U1")).thenReturn(recipient);
        AppUser actor = new AppUser();
        actor.setDisplayName("王五");
        when(users.selectById("U2")).thenReturn(actor);

        service.notifyLinkedActor("U2", "U1", "W1", UserNotificationPreferenceService.DEMAND_STATUS,
                "需求已更新", "正文", "demand", "R1", null);

        verify(deliveries).enqueue("u1@example.com", "需求已更新",
                "操作人：王五\n\n正文\n\n打开需求：https://host/hourglass/#/go?kind=demand&id=R1&ws=W1&type=demand_status",
                UserNotificationPreferenceService.DEMAND_STATUS, "R1", "W1");
    }

    @Test
    void nullActorLeavesMailBodyUnchanged() {
        when(members.selectMember("W1", "U1")).thenReturn(mock(WorkspaceMember.class));
        when(projectAccess.canView(anyString(), anyString(), any())).thenReturn(true);
        when(preferences.get("U1", UserNotificationPreferenceService.TASK_UPDATED))
                .thenReturn(new NotificationPreferenceItem(UserNotificationPreferenceService.TASK_UPDATED, false, true));
        AppUser recipient = new AppUser();
        recipient.setEmail("u1@example.com");
        when(users.selectById("U1")).thenReturn(recipient);

        service.notifyActor(null, "U1", "W1", UserNotificationPreferenceService.TASK_UPDATED,
                "updated", "body", "K1", null);

        verify(deliveries).enqueue("u1@example.com", "updated", "body",
                UserNotificationPreferenceService.TASK_UPDATED, "K1", "W1");
    }

    @Test
    void actorWithoutDisplayNameFallsBackAndWecomGetsSamePrefix() {
        when(members.selectMember("W1", "U1")).thenReturn(mock(WorkspaceMember.class));
        when(projectAccess.canView(anyString(), anyString(), any())).thenReturn(true);
        when(preferences.get("U1", UserNotificationPreferenceService.TASK_ASSIGNED))
                .thenReturn(new NotificationPreferenceItem(UserNotificationPreferenceService.TASK_ASSIGNED,
                        false, false, true));

        service.notifyActor("U2", "U1", "W1", UserNotificationPreferenceService.TASK_ASSIGNED,
                "assigned", "body", "K1", null);

        verify(wecom).enqueueForUser("W1", "U1", UserNotificationPreferenceService.TASK_ASSIGNED,
                "assigned", "操作人：同事\n\nbody",
                "/#/go?kind=task&id=K1&ws=W1&type=task_assigned");
    }

    @Test
    void immediateInAppEventsBypassReminderDeduplication() {
        AppNotificationMapper mapper = mock(AppNotificationMapper.class);
        AppNotificationService notifications = new AppNotificationService(mapper);

        notifications.pushImmediate("U1", "W1", "task_updated", "one", "a", "K1");
        notifications.pushImmediate("U1", "W1", "task_updated", "two", "b", "K1");

        verify(mapper, times(2)).insert(any());
        verify(mapper, never()).countRecent(anyString(), anyString(), anyString(), any());
        verify(mapper, never()).countRecentNoRef(anyString(), anyString(), anyString(), any());
    }
}
