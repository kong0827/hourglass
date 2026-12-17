package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.ReminderAnchor;
import com.hourglass.dto.ReminderAnchorView;
import com.hourglass.dto.ReminderOptionView;
import com.hourglass.entity.DemandComment;
import com.hourglass.entity.Reminder;
import com.hourglass.entity.RequirementDocComment;
import com.hourglass.entity.TaskComment;
import com.hourglass.entity.VersionComment;
import com.hourglass.mapper.DemandCommentMapper;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.ProjectVersionMapper;
import com.hourglass.mapper.ReminderMapper;
import com.hourglass.mapper.RequirementDocCommentMapper;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TaskCommentMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.VersionCommentMapper;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;
import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * 任意选中提醒的锚点口径：规范化（长度 / 哈希 / A1 格式）、评论归属校验、anchorAlive 与深链解析。
 */
class ReminderAnchorTest {

    @Test
    void textAnchorCollapsesQuoteAndHashesIt() {
        ReminderAnchor input = anchor("text", null, "  第一行   选中文字 \n 第二行 ", null);
        ReminderAnchor out = ReminderAnchors.textAnchor(input, "文档正文");

        assertEquals("text", out.getKind());
        assertEquals("第一行 选中文字 第二行", out.getQuote());
        assertEquals("文档正文 · 选中文字", out.getLabel());
        assertFalse(out.isStale());
        assertNotNull(out.getRef());
        assertTrue(out.getRef().matches("^t:[0-9a-f]{12}$"), out.getRef());
        assertEquals(out.getRef(), ReminderAnchors.textAnchor(input, "别的标签").getRef(), "同文哈希稳定");
    }

    @Test
    void textAnchorRejectsTooShortAndTruncatesQuote() {
        AppException shortEx = assertThrows(AppException.class,
                () -> ReminderAnchors.textAnchor(anchor("text", null, " 一 ", null), "描述"));
        assertEquals(400, shortEx.getCode());

        StringBuilder big = new StringBuilder();
        for (int i = 0; i < 600; i++) {
            big.append('字');
        }
        ReminderAnchor out = ReminderAnchors.textAnchor(anchor("text", null, big.toString(), null), "描述");
        assertEquals(ReminderAnchors.QUOTE_MAX, out.getQuote().length());
    }

    @Test
    void cellAnchorValidatesTableRowColumn() {
        ReminderAnchor ok = ReminderAnchors.cellAnchor(anchor("cell", " 20!aa14 ", " 内容 ", null));
        assertEquals("20!AA14", ok.getRef());
        assertEquals("文档表格 · 表20!AA14", ok.getLabel());
        assertEquals("内容", ok.getQuote());

        assertThrows(AppException.class, () -> ReminderAnchors.cellAnchor(anchor("cell", "21!A1", null, null)));
        assertThrows(AppException.class, () -> ReminderAnchors.cellAnchor(anchor("cell", "1!A0", null, null)));
        assertThrows(AppException.class, () -> ReminderAnchors.cellAnchor(anchor("cell", "1!AAAA1", null, null)));
        assertThrows(AppException.class, () -> ReminderAnchors.cellAnchor(anchor("cell", "Sheet1!B3", null, null)));
    }

    @Test
    void commentAnchorSnapshotUsesServerContentAndAuthor() {
        ReminderAnchor out = ReminderAnchors.commentAnchor("C1", "  看这段\n文字 ", "文档评论",
                "周远", LocalDateTime.of(2026, 12, 17, 9, 42, 5));
        assertEquals("comment", out.getKind());
        assertEquals("C1", out.getRef());
        assertEquals("看这段 文字", out.getQuote());
        assertEquals("文档评论 · 周远 12-17 09:42", out.getLabel());

        ReminderAnchor blank = ReminderAnchors.commentAnchor("C2", "   ", "评论", null, null);
        assertNull(blank.getQuote());
        assertEquals("评论", blank.getLabel());
    }

