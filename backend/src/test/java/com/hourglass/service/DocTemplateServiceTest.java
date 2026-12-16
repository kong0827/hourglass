package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.DocTemplateSaveRequest;
import com.hourglass.dto.DocTemplateView;
import com.hourglass.entity.DocTemplate;
import com.hourglass.mapper.DocTemplateMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

public class DocTemplateServiceTest {

    private DocTemplateMapper mapper;
    private ProjectAccessService access;
    private DocTemplateService service;

    @BeforeEach
    void setUp() {
        mapper = mock(DocTemplateMapper.class);
        access = mock(ProjectAccessService.class);
        when(access.roleOf("W1", "U1")).thenReturn("owner");
        service = new DocTemplateService(mapper, access);
    }

    private DocTemplate custom(String id, String name) {
        DocTemplate t = new DocTemplate();
        t.setId(id);
        t.setWorkspaceId("W1");
        t.setName(name);
        t.setDocType("requirement");
        t.setFormat("markdown");
        t.setContent("# 旧内容");
        t.setCreatedBy("U1");
        return t;
    }

    @Test
    void listMarksBuiltinsReadOnlyAndCustomEditable() {
        List<DocTemplate> rows = new ArrayList<DocTemplate>();
        rows.add(custom("DT1", "团队模板"));
        when(mapper.selectByWorkspace("W1")).thenReturn(rows);

        List<DocTemplateView> list = service.list("W1", "U1");

        DocTemplateView builtin = list.get(0);
        assertTrue(builtin.isBuiltin());
        assertFalse(builtin.isEditable());
        assertFalse(builtin.isDeletable());

        DocTemplateView own = list.get(list.size() - 1);
        assertEquals("DT1", own.getId());
        assertTrue(own.isEditable());
        assertTrue(own.isDeletable());
    }

    @Test
    void updatePersistsNewContentAndRejectsDuplicateName() {
        when(mapper.selectById("DT1")).thenReturn(custom("DT1", "旧名字"));
        when(mapper.selectByName("W1", "新名字")).thenReturn(custom("DT2", "新名字"));

        DocTemplateSaveRequest dup = new DocTemplateSaveRequest();
        dup.setName("新名字");
        dup.setFormat("markdown");
        dup.setContent("# 新");
        AppException e = assertThrows(AppException.class, () -> service.update("U1", "W1", "DT1", dup));
        assertEquals(400, e.getCode());
        verify(mapper, never()).update(any(DocTemplate.class));

        when(mapper.selectByName("W1", "改过的模板")).thenReturn(null);
        DocTemplateSaveRequest ok = new DocTemplateSaveRequest();
        ok.setName("改过的模板");
        ok.setDocType("technical");
        ok.setFormat("markdown");
        ok.setContent("# 新内容");
        DocTemplateView view = service.update("U1", "W1", "DT1", ok);

        assertEquals("改过的模板", view.getName());
        assertTrue(view.isEditable());
        verify(mapper).update(any(DocTemplate.class));
    }

    @Test
    void updateRejectsBuiltinAndOtherWorkspace() {
        DocTemplateSaveRequest req = new DocTemplateSaveRequest();
        req.setName("x");
        req.setContent("x");
        assertThrows(AppException.class, () -> service.update("U1", "W1", "builtin:requirement", req));

        DocTemplate other = custom("DT9", "别人的");
        other.setWorkspaceId("W2");
        when(mapper.selectById("DT9")).thenReturn(other);
        assertThrows(AppException.class, () -> service.update("U1", "W1", "DT9", req));
        verify(mapper, never()).update(any(DocTemplate.class));
    }

    @Test
    void listIncludesExpandedBuiltinsWithDocTypes() {
        when(mapper.selectByWorkspace("W1")).thenReturn(new ArrayList<DocTemplate>());

        List<DocTemplateView> list = service.list("W1", "U1");

        assertEquals(8, list.size());
        java.util.Map<String, DocTemplateView> byId = new java.util.LinkedHashMap<String, DocTemplateView>();
        for (DocTemplateView v : list) byId.put(v.getId(), v);
        assertEquals("需求文档", byId.get("builtin:requirement").getName());
        assertEquals("requirement", byId.get("builtin:requirement").getDocType());
        assertEquals("technical", byId.get("builtin:technical").getDocType());
        assertEquals("acceptance", byId.get("builtin:acceptance").getDocType());
        assertEquals("other", byId.get("builtin:decision").getDocType());
        assertEquals("other", byId.get("builtin:retro").getDocType());
        assertEquals("会议纪要", byId.get("builtin:meeting").getName());
        assertEquals("other", byId.get("builtin:meeting").getDocType());
        assertTrue(byId.get("builtin:meeting").getContent().contains("待办事项"));
        assertEquals("接口文档", byId.get("builtin:api").getName());
        assertTrue(byId.get("builtin:api").getContent().contains("接口列表"));
        assertEquals("上线检查单", byId.get("builtin:release").getName());
        assertTrue(byId.get("builtin:release").getContent().contains("[ ]"));
    }

    @Test
    void memberCannotUpdate() {
        when(access.roleOf("W1", "U2")).thenReturn("member");
        DocTemplateSaveRequest req = new DocTemplateSaveRequest();
        req.setName("x");
        req.setContent("x");
        AppException e = assertThrows(AppException.class,
                () -> service.update("U2", "W1", "DT1", req));
        assertEquals(403, e.getCode());
        verify(mapper, never()).update(any(DocTemplate.class));
    }
}
