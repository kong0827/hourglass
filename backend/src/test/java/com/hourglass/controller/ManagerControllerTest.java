package com.hourglass.controller;

import com.hourglass.common.AppException;
import com.hourglass.common.GlobalExceptionHandler;
import com.hourglass.common.LoginUser;
import com.hourglass.config.WorkspaceArgumentResolver;
import com.hourglass.config.WorkspaceCtx;
import com.hourglass.entity.Workspace;
import com.hourglass.service.ManagerService;
import com.hourglass.service.WorkspaceService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class ManagerControllerTest {

    private ManagerService service;
    private ManagerController controller;
    private MockMvc mvc;
    private Workspace workspace;

    @BeforeEach
    void setUp() {
        service = mock(ManagerService.class);
        controller = new ManagerController(service);
        WorkspaceService workspaces = mock(WorkspaceService.class);
        workspace = new Workspace();
        workspace.setId("W1");
        workspace.setMyRole("viewer");
        when(workspaces.resolve(eq("U1"), any())).thenReturn(workspace);
        mvc = MockMvcBuilders.standaloneSetup(controller)
                .setCustomArgumentResolvers(new WorkspaceArgumentResolver(workspaces))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
        LoginUser user = new LoginUser("U1", "u1", "x", "Alice", "user");
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(user, null, user.getAuthorities()));
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void reportsBindsOptionalDisplayFiltersAndReturnsMetadata() throws Exception {
        when(service.reports("W1", "R1", "U1", "测试", "A", "V1", "研发部"))
                .thenReturn(metadata("R1", "测试", "A", "研发部", "V1"));
        mvc.perform(get("/api/manager/reports").param("reqId", "R1")
                        .param("roleTitle", "测试").param("companyName", "A")
                        .param("department", "研发部").param("versionId", "V1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.scope.reqId").value("R1"))
                .andExpect(jsonPath("$.data.scope.roleTitle").value("测试"))
                .andExpect(jsonPath("$.data.scope.companyName").value("A"))
                .andExpect(jsonPath("$.data.scope.department").value("研发部"))
                .andExpect(jsonPath("$.data.scope.versionId").value("V1"))
                .andExpect(jsonPath("$.data.filterOptions.roleTitles[0]").value("测试"))
                .andExpect(jsonPath("$.data.filterOptions.companyNames[1]").value("B"))
                .andExpect(jsonPath("$.data.filterOptions.departmentNames[0]").value("研发部"));
        verify(service).reports("W1", "R1", "U1", "测试", "A", "V1", "研发部");
    }

    @Test
    void workloadBindsProjectAndUnsetFilters() throws Exception {
        when(service.workload("W1", "U1", "R1", "__unset__", "__unset__", "__unset__"))
                .thenReturn(metadata("R1", "__unset__", "__unset__", "__unset__", null));
        mvc.perform(get("/api/manager/workload").param("reqId", "R1")
                        .param("roleTitle", "__unset__").param("companyName", "__unset__")
                        .param("department", "__unset__"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.scope.roleTitle").value("__unset__"))
                .andExpect(jsonPath("$.data.scope.companyName").value("__unset__"))
                .andExpect(jsonPath("$.data.scope.department").value("__unset__"));
        verify(service).workload("W1", "U1", "R1", "__unset__", "__unset__", "__unset__");
    }

    @Test
    void workloadBindsRangeWithoutLosingDisplayFilters() throws Exception {
        when(service.workloadRange("W1", "U1", "2026-10-19", "2026-11-17", "R1", null, null, null))
                .thenReturn(metadata("R1", null, null, null, null));
        mvc.perform(get("/api/manager/workload").param("from", "2026-10-19")
                        .param("to", "2026-11-17").param("reqId", "R1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.scope.reqId").value("R1"));
        verify(service).workloadRange("W1", "U1", "2026-10-19", "2026-11-17", "R1", null, null, null);
    }

    @Test
    void missingFiltersAndOriginalJavaSignaturesRemainCompatible() throws Exception {
        when(service.reports("W1", null, "U1", null, null, null, null)).thenReturn(metadata(null, null, null, null, null));
        when(service.workload("W1", "U1", null, null, null, null)).thenReturn(metadata(null, null, null, null, null));
        mvc.perform(get("/api/manager/reports")).andExpect(status().isOk());
        mvc.perform(get("/api/manager/workload")).andExpect(status().isOk());
        verify(service).reports("W1", null, "U1", null, null, null, null);
        verify(service).workload("W1", "U1", null, null, null, null);
        WorkspaceCtx context = new WorkspaceCtx("U1", workspace);
        controller.reports(null, context);
        controller.workload(context);
        verify(service).reports("W1", null, "U1");
        verify(service).workload("W1", "U1");
    }

    @Test
    void serviceValidationErrorsRemainHttp400() throws Exception {
        String longRole = String.join("", Collections.nCopies(33, "职"));
        String longCompany = String.join("", Collections.nCopies(65, "司"));
        String longDepartment = String.join("", Collections.nCopies(33, "部"));
        when(service.reports("W1", null, "U1", longRole, null, null, null))
                .thenThrow(AppException.badRequest("roleTitle 最多 32 个字符"));
        when(service.workload("W1", "U1", null, null, longCompany, null))
                .thenThrow(AppException.badRequest("companyName 最多 64 个字符"));
        when(service.workload("W1", "U1", null, null, null, longDepartment))
                .thenThrow(AppException.badRequest("department 最多 32 个字符"));
        mvc.perform(get("/api/manager/reports").param("roleTitle", longRole))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value(400));
        mvc.perform(get("/api/manager/workload").param("companyName", longCompany))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value(400));
        mvc.perform(get("/api/manager/workload").param("department", longDepartment))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value(400));
    }

    private Map<String, Object> metadata(String reqId, String roleTitle, String companyName,
                                         String department, String versionId) {
        Map<String, Object> options = new LinkedHashMap<String, Object>();
        options.put("roleTitles", Arrays.asList("测试", "开发"));
        options.put("companyNames", Arrays.asList("A", "B"));
        options.put("departmentNames", Arrays.asList("研发部", "测试部"));
        options.put("versions", Collections.<Map<String, Object>>emptyList());
        Map<String, Object> scope = new LinkedHashMap<String, Object>();
        scope.put("reqId", reqId);
        scope.put("roleTitle", roleTitle);
        scope.put("companyName", companyName);
        scope.put("department", department);
        scope.put("versionId", versionId);
        Map<String, Object> result = new LinkedHashMap<String, Object>();
        result.put("filterOptions", options);
        result.put("scope", scope);
        return result;
    }
}
