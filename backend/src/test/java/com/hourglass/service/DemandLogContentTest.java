package com.hourglass.service;

import com.hourglass.dto.DemandSaveRequest;
import com.hourglass.entity.Demand;
import com.hourglass.entity.Requirement;
import com.hourglass.mapper.CategoryMapper;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.ProjectVersionMapper;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TaskMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 需求编辑日志必须带上改前/改后的正文，状态流转日志保持轻量 */
class DemandLogContentTest {

    private final DemandMapper demands = mock(DemandMapper.class);
    private final ProjectVersionMapper versions = mock(ProjectVersionMapper.class);
    private final RequirementMapper reqs = mock(RequirementMapper.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final DemandService service = new DemandService(demands, reqs,
            versions, mock(TaskMapper.class), mock(NotificationEventService.class), mock(RequirementDocMapper.class),
            access, mock(AttachmentService.class),
            mock(com.hourglass.mapper.MailDeliveryMapper.class), mock(com.hourglass.mapper.TestCaseMapper.class),
            mock(CategoryMapper.class), mock(DeliveryScopeLock.class),
            mock(ReleasePermissionService.class), mock(DeletionTraceService.class), mock(NumberSeqService.class),
            mock(DemandWatchService.class));

    @BeforeEach
    void setUp() {
        org.springframework.test.util.ReflectionTestUtils.setField(service, "releases", mock(com.hourglass.mapper.ReleaseMapper.class));
        org.springframework.test.util.ReflectionTestUtils.setField(service, "judgementMapper",
                mock(com.hourglass.mapper.DemandDeliveryJudgementMapper.class));
        org.springframework.test.util.ReflectionTestUtils.setField(service, "caseTaskMapper",
                mock(com.hourglass.mapper.TestCaseTaskMapper.class));
        org.springframework.test.util.ReflectionTestUtils.setField(service, "demandCommentMapper",
                mock(com.hourglass.mapper.DemandCommentMapper.class));
        org.mockito.Mockito.lenient()
                .when(demands.selectDetail(any(), anyString()))
                .thenAnswer(inv -> demands.selectById(inv.getArgument(1)));
        when(demands.update(any(Demand.class))).thenReturn(1);
        org.mockito.Mockito.lenient()
                .when(access.canWrite(anyString(), anyString(), anyString())).thenReturn(true);
    }

    @Test
    void updateLogsBeforeAndAfterContent() {
        Demand d = demand("review");
        when(demands.selectById("D1")).thenReturn(d);
        when(demands.selectByIdForUpdate("W1", "D1")).thenReturn(d);
        Requirement project = new Requirement();
        project.setId("R1");
        project.setWorkspaceId("W1");
        when(reqs.selectById("R1")).thenReturn(project);
        DemandSaveRequest req = new DemandSaveRequest();
        req.setReqId("R1");
        req.setTitle("Demand2");
        req.setDescription("<p>new desc</p>");
        req.setAcceptText("new accept");
        req.setRevision(0L);

        service.update("admin", "W1", "D1", req);

        ArgumentCaptor<String> json = ArgumentCaptor.forClass(String.class);
        verify(demands).insertChangeLog(eq("W1"), eq("D1"), eq("update"), any(), eq("admin"), json.capture());
        assertTrue(json.getValue().contains("\"description\":\"old desc\""), json.getValue());
        assertTrue(json.getValue().contains("<p>new desc</p>"), json.getValue());
        assertTrue(json.getValue().contains("\"acceptText\":\"old accept\""), json.getValue());
        assertTrue(json.getValue().contains("\"acceptText\":\"new accept\""), json.getValue());
        assertTrue(json.getValue().contains("\"title\":\"Demand\""), json.getValue());
        assertTrue(json.getValue().contains("\"title\":\"Demand2\""), json.getValue());
    }

    @Test
    void statusActionLogStaysLight() {
        Demand d = demand("review");
        when(demands.selectById("D1")).thenReturn(d);
        when(demands.selectByIdForUpdate("W1", "D1")).thenReturn(d);

        service.pass("admin", "W1", "D1", null);

        ArgumentCaptor<String> json = ArgumentCaptor.forClass(String.class);
        verify(demands).insertChangeLog(eq("W1"), eq("D1"), eq("pass"), any(), eq("admin"), json.capture());
        assertFalse(json.getValue().contains("\"description\""), json.getValue());
        assertFalse(json.getValue().contains("\"acceptText\""), json.getValue());
    }

    private Demand demand(String status) {
        Demand d = new Demand();
        d.setId("D1");
        d.setWorkspaceId("W1");
        d.setReqId("R1");
        d.setTitle("Demand");
        d.setDescription("old desc");
        d.setAcceptText("old accept");
        d.setCreatedBy("U-submit");
        d.setStatus(status);
        return d;
    }
}