    @Test
    void demandProviderNormalizesCommentOnlyForItsOwnDemand() {
        DemandCommentMapper commentMapper = mock(DemandCommentMapper.class);
        DemandReminderTargetProvider provider = new DemandReminderTargetProvider(
                mock(DemandMapper.class), commentMapper, mock(UserMapper.class),
                mock(ProjectAccessService.class), mock(DemandService.class));
        DemandComment comment = new DemandComment();
        comment.setId("C1");
        comment.setWorkspaceId("W1");
        comment.setDemandId("D1");
        comment.setUserId("U1");
        comment.setContent("看这里");
        comment.setCreatedAt(LocalDateTime.of(2026, 12, 17, 10, 0));
        when(commentMapper.selectById("C1")).thenReturn(comment);

        ReminderAnchor out = provider.normalizeAnchor("W1", "U1", "D1", anchor("comment", "C1", "客户端伪造", "伪造"));
        assertEquals("comment", out.getKind());
        assertEquals("C1", out.getRef());
        assertEquals("看这里", out.getQuote());
        assertTrue(out.getLabel().startsWith("评论 · "), out.getLabel());
        assertTrue(provider.anchorAlive("W1", "D1", out));

        assertThrows(AppException.class,
                () -> provider.normalizeAnchor("W1", "U1", "D2", anchor("comment", "C1", null, null)),
                "评论不属于该需求要拒绝");
        assertThrows(AppException.class,
                () -> provider.normalizeAnchor("W1", "U1", "D1", anchor("cell", "1!A1", null, null)));
        assertFalse(provider.anchorAlive("W1", "D1", anchor("comment", "GONE", null, null)));
    }

    @Test
    void taskProviderNormalizesNumericCommentIdAndText() {
        TaskCommentMapper commentMapper = mock(TaskCommentMapper.class);
        TaskReminderTargetProvider provider = new TaskReminderTargetProvider(
                mock(TaskMapper.class), commentMapper, mock(ProjectAccessService.class),
                mock(TaskQueryService.class));
        TaskComment comment = new TaskComment();
        comment.setId(88L);
        comment.setWorkspaceId("W1");
        comment.setTaskId("T1");
        comment.setAuthorName("张三");
        comment.setContent("工作项评论");
        comment.setCreatedAt(LocalDateTime.of(2026, 12, 17, 11, 5));
        when(commentMapper.selectById(88L)).thenReturn(comment);

        ReminderAnchor out = provider.normalizeAnchor("W1", "U1", "T1", anchor("comment", "88", null, null));
        assertEquals("88", out.getRef());
        assertEquals("工作项评论", out.getQuote());
        assertEquals("评论 · 张三 12-17 11:05", out.getLabel());
        assertTrue(provider.anchorAlive("W1", "T1", out));

        ReminderAnchor text = provider.normalizeAnchor("W1", "U1", "T1", anchor("text", null, "描述摘录", null));
        assertEquals("描述 · 选中文字", text.getLabel());
        assertThrows(AppException.class,
                () -> provider.normalizeAnchor("W1", "U1", "T1", anchor("comment", "abc", null, null)));
        assertFalse(provider.anchorAlive("W1", "T1", anchor("comment", "99", null, null)));
    }

    @Test
    void docProviderSupportsCommentTextAndCell() {
        RequirementDocCommentMapper commentMapper = mock(RequirementDocCommentMapper.class);
        DocReminderTargetProvider provider = new DocReminderTargetProvider(
                mock(RequirementDocMapper.class), mock(RequirementMapper.class), commentMapper,
                mock(UserMapper.class), mock(ProjectAccessService.class), mock(RequirementDocService.class));
        RequirementDocComment comment = new RequirementDocComment();
        comment.setId("C9");
        comment.setWorkspaceId("W1");
        comment.setDocId("DOC1");
        comment.setUserId("U2");
        comment.setContent("文档评论内容");
        comment.setCreatedAt(LocalDateTime.of(2026, 12, 17, 12, 0));
        when(commentMapper.selectById("C9")).thenReturn(comment);

        ReminderAnchor c = provider.normalizeAnchor("W1", "U1", "DOC1", anchor("comment", "C9", null, null));
        assertEquals("C9", c.getRef());
        assertEquals("文档评论内容", c.getQuote());
        assertTrue(c.getLabel().startsWith("文档评论 · "), c.getLabel());

        ReminderAnchor t = provider.normalizeAnchor("W1", "U1", "DOC1", anchor("text", null, "正文摘录", null));
        assertEquals("文档正文 · 选中文字", t.getLabel());

        ReminderAnchor cell = provider.normalizeAnchor("W1", "U1", "DOC1", anchor("cell", "1!B2", "格内文字", null));
        assertEquals("1!B2", cell.getRef());
        assertEquals("文档表格 · 表1!B2", cell.getLabel());
        assertTrue(provider.anchorAlive("W1", "DOC1", cell), "单元格是否还在由前端定位容错");
        assertThrows(AppException.class,
                () -> provider.normalizeAnchor("W1", "U1", "DOC1", anchor("comment", "C404", null, null)));
    }

