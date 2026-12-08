package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.DemandReorderRequest;
import com.hourglass.entity.Demand;
import com.hourglass.mapper.CategoryMapper;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.MailDeliveryMapper;
import com.hourglass.mapper.ProjectVersionMapper;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.TestCaseMapper;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;

import java.util.Arrays;
import java.util.Collections;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class DemandReorderTest {

    private final DemandMapper demands = mock(DemandMapper.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final DemandService service = new DemandService(demands, mock(RequirementMapper.class),
            mock(ProjectVersionMapper.class), mock(TaskMapper.class),
            mock(NotificationEventService.class), mock(RequirementDocMapper.class),
            access, mock(AttachmentService.class),
            mock(MailDeliveryMapper.class), mock(TestCaseMapper.class),
            mock(CategoryMapper.class), mock(DeliveryScopeLock.class),
            mock(ReleasePermissionService.class), mock(DeletionTraceService.class), mock(NumberSeqService.class),
            mock(DemandWatchService.class));

    @Test
    void writesRanksInSubmittedOrder() {
        when(demands.selectById("D1")).thenReturn(demand("D1", "pass", "R1"));
        when(demands.selectById("D2")).thenReturn(demand("D2", "pass", "R1"));
        when(demands.selectById("D3")).thenReturn(demand("D3", "pass", "R2"));

        service.reorder("U1", "W1", request("pass", "D3", "D1", "D2"));

        InOrder order = inOrder(demands);
        order.verify(demands).updateSortRank("W1", "D3", 1);
        order.verify(demands).updateSortRank("W1", "D1", 2);
        order.verify(demands).updateSortRank("W1", "D2", 3);
        verify(access, org.mockito.Mockito.times(2)).assertView("W1", "U1", "R1");
        verify(access).assertWrite("W1", "U1", "R2");
    }

    @Test
    void rejectsDemandFromAnotherStatus() {
        when(demands.selectById("D1")).thenReturn(demand("D1", "pass", "R1"));
        when(demands.selectById("D2")).thenReturn(demand("D2", "review", "R1"));

        assertThrows(AppException.class, () -> service.reorder("U1", "W1", request("pass", "D1", "D2")));
        verify(demands, never()).updateSortRank(anyString(), anyString(), org.mockito.ArgumentMatchers.anyInt());
    }

    @Test
    void skipsDuplicatesAndBlankIds() {
        when(demands.selectById("D1")).thenReturn(demand("D1", "plan", "R1"));
        DemandReorderRequest req = new DemandReorderRequest();
        req.setStatus("plan");
        req.setIds(Arrays.asList("D1", " ", "D1", null));

        service.reorder("U1", "W1", req);

        verify(demands).updateSortRank("W1", "D1", 1);
    }

    @Test
    void rejectsUnknownStatusOrEmptyList() {
        assertThrows(AppException.class, () -> service.reorder("U1", "W1", request("nope", "D1")));
        DemandReorderRequest empty = new DemandReorderRequest();
        empty.setStatus("pass");
        empty.setIds(Collections.<String>emptyList());
        assertThrows(AppException.class, () -> service.reorder("U1", "W1", empty));
    }

    private DemandReorderRequest request(String status, String... ids) {
        DemandReorderRequest req = new DemandReorderRequest();
        req.setStatus(status);
        req.setIds(Arrays.asList(ids));
        return req;
    }

    private Demand demand(String id, String status, String reqId) {
        Demand d = new Demand();
        d.setId(id);
        d.setWorkspaceId("W1");
        d.setStatus(status);
        d.setReqId(reqId);
        return d;
    }
}
