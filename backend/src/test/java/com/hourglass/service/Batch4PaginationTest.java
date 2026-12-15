package com.hourglass.service;

import com.hourglass.dto.DocLinkView;
import com.hourglass.dto.DocLinksResponse;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.ReminderCandidateView;
import com.hourglass.dto.ReminderOptionView;
import com.hourglass.dto.ReminderView;
import com.hourglass.dto.WorkSnoozeRow;
import com.hourglass.entity.AiAgentRun;
import com.hourglass.entity.AiAgentTrigger;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.Reminder;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.AiAgentMapper;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.ReqDocShareMapper;
import com.hourglass.mapper.ReminderMapper;
import com.hourglass.mapper.RequirementDocCommentMapper;
import com.hourglass.mapper.RequirementDocHistoryMapper;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkSnoozeMapper;
import com.hourglass.mapper.WorkspaceMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 批 4：组织与外设/外围列表分页（COUNT 与明细分离、默认页大小、hasMore 口径）。 */
class Batch4PaginationTest {

    private static final String WS = "W1";
    private static final String USER = "U1";

    /* ---------- 稍后处理 ---------- */

    @Test
    void workSnoozeActivePageDeletesExpiredThenCountsAndSlices() {
        WorkSnoozeMapper mapper = mock(WorkSnoozeMapper.class);
        WorkSnoozeService service = new WorkSnoozeService(mapper, mock(WorkspaceMemberMapper.class));
        WorkSnoozeRow row = new WorkSnoozeRow();
        row.setId("S1");
        when(mapper.countActive(eq(USER), eq(WS), any(LocalDateTime.class))).thenReturn(5);
        when(mapper.selectActivePage(eq(USER), eq(WS), any(LocalDateTime.class), eq(1), eq(2)))
                .thenReturn(Collections.singletonList(row));

        PageResult<WorkSnoozeRow> page = service.activePage(WS, USER, 1, 2);

        assertEquals(5, page.getTotal());
        assertEquals(1, page.getOffset());
        assertEquals(2, page.getLimit());
        assertTrue(page.isHasMore());
        assertEquals(1, page.getItems().size());
        assertEquals("S1", page.getItems().get(0).getId());
        verify(mapper).deleteExpired(eq(USER), any(LocalDateTime.class));
        verify(mapper).selectActivePage(eq(USER), eq(WS), any(LocalDateTime.class), eq(1), eq(2));
    }

    @Test
    void workSnoozeActivePageDefaultsBoundsAndSkipsQueryBeyondTotal() {
        WorkSnoozeMapper mapper = mock(WorkSnoozeMapper.class);
        WorkSnoozeService service = new WorkSnoozeService(mapper, mock(WorkspaceMemberMapper.class));
        when(mapper.countActive(eq(USER), eq(WS), any(LocalDateTime.class))).thenReturn(0);

        PageResult<WorkSnoozeRow> page = service.activePage(WS, USER, null, 500);

        assertEquals(0, page.getTotal());
        assertEquals(0, page.getOffset());
        assertEquals(100, page.getLimit(), "limit 上限 100");
        assertFalse(page.isHasMore());
        assertTrue(page.getItems().isEmpty());
        verify(mapper, never()).selectActivePage(anyString(), anyString(), any(LocalDateTime.class), anyInt(), anyInt());

        when(mapper.countActive(eq(USER), eq(WS), any(LocalDateTime.class))).thenReturn(2);
        PageResult<WorkSnoozeRow> beyond = service.activePage(WS, USER, 2, 20);
        assertEquals(2, beyond.getOffset());
        assertTrue(beyond.getItems().isEmpty());
        assertEquals(20, beyond.getLimit());
        assertFalse(beyond.isHasMore());
    }

    /* ---------- AI 触发器 / 运行记录 ---------- */

