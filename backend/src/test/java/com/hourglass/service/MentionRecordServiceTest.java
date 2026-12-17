package com.hourglass.service;

import com.hourglass.dto.MentionKindCount;
import com.hourglass.dto.MentionPersonOption;
import com.hourglass.dto.MentionRecipientRow;
import com.hourglass.dto.MentionRecipientStateRow;
import com.hourglass.dto.MentionRecordView;
import com.hourglass.entity.MentionRecord;
import com.hourglass.entity.MentionRecordRecipient;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.MentionRecordMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 「我发出的提及」记录写入、分页查询与被 @ 人阅读状态派生。 */
class MentionRecordServiceTest {

    private static final String WS = "W1";
    private static final String ACTOR = "U1";

    private final MentionRecordMapper mapper = mock(MentionRecordMapper.class);
    private final WorkspaceMemberMapper memberMapper = mock(WorkspaceMemberMapper.class);
    private final MentionRecordService service = new MentionRecordService(mapper);

    {
        ReflectionTestUtils.setField(service, "memberMapper", memberMapper);
    }

    // ------------------------------------------------------------------ 写入

    @Test
    void recordCommentInsertsNewRecordAndSanitizesRecipients() {
        when(memberMapper.selectByWorkspace(WS)).thenReturn(Arrays.asList(
                member(ACTOR, "我", "me"),
                member("U2", "李四", "lisi"),
                member("U3", "", "wangwu")));
        when(mapper.selectByRef(WS, "task", "T1", "C1")).thenReturn(null);
        doAnswer(inv -> {
            MentionRecord rec = inv.getArgument(0);
            rec.setId(77L);
            return 1;
        }).when(mapper).insert(any(MentionRecord.class));

        service.recordComment(WS, ACTOR, MentionRecordService.KIND_TASK, "task", "T1", "C1", "R1",
                "支付回调幂等设计", "评论", "@李四 @wangwu", Arrays.asList("U2", "U3", "U2", ACTOR, " ", null));

        ArgumentCaptor<MentionRecord> recCap = ArgumentCaptor.forClass(MentionRecord.class);
        verify(mapper).insert(recCap.capture());
        MentionRecord rec = recCap.getValue();
        assertEquals(WS, rec.getWorkspaceId());
        assertEquals(ACTOR, rec.getActorId());
        assertEquals("task", rec.getKind());
        assertEquals("task", rec.getRefKind());
        assertEquals("T1", rec.getRefId());
        assertEquals("C1", rec.getRefSubId());
        assertEquals("R1", rec.getReqId());
        assertEquals("支付回调幂等设计", rec.getObjectTitle());
        assertEquals("评论", rec.getLocation());
        assertEquals(0, rec.getCommentDeleted());

        ArgumentCaptor<MentionRecordRecipient> rCap = ArgumentCaptor.forClass(MentionRecordRecipient.class);
        verify(mapper, times(2)).insertRecipient(rCap.capture());
        List<MentionRecordRecipient> recipients = rCap.getAllValues();
        assertEquals(2, recipients.size(), "去重并排除自己");
        assertEquals("U2", recipients.get(0).getRecipientId());
        assertEquals("李四", recipients.get(0).getRecipientName());
        assertEquals(77L, recipients.get(0).getMentionId());
        assertEquals("U3", recipients.get(1).getRecipientId());
        assertEquals("wangwu", recipients.get(1).getRecipientName(), "没有显示名时退回用户名");
        verify(mapper, never()).updateSnapshot(anyLong(), anyString(), anyString(), anyString(), anyString());
    }

