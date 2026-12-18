package com.hourglass.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AiClient;
import com.hourglass.dto.AiCaseDraft;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiTestCaseResponse;
import com.hourglass.mapper.TestCaseMapper;
import com.hourglass.mapper.TestModuleMapper;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.xssf.usermodel.XSSFRow;
import org.apache.poi.xssf.usermodel.XSSFSheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** AI 用例草稿的清洗口径：标题/步骤为空的不入库，长度与优先级统一收口 */
class AiTestCaseServiceTest {

    private final ObjectMapper om = new ObjectMapper();

    @Test
    void trimCollapsesWhitespaceAndCuts() {
        assertEquals("登录 失败", AiTestCaseService.trim("  登录 \n 失败 ", 20));
        assertEquals("12345", AiTestCaseService.trim("123456", 5));
        assertEquals("", AiTestCaseService.trim(null, 5));
    }

    @Test
    void parseDraftNormalizesFieldsAndDropsBlankSteps() throws Exception {
        JsonNode n = om.readTree("{\"title\":\"  登录失败时提示错误 \",\"precondition\":\" 已注册账号 \","
                + "\"module\":\" 登录 \",\"priority\":\"high\",\"reason\":\" 覆盖密码校验 \","
                + "\"steps\":[{\"action\":\"输入错误密码\",\"expected\":\"提示密码错误\"},"
                + "{\"action\":\"   \",\"expected\":\"忽略这条\"}]}");
        AiCaseDraft d = AiTestCaseService.parseDraft(n);
        assertNotNull(d);
        assertEquals("登录失败时提示错误", d.getTitle());
        assertEquals("已注册账号", d.getPrecondition());
        assertEquals("登录", d.getModule());
        assertEquals("P0", d.getPriority());
        assertEquals("覆盖密码校验", d.getReason());
        assertEquals(1, d.getSteps().size());
        assertEquals("输入错误密码", d.getSteps().get(0).getAction());
    }

    @Test
    void parseDraftRejectsMissingTitleOrSteps() throws Exception {
        assertNull(AiTestCaseService.parseDraft(om.readTree("{\"title\":\"  \",\"steps\":[{\"action\":\"a\"}]}")));
        assertNull(AiTestCaseService.parseDraft(om.readTree("{\"title\":\"有标题没步骤\",\"steps\":[]}")));
    }

    @Test
    void sourceKindMapsDocumentType() {
        assertEquals("technical", AiTestCaseService.sourceKindOf("technical"));
        assertEquals("requirement", AiTestCaseService.sourceKindOf("requirement"));
        assertEquals("acceptance", AiTestCaseService.sourceKindOf("acceptance"));
        assertEquals("demand", AiTestCaseService.sourceKindOf("demand"));
        assertEquals("other", AiTestCaseService.sourceKindOf(null));
        assertEquals("other", AiTestCaseService.sourceKindOf("unknown"));
    }

    @Test
    void technicalGuidelineFocusesOnDesignRisks() {
        String technical = AiTestCaseService.sourceGuideline("technical");
        assertTrue(technical.contains("接口"));
        assertTrue(technical.contains("异常"));
        assertTrue(AiTestCaseService.sourceGuideline("requirement").contains("验收标准"));
        assertTrue(AiTestCaseService.sourceGuideline("demand").contains("验收标准"));
        assertTrue(AiTestCaseService.sourceGuideline("other").contains("实际内容"));
    }

    @Test
    void fileSourceUsesUploadedFileLabelAndTableGuideline() {
        assertEquals("上传文件", AiTestCaseService.sourceLabel("file"));
        String guide = AiTestCaseService.sourceGuideline("file");
        assertTrue(guide.contains("表格"));
        assertTrue(guide.contains("制表符"));
        assertTrue(guide.contains("不要臆造"));
    }

    @Test
    void generateFromFileStampsFileSourceAndKeepsDraftsInMemory() {
        RequirementDocService docService = mock(RequirementDocService.class);
        DemandService demandService = mock(DemandService.class);
        TestCaseService caseService = mock(TestCaseService.class);
        TestCaseMapper caseMapper = mock(TestCaseMapper.class);
        TestModuleMapper moduleMapper = mock(TestModuleMapper.class);
        AiConfigService configService = mock(AiConfigService.class);
        AiClient client = mock(AiClient.class);
        when(configService.resolve("u1", "w1")).thenReturn(new AiConfig());
        when(caseMapper.selectTitlesByReq("w1", "p1")).thenReturn(Collections.<String>emptyList());
        when(caseMapper.selectModules("w1", "p1")).thenReturn(Collections.<String>emptyList());
        when(moduleMapper.selectNames("w1", "p1")).thenReturn(Collections.<String>emptyList());
        AiClient.Reply reply = new AiClient.Reply();
        reply.content = "{\"cases\":[{\"title\":\"导入表格后生成用例\",\"module\":\"导入\","
                + "\"steps\":[{\"action\":\"导入 CSV\",\"expected\":\"出现 2 条用例\"}]}]}";
        when(client.chat(any(AiConfig.class), anyString(), anyString(), eq(true))).thenReturn(reply);

        AiTestCaseService svc = new AiTestCaseService(docService, demandService, caseService, caseMapper,
                moduleMapper, configService, client);
        AiTestCaseResponse res = svc.generateFromFile("u1", "w1", "p1", "导入用例.xlsx",
                "用例标题\t步骤\n导入\t成功");

        assertEquals("p1", res.getReqId());
        assertEquals("file", res.getSource());
        assertEquals("导入用例.xlsx", res.getSourceTitle());
        assertEquals(1, res.getCases().size());
        assertEquals("导入表格后生成用例", res.getCases().get(0).getTitle());
        ArgumentCaptor<String> sys = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<String> user = ArgumentCaptor.forClass(String.class);
        verify(client).chat(any(AiConfig.class), sys.capture(), user.capture(), eq(true));
        assertTrue(sys.getValue().contains("上传文件"));
        assertTrue(user.getValue().contains("来源类型：上传文件"));
        assertTrue(user.getValue().contains("用例标题\t步骤"));
        org.mockito.Mockito.verifyNoInteractions(caseService);
    }

