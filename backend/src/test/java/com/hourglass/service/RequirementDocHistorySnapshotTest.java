package com.hourglass.service;

import com.hourglass.dto.ReqDocSaveRequest;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.entity.RequirementDocHistory;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.ReqDocShareMapper;
import com.hourglass.mapper.RequirementDocCommentMapper;
import com.hourglass.mapper.RequirementDocHistoryMapper;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkspaceMapper;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.nullable;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 保存正文时，历史快照必须记录被替换掉的旧正文；同一项目集内换项目保留任务引用。 */
class RequirementDocHistorySnapshotTest {

    private static final String WS = "W1";
    private static final String DOC = "D1";
    private static final String REQ = "R1";
    private static final String USER = "U1";

    private final RequirementDocMapper docs = mock(RequirementDocMapper.class);
    private final RequirementDocHistoryMapper history = mock(RequirementDocHistoryMapper.class);
    private final RequirementMapper reqs = mock(RequirementMapper.class);
    private final UserMapper users = mock(UserMapper.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final WorkActivityService activity = mock(WorkActivityService.class);
    private final RequirementDocService service = new RequirementDocService(docs, history,
            mock(RequirementDocCommentMapper.class), reqs, users,
            mock(TaskMapper.class), activity, mock(DemandMapper.class),
            access, mock(NotificationEventService.class), mock(ReqDocShareMapper.class),
            mock(WorkspaceMapper.class), mock(DocPreviewService.class), mock(DeletionTraceService.class));

    @Test
    void movingWithinSameSetKeepsTaskReferences() {
        stubMovingDoc();
        Requirement target = project("R2", "S1");
        when(reqs.selectById("R2")).thenReturn(target);

        service.update(USER, WS, DOC, moveRequest("R2"));

        org.mockito.Mockito.verify(docs, org.mockito.Mockito.never())
                .clearTaskRefExceptReq(WS, DOC, "R2");
        org.mockito.Mockito.verify(docs, org.mockito.Mockito.never())
                .clearTaskRef(WS, DOC);
    }

    @Test
    void movingOutOfSetClearsTaskReferences() {
        stubMovingDoc();
        Requirement target = project("R9", "S2");
        when(reqs.selectById("R9")).thenReturn(target);

        service.update(USER, WS, DOC, moveRequest("R9"));

        org.mockito.Mockito.verify(docs).clearTaskRefExceptReq(WS, DOC, "R9");
    }

    @Test
    void updateSnapshotsPreviousContent() {
        RequirementDoc doc = new RequirementDoc();
        doc.setId(DOC);
        doc.setWorkspaceId(WS);
        doc.setReqId(REQ);
        doc.setTitle("旧标题");
        doc.setContent("OLD");
        doc.setFormat("html");
        doc.setStatus("active");
        doc.setOwnerUserId(USER);
        doc.setPublishedAt(LocalDateTime.now());
        when(docs.selectById(DOC)).thenReturn(doc);
        when(access.roleOf(WS, USER)).thenReturn("member");

        Requirement project = new Requirement();
        project.setId(REQ);
        project.setWorkspaceId(WS);
        project.setName("项目");
        when(reqs.selectById(REQ)).thenReturn(project);

        AppUser user = new AppUser();
        user.setDisplayName("张三");
        when(users.selectById(USER)).thenReturn(user);
        when(docs.update(any(RequirementDoc.class), nullable(LocalDateTime.class))).thenReturn(1);

        ReqDocSaveRequest req = new ReqDocSaveRequest();
        req.setReqId(REQ);
        req.setTitle("新标题");
        req.setContent("<p>NEW</p>");
        req.setFormat("html");
        req.setStatus("active");
        service.update(USER, WS, DOC, req);

        ArgumentCaptor<RequirementDocHistory> saved = ArgumentCaptor.forClass(RequirementDocHistory.class);
        verify(history).insert(saved.capture());
        assertEquals("旧标题", saved.getValue().getTitle());
        assertEquals("OLD", saved.getValue().getContent());
    }

    @Test
    void repeatedSessionSaveWithinTenMinutesMergesIntoPreviousVersion() {
        stubDoc();
        when(history.countByDoc(WS, DOC)).thenReturn(2);
        when(history.countRecentByAuthor(WS, DOC, USER, 10)).thenReturn(1);

        service.update(USER, WS, DOC, saveRequest());

        verify(history, never()).insert(any(RequirementDocHistory.class));
        verify(activity, never()).record(eq(WS), eq(WorkActivityService.REQUIREMENT_DOC), eq(DOC), eq(USER),
                eq("update"), eq("更新了正文"));
    }

    @Test
    void saveAfterMergeWindowSnapshotsPreviousContent() {
        stubDoc();
        when(history.countByDoc(WS, DOC)).thenReturn(2);
        when(history.countRecentByAuthor(WS, DOC, USER, 10)).thenReturn(0);

        service.update(USER, WS, DOC, saveRequest());

        ArgumentCaptor<RequirementDocHistory> saved = ArgumentCaptor.forClass(RequirementDocHistory.class);
        verify(history).insert(saved.capture());
        assertEquals("OLD", saved.getValue().getContent());
        verify(activity).record(eq(WS), eq(WorkActivityService.REQUIREMENT_DOC), eq(DOC), eq(USER),
                eq("update"), eq("更新了正文"));
    }

    @Test
    void quietAutosaveDoesNotProbeMergeWindow() {
        stubDoc();
        when(history.countByDoc(WS, DOC)).thenReturn(2);
        ReqDocSaveRequest req = saveRequest();
        req.setAutosave(true);

        service.update(USER, WS, DOC, req);

        verify(history, never()).countRecentByAuthor(anyString(), anyString(), anyString(), anyInt());
        verify(history, never()).insert(any(RequirementDocHistory.class));
    }

    @Test
    void forceVersionAlwaysSnapshotsEvenInsideMergeWindow() {
        stubDoc();
        when(history.countByDoc(WS, DOC)).thenReturn(2);
        when(history.countRecentByAuthor(WS, DOC, USER, 10)).thenReturn(1);
        ReqDocSaveRequest req = saveRequest();
        req.setForceVersion(true);

        service.update(USER, WS, DOC, req);

        ArgumentCaptor<RequirementDocHistory> saved = ArgumentCaptor.forClass(RequirementDocHistory.class);
        verify(history).insert(saved.capture());
        assertEquals("OLD", saved.getValue().getContent(), "系统回写必须留下修改前快照");
        verify(history, never()).countRecentByAuthor(anyString(), anyString(), anyString(), anyInt());
        verify(activity).record(eq(WS), eq(WorkActivityService.REQUIREMENT_DOC), eq(DOC), eq(USER),
                eq("update"), eq("更新了正文"));
    }

    @Test
    void initialSnapshotRecordsAttributesAndInitialSummary() {
        stubDoc();
        when(history.countByDoc(WS, DOC)).thenReturn(0);

        service.update(USER, WS, DOC, saveRequest());

        ArgumentCaptor<RequirementDocHistory> saved = ArgumentCaptor.forClass(RequirementDocHistory.class);
        verify(history).insert(saved.capture());
        assertEquals(1, saved.getValue().getVersionNo());
        assertEquals("team", saved.getValue().getVisibility(), "存量空可见范围按团队共享归一");
        assertTrue(saved.getValue().getPublished(), "快照记录修改前的发布状态");
        assertNotNull(saved.getValue().getSummary());
        assertTrue(saved.getValue().getSummary().contains("\"initial\":true"));
    }

    @Test
    void snapshotSummaryComparesAgainstLatestPreviousVersion() {
        stubDoc();
        when(history.countByDoc(WS, DOC)).thenReturn(2);
        when(history.countRecentByAuthor(WS, DOC, USER, 10)).thenReturn(0);
        when(history.maxVersionNo(DOC)).thenReturn(2);
        RequirementDocHistory prev = new RequirementDocHistory();
        prev.setId("DHprev");
        prev.setDocId(DOC);
        prev.setWorkspaceId(WS);
        prev.setVersionNo(2);
        prev.setTitle("更早标题");
        prev.setContent("<p>EARLIER</p>");
        prev.setFormat("html");
        prev.setVisibility("team");
        prev.setPublished(false);
        when(history.selectLatest(WS, DOC)).thenReturn(prev);

        service.update(USER, WS, DOC, saveRequest());

        ArgumentCaptor<RequirementDocHistory> saved = ArgumentCaptor.forClass(RequirementDocHistory.class);
        verify(history).insert(saved.capture());
        assertEquals(3, saved.getValue().getVersionNo());
        assertEquals("旧标题", saved.getValue().getTitle(), "快照存的是修改前标题");
        assertEquals("team", saved.getValue().getVisibility());
        assertTrue(saved.getValue().getPublished());
        String summary = saved.getValue().getSummary();
        assertNotNull(summary);
        assertTrue(summary.contains("\"title\":{\"old\":\"更早标题\",\"new\":\"旧标题\"}"), summary);
        assertTrue(summary.contains("\"body\""), "修改前正文与上一版不同，应记正文计数: " + summary);
        assertTrue(summary.contains("\"published\":{\"old\":false,\"new\":true}"), summary);
    }

    private void stubDoc() {
        RequirementDoc doc = new RequirementDoc();
        doc.setId(DOC);
        doc.setWorkspaceId(WS);
        doc.setReqId(REQ);
        doc.setTitle("旧标题");
        doc.setContent("OLD");
        doc.setFormat("html");
        doc.setStatus("active");
        doc.setOwnerUserId(USER);
        doc.setPublishedAt(LocalDateTime.now());
        when(docs.selectById(DOC)).thenReturn(doc);
        when(access.roleOf(WS, USER)).thenReturn("member");
        when(reqs.selectById(REQ)).thenReturn(project(REQ, "S1"));
        AppUser user = new AppUser();
        user.setDisplayName("张三");
        when(users.selectById(USER)).thenReturn(user);
        when(docs.update(any(RequirementDoc.class), nullable(LocalDateTime.class))).thenReturn(1);
    }

    private ReqDocSaveRequest saveRequest() {
        ReqDocSaveRequest req = new ReqDocSaveRequest();
        req.setReqId(REQ);
        req.setTitle("新标题");
        req.setContent("<p>NEW</p>");
        req.setFormat("html");
        req.setStatus("active");
        return req;
    }

    private void stubMovingDoc() {
        RequirementDoc doc = new RequirementDoc();
        doc.setId(DOC);
        doc.setWorkspaceId(WS);
        doc.setReqId(REQ);
        doc.setTitle("旧标题");
        doc.setContent("OLD");
        doc.setFormat("html");
        doc.setStatus("active");
        doc.setOwnerUserId(USER);
        doc.setPublishedAt(LocalDateTime.now());
        when(docs.selectById(DOC)).thenReturn(doc);
        when(access.roleOf(WS, USER)).thenReturn("member");
        when(reqs.selectById(REQ)).thenReturn(project(REQ, "S1"));
        when(docs.update(any(RequirementDoc.class), nullable(LocalDateTime.class))).thenReturn(1);
    }

    private Requirement project(String id, String setId) {
        Requirement r = new Requirement();
        r.setId(id);
        r.setWorkspaceId(WS);
        r.setName("项目" + id);
        r.setSetId(setId);
        return r;
    }

    private ReqDocSaveRequest moveRequest(String reqId) {
        ReqDocSaveRequest req = new ReqDocSaveRequest();
        req.setReqId(reqId);
        req.setTitle("旧标题");
        req.setContent("OLD");
        req.setFormat("html");
        req.setStatus("active");
        return req;
    }
}
