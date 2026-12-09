package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.mapper.WorkspaceEnvOptionMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class EnvOptionServiceTest {

    private static final String WS = "W1";
    private static final String USER = "U1";

    private final WorkspaceEnvOptionMapper mapper = mock(WorkspaceEnvOptionMapper.class);
    private final WorkspaceService workspaceService = mock(WorkspaceService.class);
    private final ActivityService activityService = mock(ActivityService.class);
    private final EnvOptionService service = new EnvOptionService(mapper, workspaceService, activityService);

    @BeforeEach
    void setUp() {
        when(mapper.selectNames(WS)).thenReturn(new ArrayList<String>(Arrays.asList("Chrome 最新版 / macOS")));
        when(mapper.nextSortOrder(WS)).thenReturn(3);
    }

    @Test
    void listRequiresMember() {
        doThrow(new AppException(404, "空间不存在")).when(workspaceService).requireMember("X", WS);
        assertThrows(AppException.class, () -> service.list("X", WS));
        assertEquals(1, service.list(USER, WS).size());
    }

    @Test
    void addCollapsesWhitespaceAndAppends() {
        List<String> result = service.add(USER, WS, "  Safari   最新版 /  macOS \n ");
        assertEquals("Safari 最新版 / macOS", EnvOptionService.cleanName("  Safari   最新版 /  macOS \n "));
        verify(mapper).insert(WS, "Safari 最新版 / macOS", 3, USER);
        assertTrue(result != null);
        verify(workspaceService).requireWriter(USER, WS);
    }

    @Test
    void addExistingIsIdempotent() {
        service.add(USER, WS, "Chrome 最新版 / macOS");
        verify(mapper, never()).insert(anyString(), anyString(), anyInt(), anyString());
    }

    @Test
    void addRejectsEmptyAndOverlongBecomesCut() {
        assertThrows(AppException.class, () -> service.add(USER, WS, "   "));
        StringBuilder longName = new StringBuilder();
        for (int i = 0; i < 200; i++) longName.append("环");
        service.add(USER, WS, longName.toString());
        verify(mapper).insert(eq(WS), eq(longName.substring(0, 120)), anyInt(), eq(USER));
    }

    @Test
    void addRejectsWhenDictionaryFull() {
        List<String> full = new ArrayList<String>();
        for (int i = 0; i < 200; i++) full.add("env-" + i);
        when(mapper.selectNames(WS)).thenReturn(full);
        assertThrows(AppException.class, () -> service.add(USER, WS, "新环境"));
        verify(mapper, never()).insert(anyString(), anyString(), anyInt(), anyString());
    }

    @Test
    void removeRequiresManager() {
        doThrow(new AppException(403, "仅空间主或管理员")).when(workspaceService).requireManager(USER, WS);
        assertThrows(AppException.class, () -> service.remove(USER, WS, "Chrome 最新版 / macOS"));
        verify(mapper, never()).deleteByName(anyString(), anyString());
    }

    @Test
    void removeNormalizesAndDeletes() {
        service.remove(USER, WS, "  Chrome 最新版 / macOS ");
        verify(workspaceService).requireManager(USER, WS);
        verify(mapper).deleteByName(WS, "Chrome 最新版 / macOS");
    }
}
