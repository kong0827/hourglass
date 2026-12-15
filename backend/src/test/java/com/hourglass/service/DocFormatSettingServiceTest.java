package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.DocFormatSettingsDto;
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
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class DocFormatSettingServiceTest {

    private static final String WS = "W1";
    private static final String OWNER = "u-owner";
    private static final String MEMBER = "u-member";

    private WorkspaceMapper mapper;
    private ProjectAccessService projectAccess;
    private DocFormatSettingService service;

    @BeforeEach
    void setUp() {
        mapper = mock(WorkspaceMapper.class);
        projectAccess = mock(ProjectAccessService.class);
        when(projectAccess.roleOf(WS, OWNER)).thenReturn("owner");
        when(projectAccess.roleOf(WS, MEMBER)).thenReturn("member");
        service = new DocFormatSettingService(mapper, projectAccess);
    }

    @Test
    void unconfiguredSpaceDefaultsMarkdownAndSheetOnUniverOff() {
        when(mapper.selectDocFormats(WS)).thenReturn(null);
        DocFormatSettingsDto view = service.view(OWNER, WS);
        assertEquals(3, view.getFormats().size());
        assertEquals("markdown", view.getFormats().get(0).getKey());
        assertEquals(DocFormatSettingService.defaultLabel("markdown"), view.getFormats().get(0).getLabel());
        assertTrue(view.getFormats().get(0).getEnabled());
        assertEquals("sheet", view.getFormats().get(1).getKey());
        assertTrue(view.getFormats().get(1).getEnabled());
        assertEquals("univer", view.getFormats().get(2).getKey());
        assertFalse(view.getFormats().get(2).getEnabled());
        assertTrue(view.getCanManage());
    }

    @Test
    void memberSeesReadOnlyAndCannotSave() {
        when(mapper.selectDocFormats(WS)).thenReturn(null);
        assertFalse(service.view(MEMBER, WS).getCanManage());
        AppException ex = assertThrows(AppException.class, () -> service.save(MEMBER, WS, rows()));
        assertEquals(403, ex.getCode());
    }

    @Test
    void atLeastOneFormatMustStayEnabled() {
        List<DocFormatSettingsDto.Format> rows = rows();
        for (DocFormatSettingsDto.Format row : rows) {
            row.setEnabled(false);
        }
        AppException ex = assertThrows(AppException.class, () -> service.save(OWNER, WS, rows));
        assertEquals(400, ex.getCode());
        assertTrue(ex.getMessage().contains("至少"));
    }

    @Test
    void savePersistsEnabledFlags() {
        when(mapper.selectDocFormats(WS)).thenReturn(null);
        List<DocFormatSettingsDto.Format> rows = rows();
        for (DocFormatSettingsDto.Format row : rows) {
            if ("univer".equals(row.getKey())) {
                row.setEnabled(true);
            }
        }
        service.save(OWNER, WS, rows);
        ArgumentCaptor<String> json = ArgumentCaptor.forClass(String.class);
        verify(mapper).updateDocFormats(eq(WS), json.capture());
        assertTrue(json.getValue().contains("\"key\":\"univer\""));
        assertTrue(json.getValue().contains("\"enabled\":true"));
    }

    @Test
    void savePersistsCustomLabels() {
        when(mapper.selectDocFormats(WS)).thenReturn(null);
        List<DocFormatSettingsDto.Format> rows = rows();
        for (DocFormatSettingsDto.Format row : rows) {
            if ("markdown".equals(row.getKey())) {
                row.setLabel(" 方案文档 ");
            }
        }
        service.save(OWNER, WS, rows);
        ArgumentCaptor<String> json = ArgumentCaptor.forClass(String.class);
        verify(mapper).updateDocFormats(eq(WS), json.capture());
        assertTrue(json.getValue().contains("\"label\":\"方案文档\""), json.getValue());
    }

    @Test
    void blankLabelFallsBackToDefaultName() {
        when(mapper.selectDocFormats(WS)).thenReturn(null);
        List<DocFormatSettingsDto.Format> rows = rows();
        for (DocFormatSettingsDto.Format row : rows) {
            if ("markdown".equals(row.getKey())) {
                row.setLabel("   ");
            }
        }
        service.save(OWNER, WS, rows);
        ArgumentCaptor<String> json = ArgumentCaptor.forClass(String.class);
        verify(mapper).updateDocFormats(eq(WS), json.capture());
        assertTrue(json.getValue().contains("\"label\":\"" + DocFormatSettingService.defaultLabel("markdown") + "\""),
                json.getValue());
    }

    @Test
    void tooLongLabelIsRejected() {
        List<DocFormatSettingsDto.Format> rows = rows();
        StringBuilder longName = new StringBuilder();
        for (int i = 0; i < 21; i++) {
            longName.append('文');
        }
        rows.get(0).setLabel(longName.toString());
        AppException ex = assertThrows(AppException.class, () -> service.save(OWNER, WS, rows));
        assertEquals(400, ex.getCode());
    }

    @Test
    void storedLabelsAreUsedWithDefaultsForMissingOnes() {
        when(mapper.selectDocFormats(WS)).thenReturn(
                "{\"formats\":[{\"key\":\"markdown\",\"label\":\"方案文档\",\"enabled\":true}]}");
        DocFormatSettingsDto view = service.view(OWNER, WS);
        assertEquals("方案文档", view.getFormats().get(0).getLabel());
        assertEquals(DocFormatSettingService.defaultLabel("sheet"), view.getFormats().get(1).getLabel());
        assertEquals(DocFormatSettingService.defaultLabel("univer"), view.getFormats().get(2).getLabel());
    }

    @Test
    void storedOverlongLabelIsTruncated() {
        StringBuilder longName = new StringBuilder();
        for (int i = 0; i < 30; i++) {
            longName.append('文');
        }
        when(mapper.selectDocFormats(WS)).thenReturn(
                "{\"formats\":[{\"key\":\"markdown\",\"label\":\"" + longName + "\",\"enabled\":true}]}");
        assertEquals(20, service.view(OWNER, WS).getFormats().get(0).getLabel().length());
    }

    @Test
    void invalidKeyIsRejected() {
        List<DocFormatSettingsDto.Format> rows = rows();
        DocFormatSettingsDto.Format extra = new DocFormatSettingsDto.Format();
        extra.setKey("html");
        extra.setEnabled(true);
        rows.add(extra);
        AppException ex = assertThrows(AppException.class, () -> service.save(OWNER, WS, rows));
        assertEquals(400, ex.getCode());
    }

    @Test
    void corruptJsonFallsBackToDefaults() {
        when(mapper.selectDocFormats(WS)).thenReturn("{not-json");
        DocFormatSettingsDto view = service.view(OWNER, WS);
        assertEquals(3, view.getFormats().size());
        assertTrue(view.getFormats().get(0).getEnabled());
        assertFalse(view.getFormats().get(2).getEnabled());
    }

    @Test
    void storedRowsMergeWithDefaultsAndIgnoreUnknownKeys() {
        when(mapper.selectDocFormats(WS)).thenReturn(
                "{\"formats\":[{\"key\":\"sheet\",\"enabled\":false},"
                        + "{\"key\":\"hack\",\"enabled\":true}]}");
        DocFormatSettingsDto view = service.view(OWNER, WS);
        assertTrue(view.getFormats().get(0).getEnabled());
        assertFalse(view.getFormats().get(1).getEnabled());
        assertFalse(view.getFormats().get(2).getEnabled());
    }

    @Test
    void resetClearsStoredJson() {
        when(mapper.selectDocFormats(WS)).thenReturn(null);
        service.reset(OWNER, WS);
        verify(mapper).updateDocFormats(WS, null);
    }

    private List<DocFormatSettingsDto.Format> rows() {
        List<DocFormatSettingsDto.Format> rows = new ArrayList<DocFormatSettingsDto.Format>();
        for (String key : DocFormatSettingService.defaultKeys()) {
            DocFormatSettingsDto.Format row = new DocFormatSettingsDto.Format();
            row.setKey(key);
            row.setEnabled("univer".equals(key) ? Boolean.FALSE : Boolean.TRUE);
            rows.add(row);
        }
        return rows;
    }
}
