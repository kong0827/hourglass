package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.AiApplyResult;
import com.hourglass.dto.AiImportItem;
import com.hourglass.dto.AiTableImportResponse;
import com.hourglass.dto.DemandSaveRequest;
import com.hourglass.dto.ReqDocSaveRequest;
import com.hourglass.dto.TaskSaveRequest;
import com.hourglass.entity.Category;
import com.hourglass.mapper.CategoryMapper;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.xssf.usermodel.XSSFRow;
import org.apache.poi.xssf.usermodel.XSSFSheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 通用表格语义导入：非模板表头推断、缺列容忍、多轮覆盖与落库映射 */
class AiTableImportServiceTest {

    private final TaskCommandService taskService = mock(TaskCommandService.class);
    private final DemandService demandService = mock(DemandService.class);
    private final RequirementDocService docService = mock(RequirementDocService.class);
    private final CategoryMapper categoryMapper = mock(CategoryMapper.class);
    private final AiTableImportService svc = new AiTableImportService(taskService, demandService, docService,
            categoryMapper);

    private static byte[] csv(String text) {
        return text.getBytes(StandardCharsets.UTF_8);
    }

    private static Category category(String id, String name) {
        Category c = new Category();
        c.setId(id);
        c.setName(name);
        return c;
    }

    @Test
    void explicitTargetPrefersActionVerbsAndRefusesAmbiguity() {
        assertEquals("defect", AiTableImportService.explicitTarget("把这个表格转成缺陷"));
        assertEquals("demand", AiTableImportService.explicitTarget("导入成需求"));
        assertEquals("doc", AiTableImportService.explicitTarget("整理成文档"));
        assertEquals("doc", AiTableImportService.explicitTarget("这是需求文档，放到文档库"));
        assertEquals("case", AiTableImportService.explicitTarget("转成测试用例"));
        assertEquals("defect", AiTableImportService.explicitTarget("导入到项目里并记成 bug"));
        assertNull(AiTableImportService.explicitTarget("导入到资金通项目里"));
        assertNull(AiTableImportService.explicitTarget("缺陷和需求都要"));
        assertNull(AiTableImportService.explicitTarget("  "));
        assertNull(AiTableImportService.explicitTarget(null));
    }

    @Test
    void normalizersTolerateChineseLabelsAndFreeText() {
        assertEquals("P0", AiTableImportService.normalizePriority("紧急"));
        assertEquals("P1", AiTableImportService.normalizePriority("高"));
        assertEquals("P2", AiTableImportService.normalizePriority("中"));
        assertEquals("P3", AiTableImportService.normalizePriority("low"));
        assertNull(AiTableImportService.normalizePriority("尽快"));

        assertEquals("blocker", AiTableImportService.normalizeSeverity("致命"));
        assertEquals("critical", AiTableImportService.normalizeSeverity("严重"));
        assertEquals("major", AiTableImportService.normalizeSeverity("一般"));
        assertEquals("minor", AiTableImportService.normalizeSeverity("轻微"));
        assertEquals("critical", AiTableImportService.normalizeSeverity("Critical"));
        assertNull(AiTableImportService.normalizeSeverity("待评估"));

        assertEquals("新功能", AiTableImportService.itemKindOf(null));
        assertEquals("体验优化", AiTableImportService.itemKindOf("优化"));
        assertEquals("缺陷", AiTableImportService.itemKindOf("bug"));
        assertEquals("其他", AiTableImportService.itemKindOf("其它"));
        assertEquals("运营活动支持运营活动支持运营活动", AiTableImportService.itemKindOf("运营活动支持运营活动支持运营活动支持"));

        assertEquals("requirement", AiTableImportService.docTypeOf("需求文档"));
        assertEquals("technical", AiTableImportService.docTypeOf("技术方案"));
        assertEquals("acceptance", AiTableImportService.docTypeOf("验收"));
        assertEquals("other", AiTableImportService.docTypeOf(null));
        assertEquals("运营手册", AiTableImportService.docTypeOf("运营手册"));

        assertEquals("2026-12-01", AiTableImportService.formatDate("2026/12/1"));
        assertEquals("2026-12-01", AiTableImportService.formatDate("2026年12月1日"));
        assertEquals("2026-12-01", AiTableImportService.formatDate("2026-12-01 10:30:00"));
        assertEquals("2026-12-01", AiTableImportService.formatDate("2026-12-1"));
        assertNull(AiTableImportService.formatDate("下周一"));
    }

