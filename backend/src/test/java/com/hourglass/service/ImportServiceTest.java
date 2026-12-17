package com.hourglass.service;

import com.hourglass.common.Csv;
import com.hourglass.dto.ImportPreview;
import com.hourglass.dto.ImportRequest;
import com.hourglass.dto.ImportResult;
import com.hourglass.dto.ReqProgress;
import com.hourglass.dto.SimilarSourceRow;
import com.hourglass.dto.TaskSaveRequest;
import com.hourglass.dto.TestCaseSaveRequest;
import com.hourglass.entity.BoardColumn;
import com.hourglass.entity.ProjectVersion;
import com.hourglass.entity.Task;
import com.hourglass.entity.TestCase;
import com.hourglass.entity.TestPlan;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.BoardColumnMapper;
import com.hourglass.mapper.ProjectVersionMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.TestCaseMapper;
import com.hourglass.mapper.TestBugLinkMapper;
import com.hourglass.mapper.TestPlanMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import com.hourglass.mapper.WorkspaceOptionMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** Excel / CSV 迁移导入：模板列宽、自动映射、显式忽略、失败行回执与 1000 行批量口径。 */
class ImportServiceTest {

    private static final String WS = "W1";
    private static final String USER = "U1";

    private final RequirementService requirements = mock(RequirementService.class);
    private final TaskQueryService taskQuery = mock(TaskQueryService.class);
    private final TaskCommandService taskCommand = mock(TaskCommandService.class);
    private final DemandService demands = mock(DemandService.class);
    private final TestCaseService testCases = mock(TestCaseService.class);
    private final TimeLogService timeLogs = mock(TimeLogService.class);
    private final BoardColumnMapper columns = mock(BoardColumnMapper.class);
    private final WorkspaceMemberMapper members = mock(WorkspaceMemberMapper.class);
    private final UserMapper users = mock(UserMapper.class);
    private final TaskMapper tasks = mock(TaskMapper.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final ProjectVersionMapper versions = mock(ProjectVersionMapper.class);
    private final WorkspaceOptionMapper options = mock(WorkspaceOptionMapper.class);
    private final TestCaseMapper caseMapper = mock(TestCaseMapper.class);
    private final TestPlanMapper planMapper = mock(TestPlanMapper.class);
    private final TestBugLinkMapper bugLinks = mock(TestBugLinkMapper.class);
    private final SimilarItemService similarItems = mock(SimilarItemService.class);

    private ImportService service;

    @BeforeEach
    void setUp() {
        ReqProgress project = new ReqProgress();
        project.setId("P1");
        project.setName("示例项目");
        when(requirements.list(WS, USER)).thenReturn(Collections.singletonList(project));

        WorkspaceMember zhang = new WorkspaceMember();
        zhang.setWorkspaceId(WS);
        zhang.setUserId("U2");
        zhang.setDisplayName("张三");
        zhang.setUsername("zhangsan");
        when(members.selectByWorkspace(WS)).thenReturn(Collections.singletonList(zhang));
        when(columns.selectAll(WS)).thenReturn(java.util.Arrays.asList(
                column("backlog", "待处理"), column("done", "已完成")));
        when(access.canWrite(WS, USER, "P1")).thenReturn(true);
        when(access.can(WS, USER, "P1", AccessPolicyService.CAP_FILE_DEFECT)).thenReturn(true);
        when(options.selectNames(WS, "severity")).thenReturn(Collections.<String>emptyList());

        service = new ImportService(requirements, taskQuery, taskCommand, demands, testCases,
                timeLogs, columns, members, users, tasks, access, versions, options,
                caseMapper, planMapper, bugLinks, similarItems);
    }

    private static BoardColumn column(String id, String name) {
        BoardColumn c = new BoardColumn();
        c.setId(id);
        c.setName(name);
        return c;
    }

    @Test
    void worklogTemplateRowsMatchHeaderWidth() {
        String csv = new String(service.template("worklog"), StandardCharsets.UTF_8);
        List<List<String>> rows = Csv.parse(csv);
        assertEquals(3, rows.size());
        for (List<String> row : rows) {
            assertEquals(6, row.size(), "模板每行都应与 6 个表头对齐");
        }
        assertEquals("工作项*", rows.get(0).get(0));
    }

    @Test
    void previewAutoMapsChineseHeadersAndCountsInvalidRows() {
        String csv = String.join("\r\n",
                Csv.row("标题", "项目", "负责人", "优先级", "截止日期"),
                Csv.row("登录页改版", "示例项目", "张三", "P2", "2026-12-10"),
                Csv.row("", "示例项目", "", "", ""),
                Csv.row("支付回调超时", "示例项目", "", "P9", ""));

        ImportPreview preview = service.preview(WS, USER, request("task", csv));

        assertEquals(3, preview.getTotal());
        assertEquals(1, preview.getValid());
        assertEquals(2, preview.getInvalid());
        assertEquals("标题", preview.getMapping().get("title"));
        assertEquals("负责人", preview.getMapping().get("owner"));
        assertTrue(preview.getRows().get(0).isOk());
        assertEquals("登录页改版", preview.getRows().get(0).getTitle());
    }

    @Test
    void explicitIgnoreSkipsAutoMappingForOptionalField() {
        String csv = String.join("\r\n",
                Csv.row("标题", "项目", "描述"),
                Csv.row("登录页改版", "示例项目", "替换文案"));
        ImportRequest req = request("task", csv);
        req.setMapping(Collections.singletonMap("description", "__ignore__"));

        ImportPreview preview = service.preview(WS, USER, req);

        assertFalse(preview.getMapping().containsKey("description"));
        assertTrue(preview.getIgnored().contains("描述"));
        assertEquals(1, preview.getValid());
    }

    @Test
    void commitReturnsReceiptAndFailedCsvForBadRows() {
        String csv = String.join("\r\n",
                Csv.row("标题", "项目", "优先级"),
                Csv.row("登录页改版", "示例项目", "P2"),
                Csv.row("", "示例项目", ""),
                Csv.row("支付回调超时", "示例项目", "P1"));

        ImportResult result = service.commit(WS, USER, request("task", csv));

        assertEquals(3, result.getTotal());
        assertEquals(2, result.getCreated());
        assertEquals(1, result.getFailed());
        assertEquals(1, result.getErrors().size());
        assertTrue(result.getFailedCsv().contains("错误原因"));
        assertTrue(result.getFailedCsv().contains("标题必填"));
        verify(taskCommand, times(2)).create(eq(USER), eq(WS), any(TaskSaveRequest.class));
    }

    @Test
    void thousandRowsKeepSuccessAboveNinetyFivePercent() {
        StringBuilder csv = new StringBuilder(Csv.row("标题", "项目")).append("\r\n");
        for (int i = 0; i < 1000; i++) {
            csv.append(Csv.row(i < 960 ? ("迁移任务" + i) : "", "示例项目")).append("\r\n");
        }

        ImportPreview preview = service.preview(WS, USER, request("task", csv.toString()));
        assertEquals(1000, preview.getTotal());
        assertEquals(960, preview.getValid());
        assertEquals(40, preview.getInvalid());
        assertTrue(preview.getValid() * 100 >= preview.getTotal() * 95, "通过率应达到 95%");
        assertTrue(preview.isTruncated());

        ImportResult result = service.commit(WS, USER, request("task", csv.toString()));
        assertEquals(960, result.getCreated());
        assertEquals(40, result.getFailed());
        verify(taskCommand, times(960)).create(anyString(), eq(WS), any(TaskSaveRequest.class));
    }

    @Test
    void gbkEncodedCsvFileIsDecodedInsteadOfGarbled() {
        String csv = String.join("\r\n",
                Csv.row("标题", "项目"),
                Csv.row("登录页改版", "示例项目"));
        ImportRequest req = new ImportRequest();
        req.setKind("task");
        req.setFileName("任务.csv");
        req.setFile(java.util.Base64.getEncoder().encodeToString(
                csv.getBytes(java.nio.charset.Charset.forName("GB18030"))));

        ImportPreview preview = service.preview(WS, USER, req);

        assertEquals(1, preview.getTotal());
        assertEquals(1, preview.getValid());
        assertEquals("标题", preview.getMapping().get("title"));
        assertEquals("登录页改版", preview.getRows().get(0).getTitle());
    }

    @Test
    void caseImportWithForcedProjectNeedsNoProjectColumn() {
        String csv = String.join("\r\n",
                Csv.row("标题", "分类", "优先级", "测试步骤", "预期结果"),
                Csv.row("登录", "账号体系", "P0",
                        "1. 打开登录页\n2. 输入密码\n3. 提交",
                        "1. 出现输入框\n\n3. 进入首页"));
        ImportRequest req = request("case", csv);
        req.setReqId("P1");

        ImportPreview preview = service.preview(WS, USER, req);
        assertTrue(preview.getErrors().isEmpty(), "从项目内进入时不再要求「项目」列");
        assertEquals(1, preview.getTotal());
        assertEquals(1, preview.getValid());

        ImportResult result = service.commit(WS, USER, req);
        assertEquals(1, result.getCreated());
        org.mockito.ArgumentCaptor<TestCaseSaveRequest> captor =
                org.mockito.ArgumentCaptor.forClass(TestCaseSaveRequest.class);
        verify(testCases).create(eq(USER), eq(WS), captor.capture());
        TestCaseSaveRequest saved = captor.getValue();
        assertEquals("P1", saved.getReqId());
        assertEquals(3, saved.getSteps().size(), "空预期行保留位置，不把第 3 步预期错配给第 2 步");
        assertNull(saved.getSteps().get(1).getExpected());
        assertEquals("进入首页", saved.getSteps().get(2).getExpected());
    }

    @Test
    void bugImportWritesDefectFieldsAndResolvesVersionName() {
        ProjectVersion v = new ProjectVersion();
        v.setId("V1");
        v.setName("v2.3.0");
        when(versions.selectByReqCovering(WS, "P1")).thenReturn(Collections.singletonList(v));

        String csv = String.join("\r\n",
                Csv.row("标题", "项目", "严重度", "发现版本", "发现环境", "复现步骤", "回归状态"),
                Csv.row("回调超时", "示例项目", "严重", "v2.3.0", "生产环境", "1. 下单\n2. 回调", "待回归"),
                Csv.row("分页错位", "示例项目", "", "", "", "", ""));

        ImportPreview preview = service.preview(WS, USER, request("bug", csv));
        assertEquals(2, preview.getTotal());
        assertEquals(2, preview.getValid());

        ImportResult result = service.commit(WS, USER, request("bug", csv));
        assertEquals(2, result.getCreated());
        org.mockito.ArgumentCaptor<TaskSaveRequest> captor =
                org.mockito.ArgumentCaptor.forClass(TaskSaveRequest.class);
        verify(taskCommand, times(2)).create(eq(USER), eq(WS), captor.capture());
        TaskSaveRequest first = captor.getAllValues().get(0);
        assertEquals("bug", first.getItemType());
        assertEquals("critical", first.getSeverity());
        assertEquals("V1", first.getFoundVersionId());
        assertEquals("生产环境", first.getEnvironment());
        assertEquals("1. 下单\n2. 回调", first.getReproduceSteps());
        assertEquals("pending", first.getRegressionStatus());
        assertEquals("major", captor.getAllValues().get(1).getSeverity(), "严重度留空按「一般」落库");
    }

    @Test
    void bugImportReportsRowReasonsForBadData() {
        String csv = String.join("\r\n",
                Csv.row("标题", "项目", "严重度", "发现版本", "回归状态", "状态"),
                Csv.row("", "示例项目", "一般", "", "", ""),
                Csv.row("回调超时", "示例项目", "离谱", "", "", ""),
                Csv.row("分页错位", "示例项目", "一般", "不存在的版本", "", ""),
                Csv.row("导出乱码", "示例项目", "一般", "", "回归通过", "待处理"),
                Csv.row("登录白屏", "示例项目", "一般", "", "回归通过", ""));

        ImportPreview preview = service.preview(WS, USER, request("bug", csv));

        assertEquals(5, preview.getTotal());
        assertEquals(0, preview.getValid());
        assertEquals("标题必填", preview.getRows().get(0).getErrors().get(0));
        assertTrue(preview.getRows().get(1).getErrors().get(0).contains("严重度只能是"));
        assertTrue(preview.getRows().get(2).getErrors().get(0).contains("找不到项目「示例项目」下的版本"));
        assertTrue(preview.getRows().get(3).getErrors().get(0).contains("回归通过"));
        assertTrue(preview.getRows().get(4).getErrors().get(0).contains("回归通过"), "状态留空时按默认列判断");
    }

    @Test
    void bugTemplateHasAllDefectColumns() {
        String csv = new String(service.template("bug"), StandardCharsets.UTF_8);
        List<List<String>> rows = Csv.parse(csv);
        assertEquals(3, rows.size());
        assertEquals(15, rows.get(0).size());
        assertEquals("标题*", rows.get(0).get(0));
        assertEquals("严重度", rows.get(0).get(2));
        assertEquals("发现版本", rows.get(0).get(7));
        assertEquals("关联用例", rows.get(0).get(13));
        assertEquals("测试计划", rows.get(0).get(14));
        for (List<String> row : rows) {
            assertEquals(15, row.size(), "模板每行都应与 15 个表头对齐");
        }
    }

    @Test
    void bugTemplateDropsForcedColumns() {
        List<List<String>> rows = Csv.parse(new String(
                service.template("bug", "P1", "V1", "PL1"), StandardCharsets.UTF_8));
        assertEquals(12, rows.get(0).size());
        assertFalse(rows.get(0).contains("项目*"));
        assertFalse(rows.get(0).contains("发现版本"));
        assertFalse(rows.get(0).contains("测试计划"));
        assertTrue(rows.get(0).contains("关联用例"), "关联用例仍可由表格逐行指定");
        for (List<String> row : rows) {
            assertEquals(12, row.size(), "收敛后的模板每行仍要对齐");
        }
    }

    @Test
    void bugPreviewHidesForcedFieldsButKeepsRowCaseRef() {
        projectVersion("V1");
        plan("PL1", "支付回归");
        String csv = String.join("\r\n",
                Csv.row("标题"),
                Csv.row("回调超时"));
        ImportRequest req = request("bug", csv);
        req.setReqId("P1");
        req.setFoundVersionId("V1");
        req.setPlanId("PL1");

        ImportPreview preview = service.preview(WS, USER, req);

        assertTrue(preview.getErrors().isEmpty());
        List<String> keys = new java.util.ArrayList<String>();
        preview.getFields().forEach(f -> keys.add(f.getKey()));
        assertFalse(keys.contains("project"), "入口已固定项目，不再让用户映射");
        assertFalse(keys.contains("foundVersion"));
        assertFalse(keys.contains("planRef"));
        assertTrue(keys.contains("caseRef"));
        assertEquals(1, preview.getValid());
    }

    @Test
    void bugImportFromAllProjectsResolvesProjectPerRow() {
        ReqProgress other = new ReqProgress();
        other.setId("P2");
        other.setName("支付项目");
        when(requirements.list(WS, USER)).thenReturn(java.util.Arrays.asList(
                project("P1", "示例项目"), other));
        when(access.can(WS, USER, "P2", AccessPolicyService.CAP_FILE_DEFECT)).thenReturn(true);

        String csv = String.join("\r\n",
                Csv.row("标题", "项目", "严重度"),
                Csv.row("回调超时", "示例项目", "严重"),
                Csv.row("签名校验失败", "支付项目", "一般"));

        ImportResult result = service.commit(WS, USER, request("bug", csv));

        assertEquals(2, result.getCreated());
        org.mockito.ArgumentCaptor<TaskSaveRequest> captor =
                org.mockito.ArgumentCaptor.forClass(TaskSaveRequest.class);
        verify(taskCommand, times(2)).create(eq(USER), eq(WS), captor.capture());
        assertEquals("P1", captor.getAllValues().get(0).getReqId());
        assertEquals("P2", captor.getAllValues().get(1).getReqId(), "全部项目视图按行内「项目」列落位");
    }

    @Test
    void bugImportRequiresProjectColumnWithoutEntryProject() {
        String csv = String.join("\r\n",
                Csv.row("标题", "严重度"),
                Csv.row("回调超时", "严重"));

        ImportPreview preview = service.preview(WS, USER, request("bug", csv));

        assertEquals(0, preview.getValid());
        assertEquals("缺少必填列：项目", preview.getErrors().get(0));
    }

    @Test
    void forcedVersionOutsideProjectIsReportedNotSilentlyDropped() {
        when(versions.selectByReqCovering(WS, "P1")).thenReturn(Collections.<ProjectVersion>emptyList());
        String csv = String.join("\r\n",
                Csv.row("标题"),
                Csv.row("回调超时"));
        ImportRequest req = request("bug", csv);
        req.setReqId("P1");
        req.setFoundVersionId("V9");

        ImportPreview preview = service.preview(WS, USER, req);

        assertEquals(0, preview.getValid());
        assertTrue(preview.getRows().get(0).getErrors().get(0)
                .contains("本次导入指定的发现版本不属于项目「示例项目」"));
    }

    @Test
    void forcedPlanOutsideProjectIsReported() {
        projectVersion("V1");
        when(planMapper.selectMiniByReq(WS, "P1")).thenReturn(Collections.<TestPlan>emptyList());
        String csv = String.join("\r\n",
                Csv.row("标题"),
                Csv.row("回调超时"));
        ImportRequest req = request("bug", csv);
        req.setReqId("P1");
        req.setPlanId("PL9");

        ImportPreview preview = service.preview(WS, USER, req);

        assertEquals(0, preview.getValid());
        assertTrue(preview.getRows().get(0).getErrors().get(0)
                .contains("本次导入指定的测试计划不属于项目「示例项目」"));
    }

    @Test
    void bugImportLinksCaseAndPlanWithoutFakingRuns() {
        projectVersion("V1");
        plan("PL1", "支付回归");
        TestCase tc = new TestCase();
        tc.setId("C1");
        tc.setWorkspaceId(WS);
        tc.setReqId("P1");
        tc.setCaseNo(1);
        tc.setTitle("支付回调成功");
        when(caseMapper.selectMiniByReq(WS, "P1")).thenReturn(Collections.singletonList(tc));
        Task created = new Task();
        created.setId("B1");
        when(taskCommand.create(eq(USER), eq(WS), any(TaskSaveRequest.class))).thenReturn(created);

        String csv = String.join("\r\n",
                Csv.row("标题", "关联用例"),
                Csv.row("回调超时", "TC-001"));
        ImportRequest req = request("bug", csv);
        req.setReqId("P1");
        req.setFoundVersionId("V1");
        req.setPlanId("PL1");

        ImportResult result = service.commit(WS, USER, req);

        assertEquals(1, result.getCreated());
        org.mockito.ArgumentCaptor<com.hourglass.entity.TestBugLink> link =
                org.mockito.ArgumentCaptor.forClass(com.hourglass.entity.TestBugLink.class);
        verify(bugLinks, times(1)).insert(link.capture());
        assertEquals("B1", link.getValue().getBugTaskId());
        assertEquals("C1", link.getValue().getCaseId());
        assertEquals("PL1", link.getValue().getPlanId());
        assertEquals("P1", link.getValue().getReqId());
    }

    @Test
    void previewAttachesSimilarHintsReusingMatcherPerKind() {
        SimilarSourceRow existing = new SimilarSourceRow();
        existing.setId("T9");
        existing.setItemNo(12);
        existing.setTitle("登录页改版");
        existing.setStatus("doing");
        existing.setStatusName("进行中");
        existing.setProjectId("P1");
        existing.setProjectName("示例项目");
        existing.setDescription("旧版登录页改版");
        when(similarItems.openMatcher(WS, USER, "task")).thenReturn(
                new SimilarItemService.Matcher("task", Collections.singletonList(existing)));
        String csv = String.join("\r\n",
                Csv.row("标题", "项目"),
                Csv.row("登录页改版", "示例项目"),
                Csv.row("导出对账单", "示例项目"));

        ImportPreview preview = service.preview(WS, USER, request("task", csv));

        assertEquals(2, preview.getValid());
        assertTrue(preview.getRows().get(0).isOk());
        assertEquals(1, preview.getRows().get(0).getSimilar().size());
        assertEquals("T9", preview.getRows().get(0).getSimilar().get(0).getId());
        assertEquals("进行中", preview.getRows().get(0).getSimilar().get(0).getStatusName());
        assertNull(preview.getRows().get(1).getSimilar(), "不相似的行不带提示");
        verify(similarItems, times(1)).openMatcher(WS, USER, "task");
    }

    @Test
    void previewFlagsDuplicateRowsWithinFileBySameProjectAndNormalizedTitle() {
        String csv = String.join("\r\n",
                Csv.row("标题", "项目"),
                Csv.row("登录页改版", "示例项目"),
                Csv.row("导出对账单", "示例项目"),
                Csv.row("登录页 改版", "示例项目"),
                Csv.row("登录页改版！", "示例项目"));

        ImportPreview preview = service.preview(WS, USER, request("task", csv));

        assertEquals(4, preview.getValid());
        assertNull(preview.getRows().get(0).getDuplicateRow());
        assertNull(preview.getRows().get(1).getDuplicateRow());
        assertEquals(2, preview.getRows().get(2).getDuplicateRow(), "第 4 行与第 2 行同项目同标题（忽略空格）");
        assertEquals(2, preview.getRows().get(3).getDuplicateRow(), "指向首次出现的第 2 行");
    }

    private void projectVersion(String id) {
        ProjectVersion v = new ProjectVersion();
        v.setId(id);
        v.setName("v2.3.0");
        when(versions.selectByReqCovering(WS, "P1")).thenReturn(Collections.singletonList(v));
    }

    private void plan(String id, String name) {
        TestPlan p = new TestPlan();
        p.setId(id);
        p.setWorkspaceId(WS);
        p.setReqId("P1");
        p.setName(name);
        p.setStatus("running");
        when(planMapper.selectMiniByReq(WS, "P1")).thenReturn(Collections.singletonList(p));
    }

    private static ReqProgress project(String id, String name) {
        ReqProgress p = new ReqProgress();
        p.setId(id);
        p.setName(name);
        return p;
    }

    private static ImportRequest request(String kind, String csv) {
        ImportRequest req = new ImportRequest();
        req.setKind(kind);
        req.setCsv(csv);
        return req;
    }
}
