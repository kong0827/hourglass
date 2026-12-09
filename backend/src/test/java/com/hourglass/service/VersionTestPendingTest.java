package com.hourglass.service;

import com.hourglass.dto.MyTestSubmissionRow;
import com.hourglass.entity.ProjectVersion;
import com.hourglass.mapper.AppNotificationMapper;
import com.hourglass.mapper.ProjectVersionMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.TestPlanMapper;
import com.hourglass.mapper.VersionProjectMapper;
import com.hourglass.mapper.VersionTaskMapper;
import com.hourglass.mapper.VersionTestSubmissionMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class VersionTestPendingTest {

    private static final String WS = "W1";
    private static final String USER = "U1";

    private final VersionTestSubmissionMapper submissions = mock(VersionTestSubmissionMapper.class);
    private final ProjectVersionMapper versionMapper = mock(ProjectVersionMapper.class);
    private final ProjectVersionService versionService = mock(ProjectVersionService.class);
    private final VersionTestService service = new VersionTestService(submissions, versionMapper,
            mock(ProjectAccessService.class), mock(WorkspaceMemberMapper.class), mock(TaskMapper.class),
            mock(TestPlanMapper.class), mock(VersionProjectMapper.class), mock(VersionTaskMapper.class),
            mock(NumberSeqService.class), mock(NotificationEventService.class), mock(AppNotificationMapper.class),
            mock(AuditService.class), mock(VersionReleaseService.class), versionService);

    @Test
    void filtersInvisibleVersionsBeforePaging() {
        MyTestSubmissionRow visible = row("S1", "V1");
        MyTestSubmissionRow hidden = row("S2", "V2");
        MyTestSubmissionRow missing = row("S3", "V3");
        when(submissions.selectMyPending(eq(WS), eq(USER), any(Integer.class)))
                .thenReturn(Arrays.asList(visible, hidden, missing));
        when(versionMapper.selectById("V1")).thenReturn(version("V1"));
        when(versionMapper.selectById("V2")).thenReturn(version("V2"));
        when(versionMapper.selectById("V3")).thenReturn(null);
        when(versionService.canViewVersion(eq(WS), eq(USER), any(ProjectVersion.class)))
                .thenAnswer(inv -> "V1".equals(((ProjectVersion) inv.getArgument(2)).getId()));

        Map<String, Object> page = service.myPending(USER, WS, 0, 20);

        assertEquals(1, page.get("total"));
        assertEquals(1, ((List<?>) page.get("items")).size());
        assertEquals("S1", ((MyTestSubmissionRow) ((List<?>) page.get("items")).get(0)).getSubmissionId());
        assertFalse((Boolean) page.get("hasMore"));
        assertEquals(1, service.countMyPending(USER, WS));
    }

    @Test
    void pagesVisibleRowsInQueryOrder() {
        MyTestSubmissionRow first = row("S1", "V1");
        MyTestSubmissionRow second = row("S2", "V1");
        when(submissions.selectMyPending(eq(WS), eq(USER), any(Integer.class)))
                .thenReturn(Arrays.asList(first, second));
        when(versionMapper.selectById("V1")).thenReturn(version("V1"));
        when(versionService.canViewVersion(eq(WS), eq(USER), any(ProjectVersion.class))).thenReturn(true);

        Map<String, Object> page = service.myPending(USER, WS, 1, 1);

        assertEquals(2, page.get("total"));
        assertEquals("S2", ((MyTestSubmissionRow) ((List<?>) page.get("items")).get(0)).getSubmissionId());
        assertFalse((Boolean) page.get("hasMore"));
    }

    private static MyTestSubmissionRow row(String id, String versionId) {
        MyTestSubmissionRow row = new MyTestSubmissionRow();
        row.setSubmissionId(id);
        row.setVersionId(versionId);
        return row;
    }

    private static ProjectVersion version(String id) {
        ProjectVersion version = new ProjectVersion();
        version.setId(id);
        version.setWorkspaceId(WS);
        version.setReqId("P1");
        return version;
    }
}