    @Test
    void nonTemplateDefectHeadersInferTargetAndApply() {
        String text = "问题标题,问题描述,严重程度,发现环境,重现步骤,负责人,截止日期,所属模块,备注\n"
                + "登录失败,点击登录按钮无响应,严重,生产环境,先打开登录页再点击登录,张三,2026/12/1,支付,补充说明\n"
                + "支付报错,余额不足时仍可提交,一般,预发环境,进入订单页点击支付,李四,2026/12/02,支付,另附日志\n";
        AiTableImportService.Analysis a = svc.analyze(csv(text), "csv", "把这张问题清单导入一下");

        assertEquals("defect", a.getTarget());
        assertFalse(a.isTargetExplicit());
        assertTrue(a.isTargetConfident());
        assertTrue(a.isHeaderFound());
        assertEquals(Integer.valueOf(1), a.getHeaderRowNumber());
        assertEquals(Integer.valueOf(0), a.getCols().get("title"));
        assertEquals(Integer.valueOf(1), a.getCols().get("description"));
        assertEquals(Integer.valueOf(2), a.getCols().get("severity"));
        assertEquals(Integer.valueOf(4), a.getCols().get("reproduceSteps"));
        assertEquals(Integer.valueOf(7), a.getCols().get("module"));
        assertTrue(a.getIgnoredColumns().contains("备注"));
        assertFalse(a.needsTarget());
        assertFalse(a.needsTitleColumn());
        boolean warnedPriority = false;
        boolean warnedIgnored = false;
        for (String w : a.getWarnings()) {
            if (w.contains("未识别到优先级列")) {
                warnedPriority = true;
            }
            if (w.contains("以下列未映射") && w.contains("备注")) {
                warnedIgnored = true;
            }
        }
        assertTrue(warnedPriority);
        assertTrue(warnedIgnored);

        AiTableImportResponse draft = svc.buildDrafts(a, "p1", "问题清单.csv", "csv");
        assertEquals("p1", draft.getReqId());
        assertEquals("defect", draft.getTarget());
        assertEquals(Integer.valueOf(1), draft.getHeaderRow());
        assertEquals("问题标题", draft.getMapping().get("title"));
        assertEquals("严重程度", draft.getMapping().get("severity"));
        assertEquals(Integer.valueOf(2), draft.getTotalRows());
        assertEquals(Integer.valueOf(0), draft.getSkippedRows());
        assertFalse(draft.isTruncated());
        assertEquals(2, draft.getItems().size());

        AiImportItem first = draft.getItems().get(0);
        assertEquals("登录失败", first.getTitle());
        assertEquals("点击登录按钮无响应", first.getDescription());
        assertEquals("critical", first.getSeverity());
        assertEquals("P2", first.getPriority());
        assertEquals("生产环境", first.getEnvironment());
        assertEquals("先打开登录页再点击登录", first.getReproduceSteps());
        assertEquals("张三", first.getOwner());
        assertEquals("2026-12-01", first.getDueDate());
        assertEquals("支付", first.getModule());
        assertEquals(Integer.valueOf(2), first.getSourceRow());
        assertEquals(Integer.valueOf(0), first.getDraftIndex());

        AiImportItem second = draft.getItems().get(1);
        assertEquals("支付报错", second.getTitle());
        assertEquals("major", second.getSeverity());
        assertEquals("2026-12-02", second.getDueDate());
        assertEquals(Integer.valueOf(3), second.getSourceRow());

        when(categoryMapper.selectByProject("w1", "p1"))
                .thenReturn(Arrays.asList(category("c1", "支付")));
        AiApplyResult applied = svc.apply("u1", "w1", "p1", "defect", draft.getItems());
        assertEquals(2, applied.getCreated());
        assertEquals(0, applied.getFailed().size());

        ArgumentCaptor<TaskSaveRequest> cap = ArgumentCaptor.forClass(TaskSaveRequest.class);
        verify(taskService, org.mockito.Mockito.times(2)).create(eq("u1"), eq("w1"), cap.capture());
        TaskSaveRequest save = cap.getAllValues().get(0);
        assertEquals("p1", save.getReqId());
        assertEquals("登录失败", save.getTitle());
        assertEquals("点击登录按钮无响应", save.getDescription());
        assertEquals("P2", save.getPriority());
        assertEquals("支付报错", cap.getAllValues().get(1).getTitle());
        assertEquals("bug", save.getItemType());
        assertEquals("critical", save.getSeverity());
        assertEquals("生产环境", save.getEnvironment());
        assertEquals("先打开登录页再点击登录", save.getReproduceSteps());
        assertEquals("张三", save.getOwner());
        assertEquals(LocalDate.of(2026, 12, 1), save.getDueDate());
        assertEquals("c1", save.getCategoryId());
        assertEquals("backlog", save.getBoardColumn());
        assertEquals(Integer.valueOf(0), save.getProgress());
    }