    @Test
    void recordCommentUpdatesExistingSnapshotWithoutDuplicating() {
        MentionRecord existing = record(55L, "task", "T1", "C1");
        when(mapper.selectByRef(WS, "task", "T1", "C1")).thenReturn(existing);
        when(memberMapper.selectByWorkspace(WS)).thenReturn(Arrays.asList(member("U2", "李四", "lisi")));

        service.recordComment(WS, ACTOR, MentionRecordService.KIND_TASK, "task", "T1", "C1", "R1",
                "新标题", "评论", "@李四 改一下", Collections.singletonList("U2"));

        verify(mapper, never()).insert(any(MentionRecord.class));
        verify(mapper).updateSnapshot(55L, "R1", "新标题", "评论", "@李四 改一下");
        verify(mapper).deleteRecipientsByMentionId(55L);
        ArgumentCaptor<MentionRecordRecipient> rCap = ArgumentCaptor.forClass(MentionRecordRecipient.class);
        verify(mapper).insertRecipient(rCap.capture());
        assertEquals(55L, rCap.getValue().getMentionId());
        assertEquals("U2", rCap.getValue().getRecipientId());
    }

    @Test
    void recordCommentWithoutReceiversDeletesExistingRecord() {
        MentionRecord existing = record(56L, "doc", "D1", "C2");
        when(mapper.selectByRef(WS, "doc", "D1", "C2")).thenReturn(existing);

        service.recordComment(WS, ACTOR, MentionRecordService.KIND_DOC, "doc", "D1", "C2", null,
                "文档", "评论", "只剩 @我自己", Collections.singletonList(ACTOR));

        verify(mapper, never()).insert(any(MentionRecord.class));
        verify(mapper).deleteRecipientsByMentionId(56L);
        verify(mapper).deleteById(56L);
    }

    @Test
    void recordCommentIsBestEffortAndSwallowsFailures() {
        when(memberMapper.selectByWorkspace(WS)).thenThrow(new RuntimeException("db down"));

        service.recordComment(WS, ACTOR, "task", "task", "T1", "C1", null, "标题", "评论", "@李四",
                Collections.singletonList("U2"));

        /* 成员表查询失败退回账号 ID 继续写，不把异常抛给评论主流程 */
        verify(mapper).insert(any(MentionRecord.class));
    }

    @Test
    void markCommentsDeletedDedupesIdsAndSkipsBlank() {
        service.markCommentsDeleted(WS, "doc", "D1", Arrays.asList("10", "11", "10", " ", null));
        ArgumentCaptor<List<String>> cap = listCaptor();
        verify(mapper).markCommentDeleted(eq(WS), eq("doc"), eq("D1"), cap.capture());
        assertEquals(Arrays.asList("10", "11"), cap.getValue());

        service.markCommentsDeleted(WS, "doc", "D1", Collections.<String>emptyList());
        verify(mapper, times(1)).markCommentDeleted(anyString(), anyString(), anyString(), anyList());
    }

    @Test
    void purgeExpiredUsesConfiguredRetainDays() {
        service.purgeExpired();

        ArgumentCaptor<LocalDateTime> cutoffCap = ArgumentCaptor.forClass(LocalDateTime.class);
        verify(mapper).deleteRecordsOlderThan(cutoffCap.capture());
        LocalDateTime expected = LocalDateTime.now().minusDays(90);
        long diffSec = Math.abs(java.time.Duration.between(cutoffCap.getValue(), expected).getSeconds());
        assertTrue(diffSec <= 3, "默认按 90 天保留期清理");
    }

    // ------------------------------------------------------------------ 读取

