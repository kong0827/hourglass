package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.DocTabSettingsDto;
import com.hourglass.mapper.WorkspaceMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class DocTabSettingServiceTest {

    private static final String WS = "W1";
    private static final String OWNER = "u-owner";
    private static final String MEMBER = "u-member";

    private WorkspaceMapper mapper;
    private ProjectAccessService projectAccess;
    private DocTabSettingService service;

    @BeforeEach
    void setUp() {
        mapper = mock(WorkspaceMapper.class);
        projectAccess = mock(ProjectAccessService.class);
        when(projectAccess.roleOf(WS, OWNER)).thenReturn("owner");
        when(projectAccess.roleOf(WS, MEMBER)).thenReturn("member");
        service = new DocTabSettingService(mapper, projectAccess);
    }

    @Test
    void unconfiguredSpaceShowsNewReadingByDefaultAndHidesOldReading() {
        when(mapper.selectDocTabs(WS)).thenReturn(null);
        DocTabSettingsDto view = service.view(OWNER, WS);
        assertEquals(7, view.getTabs().size());
        assertEquals("read", view.getTabs().get(0).getKey());
        assertEquals("老阅读", view.getTabs().get(0).getLabel());
        assertFalse(view.getTabs().get(0).getVisible());
        assertEquals("newread", view.getTabs().get(1).getKey());
        assertEquals("阅读", view.getTabs().get(1).getLabel());
        assertTrue(view.getTabs().get(1).getVisible());
        assertTrue(view.getCanManage());
        assertEquals(Integer.valueOf(8), view.getMaxLabelLength());
    }

    @Test
    void memberSeesReadOnlyFlag() {
        when(mapper.selectDocTabs(WS)).thenReturn(null);
        assertFalse(service.view(MEMBER, WS).getCanManage());
        AppException ex = assertThrows(AppException.class, () -> service.save(MEMBER, WS, rows()));
        assertEquals(403, ex.getCode());
    }

    @Test
    void atLeastOneTabMustStayVisible() {
        List<DocTabSettingsDto.Tab> rows = rows();
        for (DocTabSettingsDto.Tab row : rows) {
            row.setVisible(false);
        }
        AppException ex = assertThrows(AppException.class, () -> service.save(OWNER, WS, rows));
        assertEquals(400, ex.getCode());
        assertTrue(ex.getMessage().contains("至少"));
    }

    @Test
    void oneReadingTabMustStayVisible() {
        List<DocTabSettingsDto.Tab> rows = rows();
        for (DocTabSettingsDto.Tab row : rows) {
            if ("read".equals(row.getKey()) || "newread".equals(row.getKey())) {
                row.setVisible(false);
            }
        }
        AppException ex = assertThrows(AppException.class, () -> service.save(OWNER, WS, rows));
        assertEquals(400, ex.getCode());
        assertTrue(ex.getMessage().contains("阅读"));
    }

    @Test
    void savePersistsLabelsAndVisibility() {
        when(mapper.selectDocTabs(WS)).thenReturn(null);
        List<DocTabSettingsDto.Tab> rows = rows();
        for (DocTabSettingsDto.Tab row : rows) {
            if ("kanban".equals(row.getKey())) {
                row.setLabel("  泳道  ");
                row.setVisible(false);
            }
        }
        service.save(OWNER, WS, rows);
        ArgumentCaptor<String> json = ArgumentCaptor.forClass(String.class);
        verify(mapper).updateDocTabs(eq(WS), json.capture());
        assertTrue(json.getValue().contains("\"key\":\"kanban\""));
        assertTrue(json.getValue().contains("\"label\":\"泳道\""));
        assertTrue(json.getValue().contains("\"visible\":false"));
    }

    @Test
    void corruptJsonFallsBackToDefaults() {
        when(mapper.selectDocTabs(WS)).thenReturn("{not-json");
        DocTabSettingsDto view = service.view(OWNER, WS);
        assertEquals(7, view.getTabs().size());
        assertTrue(view.getTabs().get(3).getVisible());
        assertEquals("看板", view.getTabs().get(3).getLabel());
    }

    @Test
    void storedRowsMergeWithDefaultsAndNormalizeLongLabels() {
        when(mapper.selectDocTabs(WS)).thenReturn(
                "{\"tabs\":[{\"key\":\"kanban\",\"label\":\"一二三四五六七八九十\",\"visible\":false}]}");
        DocTabSettingsDto view = service.view(OWNER, WS);
        DocTabSettingsDto.Tab kanban = view.getTabs().get(3);
        assertEquals("kanban", kanban.getKey());
        assertEquals("一二三四五六七八", kanban.getLabel());
        assertFalse(kanban.getVisible());
        assertFalse(view.getTabs().get(0).getVisible());
    }

    @Test
    void storedLegacyLabelsUpgradeToNewDefaults() {
        when(mapper.selectDocTabs(WS)).thenReturn(
                "{\"tabs\":[{\"key\":\"read\",\"label\":\"阅读\",\"visible\":true},"
                        + "{\"key\":\"newread\",\"label\":\"新阅读\",\"visible\":true}]}");
        DocTabSettingsDto view = service.view(OWNER, WS);
        assertEquals("老阅读", view.getTabs().get(0).getLabel());
        assertEquals("阅读", view.getTabs().get(1).getLabel());
        assertTrue(view.getTabs().get(0).getVisible());
    }

    @Test
    void resetClearsStoredJson() {
        when(mapper.selectDocTabs(WS)).thenReturn(null);
        service.reset(OWNER, WS);
        verify(mapper).updateDocTabs(WS, null);
    }

    @Test
    void invalidKeyIsRejected() {
        List<DocTabSettingsDto.Tab> rows = rows();
        DocTabSettingsDto.Tab extra = new DocTabSettingsDto.Tab();
        extra.setKey("hack");
        extra.setVisible(true);
        rows.add(extra);
        AppException ex = assertThrows(AppException.class, () -> service.save(OWNER, WS, rows));
        assertEquals(400, ex.getCode());
    }

    @Test
    void unknownStoredKeysAreIgnored() {
        when(mapper.selectDocTabs(WS)).thenReturn(
                "{\"tabs\":[{\"key\":\"hack\",\"label\":\"x\",\"visible\":false}]}");
        assertEquals(7, service.view(OWNER, WS).getTabs().size());
    }

    private List<DocTabSettingsDto.Tab> rows() {
        List<DocTabSettingsDto.Tab> rows = new ArrayList<DocTabSettingsDto.Tab>();
        for (String key : DocTabSettingService.defaultKeys()) {
            DocTabSettingsDto.Tab row = new DocTabSettingsDto.Tab();
            row.setKey(key);
            row.setVisible(true);
            rows.add(row);
        }
        return rows;
    }
}