    @Test
    void nonTemplateDemandHeadersInferAndApply() {
        String text = "主题,需求背景,紧急程度,需求类型,提出人,期望上线,验收标准,自定义列\n"
                + "批量导出,财务需要按项目导出报表,高,优化,王五,2026-12-31,可导出 CSV 并通过校验,随机值\n";
        AiTableImportService.Analysis a = svc.analyze(csv(text), "csv", "导入这个清单");

        assertEquals("demand", a.getTarget());
        assertTrue(a.isTargetConfident());
        assertEquals(Integer.valueOf(0), a.getCols().get("title"));
        assertEquals(Integer.valueOf(1), a.getCols().get("description"));
        assertEquals(Integer.valueOf(2), a.getCols().get("priority"));
        assertEquals(Integer.valueOf(3), a.getCols().get("itemKind"));
        assertEquals(Integer.valueOf(4), a.getCols().get("source"));
        assertEquals(Integer.valueOf(5), a.getCols().get("expectDate"));
        assertEquals(Integer.valueOf(6), a.getCols().get("acceptText"));
        assertTrue(a.getIgnoredColumns().contains("自定义列"));

        AiTableImportResponse draft = svc.buildDrafts(a, "p1", "需求清单.csv", "csv");
        assertEquals(1, draft.getItems().size());
        AiImportItem it = draft.getItems().get(0);
        assertEquals("批量导出", it.getTitle());
        assertEquals("财务需要按项目导出报表", it.getDescription());
        assertEquals("P1", it.getPriority());
        assertEquals("体验优化", it.getItemKind());
        assertEquals("王五", it.getSource());
        assertEquals("2026-12-31", it.getExpectDate());
        assertEquals("可导出 CSV 并通过校验", it.getAcceptText());

        when(categoryMapper.selectByProject("w1", "p1")).thenReturn(Collections.<Category>emptyList());
        AiApplyResult res = svc.apply("u1", "w1", "p1", "demand", draft.getItems());
        assertEquals(1, res.getCreated());
        assertEquals(0, res.getFailed().size());
        ArgumentCaptor<DemandSaveRequest> cap = ArgumentCaptor.forClass(DemandSaveRequest.class);
        verify(demandService).create(eq("u1"), eq("w1"), cap.capture());
        DemandSaveRequest save = cap.getValue();
        assertEquals("p1", save.getReqId());
        assertEquals("批量导出", save.getTitle());
        assertEquals("财务需要按项目导出报表", save.getDescription());
        assertEquals("P1", save.getPriority());
        assertEquals("体验优化", save.getItemKind());
        assertEquals("王五", save.getSource());
        assertEquals("可导出 CSV 并通过校验", save.getAcceptText());
        assertEquals(LocalDate.of(2026, 12, 31), save.getExpectDate());
        assertNull(save.getCategoryId());
    }

    @Test
    void missingColumnsFallBackToDefaultsWithWarnings() {
        String text = "主题,需求背景\n批量导出,财务需要导出报表\n";
        AiTableImportService.Analysis a = svc.analyze(csv(text), "csv", "导入成需求");

        assertEquals("demand", a.getTarget());
        assertTrue(a.isTargetExplicit());
        boolean warnedPriority = false;
        boolean warnedKind = false;
        for (String w : a.getWarnings()) {
            if (w.contains("默认按 P2")) {
                warnedPriority = true;
            }
            if (w.contains("新功能")) {
                warnedKind = true;
            }
        }
        assertTrue(warnedPriority);
        assertTrue(warnedKind);

        AiTableImportResponse draft = svc.buildDrafts(a, "p1", "需求.csv", "csv");
        AiImportItem it = draft.getItems().get(0);
        assertEquals("批量导出", it.getTitle());
        assertEquals("财务需要导出报表", it.getDescription());
        assertEquals("P2", it.getPriority());
        assertEquals("新功能", it.getItemKind());
    }