    @Test
    void listSentPaginatesAndMergesStatesPerPage() {
        when(mapper.countSent(eq(WS), eq(ACTOR), isNull(), isNull(), any(LocalDateTime.class))).thenReturn(23);
        List<MentionRecord> page = Arrays.asList(
                record(101L, "task", "T1", "C1"),
                record(102L, "doc", "D1", "C2"));
        page.get(0).setCreatedAt(LocalDateTime.of(2026, 12, 17, 10, 42));
        page.get(0).setObjectTitle("支付回调幂等设计");
        page.get(0).setLocation("评论");
        page.get(0).setContent("@李四 确认下");
        page.get(1).setCommentDeleted(1);
        page.get(1).setRefSubId(null);
        when(mapper.selectSent(eq(WS), eq(ACTOR), isNull(), isNull(), any(LocalDateTime.class), eq(0), eq(20)))
                .thenReturn(page);
        when(mapper.selectRecipientStates(Arrays.asList(101L, 102L))).thenReturn(Arrays.asList(
                state(101L, "U2", 1, 0),
                state(102L, "U2", 0, 1)));
        when(mapper.selectRecipientsByMentionIds(Arrays.asList(101L, 102L))).thenReturn(Arrays.asList(
                recipientRow(101L, "U2", "李四"),
                recipientRow(102L, "U2", "李四"),
                recipientRow(102L, "U3", null)));
        when(mapper.countSentByKind(eq(WS), eq(ACTOR), isNull(), any(LocalDateTime.class))).thenReturn(Arrays.asList(
                kindCount("task", 10), kindCount("doc", 5), kindCount("unknown", 99)));
        when(mapper.selectSentRecipients(eq(WS), eq(ACTOR), isNull(), any(LocalDateTime.class), eq(200)))
                .thenReturn(new ArrayList<MentionPersonOption>() {{ add(person("U2", "李四", 8)); }});

        Map<String, Object> res = service.listSent(WS, ACTOR, "", "", 0, 20);

        assertEquals(23, res.get("total"));
        assertEquals(0, res.get("offset"));
        assertEquals(20, res.get("limit"));
        assertEquals(true, res.get("hasMore"));
        assertEquals(90, res.get("retainDays"));

        @SuppressWarnings("unchecked")
        List<MentionRecordView> items = (List<MentionRecordView>) res.get("items");
        assertEquals(2, items.size());
        assertEquals("支付回调幂等设计", items.get(0).getObjectTitle());
        assertEquals("C1", items.get(0).getRefSubId());
        assertFalse(items.get(0).isCommentDeleted());
        assertTrue(items.get(1).isCommentDeleted());
        assertEquals("", items.get(1).getRefSubId(), "null 也归一成空串");

        assertEquals("unread", items.get(0).getRecipients().get(0).getState());
        assertEquals("read", items.get(1).getRecipients().get(0).getState());
        assertEquals("none", items.get(1).getRecipients().get(1).getState(), "没有对应站内通知时显示 —");
        assertEquals("U3", items.get(1).getRecipients().get(1).getName(), "名字缺失退回 ID");

        @SuppressWarnings("unchecked")
        Map<String, Object> counts = (Map<String, Object>) res.get("typeCounts");
        assertEquals(15, counts.get("all"), "all 只累加已知类型，忽略脏数据");
        assertEquals(10, counts.get("task"));
        assertEquals(5, counts.get("doc"));
        assertEquals(0, counts.get("sheet"));
        assertEquals(0, counts.get("demand"));
        assertEquals(0, counts.get("case"));
        assertEquals(0, counts.get("version"));

        @SuppressWarnings("unchecked")
        List<MentionPersonOption> people = (List<MentionPersonOption>) res.get("people");
        assertEquals(1, people.size());
        assertEquals("李四", people.get(0).getName());
    }

    @Test
    void listSentSecondPageAndLimitClamp() {
        when(mapper.countSent(eq(WS), eq(ACTOR), isNull(), isNull(), any(LocalDateTime.class))).thenReturn(21);
        when(mapper.selectSent(eq(WS), eq(ACTOR), isNull(), isNull(), any(LocalDateTime.class), eq(20), eq(50)))
                .thenReturn(Arrays.asList(record(201L, "doc", "D1", "C1")));
        when(mapper.selectRecipientsByMentionIds(Collections.singletonList(201L)))
                .thenReturn(Collections.<MentionRecipientRow>emptyList());

        Map<String, Object> res = service.listSent(WS, ACTOR, null, null, 20, 999);

        assertEquals(50, res.get("limit"), "limit 上限 50");
        assertEquals(false, res.get("hasMore"));
        verify(mapper, times(1)).selectRecipientStates(Collections.singletonList(201L));
    }

    @Test
    void listSentClampsLowerBoundsAndSkipsDetailWhenNoRows() {
        when(mapper.countSent(eq(WS), eq(ACTOR), isNull(), isNull(), any(LocalDateTime.class))).thenReturn(0);

        Map<String, Object> res = service.listSent(WS, ACTOR, "bogus", "  ", -5, -1);

        assertEquals(0, res.get("offset"));
        assertEquals(20, res.get("limit"), "limit 非正数回到默认 20");
        assertEquals(false, res.get("hasMore"));
        assertTrue(((List<?>) res.get("items")).isEmpty());
        verify(mapper, never()).selectSent(anyString(), anyString(), any(), any(), any(LocalDateTime.class),
                anyInt(), anyInt());
        verify(mapper, never()).selectRecipientStates(anyList());
    }