    @Test
    void aiTriggerListPageCountsAndPages() {
        AiAgentMapper mapper = mock(AiAgentMapper.class);
        AiAgentTriggerService service = new AiAgentTriggerService(mapper,
                mock(AiAssistantService.class), mock(AiAgentGovernanceService.class),
                mock(ProjectAccessService.class));
        AiAgentTrigger trigger = new AiAgentTrigger();
        trigger.setId("T1");
        when(mapper.countTriggers(WS, USER)).thenReturn(3);
        when(mapper.selectTriggersPage(WS, USER, 1, 2)).thenReturn(Collections.singletonList(trigger));

        PageResult<AiAgentTrigger> page = service.listPage(USER, WS, 1, 2);

        assertEquals(3, page.getTotal());
        assertEquals(1, page.getOffset());
        assertEquals(2, page.getLimit());
        assertTrue(page.isHasMore());
        assertEquals("T1", page.getItems().get(0).getId());
        verify(mapper).selectTriggersPage(WS, USER, 1, 2);

        when(mapper.countTriggers(WS, USER)).thenReturn(1);
        PageResult<AiAgentTrigger> empty = service.listPage(USER, WS, 1, 20);
        assertFalse(empty.isHasMore());
        assertTrue(empty.getItems().isEmpty());
    }

    @Test
    void aiAgentPlanStoreDelegatesRunCountAndPage() {
        AiAgentMapper mapper = mock(AiAgentMapper.class);
        AiAgentPlanStore store = new AiAgentPlanStore(mapper, new ObjectMapper());
        AiAgentRun run = new AiAgentRun();
        run.setId("R1");
        when(mapper.countRecentRuns(WS, USER)).thenReturn(9);
        when(mapper.selectRecentRunsPage(WS, USER, 2, 5)).thenReturn(Collections.singletonList(run));

        assertEquals(9, store.countRecentRuns(WS, USER));
        List<AiAgentRun> rows = store.recentRunsPage(WS, USER, 2, 5);

        assertEquals(1, rows.size());
        assertEquals("R1", rows.get(0).getId());
        verify(mapper).selectRecentRunsPage(WS, USER, 2, 5);
    }

    /* ---------- 提醒 ---------- */

    @Test
    void reminderListObjectPageCountsPagesAndMapsRows() {
        ReminderMapper mapper = mock(ReminderMapper.class);
        UserMapper users = mock(UserMapper.class);
        AttachmentService attachments = mock(AttachmentService.class);
        ReminderService service = new ReminderService(mapper, mock(WorkspaceMemberMapper.class),
                users, mock(NotificationEventService.class), mock(UserNotificationPreferenceService.class),
                attachments, Collections.<ReminderTargetProvider>emptyList());

        AppUser me = new AppUser();
        me.setId(USER);
        me.setDisplayName("我");
        when(users.selectById(USER)).thenReturn(me);
        when(mapper.countByObject(WS, "personal", "OBJ1", USER, "scheduled")).thenReturn(5);
        Reminder row = new Reminder();
        row.setId("RM1");
        row.setWorkspaceId(WS);
        row.setObjectType("personal");
        row.setObjectId("OBJ1");
        row.setCreatorId(USER);
        row.setStatus("scheduled");
        when(mapper.selectByObjectPage(WS, "personal", "OBJ1", USER, "scheduled", 1, 2))
                .thenReturn(Collections.singletonList(row));
        when(mapper.selectRecipientsByReminderIds(anyList()))
                .thenReturn(Collections.<com.hourglass.entity.ReminderRecipient>emptyList());
        when(attachments.reminderAttachments(eq(WS), anyList()))
                .thenReturn(Collections.<com.hourglass.entity.Attachment>emptyList());

        PageResult<ReminderView> page = service.listObjectPage(USER, WS, "personal", "OBJ1",
                "scheduled", 1, 2);

        assertEquals(5, page.getTotal());
        assertEquals(1, page.getOffset());
        assertEquals(2, page.getLimit());
        assertTrue(page.isHasMore());
        assertEquals(1, page.getItems().size());
        assertEquals("RM1", page.getItems().get(0).getId());
        assertEquals("我", page.getItems().get(0).getCreatorName());
        assertNull(page.getItems().get(0).getHref(), "个人提醒无跳转深链");

        when(mapper.countByObject(WS, "personal", "OBJ1", USER, "scheduled")).thenReturn(1);
        PageResult<ReminderView> beyond = service.listObjectPage(USER, WS, "personal", "OBJ1",
                "scheduled", 3, 2);
        assertTrue(beyond.getItems().isEmpty());
        assertFalse(beyond.isHasMore());
        verify(mapper, never()).selectByObjectPage(WS, "personal", "OBJ1", USER, "scheduled", 3, 2);
    }

