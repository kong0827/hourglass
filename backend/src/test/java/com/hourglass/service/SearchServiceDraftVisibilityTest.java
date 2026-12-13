package com.hourglass.service;

import com.hourglass.dto.DemandPage;
import com.hourglass.dto.SearchHit;
import com.hourglass.dto.TaskListResponse;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.TestCaseMapper;
import org.junit.jupiter.api.Test;

import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 回归：文档草稿（未发布）不能出现在非作者、非特权成员的全局搜索结果里。 */
class SearchServiceDraftVisibilityTest {

    private static final String WS = "W1";
    private static final String USER = "U1";

    private final TaskQueryService tasks = mock(TaskQueryService.class);
    private final RequirementService reqs = mock(RequirementService.class);
    private final DemandService demands = mock(DemandService.class);
    private final RequirementDocMapper docs = mock(RequirementDocMapper.class);
    private final TestCaseMapper cases = mock(TestCaseMapper.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final AttachmentService attachments = mock(AttachmentService.class);
    private final SearchService service = new SearchService(tasks, reqs, demands, docs, cases, access, attachments);

    @Test
    void memberSearchOnlyMatchesOwnDrafts() {
        stubEmptySources();
        when(access.viewerScope(WS, USER)).thenReturn(USER);
        when(access.roleOf(WS, USER)).thenReturn("member");

        service.search(WS, USER, "结算", 5);

        verify(docs).searchFiltered(WS, USER, USER, false, "结算", null, null, null, null, null, 5, 0);
    }

    @Test
    void privilegedRoleSearchSeesAllDrafts() {
        stubEmptySources();
        when(access.viewerScope(WS, USER)).thenReturn(null);
        when(access.roleOf(WS, USER)).thenReturn("owner");

        service.search(WS, USER, "结算", 5);

        verify(docs).searchFiltered(WS, null, USER, true, "结算", null, null, null, null, null, 5, 0);
    }

    @Test
    void caseHitsCarryTheirNumberInExtra() {
        stubEmptySources();
        when(access.viewerScope(WS, USER)).thenReturn(USER);
        when(access.roleOf(WS, USER)).thenReturn("member");
        SearchHit hit = new SearchHit();
        hit.setType("case");
        hit.setId("C1");
        hit.setCaseNo(12);
        hit.setExtra("结算");
        when(cases.searchFiltered(WS, USER, "TC-012", 12, null, null, null, null, null, 5, 0))
                .thenReturn(Collections.singletonList(hit));

        List<SearchHit> hits = service.search(WS, USER, "TC-012", 5);

        assertEquals("TC-012 · 结算", hits.get(0).getExtra());
    }

    private void stubEmptySources() {
        when(reqs.list(WS, USER)).thenReturn(Collections.emptyList());
        when(tasks.list(eq(WS), eq(USER), any(), eq("updated"), eq(0), anyInt())).thenReturn(new TaskListResponse());
        when(demands.page(eq(WS), eq(USER), any())).thenReturn(new DemandPage());
        when(docs.searchFiltered(anyString(), any(), anyString(), anyBoolean(), anyString(),
                any(), any(), any(), any(), any(), anyInt(), anyInt())).thenReturn(Collections.emptyList());
        when(cases.searchFiltered(anyString(), any(), anyString(), any(), any(),
                any(), any(), any(), any(), anyInt(), anyInt())).thenReturn(Collections.emptyList());
        when(attachments.searchCandidates(anyString(), anyString(), anyInt()))
                .thenReturn(Collections.emptyList());
    }
}