    @Test
    void docHeadersInferAndApplyAsDraftMarkdown() {
        String text = "文档标题,描述,文档类型,作者,标签\n"
                + "支付回调说明,回调需要验签并幂等,技术方案,张三,支付\n"
                + "退款说明,退款到账时效规则,需求文档,李四,售后\n";
        AiTableImportService.Analysis a = svc.analyze(csv(text), "csv", "导入这些资料");

        assertEquals("doc", a.getTarget());
        assertTrue(a.isTargetConfident());
        assertEquals(Integer.valueOf(0), a.getCols().get("title"));
        assertEquals(Integer.valueOf(1), a.getCols().get("content"));
        assertEquals(Integer.valueOf(2), a.getCols().get("docType"));
        assertEquals(Integer.valueOf(3), a.getCols().get("owner"));
        assertTrue(a.getIgnoredColumns().contains("标签"));

        AiTableImportResponse draft = svc.buildDrafts(a, "p1", "知识清单.csv", "csv");
        assertEquals(2, draft.getItems().size());
        AiImportItem first = draft.getItems().get(0);
        assertEquals("支付回调说明", first.getTitle());
        assertEquals("回调需要验签并幂等", first.getContent());
        assertEquals("technical", first.getDocType());
        assertEquals("张三", first.getOwner());
        AiImportItem second = draft.getItems().get(1);
        assertEquals("requirement", second.getDocType());

        AiApplyResult res = svc.apply("u1", "w1", "p1", "doc", draft.getItems());
        assertEquals(2, res.getCreated());
        assertEquals(0, res.getFailed().size());
        ArgumentCaptor<ReqDocSaveRequest> cap = ArgumentCaptor.forClass(ReqDocSaveRequest.class);
        verify(docService, org.mockito.Mockito.times(2)).create(eq("u1"), eq("w1"), cap.capture());
        ReqDocSaveRequest save = cap.getAllValues().get(0);
        assertEquals("p1", save.getReqId());
        assertEquals("支付回调说明", save.getTitle());
        assertEquals("回调需要验签并幂等", save.getContent());
        assertEquals("technical", save.getDocType());
        assertEquals("markdown", save.getFormat());
        assertEquals("draft", save.getStatus());
        assertEquals("team", save.getVisibility());
        assertEquals("import_file", save.getSourceKind());
        assertEquals("张三", save.getOwner());
    }

    @Test
    void docWithoutContentColumnComposesBodyFromOtherColumns() {
        String text = "文档标题,负责人,适用范围,注意事项\n上线检查清单,张三,支付域,需回滚脚本\n";
        AiTableImportService.Analysis a = svc.analyze(csv(text), "csv", "整理成文档");

        assertEquals("doc", a.getTarget());
        assertFalse(a.getCols().containsKey("content"));
        assertTrue(a.getIgnoredColumns().contains("适用范围"));
        assertTrue(a.getIgnoredColumns().contains("注意事项"));
        assertFalse(a.needsTitleColumn());

        AiTableImportResponse draft = svc.buildDrafts(a, "p1", "检查清单.csv", "csv");
        AiImportItem it = draft.getItems().get(0);
        assertEquals("上线检查清单", it.getTitle());
        assertTrue(it.getContent().contains("**适用范围**：支付域"));
        assertTrue(it.getContent().contains("**注意事项**：需回滚脚本"));
        assertEquals("other", it.getDocType());
        boolean warnedCompose = false;
        for (String w : draft.getWarnings()) {
            if (w.contains("拼接成正文")) {
                warnedCompose = true;
            }
        }
        assertTrue(warnedCompose);
    }