    @Test
    void listSentAppliesKindAndRecipientFilters() {
        when(mapper.countSent(eq(WS), eq(ACTOR), eq("sheet"), eq("U2"), any(LocalDateTime.class))).thenReturn(1);
        when(mapper.selectSent(eq(WS), eq(ACTOR), eq("sheet"), eq("U2"), any(LocalDateTime.class), eq(0), eq(20)))
                .thenReturn(Collections.singletonList(record(301L, "sheet", "doc", "")));
        when(mapper.countSentByKind(eq(WS), eq(ACTOR), eq("U2"), any(LocalDateTime.class)))
                .thenReturn(Collections.singletonList(kindCount("sheet", 1)));
        when(mapper.selectRecipientsByMentionIds(Collections.singletonList(301L)))
                .thenReturn(Collections.<MentionRecipientRow>emptyList());

        Map<String, Object> res = service.listSent(WS, ACTOR, "sheet", " U2 ", 0, 20);

        assertEquals(1, res.get("total"));
        verify(mapper).countSentByKind(eq(WS), eq(ACTOR), eq("U2"), any(LocalDateTime.class));
        verify(mapper).selectSentRecipients(eq(WS), eq(ACTOR), eq("sheet"), any(LocalDateTime.class), eq(200));
    }

    @Test
    void listSentHandlesBlankWorkspaceWithoutQuerying() {
        Map<String, Object> res = service.listSent("", "", null, null, 0, 20);
        assertEquals(0, res.get("total"));
        verify(mapper, never()).countSent(anyString(), anyString(), any(), any(), any(LocalDateTime.class));
        assertNotNull(res.get("typeCounts"));
    }

    // ------------------------------------------------------------------ helpers

    private static WorkspaceMember member(String userId, String displayName, String username) {
        WorkspaceMember m = new WorkspaceMember();
        m.setUserId(userId);
        m.setDisplayName(displayName);
        m.setUsername(username);
        return m;
    }

    private static MentionRecord record(Long id, String kind, String refId, String subId) {
        MentionRecord r = new MentionRecord();
        r.setId(id);
        r.setWorkspaceId(WS);
        r.setActorId(ACTOR);
        r.setKind(kind);
        r.setRefKind("doc".equals(kind) || "sheet".equals(kind) ? "doc" : kind);
        r.setRefId(refId);
        r.setRefSubId(subId);
        r.setObjectTitle("对象");
        r.setLocation("评论");
        r.setContent("@李四");
        r.setCommentDeleted(0);
        r.setCreatedAt(LocalDateTime.now());
        return r;
    }

    private static MentionRecipientStateRow state(Long mentionId, String recipientId, int unread, int read) {
        MentionRecipientStateRow s = new MentionRecipientStateRow();
        s.setMentionId(mentionId);
        s.setRecipientId(recipientId);
        s.setUnreadCount(unread);
        s.setReadCount(read);
        return s;
    }

    private static MentionRecipientRow recipientRow(Long mentionId, String recipientId, String name) {
        MentionRecipientRow r = new MentionRecipientRow();
        r.setMentionId(mentionId);
        r.setRecipientId(recipientId);
        r.setRecipientName(name);
        return r;
    }

    private static MentionKindCount kindCount(String kind, int count) {
        MentionKindCount c = new MentionKindCount();
        c.setKind(kind);
        c.setCount(count);
        return c;
    }

    private static MentionPersonOption person(String id, String name, int count) {
        MentionPersonOption p = new MentionPersonOption();
        p.setId(id);
        p.setName(name);
        p.setCount(count);
        return p;
    }

    @SuppressWarnings({"unchecked", "rawtypes"})
    private static ArgumentCaptor<List<String>> listCaptor() {
        return (ArgumentCaptor) ArgumentCaptor.forClass(List.class);
    }
}
