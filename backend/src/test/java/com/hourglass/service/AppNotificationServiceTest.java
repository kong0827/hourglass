package com.hourglass.service;

import com.hourglass.entity.AppNotification;
import com.hourglass.mapper.AppNotificationMapper;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;

import java.io.InputStream;
import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class AppNotificationServiceTest {

    @Test
    void purgeUsesConfiguredRetainDays() {
        AppNotificationMapper mapper = mock(AppNotificationMapper.class);
        AppNotificationService service = new AppNotificationService(mapper);
        ReflectionTestUtils.setField(service, "retainDaysDefault", 7);
        LocalDateTime expected = LocalDateTime.now().minusDays(7);

        service.purgeExpired();

        ArgumentCaptor<LocalDateTime> cutoff = ArgumentCaptor.forClass(LocalDateTime.class);
        verify(mapper).deleteOlderThan(cutoff.capture());
        assertEquals(expected.toLocalDate(), cutoff.getValue().toLocalDate());
    }

    @Test
    void pushResultDistinguishesInsertFromDedupe() {
        AppNotificationMapper mapper = mock(AppNotificationMapper.class);
        AppNotificationService service = new AppNotificationService(mapper);
        when(mapper.countRecent(eq("U1"), eq("T1"), eq("task_remind"), any(LocalDateTime.class))).thenReturn(0);

        assertEquals(AppNotificationService.PushResult.INSERTED,
                service.pushResult("U1", "W1", "task_remind", "提醒", "正文", "T1"));
        verify(mapper).insert(any(AppNotification.class));
    }

    @Test
    void pushResultReportsDedupeWithoutWriting() {
        AppNotificationMapper mapper = mock(AppNotificationMapper.class);
        AppNotificationService service = new AppNotificationService(mapper);
        when(mapper.countRecent(eq("U1"), eq("T1"), eq("task_remind"), any(LocalDateTime.class))).thenReturn(1);

        assertEquals(AppNotificationService.PushResult.DEDUPED,
                service.pushResult("U1", "W1", "task_remind", "提醒", "正文", "T1"));
        verify(mapper, never()).insert(any(AppNotification.class));
    }

    @Test
    void pushResultUsesNoRefWindowForWorkspaceLevelNotices() {
        AppNotificationMapper mapper = mock(AppNotificationMapper.class);
        AppNotificationService service = new AppNotificationService(mapper);
        when(mapper.countRecentNoRef(eq("W1"), eq("U1"), eq("task_due"), any(LocalDateTime.class))).thenReturn(1);

        assertEquals(AppNotificationService.PushResult.DEDUPED,
                service.pushResult("U1", "W1", "task_due", "今日任务汇总", "正文", null));
        verify(mapper, never()).countRecent(anyString(), anyString(), anyString(), any(LocalDateTime.class));
        verify(mapper, never()).insert(any(AppNotification.class));
    }

    @Test
    void pushResultReportsFailureInsteadOfSwallowingIt() {
        AppNotificationMapper mapper = mock(AppNotificationMapper.class);
        AppNotificationService service = new AppNotificationService(mapper);
        when(mapper.countRecent(anyString(), anyString(), anyString(), any(LocalDateTime.class))).thenReturn(0);
        when(mapper.insert(any(AppNotification.class))).thenThrow(new RuntimeException("db down"));

        assertEquals(AppNotificationService.PushResult.FAILED,
                service.pushResult("U1", "W1", "manager_nudge", "催办", "正文", "T1"));
        assertEquals(false, service.push("U1", "W1", "manager_nudge", "催办", "正文", "T1"));
    }

    @Test
    void pushResultTreatsMissingIdentityAsFailure() {
        AppNotificationService service = new AppNotificationService(mock(AppNotificationMapper.class));

        assertEquals(AppNotificationService.PushResult.FAILED,
                service.pushResult(null, "W1", "task_remind", "提醒", "正文", "T1"));
    }

    @Test
    void linkedNotificationStoresTargetProjectAndProjectRefDerivesIt() {
        AppNotificationMapper mapper = mock(AppNotificationMapper.class);
        AppNotificationService service = new AppNotificationService(mapper);

        service.pushImmediate("U1", "W1", "demand_status", "需求有更新", "正文", null, "demand", "D1", "P1");
        ArgumentCaptor<AppNotification> withReq = ArgumentCaptor.forClass(AppNotification.class);
        verify(mapper).insert(withReq.capture());
        assertEquals("P1", withReq.getValue().getReqId());

        service.pushImmediate("U1", "W1", "project_access", "项目可见范围已调整", "正文", null, "project", "P2");
        ArgumentCaptor<AppNotification> projectRef = ArgumentCaptor.forClass(AppNotification.class);
        verify(mapper, org.mockito.Mockito.times(2)).insert(projectRef.capture());
        assertEquals("P2", projectRef.getAllValues().get(1).getReqId(), "项目类深链按 refId 归属项目");
    }

    @Test
    void typeCountsReadsFullServerAggregation() {
        AppNotificationMapper mapper = mock(AppNotificationMapper.class);
        AppNotificationService service = new AppNotificationService(mapper);
        java.util.List<Map<String, Object>> rows = new java.util.ArrayList<Map<String, Object>>();
        Map<String, Object> a = new HashMap<String, Object>();
        a.put("type", "task_remind");
        a.put("cnt", 7L);
        Map<String, Object> b = new HashMap<String, Object>();
        b.put("type", "demand_status");
        b.put("cnt", 2L);
        rows.add(a);
        rows.add(b);
        when(mapper.countByType(eq("U1"), eq("W1"), eq("unread"))).thenReturn(rows);

        Map<String, Integer> counts = service.typeCounts("U1", "W1", "unread");

        assertEquals(Integer.valueOf(7), counts.get("task_remind"));
        assertEquals(Integer.valueOf(2), counts.get("demand_status"));
    }

    @Test
    void docCommentDigestInsertsFirstCommentWithActor() {
        AppNotificationMapper mapper = mock(AppNotificationMapper.class);
        AppNotificationService service = new AppNotificationService(mapper);
        when(mapper.lockDocForCommentDigest("W1", "D1")).thenReturn("D1");
        when(mapper.selectRecentDocCommentDigest(eq("U1"), eq("doc"), eq("D1"), eq("task_comment"),
                any(LocalDateTime.class))).thenReturn(null);

        assertEquals(AppNotificationService.PushResult.INSERTED,
                service.pushDocCommentDigest("U1", "W1", "task_comment", "文档「设计稿」有新评论",
                        "设计稿", "张三", "张三：请看正文", "doc", "D1", "C1", "R1"));

        ArgumentCaptor<AppNotification> captor = ArgumentCaptor.forClass(AppNotification.class);
        verify(mapper).insert(captor.capture());
        assertEquals(Integer.valueOf(1), captor.getValue().getAggCount());
        assertEquals("张三", captor.getValue().getAggActors());
        assertEquals("C1", captor.getValue().getRefSubId());
        assertEquals("R1", captor.getValue().getReqId());
    }

    @Test
    void docCommentDigestMergesRecentCommentIntoSummary() {
        AppNotificationMapper mapper = mock(AppNotificationMapper.class);
        AppNotificationService service = new AppNotificationService(mapper);
        AppNotification recent = new AppNotification();
        recent.setId(9L);
        recent.setAggCount(1);
        recent.setAggActors("张三");
        when(mapper.lockDocForCommentDigest("W1", "D1")).thenReturn("D1");
        when(mapper.updateDocCommentDigest(any(), anyString(), anyString(), anyString(),
                any(), any(), anyInt(), any())).thenReturn(1);
        when(mapper.selectRecentDocCommentDigest(eq("U1"), eq("doc"), eq("D1"), eq("task_comment"),
                any(LocalDateTime.class))).thenReturn(recent);

        assertEquals(AppNotificationService.PushResult.INSERTED,
                service.pushDocCommentDigest("U1", "W1", "task_comment", "文档「设计稿」有新评论",
                        "设计稿", "李四", "李四：补充一点", "doc", "D1", "C2", "R2"));

        ArgumentCaptor<String> title = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<String> body = ArgumentCaptor.forClass(String.class);
        verify(mapper).updateDocCommentDigest(eq(9L), eq("U1"), title.capture(), body.capture(),
                eq("R2"), eq("C2"), eq(2), eq("张三、李四"));
        assertEquals("文档「设计稿」有 2 条新评论", title.getValue());
        assertTrue(body.getValue().contains("张三、李四 评论"), body.getValue());
        assertTrue(body.getValue().contains("最新 李四：补充一点"), body.getValue());
        verify(mapper, never()).insert(any(AppNotification.class));
    }

    @Test
    void docCommentDigestRepeatedActorKeepsPlainSummary() {
        AppNotificationMapper mapper = mock(AppNotificationMapper.class);
        AppNotificationService service = new AppNotificationService(mapper);
        AppNotification recent = new AppNotification();
        recent.setId(9L);
        recent.setAggCount(2);
        recent.setAggActors("张三");
        when(mapper.lockDocForCommentDigest("W1", "D1")).thenReturn("D1");
        when(mapper.updateDocCommentDigest(any(), anyString(), anyString(), anyString(),
                any(), any(), anyInt(), any())).thenReturn(1);
        when(mapper.selectRecentDocCommentDigest(eq("U1"), eq("doc"), eq("D1"), eq("task_comment"),
                any(LocalDateTime.class))).thenReturn(recent);

        service.pushDocCommentDigest("U1", "W1", "task_comment", "文档「设计稿」有新评论",
                "设计稿", "张三", "张三：再补一条", "doc", "D1", "C3", "R1");

        ArgumentCaptor<String> body = ArgumentCaptor.forClass(String.class);
        verify(mapper).updateDocCommentDigest(eq(9L), eq("U1"), anyString(), body.capture(),
                eq("R1"), eq("C3"), eq(3), eq("张三"));
        assertTrue(body.getValue().contains("张三 评论"), body.getValue());
        assertFalse(body.getValue().contains("等"), body.getValue());
    }

    @Test
    void docCommentDigestCapsActorsAndHintsMore() {
        AppNotificationMapper mapper = mock(AppNotificationMapper.class);
        AppNotificationService service = new AppNotificationService(mapper);
        AppNotification recent = new AppNotification();
        recent.setId(9L);
        recent.setAggCount(5);
        recent.setAggActors("甲、乙、丙、丁、戊");
        when(mapper.lockDocForCommentDigest("W1", "D1")).thenReturn("D1");
        when(mapper.updateDocCommentDigest(any(), anyString(), anyString(), anyString(),
                any(), any(), anyInt(), any())).thenReturn(1);
        when(mapper.selectRecentDocCommentDigest(eq("U1"), eq("doc"), eq("D1"), eq("task_comment"),
                any(LocalDateTime.class))).thenReturn(recent);

        service.pushDocCommentDigest("U1", "W1", "task_comment", "文档「设计稿」有新评论",
                "设计稿", "己", "己：再看一处", "doc", "D1", "C6", "R1");

        ArgumentCaptor<String> body = ArgumentCaptor.forClass(String.class);
        verify(mapper).updateDocCommentDigest(eq(9L), eq("U1"), anyString(), body.capture(),
                eq("R1"), eq("C6"), eq(6), eq("甲、乙、丙、丁、戊"));
        assertTrue(body.getValue().contains("等参与评论"), body.getValue());
        assertFalse(body.getValue().contains("等 6 人评论"), body.getValue());
    }

    @Test
    void docCommentDigestReportsLostUpdateAsFailure() {
        AppNotificationMapper mapper = mock(AppNotificationMapper.class);
        AppNotificationService service = new AppNotificationService(mapper);
        AppNotification recent = new AppNotification();
        recent.setId(9L);
        recent.setAggCount(1);
        when(mapper.lockDocForCommentDigest("W1", "D1")).thenReturn("D1");
        when(mapper.selectRecentDocCommentDigest(eq("U1"), eq("doc"), eq("D1"), eq("task_comment"),
                any(LocalDateTime.class))).thenReturn(recent);
        when(mapper.updateDocCommentDigest(any(), anyString(), anyString(), anyString(),
                any(), any(), anyInt(), any())).thenReturn(0);

        assertEquals(AppNotificationService.PushResult.FAILED,
                service.pushDocCommentDigest("U1", "W1", "task_comment", "文档「设计稿」有新评论",
                        "设计稿", "李四", "李四：补充一点", "doc", "D1", "C2", "R1"));
    }

    @Test
    void visibilityFilterAlsoChecksPersistedProject() throws Exception {
        Configuration cfg = new Configuration();
        cfg.getTypeAliasRegistry().registerAliases("com.hourglass.entity");
        cfg.getTypeAliasRegistry().registerAliases("com.hourglass.dto");
        String file = "mapper/AppNotificationMapper.xml";
        try (InputStream in = getClass().getClassLoader().getResourceAsStream(file)) {
            assertNotNull(in);
            new XMLMapperBuilder(in, cfg, file, cfg.getSqlFragments()).parse();
        }
        Map<String, Object> params = new HashMap<String, Object>();
        params.put("userId", "U1");
        params.put("workspaceId", "W1");
        params.put("filter", "all");
        String sql = cfg.getMappedStatement("com.hourglass.mapper.AppNotificationMapper.selectByUser")
                .getBoundSql(params).getSql().replaceAll("\\s+", " ");
        assertTrue(sql.contains("pmr.project_id = n.req_id"),
                "非任务通知必须按持久化的 req_id 过滤项目可见性");
        assertTrue(sql.contains("n.req_id"), sql);
        /* 权限调整的告知本身不能随项目隐藏：否则用户在项目消失后看不到任何解释 */
        assertTrue(sql.contains("n.type = 'project_access'"), sql);
    }

    @Test
    void docCommentDigestQueryExcludesMentionsAndResetsRead() throws Exception {
        Configuration cfg = new Configuration();
        cfg.getTypeAliasRegistry().registerAliases("com.hourglass.entity");
        cfg.getTypeAliasRegistry().registerAliases("com.hourglass.dto");
        String file = "mapper/AppNotificationMapper.xml";
        try (InputStream in = getClass().getClassLoader().getResourceAsStream(file)) {
            assertNotNull(in);
            new XMLMapperBuilder(in, cfg, file, cfg.getSqlFragments()).parse();
        }
        Map<String, Object> params = new HashMap<String, Object>();
        params.put("userId", "U1");
        params.put("refKind", "doc");
        params.put("refId", "D1");
        params.put("type", "task_comment");
        params.put("mailEventType", "doc_watch");
        params.put("since", LocalDateTime.now().minusMinutes(30));
        String select = cfg.getMappedStatement(
                        "com.hourglass.mapper.AppNotificationMapper.selectRecentDocCommentDigest")
                .getBoundSql(params).getSql().replaceAll("\\s+", " ");
        /* 提及标题参与「提及我」筛选，绝不能被聚合改写 */
        assertTrue(select.contains("title NOT LIKE '%提到了你'"), select);
        assertTrue(select.contains("FOR UPDATE"), select);

        Map<String, Object> updateParams = new HashMap<String, Object>();
        updateParams.put("id", 1L);
        updateParams.put("userId", "U1");
        updateParams.put("title", "文档「设计稿」有 2 条新评论");
        updateParams.put("body", "张三、李四 评论");
        updateParams.put("reqId", "R2");
        updateParams.put("refSubId", "C2");
        updateParams.put("aggCount", 2);
        updateParams.put("aggActors", "张三、李四");
        String update = cfg.getMappedStatement(
                        "com.hourglass.mapper.AppNotificationMapper.updateDocCommentDigest")
                .getBoundSql(updateParams).getSql().replaceAll("\\s+", " ");
        assertTrue(update.contains("read_at = NULL"), update);
        assertTrue(update.contains("req_id = ?"), update);
        assertTrue(update.contains("WHERE id = ? AND user_id = ?"), update);

        String lock = cfg.getMappedStatement(
                        "com.hourglass.mapper.AppNotificationMapper.lockDocForCommentDigest")
                .getBoundSql(params).getSql().replaceAll("\\s+", " ");
        assertTrue(lock.contains("FOR UPDATE"), lock);
        assertNotNull(AppNotificationService.class.getMethod("pushDocCommentDigest", String.class, String.class,
                String.class, String.class, String.class, String.class, String.class, String.class,
                String.class, String.class, String.class).getAnnotation(org.springframework.transaction.annotation.Transactional.class),
                "文档行锁必须持有到事务提交，不能在 select 后立即释放");

        String docDedup = cfg.getMappedStatement(
                        "com.hourglass.mapper.AppNotificationMapper.countRecentDocNotify")
                .getBoundSql(params).getSql().replaceAll("\\s+", " ");
        assertTrue(docDedup.contains("mail_delivery md"), docDedup);
        assertTrue(docDedup.contains("md.event_type = ?"), docDedup);
        assertFalse(docDedup.contains("md.event_type = 'doc_watch'"), docDedup);

        Map<String, Object> listParams = new HashMap<String, Object>();
        listParams.put("userId", "U1");
        listParams.put("workspaceId", "W1");
        listParams.put("filter", "all");
        listParams.put("offset", 0);
        listParams.put("limit", 20);
        String list = cfg.getMappedStatement("com.hourglass.mapper.AppNotificationMapper.selectByUser")
                .getBoundSql(listParams).getSql().replaceAll("\\s+", " ");
        /* 列表要给前端返回聚合条数，漏列会让接口里的 aggCount 永远为 null */
        assertTrue(list.contains("n.agg_count, n.agg_actors"), list);
    }

    @Test
    void snoozeClampsToSafeWindowAndReportsMissingRows() {
        AppNotificationMapper mapper = mock(AppNotificationMapper.class);
        AppNotificationService service = new AppNotificationService(mapper);
        when(mapper.snooze(eq(7L), eq("U1"), any(LocalDateTime.class))).thenReturn(1);

        assertTrue(service.snooze("U1", 7L, 99));
        ArgumentCaptor<LocalDateTime> until = ArgumentCaptor.forClass(LocalDateTime.class);
        verify(mapper).snooze(eq(7L), eq("U1"), until.capture());
        LocalDateTime now = LocalDateTime.now();
        assertTrue(until.getValue().isAfter(now.plusDays(6)), "上限夹到 7 天，不能把通知推到更远");
        assertTrue(until.getValue().isBefore(now.plusDays(8)), until.getValue().toString());

        assertFalse(service.snooze("U1", null, 1));
        when(mapper.snooze(eq(8L), eq("U1"), any(LocalDateTime.class))).thenReturn(0);
        assertFalse(service.snooze("U1", 8L, 1), "更新 0 行说明通知不属于当前用户");
    }

    @Test
    void snoozedItemsStayOutOfListCountsAndReadAll() throws Exception {
        Configuration cfg = new Configuration();
        cfg.getTypeAliasRegistry().registerAliases("com.hourglass.entity");
        cfg.getTypeAliasRegistry().registerAliases("com.hourglass.dto");
        String file = "mapper/AppNotificationMapper.xml";
        try (InputStream in = getClass().getClassLoader().getResourceAsStream(file)) {
            assertNotNull(in);
            new XMLMapperBuilder(in, cfg, file, cfg.getSqlFragments()).parse();
        }
        Map<String, Object> params = new HashMap<String, Object>();
        params.put("userId", "U1");
        params.put("workspaceId", "W1");
        params.put("filter", "unread");
        params.put("offset", 0);
        params.put("limit", 20);
        for (String id : new String[]{"selectByUser", "countByUser", "countUnread", "countAll",
                "countMentions", "countByType", "markAllRead"}) {
            String sql = cfg.getMappedStatement("com.hourglass.mapper.AppNotificationMapper." + id)
                    .getBoundSql(params).getSql().replaceAll("\\s+", " ");
            /* 稍后到点前必须从列表、各类计数和「全部已读」里一起隐身，否则角标和列表口径打架 */
            assertTrue(sql.contains("n.snooze_until IS NULL"), id + " 漏了稍后过滤");
        }
        String update = cfg.getMappedStatement("com.hourglass.mapper.AppNotificationMapper.snooze")
                .getBoundSql(params).getSql().replaceAll("\\s+", " ");
        assertTrue(update.contains("SET snooze_until"), update);
        assertTrue(update.contains("id = ? AND user_id = ?"), update);
    }

    @Test
    void mentionFilterCoversNewTypeAndLegacyTitles() throws Exception {
        Configuration cfg = new Configuration();
        cfg.getTypeAliasRegistry().registerAliases("com.hourglass.entity");
        cfg.getTypeAliasRegistry().registerAliases("com.hourglass.dto");
        String file = "mapper/AppNotificationMapper.xml";
        try (InputStream in = getClass().getClassLoader().getResourceAsStream(file)) {
            assertNotNull(in);
            new XMLMapperBuilder(in, cfg, file, cfg.getSqlFragments()).parse();
        }
        Map<String, Object> params = new HashMap<String, Object>();
        params.put("userId", "U1");
        params.put("workspaceId", "W1");
        params.put("filter", "mention");
        params.put("offset", 0);
        params.put("limit", 20);
        String sql = cfg.getMappedStatement("com.hourglass.mapper.AppNotificationMapper.selectByUser")
                .getBoundSql(params).getSql().replaceAll("\\s+", " ");
        /* 新数据按类型命中，老数据按标题后缀命中；两者缺一都会让「提及我」漏通知 */
        assertTrue(sql.contains("n.type = 'task_mention'"), sql);
        assertTrue(sql.contains("n.type = 'task_comment' AND n.title LIKE '%」提到了你'"), sql);

        params.put("filter", "all");
        String all = cfg.getMappedStatement("com.hourglass.mapper.AppNotificationMapper.selectByUser")
                .getBoundSql(params).getSql().replaceAll("\\s+", " ");
        assertFalse(all.contains("task_mention"), "全部页签不应被提及过滤条件限制");
    }
}
