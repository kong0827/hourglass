package com.hourglass.service;

import com.hourglass.dto.OperationWorkspaceOption;
import com.hourglass.dto.PlatformOperationItem;
import com.hourglass.mapper.PlatformOperationMapper;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 全站操作流水：标签映射、默认时间窗口、分页边界与导出格式。 */
class PlatformOperationServiceTest {

    @Test
    void labelsCoverBusinessAndSecurityActions() {
        MemMapper mapper = new MemMapper();
        mapper.total = 2;
        PlatformOperationItem business = item("business", "task", "update", null);
        business.setEntityTitle("登录页改版");
        business.setEntityNo("WI-001");
        PlatformOperationItem security = item("security", "auth", "login_fail", "fail");
        security.setActorName("李四");
        mapper.pageRows = Arrays.asList(business, security);

        Map<String, Object> data = new PlatformOperationService(mapper)
                .page(null, null, null, null, null, null, null, 1, 50);

        List<?> items = (List<?>) data.get("items");
        PlatformOperationItem first = (PlatformOperationItem) items.get(0);
        assertEquals("修改", first.getActionLabel());
        assertEquals("工作项", first.getCategoryLabel());
        PlatformOperationItem second = (PlatformOperationItem) items.get(1);
        assertEquals("登录失败", second.getActionLabel());
        assertEquals("登录", second.getCategoryLabel());
    }

    @Test
    void missingFromDefaultsToLastThirtyDaysAndToIsExclusive() {
        MemMapper mapper = new MemMapper();
        PlatformOperationService service = new PlatformOperationService(mapper);

        service.page(null, null, null, null, null, null, null, 1, 50);

        assertEquals(LocalDate.now().minusDays(30).atStartOfDay(), mapper.fromTs);
        assertNull(mapper.toTs);

        service.page(null, null, null, null, null, null, "2026-12-02", 1, 50);
        assertEquals(LocalDateTime.of(2026, 12, 3, 0, 0), mapper.toTs);
    }

    @Test
    void pageClampsSizeAndFallsBackFromOutOfRangePage() {
        MemMapper mapper = new MemMapper();
        mapper.total = 120;
        PlatformOperationService service = new PlatformOperationService(mapper);

        service.page(null, null, null, null, null, null, null, 9, 50);
        assertEquals(3, mapper.pageSeen);
        assertEquals(100, mapper.offset);
        assertEquals(50, mapper.limit);

        service.page(null, null, null, null, null, null, null, 1, 5);
        assertEquals(10, mapper.limit);

        service.page(null, null, null, null, null, null, null, 1, 500);
        assertEquals(100, mapper.limit);
    }

    @Test
    void invalidSourceFallsBackToAllAndLongDetailIsCut() {
        MemMapper mapper = new MemMapper();
        mapper.total = 1;
        PlatformOperationItem row = item("business", "task", "create", null);
        StringBuilder detail = new StringBuilder();
        for (int i = 0; i < 600; i++) {
            detail.append('x');
        }
        row.setDetail(detail.toString());
        mapper.pageRows = Collections.singletonList(row);

        Map<String, Object> data = new PlatformOperationService(mapper)
                .page(null, null, "invalid", null, null, null, null, 1, 50);

        assertNull(mapper.source);
        PlatformOperationItem item = (PlatformOperationItem) ((List<?>) data.get("items")).get(0);
        assertEquals(500, item.getDetail().length());
    }

    @Test
    void exportCsvWritesBomHeaderEscapesCommaAndMarksFailure() {
        MemMapper mapper = new MemMapper();
        PlatformOperationItem business = item("business", "task", "update", null);
        business.setAt(LocalDateTime.of(2026, 12, 2, 9, 30, 0));
        business.setWorkspaceName("研发空间");
        business.setActorName("张三");
        business.setEntityTitle("登录页改版");
        business.setEntityNo("WI-001");
        business.setDetail("改标题, 改描述");
        PlatformOperationItem security = item("security", "auth", "login_fail", "fail");
        security.setActorName("李四");
        mapper.pageRows = Arrays.asList(business, security);

        byte[] bytes = new PlatformOperationService(mapper)
                .exportCsv(null, null, null, null, null, null, null);
        String csv = new String(bytes, StandardCharsets.UTF_8);

        assertTrue(csv.startsWith("\uFEFF"));
        assertTrue(csv.contains("时间,空间,来源,类型,操作人,动作,对象,结果,详情\r\n"));
        assertTrue(csv.contains("2026-12-02 09:30:00,研发空间,业务操作,工作项,张三,修改,登录页改版（WI-001）,,\"改标题, 改描述\""));
        assertTrue(csv.contains(",,安全事件,登录,李四,登录失败,,失败,"));
    }

    private static PlatformOperationItem item(String source, String category, String action, String result) {
        PlatformOperationItem item = new PlatformOperationItem();
        item.setSource(source);
        item.setCategory(category);
        item.setAction(action);
        item.setResult(result);
        item.setAt(LocalDateTime.now());
        return item;
    }

    private static final class MemMapper implements PlatformOperationMapper {

        private String source;
        private String category;
        private String workspaceId;
        private String actorId;
        private LocalDateTime fromTs;
        private LocalDateTime toTs;
        private String keyword;
        private int offset;
        private int limit;
        private int pageSeen;
        private int total;
        private List<PlatformOperationItem> pageRows = new ArrayList<PlatformOperationItem>();

        @Override
        public List<PlatformOperationItem> selectPage(String source, String category, String workspaceId,
                                                      String actorId, LocalDateTime fromTs, LocalDateTime toTs,
                                                      String keyword, int offset, int limit) {
            record(source, category, workspaceId, actorId, fromTs, toTs, keyword, offset, limit);
            return pageRows;
        }

        @Override
        public int count(String source, String category, String workspaceId, String actorId,
                         LocalDateTime fromTs, LocalDateTime toTs, String keyword) {
            record(source, category, workspaceId, actorId, fromTs, toTs, keyword, 0, 0);
            return total;
        }

        @Override
        public List<OperationWorkspaceOption> selectWorkspaces() {
            return Collections.emptyList();
        }

        private void record(String source, String category, String workspaceId, String actorId,
                            LocalDateTime fromTs, LocalDateTime toTs, String keyword, int offset, int limit) {
            this.source = source;
            this.category = category;
            this.workspaceId = workspaceId;
            this.actorId = actorId;
            this.fromTs = fromTs;
            this.toTs = toTs;
            this.keyword = keyword;
            this.offset = offset;
            this.limit = limit;
            this.pageSeen = limit == 0 ? pageSeen : offset / Math.max(1, limit) + 1;
        }
    }
}