    @Test
    void missingTitleFallsBackToDescriptionOrFileName() {
        String defectCsv = "问题描述,严重程度\n\"# 登录按钮无响应\n点击后没有反馈\",严重\n";
        AiTableImportService.Analysis defect = svc.analyze(csv(defectCsv), "csv", "导入缺陷");
        assertEquals("defect", defect.getTarget());
        assertFalse(defect.needsTitleColumn());
        AiTableImportResponse dDraft = svc.buildDrafts(defect, "p1", "问题.csv", "csv");
        AiImportItem d = dDraft.getItems().get(0);
        assertEquals("登录按钮无响应", d.getTitle());
        assertTrue(d.getDescription().contains("点击后没有反馈"));
        boolean warnedDerived = false;
        for (String w : dDraft.getWarnings()) {
            if (w.contains("自动从首行描述/正文提取")) {
                warnedDerived = true;
            }
        }
        assertTrue(warnedDerived);

        String docCsv = "作者,描述,标签\n张三,,售后\n";
        AiTableImportService.Analysis docA = svc.analyze(csv(docCsv), "csv", "整理成文档");
        assertEquals("doc", docA.getTarget());
        assertFalse(docA.needsTitleColumn());
        AiTableImportResponse docDraft = svc.buildDrafts(docA, "p1", "批量说明.csv", "csv");
        AiImportItem docItem = docDraft.getItems().get(0);
        assertEquals("批量说明", docItem.getTitle());
        assertTrue(docItem.getContent().contains("**标签**：售后"));
        boolean warnedFile = false;
        for (String w : docDraft.getWarnings()) {
            if (w.contains("按文件名生成")) {
                warnedFile = true;
            }
        }
        assertTrue(warnedFile);
    }

    @Test
    void noHeaderRowFallsBackToSyntheticColumnsAndColumnOverrideCompletes() {
        String text = "登录失败,输入错误密码后提示错误\n支付失败,余额不足时提示\n";
        AiTableImportService.Analysis before = svc.analyze(csv(text), "csv", "导入成缺陷");
        assertEquals("defect", before.getTarget());
        assertFalse(before.isHeaderFound());
        assertNull(before.getHeaderRowNumber());
        assertEquals(Arrays.asList("第1列", "第2列"), before.getHeaders());
        assertTrue(before.needsTitleColumn());
        assertFalse(before.needsTarget());

        AiTableImportService.Analysis after = svc.analyze(csv(text), "csv", "导入成缺陷\n第1列作为标题");
        assertFalse(after.needsTitleColumn());
        assertEquals(Integer.valueOf(0), after.getCols().get("title"));

        AiTableImportResponse draft = svc.buildDrafts(after, "p1", "无表头.csv", "csv");
        assertEquals(2, draft.getItems().size());
        assertEquals("登录失败", draft.getItems().get(0).getTitle());
        assertEquals("支付失败", draft.getItems().get(1).getTitle());
        assertEquals("major", draft.getItems().get(0).getSeverity());
        assertEquals("P2", draft.getItems().get(0).getPriority());
        assertNull(draft.getHeaderRow());
    }

    @Test
    void parseOverridesSupportsVariantsAndLastWins() {
        List<String> headers = Arrays.asList("主题", "说明", "紧急程度", "负责人");
        List<String> warnings = new ArrayList<String>();

        Map<String, Integer> byColumn = AiTableImportService.parseOverrides("第1列作为标题", headers, "demand", warnings);
        assertEquals(Integer.valueOf(0), byColumn.get("title"));

        byColumn = AiTableImportService.parseOverrides("标题用第2列", headers, "demand", warnings);
        assertEquals(Integer.valueOf(1), byColumn.get("title"));

        byColumn = AiTableImportService.parseOverrides("紧急程度用第3列", headers, "demand", warnings);
        assertEquals(Integer.valueOf(2), byColumn.get("priority"));

        byColumn = AiTableImportService.parseOverrides("标题=主题", headers, "demand", warnings);
        assertEquals(Integer.valueOf(0), byColumn.get("title"));

        byColumn = AiTableImportService.parseOverrides("「说明」作为标题", headers, "demand", warnings);
        assertEquals(Integer.valueOf(1), byColumn.get("title"));

        byColumn = AiTableImportService.parseOverrides("第1列作为标题，算了还是第2列作为标题", headers, "demand",
                warnings);
        assertEquals(Integer.valueOf(1), byColumn.get("title"));

        byColumn = AiTableImportService.parseOverrides("第9列作为标题", headers, "demand", warnings);
        assertNull(byColumn.get("title"));
        boolean warnedRange = false;
        for (String w : warnings) {
            if (w.contains("第 9 列不存在")) {
                warnedRange = true;
            }
        }
        assertTrue(warnedRange);
    }