    @Test
    void parseDraftCapsSteps() throws Exception {
        StringBuilder steps = new StringBuilder();
        for (int i = 0; i < 20; i++) {
            if (i > 0) {
                steps.append(',');
            }
            steps.append("{\"action\":\"步骤").append(i).append("\",\"expected\":\"结果").append(i).append("\"}");
        }
        AiCaseDraft d = AiTestCaseService.parseDraft(om.readTree(
                "{\"title\":\"步骤上限\",\"steps\":[" + steps + "]}"));
        assertNotNull(d);
        assertEquals(12, d.getSteps().size());
    }

    private AiTestCaseService importService(TestCaseService caseService) {
        return new AiTestCaseService(mock(RequirementDocService.class), mock(DemandService.class),
                caseService, mock(TestCaseMapper.class), mock(TestModuleMapper.class),
                mock(AiConfigService.class), mock(AiClient.class));
    }

    @Test
    void importTableParsesCsvHeaderIntoDraftsWithoutTouchingModel() {
        TestCaseService caseService = mock(TestCaseService.class);
        when(caseService.assertCanManageCase("w1", "u1", "p1")).thenReturn("p1");
        AiTestCaseService svc = importService(caseService);
        String csv = "测试用例ID,需求对应,优先级,用例名称,前置条件,测试步骤,预期结果,测试数据,"
                + "测试结果,Build版本,缺陷ID,测试人员,测试日期,备注,奇怪列\n"
                + "TC-001,登录,高,登录成功,已注册账号,\"1. 输入账号密码\n2. 点击登录\","
                + "\"1. 进入首页\n2. 显示用户名\",demo/123456,通过,v1.2,,张三,2026-12-01,备注,多余\n"
                + "TC-002,登录,,密码错误提示,未注册,输入错误密码,提示账号或密码错误,,,,,,,,\n";
        AiTestCaseResponse res = svc.importTable("u1", "w1", "p1", "资金通用例.csv", "csv",
                csv.getBytes(StandardCharsets.UTF_8));

        assertEquals("table", res.getImportMode());
        assertEquals("p1", res.getReqId());
        assertEquals("file", res.getSource());
        assertEquals("资金通用例.csv", res.getSourceTitle());
        assertEquals(1, res.getHeaderRow().intValue());
        assertEquals(2, res.getTotalRows().intValue());
        assertEquals(0, res.getSkippedRows().intValue());
        assertEquals(2, res.getCases().size());

        AiCaseDraft a = res.getCases().get(0);
        assertEquals("登录成功", a.getTitle());
        assertEquals("登录", a.getModule());
        assertEquals("P0", a.getPriority());
        assertEquals("已注册账号", a.getPrecondition());
        assertEquals("demo/123456", a.getTestData());
        assertEquals(2, a.getSteps().size());
        assertEquals("输入账号密码", a.getSteps().get(0).getAction());
        assertEquals("进入首页", a.getSteps().get(0).getExpected());
        assertEquals(2, a.getSourceRow().intValue());
        assertEquals(0, a.getDraftIndex().intValue());

        AiCaseDraft b = res.getCases().get(1);
        assertEquals("密码错误提示", b.getTitle());
        assertNull(b.getPriority());
        assertEquals(1, b.getSteps().size());
        assertEquals(3, b.getSourceRow().intValue());
        assertEquals(1, b.getDraftIndex().intValue());

        assertTrue(res.getIgnoredColumns().contains("测试结果"));
        assertTrue(res.getIgnoredColumns().contains("Build版本"));
        assertTrue(res.getIgnoredColumns().contains("缺陷ID"));
        assertTrue(res.getIgnoredColumns().contains("测试人员"));
        assertTrue(res.getIgnoredColumns().contains("测试日期"));
        assertTrue(res.getIgnoredColumns().contains("备注"));
        boolean unknownWarned = false;
        for (String w : res.getWarnings()) {
            if (w.contains("奇怪列")) {
                unknownWarned = true;
            }
        }
        assertTrue(unknownWarned);
        verify(caseService).assertCanManageCase("w1", "u1", "p1");
    }

