package com.hourglass.controller;

import com.hourglass.common.GlobalExceptionHandler;
import com.hourglass.common.LoginUser;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.ReqDocActivityView;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.entity.Workspace;
import com.hourglass.service.AttachmentService;
import com.hourglass.service.HtmlDocxService;
import com.hourglass.service.RequirementDocService;
import com.hourglass.service.WorkspaceService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.Collections;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** /api/req-docs/activities 不能被 /api/req-docs/{id} 抢先匹配成文档 ID */
class RequirementDocControllerRoutingTest {

    private RequirementDocService docService;
    private WorkspaceService workspaceService;
    private HtmlDocxService htmlDocxService;
    private com.hourglass.service.HtmlPdfService htmlPdfService;
    private com.hourglass.service.TaskCommandService taskCommandService;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        docService = mock(RequirementDocService.class);
        workspaceService = mock(WorkspaceService.class);
        htmlDocxService = mock(HtmlDocxService.class);
        htmlPdfService = mock(com.hourglass.service.HtmlPdfService.class);
        taskCommandService = mock(com.hourglass.service.TaskCommandService.class);
        Workspace ws = new Workspace();
        ws.setId("W1");
        when(workspaceService.resolve(eq("U1"), any())).thenReturn(ws);

        mvc = MockMvcBuilders.standaloneSetup(new RequirementDocController(docService,
                        mock(com.hourglass.service.RequirementDocTrashService.class), workspaceService,
                        htmlDocxService, htmlPdfService,
                        mock(AttachmentService.class),
                        mock(com.hourglass.service.DocStalenessService.class),
                        mock(com.hourglass.service.DocEditLeaseService.class),
                        taskCommandService))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
        LoginUser user = new LoginUser("U1", "u1", "x", "我", "user");
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(user, null, user.getAuthorities()));
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void feedActivitiesHitsSpaceLevelRouteInsteadOfDocDetail() throws Exception {
        ReqDocActivityView item = new ReqDocActivityView();
        item.setId(1L);
        item.setDocId("D1");
        item.setDocTitle("登录需求");
        when(docService.feedActivities("W1", "U1", 0, 100)).thenReturn(
                PageResult.of(Collections.singletonList(item), 1, 0, 100));

        mvc.perform(get("/api/req-docs/activities").param("workspace", "W1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.total").value(1))
                .andExpect(jsonPath("$.data.items[0].docId").value("D1"))
                .andExpect(jsonPath("$.data.items[0].docTitle").value("登录需求"));

        verify(docService).feedActivities("W1", "U1", 0, 100);
        verify(docService, never()).getVisible(any(), any(), any());
    }

    @Test
    void trashListHitsTrashRouteInsteadOfDocDetail() throws Exception {
        mvc.perform(get("/api/req-docs/trash").param("workspace", "W1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0));

        verify(docService, never()).getVisible(any(), any(), any());
    }

    @Test
    void exportDocxDoesNotDuplicateBodyTitle() throws Exception {
        when(htmlDocxService.toDocx(anyString())).thenReturn(new byte[]{1});

        mvc.perform(post("/api/req-docs/export-docx").param("workspace", "W1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"登录需求\",\"html\":\"<h1>登录需求</h1><p>正文</p>\"}"))
                .andExpect(status().isOk());

        ArgumentCaptor<String> html = ArgumentCaptor.forClass(String.class);
        verify(htmlDocxService).toDocx(html.capture());
        assertEquals(1, countOf(html.getValue(), "登录需求"), html.getValue());
    }

    @Test
    void exportDocxPrependsTitleWhenBodyLacksHeading() throws Exception {
        when(htmlDocxService.toDocx(anyString())).thenReturn(new byte[]{1});

        mvc.perform(post("/api/req-docs/export-docx").param("workspace", "W1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"登录需求\",\"html\":\"<p>正文</p>\"}"))
                .andExpect(status().isOk());

        ArgumentCaptor<String> html = ArgumentCaptor.forClass(String.class);
        verify(htmlDocxService).toDocx(html.capture());
        assertTrue(html.getValue().startsWith("<h1>登录需求</h1>"), html.getValue());
    }

    @Test
    void exportPdfUsesHtmlPdfServiceAndPrependsTitle() throws Exception {
        when(htmlPdfService.toPdf(anyString())).thenReturn("%PDF-test".getBytes("ISO-8859-1"));

        mvc.perform(post("/api/req-docs/export-pdf").param("workspace", "W1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"登录需求\",\"html\":\"<p>正文</p>\"}"))
                .andExpect(status().isOk());

        ArgumentCaptor<String> html = ArgumentCaptor.forClass(String.class);
        verify(htmlPdfService).toPdf(html.capture());
        assertTrue(html.getValue().startsWith("<h1>登录需求</h1>"), html.getValue());
    }

    private static int countOf(String text, String needle) {
        int n = 0;
        for (int i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + needle.length())) {
            n++;
        }
        return n;
    }

    @Test
    void linkSuggestedTaskChecksDocVisibilityAndDelegates() throws Exception {
        mvc.perform(post("/api/req-docs/D1/tasks").param("workspace", "W1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"taskId\":\"T1\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0));

        verify(docService).getVisible("W1", "U1", "D1");
        verify(taskCommandService).bindReqDoc("U1", "W1", "D1", "T1");
    }

    @Test
    void docDetailRouteStillResolvesById() throws Exception {
        RequirementDoc doc = new RequirementDoc();
        doc.setId("D1");
        doc.setTitle("登录需求");
        when(docService.getVisible("W1", "U1", "D1")).thenReturn(doc);

        mvc.perform(get("/api/req-docs/D1").param("workspace", "W1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.id").value("D1"))
                .andExpect(jsonPath("$.data.title").value("登录需求"));

        verify(docService).getVisible("W1", "U1", "D1");
        verify(docService, never()).feedActivities(any(), any(), anyInt(), anyInt());
    }
}
