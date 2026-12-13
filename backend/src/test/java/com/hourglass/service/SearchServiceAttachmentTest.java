package com.hourglass.service;

import com.hourglass.dto.DemandPage;
import com.hourglass.dto.SearchHit;
import com.hourglass.dto.SearchQuery;
import com.hourglass.dto.TaskListResponse;
import com.hourglass.entity.Attachment;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.TestCaseMapper;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** 附件搜索：可见性、回收站、项目范围与正文摘要。 */
class SearchServiceAttachmentTest {

    private static final String WS = "W1";
    private static final String USER = "U1";

    private final TaskQueryService tasks = mock(TaskQueryService.class);
    private final RequirementService reqs = mock(RequirementService.class);
    private final DemandService demands = mock(DemandService.class);
    private final RequirementDocMapper docs = mock(RequirementDocMapper.class);
    private final TestCaseMapper cases = mock(TestCaseMapper.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final AttachmentService attachments = mock(AttachmentService.class);
    private final SearchService service =
            new SearchService(tasks, reqs, demands, docs, cases, access, attachments);

    @Test
    void filenameHitCarriesOwningTaskNotDownload() {
        stubEmptySources();
        when(access.viewerScope(WS, USER)).thenReturn(USER);
        when(access.roleOf(WS, USER)).thenReturn("member");
        Attachment a = attachment("A1", "结算接口说明.docx", "2026-11-20T10:00");
        when(attachments.searchCandidates(eq(WS), eq("结算"), anyInt()))
                .thenReturn(Collections.singletonList(new AttachmentService.SearchCandidate(a, null)));
        when(attachments.visibleTarget(WS, USER, a))
                .thenReturn(new AttachmentService.TargetRef("task", "T1", "结算联调", "P1", false));

        List<SearchHit> hits = service.search(WS, USER, "结算", 5);

        SearchHit hit = attachmentHit(hits);
        assertEquals("attachment", hit.getType());
        assertEquals("T1", hit.getId());
        assertEquals("结算接口说明.docx", hit.getTitle());
        assertEquals("task", hit.getTargetKind());
        assertEquals("结算联调", hit.getTargetTitle());
    }

    @Test
    void invisibleOrRecycledAttachmentsAreDropped() {
        stubEmptySources();
        when(access.viewerScope(WS, USER)).thenReturn(USER);
        when(access.roleOf(WS, USER)).thenReturn("member");
        Attachment hidden = attachment("A1", "结算隐藏.docx", "2026-11-20T10:00");
        Attachment recycled = attachment("A2", "结算回收站.docx", "2026-11-20T10:00");
        when(attachments.searchCandidates(eq(WS), eq("结算"), anyInt())).thenReturn(Arrays.asList(
                new AttachmentService.SearchCandidate(hidden, null),
                new AttachmentService.SearchCandidate(recycled, null)));
        when(attachments.visibleTarget(WS, USER, hidden)).thenReturn(null);
        when(attachments.visibleTarget(WS, USER, recycled))
                .thenReturn(new AttachmentService.TargetRef("task", "T2", "老任务", "P1", true));

        List<SearchHit> hits = service.search(WS, USER, "结算", 5);

        assertTrue(hits.isEmpty());
    }

    @Test
    void contentHitCarriesSnippetAndProjectFilterApplies() {
        stubEmptySources();
        when(access.viewerScope(WS, USER)).thenReturn(USER);
        when(access.roleOf(WS, USER)).thenReturn("member");
        Attachment inScope = attachment("A1", "接口文档.docx", "2026-11-20T10:00");
        Attachment other = attachment("A2", "接口文档-旧.docx", "2026-11-20T10:00");
        when(attachments.searchCandidates(eq(WS), eq("结算"), anyInt())).thenReturn(Arrays.asList(
                new AttachmentService.SearchCandidate(inScope, "第三章 结算流程：按日汇总后统一对账"),
                new AttachmentService.SearchCandidate(other, "结算内容")));
        when(attachments.visibleTarget(WS, USER, inScope))
                .thenReturn(new AttachmentService.TargetRef("doc", "D1", "接口说明", "P1", false));
        when(attachments.visibleTarget(WS, USER, other))
                .thenReturn(new AttachmentService.TargetRef("doc", "D2", "接口说明旧", "P2", false));

        SearchQuery query = new SearchQuery();
        query.setQ("结算");
        query.setReqId("P1");
        query.setLimit(5);
        List<SearchHit> hits = service.search(WS, USER, query);

        SearchHit hit = attachmentHit(hits);
        assertEquals("D1", hit.getId());
        assertTrue(hit.getSnippet().contains("结算流程"));
        assertEquals("P1", hit.getReqId());
    }

    private static SearchHit attachmentHit(List<SearchHit> hits) {
        for (SearchHit h : hits) {
            if ("attachment".equals(h.getType())) {
                return h;
            }
        }
        throw new AssertionError("没有附件结果");
    }

    private static Attachment attachment(String id, String filename, String createdAt) {
        Attachment a = new Attachment();
        a.setId(id);
        a.setWorkspaceId(WS);
        a.setTargetId("T1");
        a.setTargetKind("task");
        a.setFilename(filename);
        a.setStoredName(id + ".docx");
        a.setCreatedAt(LocalDateTime.parse(createdAt));
        return a;
    }

    private void stubEmptySources() {
        when(reqs.list(WS, USER)).thenReturn(Collections.emptyList());
        when(tasks.list(eq(WS), eq(USER), any(), eq("updated"), eq(0), anyInt())).thenReturn(new TaskListResponse());
        when(demands.page(eq(WS), eq(USER), any())).thenReturn(new DemandPage());
        when(docs.searchFiltered(anyString(), any(), anyString(), anyBoolean(), any(),
                any(), any(), any(), any(), any(), anyInt(), anyInt())).thenReturn(Collections.emptyList());
        when(cases.searchFiltered(anyString(), any(), anyString(), any(), any(),
                any(), any(), any(), any(), anyInt(), anyInt())).thenReturn(Collections.emptyList());
    }
}