    @Test
    void mergedXlsxCellsAreExpandedAcrossRows() throws Exception {
        XSSFWorkbook wb = new XSSFWorkbook();
        XSSFSheet sh = wb.createSheet("问题");
        String[] headers = {"标题", "严重程度", "复现步骤"};
        XSSFRow h = sh.createRow(0);
        for (int i = 0; i < headers.length; i++) {
            h.createCell(i).setCellValue(headers[i]);
        }
        XSSFRow r1 = sh.createRow(1);
        r1.createCell(0).setCellValue("支付失败");
        r1.createCell(1).setCellValue("严重");
        r1.createCell(2).setCellValue("点击支付");
        XSSFRow r2 = sh.createRow(2);
        r2.createCell(2).setCellValue("页面白屏");
        sh.addMergedRegion(new CellRangeAddress(1, 2, 0, 0));
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        wb.write(bos);
        wb.close();

        AiTableImportService.Analysis a = svc.analyze(bos.toByteArray(), "xlsx", "把表转成缺陷");
        assertEquals("defect", a.getTarget());
        assertTrue(a.isHeaderFound());
        AiTableImportResponse draft = svc.buildDrafts(a, "p1", "合并缺陷.xlsx", "xlsx");
        assertEquals(2, draft.getItems().size());
        assertEquals("支付失败", draft.getItems().get(0).getTitle());
        assertEquals("critical", draft.getItems().get(0).getSeverity());
        assertEquals("点击支付", draft.getItems().get(0).getReproduceSteps());
        assertEquals("支付失败", draft.getItems().get(1).getTitle());
        assertEquals("页面白屏", draft.getItems().get(1).getReproduceSteps());
        assertEquals("major", draft.getItems().get(1).getSeverity());
    }

    @Test
    void applyReportsPartialFailureAndClipsLengths() {
        when(taskService.create(anyString(), anyString(), any(TaskSaveRequest.class))).thenAnswer(inv -> {
            TaskSaveRequest r = inv.getArgument(2);
            if ("重复缺陷".equals(r.getTitle())) {
                throw AppException.badRequest("标题重复");
            }
            return null;
        });
        AiImportItem longItem = new AiImportItem();
        longItem.setTitle(new String(new char[80]).replace('\0', 'A'));
        longItem.setDescription(new String(new char[6000]).replace('\0', 'B'));
        longItem.setSeverity("未知");
        longItem.setPriority("尽快");
        longItem.setModule("不存在模块");
        longItem.setEnvironment(new String(new char[200]).replace('\0', 'C'));
        longItem.setOwner(new String(new char[50]).replace('\0', 'D'));
        longItem.setDueDate("2026/13/40");

        AiImportItem dup = new AiImportItem();
        dup.setTitle("重复缺陷");

        AiImportItem blank = new AiImportItem();
        blank.setTitle("   ");

        List<AiImportItem> items = new ArrayList<AiImportItem>(Arrays.asList(longItem, dup, blank));
        AiApplyResult res = svc.apply("u1", "w1", "p1", "defect", items);
        assertEquals(1, res.getCreated());
        assertEquals(2, res.getFailed().size());
        boolean dupFailed = false;
        boolean blankFailed = false;
        for (AiApplyResult.Item f : res.getFailed()) {
            if (f.getTitle().equals("重复缺陷") && f.getReason().contains("标题重复")) {
                dupFailed = true;
            }
            if ("标题为空".equals(f.getReason())) {
                blankFailed = true;
            }
        }
        assertTrue(dupFailed);
        assertTrue(blankFailed);

        ArgumentCaptor<TaskSaveRequest> cap = ArgumentCaptor.forClass(TaskSaveRequest.class);
        verify(taskService, org.mockito.Mockito.times(2)).create(eq("u1"), eq("w1"), cap.capture());
        TaskSaveRequest save = cap.getAllValues().get(0);
        assertEquals(60, save.getTitle().length());
        assertEquals(5000, save.getDescription().length());
        assertTrue(save.getDescription().endsWith("所属模块：不存在模块"));
        assertEquals("P2", save.getPriority());
        assertEquals("major", save.getSeverity());
        assertEquals(120, save.getEnvironment().length());
        assertEquals(32, save.getOwner().length());
        assertNull(save.getDueDate());
    }