    @Test
    void importTableFoldsVerticallyMergedTitleRowsIntoPreviousCase() throws Exception {
        TestCaseService caseService = mock(TestCaseService.class);
        when(caseService.assertCanManageCase("w1", "u1", "p1")).thenReturn("p1");
        AiTestCaseService svc = importService(caseService);
        XSSFWorkbook wb = new XSSFWorkbook();
        XSSFSheet sh = wb.createSheet("用例");
        String[] headers = {"用例名称", "优先级", "测试步骤", "预期结果", "用例类型", "适用阶段"};
        XSSFRow h = sh.createRow(0);
        for (int i = 0; i < headers.length; i++) {
            h.createCell(i).setCellValue(headers[i]);
        }
        XSSFRow r1 = sh.createRow(1);
        r1.createCell(0).setCellValue("下单支付");
        r1.createCell(1).setCellValue("P1");
        r1.createCell(2).setCellValue("选择商品");
        r1.createCell(3).setCellValue("进入结算页");
        r1.createCell(4).setCellValue("functional");
        r1.createCell(5).setCellValue("smoke");
        XSSFRow r2 = sh.createRow(2);
        r2.createCell(1).setCellValue("P1");
        r2.createCell(2).setCellValue("提交订单");
        r2.createCell(3).setCellValue("支付成功");
        sh.addMergedRegion(new CellRangeAddress(1, 2, 0, 0));
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        wb.write(bos);
        wb.close();

        AiTestCaseResponse res = svc.importTable("u1", "w1", "p1", "合并单元格.xlsx", "xlsx", bos.toByteArray());

        assertEquals(1, res.getCases().size());
        AiCaseDraft d = res.getCases().get(0);
        assertEquals("下单支付", d.getTitle());
        assertEquals("P1", d.getPriority());
        assertEquals("functional", d.getCaseType());
        assertEquals("smoke", d.getStage());
        assertEquals(2, d.getSteps().size());
        assertEquals("提交订单", d.getSteps().get(1).getAction());
        assertEquals("支付成功", d.getSteps().get(1).getExpected());
        assertEquals(2, res.getTotalRows().intValue());
        assertEquals(0, res.getSkippedRows().intValue());
    }

    @Test
    void generateFromFileRetriesWithShorterSourceWhenOutputIsTruncated() {
        RequirementDocService docService = mock(RequirementDocService.class);
        DemandService demandService = mock(DemandService.class);
        TestCaseService caseService = mock(TestCaseService.class);
        TestCaseMapper caseMapper = mock(TestCaseMapper.class);
        TestModuleMapper moduleMapper = mock(TestModuleMapper.class);
        AiConfigService configService = mock(AiConfigService.class);
        AiClient client = mock(AiClient.class);
        when(configService.resolve("u1", "w1")).thenReturn(new AiConfig());
        when(caseMapper.selectTitlesByReq("w1", "p1")).thenReturn(Collections.<String>emptyList());
        when(caseMapper.selectModules("w1", "p1")).thenReturn(Collections.<String>emptyList());
        when(moduleMapper.selectNames("w1", "p1")).thenReturn(Collections.<String>emptyList());

        AiClient.Reply first = new AiClient.Reply();
        first.content = "{\"cases\":[{\"title\":\"半截内容";
        first.finishReason = "length";
        AiClient.Reply second = new AiClient.Reply();
        second.content = "{\"cases\":[{\"title\":\"重试成功的用例\",\"module\":\"登录\","
                + "\"steps\":[{\"action\":\"打开页面\",\"expected\":\"页面出现\"}]}]}";
        when(client.chat(any(AiConfig.class), anyString(), anyString(), eq(true))).thenReturn(first, second);

        AiTestCaseService svc = new AiTestCaseService(docService, demandService, caseService, caseMapper,
                moduleMapper, configService, client);
        StringBuilder source = new StringBuilder("用例标题\t步骤\n");
        for (int i = 0; i < 160; i++) {
            source.append("场景").append(i).append("\t按步骤执行并核对结果\n");
        }
        AiTestCaseResponse res = svc.generateFromFile("u1", "w1", "p1", "长表格.xlsx", source.toString());

        assertEquals(1, res.getCases().size());
        assertEquals("重试成功的用例", res.getCases().get(0).getTitle());
        assertEquals("ai", res.getImportMode());
        boolean warned = false;
        for (String w : res.getWarnings()) {
            if (w.contains("token 上限")) {
                warned = true;
            }
        }
        assertTrue(warned);
        ArgumentCaptor<String> user = ArgumentCaptor.forClass(String.class);
        verify(client, times(2)).chat(any(AiConfig.class), anyString(), user.capture(), eq(true));
        List<String> prompts = user.getAllValues();
        assertTrue(prompts.get(1).contains("上轮输出被截断"));
        assertTrue(prompts.get(1).length() < prompts.get(0).length());
    }
}