    @Test
    void reminderSearchObjectsPageSlicesProviderResultsAndEmptyKeywordIsEmptyPage() {
        ReminderMapper mapper = mock(ReminderMapper.class);
        final List<ReminderOptionView> found = new ArrayList<ReminderOptionView>(Arrays.asList(
                new ReminderOptionView("D1", "一"), new ReminderOptionView("D2", "二"),
                new ReminderOptionView("D3", "三")));
        ReminderTargetProvider provider = new ReminderTargetProvider() {
            @Override
            public String type() {
                return "demand";
            }

            @Override
            public String label() {
                return "需求";
            }

            @Override
            public ReminderService.Target resolve(String workspaceId, String objectId) {
                return null;
            }

            @Override
            public boolean canView(String workspaceId, String userId, ReminderService.Target target) {
                return true;
            }

            @Override
            public List<ReminderOptionView> search(String workspaceId, String userId, String keyword) {
                return found;
            }
        };
        ReminderService service = new ReminderService(mapper, mock(WorkspaceMemberMapper.class),
                mock(UserMapper.class), mock(NotificationEventService.class),
                mock(UserNotificationPreferenceService.class), mock(AttachmentService.class),
                Collections.singletonList(provider));

        PageResult<ReminderOptionView> page = service.searchObjectsPage(USER, WS, "demand", "标",
                1, 1);
        assertEquals(3, page.getTotal());
        assertEquals(1, page.getOffset());
        assertEquals(1, page.getLimit());
        assertTrue(page.isHasMore());
        assertEquals(1, page.getItems().size());
        assertEquals("D2", page.getItems().get(0).getId());

        PageResult<ReminderOptionView> blank = service.searchObjectsPage(USER, WS, "demand", "  ",
                null, null);
        assertEquals(0, blank.getTotal());
        assertEquals(0, blank.getOffset());
        assertEquals(20, blank.getLimit());
        assertFalse(blank.isHasMore());
        assertTrue(blank.getItems().isEmpty());
    }

    @Test
    void reminderCandidatesPageSlicesSortedCandidates() {
        ReminderMapper mapper = mock(ReminderMapper.class);
        WorkspaceMemberMapper members = mock(WorkspaceMemberMapper.class);
        final ReminderService.Target target = new ReminderService.Target("D1", "需求", "P1", null, null, false);
        ReminderTargetProvider provider = new ReminderTargetProvider() {
            @Override
            public String type() {
                return "demand";
            }

            @Override
            public String label() {
                return "需求";
            }

            @Override
            public ReminderService.Target resolve(String workspaceId, String objectId) {
                return "D1".equals(objectId) ? target : null;
            }

            @Override
            public boolean canView(String workspaceId, String userId, ReminderService.Target t) {
                return true;
            }
        };
        ReminderService service = new ReminderService(mapper, members, mock(UserMapper.class),
                mock(NotificationEventService.class), mock(UserNotificationPreferenceService.class),
                mock(AttachmentService.class), Collections.singletonList(provider));
        List<WorkspaceMember> roster = new ArrayList<WorkspaceMember>();
        roster.add(member("U2", "乙"));
        roster.add(member("U1", "我"));
        roster.add(member("U3", "丙"));
        roster.add(member("U4", "甲"));
        when(members.selectByWorkspace(WS)).thenReturn(roster);

        PageResult<ReminderCandidateView> page = service.candidatesPage(USER, WS, "demand", "D1", 1, 2);

        assertEquals(4, page.getTotal());
        assertEquals(1, page.getOffset());
        assertEquals(2, page.getLimit());
        assertTrue(page.isHasMore());
        assertEquals(2, page.getItems().size());
        assertFalse(page.getItems().get(0).isMe(), "第 0 位是我，已翻过");

        PageResult<ReminderCandidateView> first = service.candidatesPage(USER, WS, "demand", "D1", 0, 2);
        assertTrue(first.getItems().get(0).isMe(), "我优先排在最前");
        assertEquals("U3", first.getItems().get(1).getUserId(), "其余按姓名码位排序：丙 < 乙 < 甲");
    }

    /* ---------- 文档引用 / 被引用 ---------- */

