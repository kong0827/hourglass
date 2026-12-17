package com.hourglass.controller;

import com.hourglass.common.GlobalExceptionHandler;
import com.hourglass.common.LoginUser;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.Workspace;
import com.hourglass.mapper.UserMapper;
import com.hourglass.service.WorkspaceService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.Collections;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class AdminWorkspaceControllerTest {

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    private MockMvc setUp(String userId, String role) {
        WorkspaceService workspaceService = mock(WorkspaceService.class);
        UserMapper userMapper = mock(UserMapper.class);
        AppUser u = new AppUser();
        u.setId(userId);
        u.setRole(role);
        when(userMapper.selectById(userId)).thenReturn(u);
        LoginUser login = new LoginUser(userId, userId, "x", "我", role);
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(login, null, login.getAuthorities()));
        return MockMvcBuilders.standaloneSetup(new AdminWorkspaceController(workspaceService, userMapper))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    void nonAdminCannotListSharedWorkspaces() throws Exception {
        MockMvc mvc = setUp("U1", "user");

        mvc.perform(get("/api/admin/workspaces")).andExpect(status().isForbidden());
    }

    @Test
    void platformAdminCanListSharedWorkspaces() throws Exception {
        WorkspaceService workspaceService = mock(WorkspaceService.class);
        UserMapper userMapper = mock(UserMapper.class);
        AppUser admin = new AppUser();
        admin.setId("ADM");
        admin.setRole("admin");
        when(userMapper.selectById("ADM")).thenReturn(admin);
        Workspace ws = new Workspace();
        ws.setId("S1");
        ws.setName("团队");
        ws.setType("shared");
        when(workspaceService.sharedWorkspacesForPlatformAdmin("ADM"))
                .thenReturn(Collections.singletonList(ws));
        LoginUser login = new LoginUser("ADM", "adm", "x", "我", "admin");
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(login, null, login.getAuthorities()));
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new AdminWorkspaceController(workspaceService, userMapper))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();

        mvc.perform(get("/api/admin/workspaces"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].id").value("S1"));
    }
}
