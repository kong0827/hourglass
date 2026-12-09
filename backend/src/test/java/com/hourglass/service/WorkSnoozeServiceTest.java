package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.WorkSnoozeCreateRequest;
import com.hourglass.dto.WorkSnoozeRow;
import com.hourglass.entity.WorkSnooze;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.WorkSnoozeMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class WorkSnoozeServiceTest {

    private static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");

    private final WorkSnoozeMapper mapper = mock(WorkSnoozeMapper.class);
    private final WorkspaceMemberMapper members = mock(WorkspaceMemberMapper.class);
    private final WorkSnoozeService service = new WorkSnoozeService(mapper, members);

    private static String later(int minutes) {
        return LocalDateTime.now(ZONE).plusMinutes(minutes)
                .format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm"));
    }

    private static WorkSnoozeCreateRequest request(String type, String objectId) {
        WorkSnoozeCreateRequest req = new WorkSnoozeCreateRequest();
        req.setObjectType(type);
        req.setObjectId(objectId);
        req.setUntil(later(60));
        req.setObjectTitle("补完发布检查清单");
        req.setProjectName("沙漏");
        return req;
    }

    @Test
    void activeCleansExpiredThenReadsCurrentWorkspace() {
        WorkSnoozeRow row = new WorkSnoozeRow();
        row.setId("s1");
        when(mapper.selectActive(eq("u1"), eq("w1"), any(LocalDateTime.class)))
                .thenReturn(Collections.singletonList(row));

        List<WorkSnoozeRow> rows = service.active("w1", "u1");

        verify(mapper).deleteExpired(eq("u1"), any(LocalDateTime.class));
        assertEquals(1, rows.size());
        assertEquals("s1", rows.get(0).getId());
    }

    @Test
    void activeReturnsEmptyListWhenMapperReturnsNull() {
        when(mapper.selectActive(any(), any(), any())).thenReturn(null);
        assertEquals(0, service.active("w1", "u1").size());
    }

    @Test
    void crossWorkspaceTaskUsesRowWorkspaceAndMembership() {
        WorkSnoozeCreateRequest req = request("task", "t1");
        req.setWorkspaceId("w-other");
        when(members.selectMember("w-other", "u1")).thenReturn(new WorkspaceMember());
        when(mapper.selectOne("w-other", "u1", "task", "t1")).thenAnswer(inv -> {
            WorkSnooze saved = new WorkSnooze();
            saved.setId("s1");
            saved.setWorkspaceId("w-other");
            saved.setObjectType("task");
            saved.setObjectId("t1");
            saved.setObjectTitle("补完发布检查清单");
            saved.setProjectName("沙漏");
            saved.setSnoozeUntil(LocalDateTime.now(ZONE).plusHours(1));
            return saved;
        });

        WorkSnoozeRow row = service.create("w-current", "u1", req);

        verify(mapper).upsert(any(WorkSnooze.class));
        assertEquals("w-other", row.getWorkspaceId());
        assertEquals("补完发布检查清单", row.getObjectTitle());
    }

    @Test
    void demandFallsBackToCurrentWorkspace() {
        WorkSnoozeCreateRequest req = request("demand", "d1");
        req.setWorkspaceId("w-other");
        when(members.selectMember("w-current", "u1")).thenReturn(new WorkspaceMember());
        when(mapper.selectOne("w-current", "u1", "demand", "d1")).thenAnswer(inv -> {
            WorkSnooze saved = new WorkSnooze();
            saved.setId("s2");
            saved.setWorkspaceId("w-current");
            saved.setObjectType("demand");
            saved.setObjectId("d1");
            saved.setObjectTitle("补完发布检查清单");
            saved.setSnoozeUntil(LocalDateTime.now(ZONE).plusHours(1));
            return saved;
        });

        WorkSnoozeRow row = service.create("w-current", "u1", req);

        verify(members).selectMember("w-current", "u1");
        assertEquals("w-current", row.getWorkspaceId());
    }

    @Test
    void unknownTypeRejected() {
        WorkSnoozeCreateRequest req = request("bug", "x1");
        AppException ex = assertThrows(AppException.class, () -> service.create("w1", "u1", req));
        assertEquals(400, ex.getCode());
    }

    @Test
    void missingObjectIdRejected() {
        WorkSnoozeCreateRequest req = request("task", null);
        assertEquals(400, assertThrows(AppException.class,
                () -> service.create("w1", "u1", req)).getCode());
    }

    @Test
    void nonMemberRejected() {
        when(members.selectMember("w-other", "u1")).thenReturn(null);
        WorkSnoozeCreateRequest req = request("task", "t1");
        req.setWorkspaceId("w-other");
        assertEquals(400, assertThrows(AppException.class,
                () -> service.create("w-current", "u1", req)).getCode());
    }

    @Test
    void pastUntilRejected() {
        when(members.selectMember("w1", "u1")).thenReturn(new WorkspaceMember());
        WorkSnoozeCreateRequest req = request("demand", "d1");
        req.setUntil(LocalDateTime.now(ZONE).minusMinutes(5)
                .format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")));
        assertEquals(400, assertThrows(AppException.class,
                () -> service.create("w1", "u1", req)).getCode());
    }

    @Test
    void untilTooFarRejected() {
        when(members.selectMember("w1", "u1")).thenReturn(new WorkspaceMember());
        WorkSnoozeCreateRequest req = request("demand", "d1");
        req.setUntil(LocalDateTime.now(ZONE).plusDays(91)
                .format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")));
        assertEquals(400, assertThrows(AppException.class,
                () -> service.create("w1", "u1", req)).getCode());
    }

    @Test
    void malformedUntilRejected() {
        when(members.selectMember("w1", "u1")).thenReturn(new WorkspaceMember());
        WorkSnoozeCreateRequest req = request("demand", "d1");
        req.setUntil("明天下午");
        assertEquals(400, assertThrows(AppException.class,
                () -> service.create("w1", "u1", req)).getCode());
    }

    @Test
    void restoreDeletesOnlyOwnRow() {
        service.restore("u1", "s1");
        verify(mapper).deleteById("s1", "u1");
    }

    @Test
    void restoreRequiresId() {
        assertEquals(400, assertThrows(AppException.class, () -> service.restore("u1", " ")).getCode());
    }

    @Test
    void duplicateSnoozeUpdatesUntilThroughUpsert() {
        when(members.selectMember("w1", "u1")).thenReturn(new WorkspaceMember());
        WorkSnoozeCreateRequest req = request("test_plan", "p1");
        when(mapper.selectOne("w1", "u1", "test_plan", "p1")).thenAnswer(inv -> {
            WorkSnooze saved = new WorkSnooze();
            saved.setId("s3");
            saved.setWorkspaceId("w1");
            saved.setObjectType("test_plan");
            saved.setObjectId("p1");
            saved.setSnoozeUntil(LocalDateTime.now(ZONE).plusHours(2));
            return saved;
        });

        service.create("w1", "u1", req);

        verify(mapper).upsert(any(WorkSnooze.class));
    }
}
