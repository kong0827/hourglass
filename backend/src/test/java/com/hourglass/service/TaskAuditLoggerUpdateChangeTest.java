package com.hourglass.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AuditSourceContext;
import com.hourglass.entity.Task;
import com.hourglass.entity.TaskLog;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TaskLogMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.Arrays;
import java.util.Collections;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

/** 编辑保存的结构化前后值与写入来源：普通字段不截断，AI 写入可区分。 */
class TaskAuditLoggerUpdateChangeTest {

    private TaskLogMapper logMapper;
    private TaskAuditLogger audit;

    @BeforeEach
    void setUp() {
        logMapper = mock(TaskLogMapper.class);
        audit = new TaskAuditLogger(logMapper, mock(RequirementMapper.class),
                mock(WorkspaceMetaCache.class), new ObjectMapper());
    }

    @Test
    void updateWritesFullBeforeAfterAndDefaultsToUser() throws Exception {
        Task old = task("旧标题", "旧描述", "P3");
        Task now = task("新标题", "新描述", "P2");

        boolean written = audit.logUpdateChange("U1", "W1", "T1", "更新任务",
                old, now, Collections.<String>emptyList(), Arrays.asList("后端", "支付"));

        assertTrue(written);
        ArgumentCaptor<TaskLog> captor = ArgumentCaptor.forClass(TaskLog.class);
        verify(logMapper).insert(captor.capture());
        TaskLog log = captor.getValue();
        assertEquals("update", log.getAction());
        assertEquals("user", log.getActorType());

        JsonNode data = new ObjectMapper().readTree(log.getChangeData());
        assertEquals("旧标题", data.path("before").path("title").asText());
        assertEquals("新标题", data.path("after").path("title").asText());
        assertEquals("旧描述", data.path("before").path("description").asText());
        assertEquals("P3", data.path("before").path("priority").asText());
        assertEquals("P2", data.path("after").path("priority").asText());
        assertEquals("后端", data.path("after").path("tags").get(0).asText());
        assertEquals("支付", data.path("after").path("tags").get(1).asText());
    }

    @Test
    void aiContextMarksLogAsAi() {
        String previous = AuditSourceContext.enter(AuditSourceContext.AI);
        try {
            assertTrue(audit.logUpdateChange("U1", "W1", "T1", "AI 更新",
                    task("标题", "旧", "P2"), task("标题", "新", "P2"),
                    Collections.<String>emptyList(), Collections.<String>emptyList()));
        } finally {
            AuditSourceContext.exit(previous);
        }
        ArgumentCaptor<TaskLog> captor = ArgumentCaptor.forClass(TaskLog.class);
        verify(logMapper).insert(captor.capture());
        assertEquals("ai", captor.getValue().getActorType());
    }

    private static Task task(String title, String description, String priority) {
        Task t = new Task();
        t.setTitle(title);
        t.setDescription(description);
        t.setPriority(priority);
        return t;
    }
}