    @Test
    void versionProviderSupportsCommentOnly() {
        VersionCommentMapper commentMapper = mock(VersionCommentMapper.class);
        VersionReminderTargetProvider provider = new VersionReminderTargetProvider(
                mock(ProjectVersionMapper.class), commentMapper, mock(UserMapper.class),
                mock(ProjectAccessService.class));
        VersionComment comment = new VersionComment();
        comment.setId("VC1");
        comment.setWorkspaceId("W1");
        comment.setVersionId("V1");
        comment.setUserId("U3");
        comment.setContent("版本评论");
        comment.setCreatedAt(LocalDateTime.of(2026, 12, 17, 13, 30));
        when(commentMapper.selectById("VC1")).thenReturn(comment);

        ReminderAnchor out = provider.normalizeAnchor("W1", "U1", "V1", anchor("comment", "VC1", null, null));
        assertEquals("VC1", out.getRef());
        assertEquals("版本评论", out.getQuote());
        assertTrue(out.getLabel().startsWith("版本评论 · "), out.getLabel());
        assertThrows(AppException.class,
                () -> provider.normalizeAnchor("W1", "U1", "V1", anchor("text", null, "版本正文", null)));
    }

    @Test
    void anchorDetailRequiresParticipantAndVisibility() {
        ReminderMapper mapper = mock(ReminderMapper.class);
        StubProvider provider = new StubProvider();
        ReminderService service = new ReminderService(mapper, null, null, null, null, null,
                Collections.singletonList(provider));

        Reminder reminder = new Reminder();
        reminder.setId("RM1");
        reminder.setWorkspaceId("W1");
        reminder.setObjectType("demand");
        reminder.setObjectId("D1");
        reminder.setObjectTitle("登录改版");
        reminder.setCreatorId("U1");
        reminder.setStatus(ReminderService.STATUS_SCHEDULED);
        reminder.setAnchorKind("comment");
        reminder.setAnchorRef("C1");
        reminder.setAnchorQuote("看这里");
        reminder.setAnchorLabel("评论 · 张三 12-17 10:00");
        when(mapper.selectById("RM1")).thenReturn(reminder);
        when(mapper.countRecipient("RM1", "U1")).thenReturn(0);
        when(mapper.countRecipient("RM1", "U2")).thenReturn(1);
        when(mapper.countRecipient("RM1", "U3")).thenReturn(0);
        provider.target = new ReminderService.Target("D1", "登录改版", "R1", null, null, false);
        provider.visible = true;

        ReminderAnchorView view = service.anchorDetail("U2", "W1", "RM1");
        assertEquals("RM1", view.getId());
        assertEquals("demand", view.getObjectType());
        assertEquals("D1", view.getObjectId());
        assertNotNull(view.getHref());
        assertTrue(view.getHref().contains("kind=demand") && view.getHref().contains("id=D1"), view.getHref());
        assertTrue(view.getHref().contains("&r=RM1"), view.getHref());
        assertNotNull(view.getAnchor());
        assertEquals("comment", view.getAnchor().getKind());
        assertEquals("C1", view.getAnchor().getRef());
        assertFalse(view.getAnchor().isStale());

        provider.alive = false;
        assertTrue(service.anchorDetail("U1", "W1", "RM1").getAnchor().isStale(), "评论已删时标 stale");

        AppException outsider = assertThrows(AppException.class, () -> service.anchorDetail("U3", "W1", "RM1"));
        assertEquals(404, outsider.getCode());

        assertThrows(AppException.class, () -> service.anchorDetail("U1", "W2", "RM1"));

        provider.visible = false;
        AppException lost = assertThrows(AppException.class, () -> service.anchorDetail("U2", "W1", "RM1"));
        assertEquals(403, lost.getCode());
    }

    private static ReminderAnchor anchor(String kind, String ref, String quote, String label) {
        ReminderAnchor a = new ReminderAnchor();
        a.setKind(kind);
        a.setRef(ref);
        a.setQuote(quote);
        a.setLabel(label);
        return a;
    }

    private static final class StubProvider implements ReminderTargetProvider {
        private boolean visible = true;
        private boolean alive = true;
        private ReminderService.Target target;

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
            return target != null && target.getId().equals(objectId) ? target : null;
        }

        @Override
        public boolean canView(String workspaceId, String userId, ReminderService.Target target) {
            return visible;
        }

        @Override
        public boolean anchorAlive(String workspaceId, String objectId, ReminderAnchor anchor) {
            return alive;
        }

        @Override
        public List<ReminderOptionView> search(String workspaceId, String userId, String keyword) {
            return Collections.emptyList();
        }
    }
}
