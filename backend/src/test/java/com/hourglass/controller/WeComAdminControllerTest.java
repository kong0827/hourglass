package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.entity.WeComCorp;
import com.hourglass.entity.WeComUserBind;
import com.hourglass.entity.Workspace;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WeComMsgLogMapper;
import com.hourglass.mapper.WeComUserBindMapper;
import com.hourglass.mapper.WorkspaceMapper;
import com.hourglass.service.AuditService;
import com.hourglass.wecom.WeComBindingService;
import com.hourglass.wecom.WeComCorpService;
import com.hourglass.wecom.WeComTokenService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class WeComAdminControllerTest {

    private final WeComCorpService corpService = mock(WeComCorpService.class);
    private final WeComTokenService tokenService = mock(WeComTokenService.class);
    private final WeComBindingService bindingService = mock(WeComBindingService.class);
    private final WeComUserBindMapper bindMapper = mock(WeComUserBindMapper.class);
    private final WeComMsgLogMapper msgMapper = mock(WeComMsgLogMapper.class);
    private final UserMapper userMapper = mock(UserMapper.class);
    private final WorkspaceMapper workspaceMapper = mock(WorkspaceMapper.class);
    private final AuditService audit = mock(AuditService.class);
    private WeComAdminController controller;

    @BeforeEach
    void setUp() {
        controller = new WeComAdminController(corpService, tokenService, bindingService,
                bindMapper, msgMapper, userMapper, workspaceMapper, audit);
    }

    @Test
    @SuppressWarnings("unchecked")
    void bindingsExposeEffectiveSpacesIntersectCorpAndUserSpaces() {
        WeComCorp corp = new WeComCorp();
        corp.setId("C1");
        corp.setCorpId("ww_a");
        corp.setCorpName("甲方");
        when(corpService.requireCorp("C1")).thenReturn(corp);
        when(bindMapper.countByCorp("ww_a")).thenReturn(1);
        WeComUserBind bind = new WeComUserBind();
        bind.setId("B1");
        bind.setUserId("U1");
        bind.setCorpId("ww_a");
        bind.setWecomUserid("zhangsan");
        bind.setStatus("active");
        when(bindMapper.selectByCorpPage("ww_a", 0, 20)).thenReturn(Collections.singletonList(bind));
        when(userMapper.selectByIds(anyList())).thenReturn(Collections.emptyList());
        when(corpService.workspaceIdsOfCorp("ww_a")).thenReturn(Arrays.asList("W1", "W2"));
        when(workspaceMapper.selectByUser("U1"))
                .thenReturn(Arrays.asList(workspace("W1", "研发空间"), workspace("W3", "其他空间")));

        ApiResult<Map<String, Object>> result = controller.bindings("C1", 0, 20);

        List<Map<String, Object>> items = (List<Map<String, Object>>) result.getData().get("bindings");
        assertEquals(1, items.size());
        List<Map<String, Object>> effective = (List<Map<String, Object>>) items.get(0).get("effectiveSpaces");
        assertEquals(1, effective.size());
        assertEquals("W1", effective.get(0).get("id"));
        assertEquals("研发空间", effective.get(0).get("name"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void bindingsWithoutAppliedWorkspaceHaveEmptyEffectiveSpaces() {
        WeComCorp corp = new WeComCorp();
        corp.setId("C1");
        corp.setCorpId("ww_a");
        corp.setCorpName("甲方");
        when(corpService.requireCorp("C1")).thenReturn(corp);
        when(bindMapper.countByCorp("ww_a")).thenReturn(1);
        WeComUserBind bind = new WeComUserBind();
        bind.setId("B1");
        bind.setUserId("U1");
        bind.setCorpId("ww_a");
        bind.setWecomUserid("zhangsan");
        bind.setStatus("active");
        when(bindMapper.selectByCorpPage("ww_a", 0, 20)).thenReturn(Collections.singletonList(bind));
        when(userMapper.selectByIds(anyList())).thenReturn(Collections.emptyList());
        when(corpService.workspaceIdsOfCorp("ww_a")).thenReturn(Collections.emptyList());

        ApiResult<Map<String, Object>> result = controller.bindings("C1", 0, 20);

        List<Map<String, Object>> items = (List<Map<String, Object>>) result.getData().get("bindings");
        List<Map<String, Object>> effective = (List<Map<String, Object>>) items.get(0).get("effectiveSpaces");
        assertEquals(0, effective.size());
    }

    private static Workspace workspace(String id, String name) {
        Workspace ws = new Workspace();
        ws.setId(id);
        ws.setName(name);
        return ws;
    }
}
