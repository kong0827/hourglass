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

import java.util.Collections;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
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
}