    @Test
    void docLinksPageCountsVisibleAndHiddenSeparately() {
        Harness h = harness();
        when(h.docs.selectById("D1")).thenReturn(doc("D1"));
        when(h.access.viewerScope(WS, USER)).thenReturn(USER);
        when(h.docs.countDocLinksOut(WS, "D1")).thenReturn(7);
        when(h.docs.countDocLinksOutVisible(WS, "D1", USER, USER)).thenReturn(5);
        when(h.docs.selectDocLinksOutPage(WS, "D1", USER, USER, 1, 2))
                .thenReturn(Arrays.asList(link("T1", "目标一"), link("T2", "目标二")));

        DocLinksResponse page = h.service.linksOfPage(WS, USER, "D1", 1, 2);

        assertEquals(5, page.getTotal());
        assertEquals(1, page.getOffset());
        assertEquals(2, page.getLimit());
        assertTrue(page.isHasMore());
        assertEquals(2, page.getHiddenCount(), "hiddenCount = 全部引用 7 - 可见 5");
        assertEquals(2, page.getVisible().size());
        assertEquals("T1", page.getVisible().get(0).getDocId());
        verify(h.docs).selectDocLinksOutPage(WS, "D1", USER, USER, 1, 2);
    }

    @Test
    void docBacklinksPageUsesSameContractAndSkipsSelectWhenNoVisible() {
        Harness h = harness();
        when(h.docs.selectById("D1")).thenReturn(doc("D1"));
        when(h.access.viewerScope(WS, USER)).thenReturn(USER);
        when(h.docs.countDocLinksBack(WS, "D1")).thenReturn(4);
        when(h.docs.countDocLinksBackVisible(WS, "D1", USER, USER)).thenReturn(0);

        DocLinksResponse empty = h.service.backlinksToPage(WS, USER, "D1", null, 500);

        assertEquals(0, empty.getTotal());
        assertEquals(0, empty.getOffset());
        assertEquals(100, empty.getLimit(), "limit 上限 100");
        assertFalse(empty.isHasMore());
        assertEquals(4, empty.getHiddenCount());
        assertTrue(empty.getVisible().isEmpty());
        verify(h.docs, never()).selectDocLinksBackPage(anyString(), anyString(), anyString(), anyString(),
                anyInt(), anyInt());

        when(h.docs.countDocLinksBackVisible(WS, "D1", USER, USER)).thenReturn(4);
        when(h.docs.selectDocLinksBackPage(WS, "D1", USER, USER, 3, 2))
                .thenReturn(Collections.singletonList(link("S1", "来源一")));
        DocLinksResponse last = h.service.backlinksToPage(WS, USER, "D1", 3, 2);
        assertEquals(4, last.getTotal());
        assertFalse(last.isHasMore(), "3 + 1 = 4 已到末页");
        assertEquals(0, last.getHiddenCount());
    }

    private static WorkspaceMember member(String userId, String name) {
        WorkspaceMember m = new WorkspaceMember();
        m.setWorkspaceId(WS);
        m.setUserId(userId);
        m.setDisplayName(name);
        return m;
    }

    private RequirementDoc doc(String id) {
        RequirementDoc d = new RequirementDoc();
        d.setId(id);
        d.setWorkspaceId(WS);
        d.setOwnerUserId(USER);
        d.setPublishedAt(LocalDateTime.now());
        d.setVisibility(RequirementDocService.VIS_TEAM);
        return d;
    }

    private static DocLinkView link(String id, String title) {
        DocLinkView v = new DocLinkView();
        v.setDocId(id);
        v.setTitle(title);
        return v;
    }

    private static final class Harness {
        final RequirementDocMapper docs = mock(RequirementDocMapper.class);
        final ProjectAccessService access = mock(ProjectAccessService.class);
        final RequirementDocService service = new RequirementDocService(docs,
                mock(RequirementDocHistoryMapper.class), mock(RequirementDocCommentMapper.class),
                mock(RequirementMapper.class), mock(UserMapper.class), mock(TaskMapper.class),
                mock(WorkActivityService.class), mock(DemandMapper.class), access,
                mock(NotificationEventService.class), mock(ReqDocShareMapper.class),
                mock(WorkspaceMapper.class), mock(DocPreviewService.class),
                mock(DeletionTraceService.class));
    }

    private static Harness harness() {
        Harness h = new Harness();
        when(h.access.roleOf(WS, USER)).thenReturn(ProjectAccessService.ROLE_MEMBER);
        when(h.docs.countFavorite(WS, USER, "D1")).thenReturn(0);
        when(h.docs.countWatch(WS, USER, "D1")).thenReturn(0);
        return h;
    }
}
