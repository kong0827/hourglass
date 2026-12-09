package com.hourglass.controller;

import com.hourglass.common.GlobalExceptionHandler;
import com.hourglass.common.LoginUser;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.ReqProgress;
import com.hourglass.entity.Workspace;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.service.AuditService;
import com.hourglass.service.RequirementService;
import com.hourglass.service.WorkspaceService;
import com.hourglass.service.WorkspaceVersionService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** 项目列表 ETag 协商：首次 200 带 ETag，命中后 304 且不再查库。 */
class RequirementControllerEtagTest {

    private static final String ETAG = "W/\"W1-U1-boot-1-0\"";

    private RequirementService requirementService;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        requirementService = mock(RequirementService.class);
        WorkspaceService workspaceService = mock(WorkspaceService.class);
        WorkspaceVersionService versionService = mock(WorkspaceVersionService.class);

        Workspace ws = new Workspace();
        ws.setId("W1");
        when(workspaceService.resolve(eq("U1"), any())).thenReturn(ws);
        when(versionService.version("W1")).thenReturn(1L);
        when(versionService.etag(any(), any(), any(), anyLong())).thenReturn(ETAG);
        when(requirementService.page("W1", "U1", 0, 100)).thenReturn(new PageResult<ReqProgress>());

        mvc = MockMvcBuilders.standaloneSetup(new RequirementController(requirementService, workspaceService,
                        mock(RequirementMapper.class), mock(AuditService.class), versionService))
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
    void firstReadReturnsEtag() throws Exception {
        mvc.perform(get("/api/reqs"))
                .andExpect(status().isOk())
                .andExpect(header().string("ETag", ETAG))
                .andExpect(header().string("Cache-Control", "private, no-cache"));
    }

    @Test
    void matchingEtagShortCircuitsTo304() throws Exception {
        mvc.perform(get("/api/reqs").header("If-None-Match", ETAG))
                .andExpect(status().isNotModified())
                .andExpect(header().string("ETag", ETAG));
        verify(requirementService, never()).page(any(), any(), any(Integer.class), any(Integer.class));
    }
}
