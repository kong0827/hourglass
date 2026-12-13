package com.hourglass.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.dto.DemandPage;
import com.hourglass.dto.DemandQuery;
import com.hourglass.entity.ExportTask;
import com.hourglass.mapper.ExportTaskMapper;
import com.hourglass.mapper.RequirementMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.test.util.ReflectionTestUtils;

import java.io.File;
import java.nio.file.Path;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** 导出成功收口：文件名与磁盘路径必须落到各自字段，否则下载按钮会 404。 */
class DemandExportServiceTest {

    private static final String WS = "W1";
    private static final String USER = "U1";

    private final ExportTaskMapper taskMapper = mock(ExportTaskMapper.class);
    private final DemandService demandService = mock(DemandService.class);

    @TempDir
    Path tempDir;

    @Test
    void successPersistsFileNameAndReadablePath() throws Exception {
        AtomicReference<ExportTask> state = new AtomicReference<ExportTask>();
        when(taskMapper.insert(any(ExportTask.class))).thenAnswer(inv -> {
            state.set(inv.getArgument(0));
            return 1;
        });
        when(taskMapper.selectById(anyString(), anyString())).thenAnswer(inv -> state.get());
        when(taskMapper.selectByIdGlobal(anyString())).thenAnswer(inv -> state.get());
        when(taskMapper.markRunning(anyString())).thenReturn(1);
        when(taskMapper.statusOf(anyString())).thenReturn(ExportTask.STATUS_RUNNING);
        when(taskMapper.finish(anyString(), anyString(), anyInt(), any(), any(), any())).thenAnswer(inv -> {
            ExportTask t = state.get();
            t.setStatus(inv.getArgument(1));
            t.setFileName(inv.getArgument(3));
            t.setFilePath(inv.getArgument(4));
            return 1;
        });
        DemandPage empty = new DemandPage();
        when(demandService.page(anyString(), anyString(), any(DemandQuery.class))).thenReturn(empty);

        DemandExportService service = new DemandExportService(demandService, taskMapper,
                mock(RequirementMapper.class), mock(NotificationEventService.class), new ObjectMapper());
        ReflectionTestUtils.setField(service, "exportDir", tempDir.toString());

        ExportTask created = service.start(USER, WS, new DemandQuery());
        long deadline = System.currentTimeMillis() + 3000;
        while(!ExportTask.STATUS_SUCCESS.equals(state.get().getStatus())
                && System.currentTimeMillis() < deadline) {
            Thread.sleep(20);
        }

        assertEquals(ExportTask.STATUS_SUCCESS, state.get().getStatus());
        assertEquals("需求池导出-" , state.get().getFileName().substring(0, 6));
        assertTrue(state.get().getFileName().endsWith(".csv"), state.get().getFileName());
        assertTrue(state.get().getFilePath().endsWith(created.getId() + ".csv"), state.get().getFilePath());
        assertTrue(new File(state.get().getFilePath()).isFile(), "导出文件应真实存在");
    }
}