    @Test
    void applyClipsDemandAndDocLengthsAndResolvesCategories() {
        when(categoryMapper.selectByProject("w1", "p1"))
                .thenReturn(Arrays.asList(category("c1", "支付")));
        AiImportItem demand = new AiImportItem();
        demand.setTitle(new String(new char[100]).replace('\0', 'T'));
        demand.setDescription(new String(new char[25000]).replace('\0', 'D'));
        demand.setPriority("高");
        demand.setItemKind("这是一个非常非常非常非常长的自定义需求类型名称");
        demand.setSource(new String(new char[60]).replace('\0', 'S'));
        demand.setAcceptText(new String(new char[3000]).replace('\0', 'A'));
        demand.setExpectDate("2026/12/31");
        demand.setModule("支付");
        AiApplyResult dRes = svc.apply("u1", "w1", "p1", "demand", Arrays.asList(demand));
        assertEquals(1, dRes.getCreated());
        ArgumentCaptor<DemandSaveRequest> dCap = ArgumentCaptor.forClass(DemandSaveRequest.class);
        verify(demandService).create(eq("u1"), eq("w1"), dCap.capture());
        DemandSaveRequest ds = dCap.getValue();
        assertEquals(80, ds.getTitle().length());
        assertEquals(20000, ds.getDescription().length());
        assertEquals("P1", ds.getPriority());
        assertEquals(16, ds.getItemKind().length());
        assertEquals(40, ds.getSource().length());
        assertEquals(2000, ds.getAcceptText().length());
        assertEquals(LocalDate.of(2026, 12, 31), ds.getExpectDate());
        assertEquals("c1", ds.getCategoryId());

        AiImportItem doc = new AiImportItem();
        doc.setTitle(new String(new char[150]).replace('\0', 'X'));
        doc.setContent(new String(new char[120000]).replace('\0', 'Y'));
        doc.setDocType("技术方案");
        doc.setOwner(new String(new char[50]).replace('\0', 'O'));
        AiApplyResult docRes = svc.apply("u1", "w1", "p1", "doc", Arrays.asList(doc));
        assertEquals(1, docRes.getCreated());
        ArgumentCaptor<ReqDocSaveRequest> docCap = ArgumentCaptor.forClass(ReqDocSaveRequest.class);
        verify(docService).create(eq("u1"), eq("w1"), docCap.capture());
        ReqDocSaveRequest rs = docCap.getValue();
        assertEquals(100, rs.getTitle().length());
        assertEquals(100000, rs.getContent().length());
        assertEquals("technical", rs.getDocType());
        assertEquals(32, rs.getOwner().length());
        assertEquals("markdown", rs.getFormat());
        assertEquals("import_file", rs.getSourceKind());
    }

    @Test
    void applyValidatesRequestShape() {
        AiImportItem item = new AiImportItem();
        item.setTitle("x");
        AppException noReq = assertThrows(AppException.class,
                () -> svc.apply("u1", "w1", " ", "defect", Arrays.asList(item)));
        assertEquals(400, noReq.getCode());
        AppException badTarget = assertThrows(AppException.class,
                () -> svc.apply("u1", "w1", "p1", "case", Arrays.asList(item)));
        assertEquals(400, badTarget.getCode());
        AppException empty = assertThrows(AppException.class,
                () -> svc.apply("u1", "w1", "p1", "defect", Collections.<AiImportItem>emptyList()));
        assertEquals(400, empty.getCode());
        AppException caseDraft = assertThrows(AppException.class, () -> {
            AiTableImportService.Analysis a = svc.analyze(csv("用例标题,测试步骤,预期结果\n登录,输入密码,进入首页\n"),
                    "csv", "转成测试用例");
            assertEquals("case", a.getTarget());
            svc.buildDrafts(a, "p1", "用例.csv", "csv");
        });
        assertEquals(400, caseDraft.getCode());
    }
}
