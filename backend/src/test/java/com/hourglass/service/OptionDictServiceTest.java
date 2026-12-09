package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.entity.WorkspaceOptionView;
import com.hourglass.mapper.WorkspaceOptionMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class OptionDictServiceTest {

    private static final String WS = "W1";
    private static final String USER = "U1";

    private final WorkspaceOptionMapper mapper = mock(WorkspaceOptionMapper.class);
    private final WorkspaceService workspaceService = mock(WorkspaceService.class);
    private final ActivityService activityService = mock(ActivityService.class);
    private final OptionDictService service = new OptionDictService(mapper, workspaceService, activityService);

    @BeforeEach
    void setUp() {
        WorkspaceOptionView row = new WorkspaceOptionView();
        row.setKind("case_type");
        row.setName("自动化");
        when(mapper.selectAll(WS)).thenReturn(Arrays.asList(row));
        when(mapper.selectNames(WS, "case_type")).thenReturn(new ArrayList<String>(Arrays.asList("自动化")));
        when(mapper.nextSortOrder(WS, "case_type")).thenReturn(3);
    }

    @Test
    void listReturnsAllKindsEvenWhenEmpty() {
        Map<String, List<String>> all = service.listAll(USER, WS);
        assertEquals(5, all.size());
        assertTrue(all.get("doc_type").isEmpty());
        assertEquals(Arrays.asList("自动化"), all.get("case_type"));
        verify(workspaceService).requireMember(USER, WS);
    }

    @Test
    void addCollapsesWhitespaceAndAppends() {
        service.add(USER, WS, "case_type", "  兼容   专项 \n ");
        assertEquals("兼容 专项", OptionDictService.cleanName("  兼容   专项 \n "));
        verify(mapper).insert(WS, "case_type", "兼容 专项", 3, USER);
        verify(workspaceService).requireWriter(USER, WS);
    }

    @Test
    void addExistingIsIdempotent() {
        service.add(USER, WS, "case_type", "自动化");
        verify(mapper, never()).insert(anyString(), anyString(), anyString(), anyInt(), anyString());
    }

    @Test
    void addRejectsUnknownKind() {
        assertThrows(AppException.class, () -> service.add(USER, WS, "priority", "P4"));
        verify(mapper, never()).insert(anyString(), anyString(), anyString(), anyInt(), anyString());
    }

    @Test
    void addRejectsEmptyAndCutsOverlong() {
        assertThrows(AppException.class, () -> service.add(USER, WS, "doc_type", "   "));
        StringBuilder longName = new StringBuilder();
        for (int i = 0; i < 40; i++) longName.append("类");
        service.add(USER, WS, "doc_type", longName.toString());
        verify(mapper).insert(eq(WS), eq("doc_type"), eq(longName.substring(0, 12)), anyInt(), eq(USER));
    }

    @Test
    void addRejectsWhenKindIsFull() {
        List<String> full = new ArrayList<String>();
        for (int i = 0; i < 100; i++) full.add("type-" + i);
        when(mapper.selectNames(WS, "severity")).thenReturn(full);
        assertThrows(AppException.class, () -> service.add(USER, WS, "severity", "提示"));
        verify(mapper, never()).insert(anyString(), anyString(), anyString(), anyInt(), anyString());
    }

    @Test
    void removeRequiresManager() {
        doThrow(new AppException(403, "仅空间主或管理员可操作")).when(workspaceService).requireManager("X", WS);
        service.remove(USER, WS, "case_type", "自动化");
        verify(mapper).deleteByName(WS, "case_type", "自动化");
        assertThrows(AppException.class, () -> service.remove("X", WS, "case_type", "自动化"));
    }
}
