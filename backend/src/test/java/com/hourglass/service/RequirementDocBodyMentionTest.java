package com.hourglass.service;

import com.hourglass.entity.RequirementDoc;
import com.hourglass.entity.RequirementDocHistory;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.AppNotificationMapper;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.RequirementDocCommentMapper;
import com.hourglass.mapper.RequirementDocHistoryMapper;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.ReqDocShareMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkspaceMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** Markdown 正文 @ 提及：抽取规则、新增才通知、草稿不投递、发布补投按 ref 去重。 */
class RequirementDocBodyMentionTest {

    private static final String WS = "W1";
    private static final String ACTOR = "U1";
    private static final String DOC = "D1";

    private final RequirementDocMapper docs = mock(RequirementDocMapper.class);
    private final RequirementDocHistoryMapper histories = mock(RequirementDocHistoryMapper.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final NotificationEventService events = mock(NotificationEventService.class);
    private final WorkspaceMemberMapper members = mock(WorkspaceMemberMapper.class);
    private final AppNotificationMapper notes = mock(AppNotificationMapper.class);
    private final MentionRecordService mentionRecords = mock(MentionRecordService.class);
    private final RequirementDocService service = new RequirementDocService(docs,
            histories, mock(RequirementDocCommentMapper.class),
            mock(RequirementMapper.class), mock(UserMapper.class),
            mock(TaskMapper.class), mock(WorkActivityService.class), mock(DemandMapper.class),
            access, events, mock(ReqDocShareMapper.class),
            mock(WorkspaceMapper.class), mock(DocPreviewService.class), mock(DeletionTraceService.class));

    {
        ReflectionTestUtils.setField(service, "memberMapper", members);
        ReflectionTestUtils.setField(service, "notificationMapper", notes);
        ReflectionTestUtils.setField(service, "mentionRecordService", mentionRecords);
    }

    @Test
    void markdownTextStripsCodeImagesLinksAndRestoresEscapes() {
        String md = "请@李四 看一下\n"
                + "```java\nString s = \"@王五\";\n```\n"
                + "行内 `@赵六` 不算\n"
                + "![@图七](http://x/@图七.png)\n"
                + "[链接@周八](http://x/@吴九)\n"
                + "<span title=\"@郑十\">@冯十一</span>\n"
                + "转义 \\@陈十二 与 c:\\\\dir";

        String text = RequirementDocService.markdownMentionText(md);

        assertTrue(text.contains("@李四"));
        assertFalse(text.contains("王五"), "围栏代码块不是正文");
        assertFalse(text.contains("赵六"), "行内代码不是正文");
        assertFalse(text.contains("图七"), "图片不是正文");
        assertTrue(text.contains("@周八"), "链接文字属于正文");
        assertFalse(text.contains("吴九"), "链接地址不是正文");
        assertFalse(text.contains("郑十"), "HTML 标签属性不是正文");
        assertTrue(text.contains("@冯十一"));
        assertTrue(text.contains("\\@陈十二"), "未知转义保持原样");
    }

    @Test
    void markdownTextHandlesNullAndEmpty() {
        assertEquals("", RequirementDocService.markdownMentionText(null));
        assertEquals("", RequirementDocService.markdownMentionText(""));
    }

    @Test
    void publishedMarkdownNewMentionNotifiesBody() {
        RequirementDoc d = doc("请@李四 看下", null);
        when(members.selectByWorkspace(WS)).thenReturn(Arrays.asList(member(ACTOR, "我"), member("U2", "李四")));

        invoke(d, null, false);

        verify(events).notifyLinkedAsActor(eq(ACTOR), eq("U2"), eq(WS),
                eq(UserNotificationPreferenceService.DOC_MENTION),
                eq(UserNotificationPreferenceService.TASK_COMMENT),
                eq("文档「接口文档」提到了你"),
                eq("文档「接口文档」的正文中 @ 了你，请打开查看"),
                eq("doc"), eq(DOC), eq("R1"));
    }

    @Test
    void alreadyMentionedUserIsNotNotifiedAgain() {
        RequirementDoc d = doc("请@李四 和 @王五 看下", null);
        when(members.selectByWorkspace(WS)).thenReturn(
                Arrays.asList(member(ACTOR, "我"), member("U2", "李四"), member("U3", "王五")));

        invoke(d, "请@李四 看下", false);

        verify(events, never()).notifyLinkedAsActor(eq(ACTOR), eq("U2"), anyString(), anyString(), anyString(),
                anyString(), anyString(), anyString(), anyString(), anyString());
        verify(events).notifyLinkedAsActor(eq(ACTOR), eq("U3"), anyString(), anyString(), anyString(),
                anyString(), anyString(), anyString(), anyString(), anyString());
    }

    @Test
    void actorSelfMentionIsSkipped() {
        RequirementDoc d = doc("@我 记一下", null);
        when(members.selectByWorkspace(WS)).thenReturn(Arrays.asList(member(ACTOR, "我")));

        invoke(d, null, false);

        verify(events, never()).notifyLinkedAsActor(anyString(), anyString(), anyString(), anyString(),
                anyString(), anyString(), anyString(), anyString(), anyString(), anyString());
    }

    @Test
    void draftMarkdownDoesNotNotify() {
        RequirementDoc d = doc("请@李四 看下", null);
        d.setPublishedAt(null);
        when(members.selectByWorkspace(WS)).thenReturn(Arrays.asList(member(ACTOR, "我"), member("U2", "李四")));

        invoke(d, null, false);

        verify(events, never()).notifyLinkedAsActor(anyString(), anyString(), anyString(), anyString(),
                anyString(), anyString(), anyString(), anyString(), anyString(), anyString());
    }

    @Test
    void publishBackfillsMarkdownMentionAndDedupesByRef() {
        RequirementDoc d = doc("请@李四 看下", null);
        when(members.selectByWorkspace(WS)).thenReturn(Arrays.asList(member(ACTOR, "我"), member("U2", "李四")));
        when(notes.countDocMentionByRef("U2", "doc", DOC)).thenReturn(0);

        invoke(d, null, true);

        verify(events).notifyLinkedAsActor(eq(ACTOR), eq("U2"), eq(WS),
                eq(UserNotificationPreferenceService.DOC_MENTION),
                eq(UserNotificationPreferenceService.TASK_COMMENT),
                eq("文档「接口文档」提到了你"),
                eq("文档「接口文档」的正文中 @ 了你，请打开查看"),
                eq("doc"), eq(DOC), eq("R1"));

        when(notes.countDocMentionByRef("U2", "doc", DOC)).thenReturn(1);
        invoke(d, null, true);

        verify(events, times(1)).notifyLinkedAsActor(eq(ACTOR), eq("U2"), anyString(), anyString(),
                anyString(), anyString(), anyString(), anyString(), anyString(), anyString());
    }

    @Test
    void markdownInCodeBlockDoesNotNotify() {
        RequirementDoc d = doc("```\n@李四\n```", null);
        List<WorkspaceMember> roster = Arrays.asList(member(ACTOR, "我"), member("U2", "李四"));
        when(members.selectByWorkspace(WS)).thenReturn(roster);

        invoke(d, null, false);

        verify(events, never()).notifyLinkedAsActor(anyString(), anyString(), anyString(), anyString(),
                anyString(), anyString(), anyString(), anyString(), anyString(), anyString());
    }

    @Test
    void membersVisibilityOnlyNotifiesListedMember() {
        RequirementDoc d = doc("请@李四 和 @王五 看下", "members");
        when(members.selectByWorkspace(WS)).thenReturn(
                Arrays.asList(member(ACTOR, "我"), member("U2", "李四"), member("U3", "王五")));
        when(docs.selectVisibilityMemberIds(DOC)).thenReturn(Arrays.asList("U2"));

        invoke(d, null, false);

        verify(events).notifyLinkedAsActor(eq(ACTOR), eq("U2"), anyString(), anyString(), anyString(),
                anyString(), anyString(), anyString(), anyString(), anyString());
        verify(events, never()).notifyLinkedAsActor(eq(ACTOR), eq("U3"), anyString(), anyString(), anyString(),
                anyString(), anyString(), anyString(), anyString(), anyString());
    }

    @Test
    void fullWidthAtIsNormalized() {
        RequirementDoc d = doc("请＠李四 看下", null);
        when(members.selectByWorkspace(WS)).thenReturn(Arrays.asList(member(ACTOR, "我"), member("U2", "李四")));

        invoke(d, null, false);

        verify(events).notifyLinkedAsActor(eq(ACTOR), eq("U2"), anyString(), anyString(), anyString(),
                anyString(), anyString(), anyString(), anyString(), anyString());
    }

    @Test
    void publishedMarkdownRecordsSentMentionForVisibleRecipientsOnly() {
        RequirementDoc d = doc("请@李四 和 @王五 看下", "members");
        when(members.selectByWorkspace(WS)).thenReturn(
                Arrays.asList(member(ACTOR, "我"), member("U2", "李四"), member("U3", "王五")));
        when(docs.selectVisibilityMemberIds(DOC)).thenReturn(Arrays.asList("U2"));

        invoke(d, null, false);

        verify(mentionRecords).recordComment(eq(WS), eq(ACTOR),
                eq(MentionRecordService.KIND_DOC), eq(MentionRecordService.KIND_DOC),
                eq(DOC), eq(""), eq("R1"), eq("接口文档"), eq("正文"),
                org.mockito.ArgumentMatchers.contains("@李四"), eq(Arrays.asList("U2")));
    }

    @Test
    void draftDoesNotRecordSentMention() {
        RequirementDoc d = doc("请@李四 看下", null);
        d.setPublishedAt(null);
        when(members.selectByWorkspace(WS)).thenReturn(Arrays.asList(member(ACTOR, "我"), member("U2", "李四")));

        invoke(d, null, false);

        verify(mentionRecords, never()).recordComment(anyString(), anyString(), anyString(), anyString(),
                anyString(), anyString(), anyString(), anyString(), anyString(), anyString(), any());
    }

    @Test
    void removingAllMentionsClearsSentRecord() {
        RequirementDoc d = doc("已经删掉提及", null);
        when(members.selectByWorkspace(WS)).thenReturn(Arrays.asList(member(ACTOR, "我"), member("U2", "李四")));

        invoke(d, "请@李四 看下", false);

        verify(mentionRecords).deleteByRef(WS, MentionRecordService.KIND_DOC, DOC, "");
        verify(mentionRecords, never()).recordComment(anyString(), anyString(), anyString(), anyString(),
                anyString(), anyString(), anyString(), anyString(), anyString(), anyString(), any());
    }

    @Test
    void restorePublishedBodyNotifiesMentionFromRestoredVersion() {
        RequirementDoc d = doc("当前正文", null);
        when(docs.selectById(DOC)).thenReturn(d);
        RequirementDocHistory h = new RequirementDocHistory();
        h.setId("H1");
        h.setDocId(DOC);
        h.setWorkspaceId(WS);
        h.setVersionNo(2);
        h.setTitle("接口文档");
        h.setContent("请@李四 看下");
        h.setFormat("markdown");
        when(histories.selectById("H1")).thenReturn(h);
        when(members.selectByWorkspace(WS)).thenReturn(Arrays.asList(member(ACTOR, "我"), member("U2", "李四")));
        when(notes.countDocMentionByRef("U2", "doc", DOC)).thenReturn(0);

        service.restore(ACTOR, WS, DOC, "H1");

        verify(events).notifyLinkedAsActor(eq(ACTOR), eq("U2"), eq(WS),
                eq(UserNotificationPreferenceService.DOC_MENTION),
                eq(UserNotificationPreferenceService.TASK_COMMENT),
                eq("文档「接口文档」提到了你"),
                eq("文档「接口文档」的正文中 @ 了你，请打开查看"),
                eq("doc"), eq(DOC), eq("R1"));
    }

    @Test
    void restoreDraftBodyDoesNotNotify() {
        RequirementDoc d = doc("当前正文", null);
        d.setPublishedAt(null);
        when(docs.selectById(DOC)).thenReturn(d);
        RequirementDocHistory h = new RequirementDocHistory();
        h.setId("H1");
        h.setDocId(DOC);
        h.setWorkspaceId(WS);
        h.setVersionNo(2);
        h.setTitle("接口文档");
        h.setContent("请@李四 看下");
        h.setFormat("markdown");
        when(histories.selectById("H1")).thenReturn(h);
        when(members.selectByWorkspace(WS)).thenReturn(Arrays.asList(member(ACTOR, "我"), member("U2", "李四")));

        service.restore(ACTOR, WS, DOC, "H1");

        verify(events, never()).notifyLinkedAsActor(anyString(), anyString(), anyString(), anyString(),
                anyString(), anyString(), anyString(), anyString(), anyString(), anyString());
    }

    @Test
    void publishedSheetRecordsCellLocationAndSnippet() {
        RequirementDoc d = doc(null, null);
        d.setFormat("sheet");
        d.setContent(null);
        d.setSheetContent("{\"sheets\":{\"s1\":{\"cellData\":{\"1\":{\"1\":{\"v\":\"@李四 看下折扣\"}}}}}}");
        when(members.selectByWorkspace(WS)).thenReturn(Arrays.asList(member(ACTOR, "我"), member("U2", "李四")));

        invoke(d, null, false);

        verify(mentionRecords).recordComment(eq(WS), eq(ACTOR),
                eq(MentionRecordService.KIND_SHEET), eq(MentionRecordService.KIND_DOC),
                eq(DOC), eq(""), eq("R1"), eq("接口文档"), eq("表格 单元格 B2"),
                eq("@李四 看下折扣"), eq(Arrays.asList("U2")));
    }

    private void invoke(RequirementDoc d, String oldContent, boolean publishing) {
        ReflectionTestUtils.invokeMethod(service, "notifyBodyMentions", ACTOR, d, oldContent, null, publishing);
    }

    private RequirementDoc doc(String content, String visibility) {
        RequirementDoc d = new RequirementDoc();
        d.setId(DOC);
        d.setWorkspaceId(WS);
        d.setReqId("R1");
        d.setTitle("接口文档");
        d.setDocType("requirement");
        d.setFormat("markdown");
        d.setContent(content);
        d.setOwner("我");
        d.setOwnerUserId(ACTOR);
        d.setVisibility(visibility);
        d.setPublishedAt(LocalDateTime.now());
        return d;
    }

    private WorkspaceMember member(String userId, String name) {
        WorkspaceMember m = new WorkspaceMember();
        m.setWorkspaceId(WS);
        m.setUserId(userId);
        m.setRole("member");
        m.setDisplayName(name);
        m.setUsername("user-" + userId);
        return m;
    }
}
