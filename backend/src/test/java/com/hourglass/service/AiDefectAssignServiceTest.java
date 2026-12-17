package com.hourglass.service;

import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiDefectAssignRequest;
import com.hourglass.dto.AiDefectAssignResponse;
import com.hourglass.dto.AiDefectAssignRow;
import com.hourglass.dto.AiDefectOwnerContextRow;
import com.hourglass.dto.AiDefectOwnerLoadRow;
import com.hourglass.dto.AiDefectOwnerMemberRow;
import com.hourglass.dto.AiDefectOwnerSimilarRow;
import com.hourglass.dto.AiDefectOwnerSuggestRequest;
import com.hourglass.dto.AiDefectOwnerSuggestResponse;
import com.hourglass.entity.AppUser;
import com.hourglass.mapper.AiDefectAssignMapper;
import com.hourglass.mapper.UserMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 缺陷改派建议：规则候选优先级、跳过当前负责人、可见范围过滤与模型复核回落 */
class AiDefectAssignServiceTest {

    private static final String WS = "W1";
    private static final String USER = "U1";
    private static final String PROJECT = "P1";

    private final AiDefectAssignMapper defects = mock(AiDefectAssignMapper.class);
    private final UserMapper users = mock(UserMapper.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final AiConfigService configs = mock(AiConfigService.class);
    private final AiClient client = mock(AiClient.class);

    private final AiDefectAssignService service =
            new AiDefectAssignService(defects, users, access, configs, client);

    @BeforeEach
    void visibleScope() {
        when(access.viewerScope(WS, USER)).thenReturn(USER);
    }

    private static AiDefectAssignRow defect(String id, String ownerUserId, String categoryId) {
        AiDefectAssignRow r = new AiDefectAssignRow();
        r.setId(id);
        r.setTitle("出金金额校验报错");
        r.setSeverity("serious");
        r.setStatus("待修复");
        r.setProjectId(PROJECT);
        r.setProjectName("项目一");
        r.setOwnerUserId(ownerUserId);
        r.setOwner(ownerUserId == null ? null : "旧负责人");
        r.setCategoryId(categoryId);
        r.setCategoryName("出金模块");
        return r;
    }

    private static AiDefectAssignRequest req(String... ids) {
        AiDefectAssignRequest req = new AiDefectAssignRequest();
        req.setTaskIds(Arrays.asList(ids));
        return req;
    }

    @Test
    void suggestPrefersDemandReviewerThenCreatorThenHistory() {
        AiDefectAssignRow row = defect("B1", "O1", "C1");
        row.setDemandId("D1");
        row.setDemandReviewerUserId("R1");
        row.setDemandReviewerName("评审同学");
        row.setDemandCreatedBy("C0");
        when(defects.selectDefectRows(WS, Collections.singletonList("B1"), USER))
                .thenReturn(Collections.singletonList(row));
        when(defects.selectCategoryRecentOwners(WS, "C1", 200))
                .thenReturn(Arrays.asList("H1", "H1", "H1", "O1"));
        AppUser reviewer = new AppUser();
        reviewer.setId("R1");
        reviewer.setDisplayName("评审同学");
        when(users.selectById("R1")).thenReturn(reviewer);
        when(configs.resolve(USER, WS)).thenThrow(AppException.badRequest("团队 AI 未配置"));

        AiDefectAssignResponse out = service.suggest(USER, WS, req("B1"));

        assertTrue(out.isDegraded());
        assertEquals("团队 AI 未配置", out.getDegradedReason());
        assertFalse(out.isModelUsed());
        assertEquals(1, out.getItems().size());
        AiDefectAssignResponse.Item item = out.getItems().get(0);
        assertEquals(3, item.getCandidates().size());
        assertEquals(AiDefectAssignService.SRC_DEMAND_REVIEWER, item.getCandidates().get(0).getSource());
        assertEquals("评审同学", item.getCandidates().get(0).getName());
        assertEquals(AiDefectAssignService.SRC_DEMAND_CREATOR, item.getCandidates().get(1).getSource());
        assertEquals(AiDefectAssignService.SRC_CATEGORY_HISTORY, item.getCandidates().get(2).getSource());
        assertEquals("同模块近期缺陷指派最多（3/3）", item.getCandidates().get(2).getReason());
        assertEquals("R1", item.getRecommendation().getUserId());
        assertFalse(item.getRecommendation().isLowConfidence());
    }

    @Test
    void suggestUsesCategoryHistoryAndMarksSmallSamplesLowConfidence() {
        when(defects.selectDefectRows(WS, Collections.singletonList("B1"), USER))
                .thenReturn(Collections.singletonList(defect("B1", "O1", "C1")));
        when(defects.selectCategoryRecentOwners(WS, "C1", 200))
                .thenReturn(Arrays.asList("O1", "O1", "H1"));
        when(configs.resolve(USER, WS)).thenThrow(AppException.badRequest("团队 AI 未配置"));

        AiDefectAssignResponse out = service.suggest(USER, WS, req("B1"));

        AiDefectAssignResponse.Item item = out.getItems().get(0);
        assertEquals(1, item.getCandidates().size());
        assertEquals("H1", item.getRecommendation().getUserId());
        assertTrue(item.getRecommendation().isLowConfidence(), "样本只有 1 条，置信度应低于 0.6");
    }

    @Test
    void suggestGivesNoCandidateWhenHistoryOnlyHasCurrentOwner() {
        when(defects.selectDefectRows(WS, Collections.singletonList("B1"), USER))
                .thenReturn(Collections.singletonList(defect("B1", "O1", "C1")));
        when(defects.selectCategoryRecentOwners(WS, "C1", 200))
                .thenReturn(Arrays.asList("O1", "O1"));

        AiDefectAssignResponse out = service.suggest(USER, WS, req("B1"));

        AiDefectAssignResponse.Item item = out.getItems().get(0);
        assertTrue(item.getCandidates().isEmpty());
        assertNull(item.getRecommendation());
        assertFalse(out.isDegraded());
        assertFalse(out.isModelUsed());
        assertNull(out.getUsage());
        verify(client, never()).chat(org.mockito.ArgumentMatchers.any(), anyString(), anyString(), eq(true));
    }

    @Test
    void suggestSkipsRowsTheViewerCannotSee() {
        when(defects.selectDefectRows(WS, Arrays.asList("B1", "B2"), USER))
                .thenReturn(Collections.singletonList(defect("B1", "O1", "C1")));

        AiDefectAssignResponse out = service.suggest(USER, WS, req("B1", "B2"));

        assertEquals(1, out.getItems().size());
        assertEquals("B1", out.getItems().get(0).getTaskId());
    }

    @Test
    void suggestAcceptsOnlyModelPicksThatExistInRuleCandidates() {
        AiDefectAssignRow row = defect("B1", "O1", "C1");
        row.setDemandId("D1");
        row.setDemandReviewerUserId("R1");
        when(defects.selectDefectRows(WS, Collections.singletonList("B1"), USER))
                .thenReturn(Collections.singletonList(row));
        when(defects.selectCategoryRecentOwners(WS, "C1", 200))
                .thenReturn(Arrays.asList("H1", "H1", "H1"));
        AiConfig cfg = mock(AiConfig.class);
        when(configs.resolve(USER, WS)).thenReturn(cfg);
        AiClient.Reply reply = new AiClient.Reply();
        reply.content = "{\"items\":[{\"taskId\":\"B1\",\"userId\":\"H1\",\"confidence\":0.9,\"reason\":\"模块负责人\"}]}";
        when(client.chat(eq(cfg), anyString(), anyString(), eq(true))).thenReturn(reply);

        AiDefectAssignResponse out = service.suggest(USER, WS, req("B1"));

        assertTrue(out.isModelUsed());
        assertFalse(out.isDegraded());
        AiDefectAssignResponse.Item item = out.getItems().get(0);
        assertEquals("H1", item.getRecommendation().getUserId());
        assertEquals(0.9, item.getRecommendation().getConfidence());
        assertEquals("模块负责人", item.getRecommendation().getReason());
    }

    @Test
    void suggestFallsBackToRulesWhenModelPicksAreUnknown() {
        AiDefectAssignRow row = defect("B1", "O1", "C1");
        row.setDemandId("D1");
        row.setDemandReviewerUserId("R1");
        when(defects.selectDefectRows(WS, Collections.singletonList("B1"), USER))
                .thenReturn(Collections.singletonList(row));
        AiConfig cfg = mock(AiConfig.class);
        when(configs.resolve(USER, WS)).thenReturn(cfg);
        AiClient.Reply reply = new AiClient.Reply();
        reply.content = "{\"items\":[{\"taskId\":\"B1\",\"userId\":\"UX\",\"confidence\":0.99}]}";
        when(client.chat(eq(cfg), anyString(), anyString(), eq(true))).thenReturn(reply);

        AiDefectAssignResponse out = service.suggest(USER, WS, req("B1"));

        assertFalse(out.isModelUsed());
        assertTrue(out.isDegraded());
        assertEquals("模型返回无法解析，已按规则推荐", out.getDegradedReason());
        assertEquals("R1", out.getItems().get(0).getRecommendation().getUserId());
    }

    @Test
    void suggestRejectsEmptyAndOversizedBatches() {
        AppException empty = assertThrows(AppException.class, () -> service.suggest(USER, WS, new AiDefectAssignRequest()));
        assertEquals(400, empty.getCode());

        List<String> tooMany = new ArrayList<String>();
        for (int i = 0; i < 21; i++) {
            tooMany.add("B" + i);
        }
        AiDefectAssignRequest req = new AiDefectAssignRequest();
        req.setTaskIds(tooMany);
        AppException overflow = assertThrows(AppException.class, () -> service.suggest(USER, WS, req));
        assertEquals(400, overflow.getCode());
    }

    /* ---------- 单缺陷负责人建议（转缺陷弹窗 / 待领取缺陷详情） ---------- */

    private static AiDefectOwnerMemberRow member(String id, String name, String role, String jobTitle) {
        AiDefectOwnerMemberRow m = new AiDefectOwnerMemberRow();
        m.setUserId(id);
        m.setName(name);
        m.setUsername(id.toLowerCase());
        m.setRole(role);
        m.setJobTitle(jobTitle);
        m.setDisabled(Boolean.FALSE);
        return m;
    }

    private static AiDefectOwnerContextRow caseContext() {
        AiDefectOwnerContextRow ctx = new AiDefectOwnerContextRow();
        ctx.setId("TC1");
        ctx.setTitle("审批通过后订单状态未同步");
        ctx.setReqId(PROJECT);
        ctx.setReqName("订单中心");
        ctx.setDemandId("D1");
        ctx.setDemandNo(1024);
        ctx.setDemandTitle("订单中心对接企业微信审批");
        ctx.setDemandReviewerUserId("R1");
        ctx.setDemandCreatedBy("C0");
        ctx.setCategoryId("CAT1");
        return ctx;
    }

    private void stubOwnerLookups(AiDefectOwnerContextRow ctx, String excludeTaskId) {
        when(access.roleOf(WS, USER)).thenReturn("member");
        when(access.canView(eq(WS), anyString(), eq(PROJECT))).thenReturn(true);
        if (ctx.getItemType() == null) {
            when(access.can(WS, USER, PROJECT, AccessPolicyService.CAP_FILE_DEFECT)).thenReturn(true);
            when(defects.selectCaseContext(WS, ctx.getId())).thenReturn(ctx);
        } else {
            when(access.can(WS, USER, PROJECT, AccessPolicyService.CAP_EDIT_WORKITEM)).thenReturn(true);
            when(defects.selectTaskContext(WS, ctx.getId())).thenReturn(ctx);
        }
        when(defects.selectCategoryRecentOwners(WS, "CAT1", 200))
                .thenReturn(Arrays.asList("H1", "H1", "H1"));
        AiDefectOwnerSimilarRow similar = new AiDefectOwnerSimilarRow();
        similar.setId("B0");
        similar.setItemNo(1023);
        similar.setTitle("审批通过后订单状态未同步（回调 500）");
        similar.setDescription("审批回调 500");
        similar.setOwnerUserId("S1");
        similar.setOwner("相似负责人");
        when(defects.selectSimilarDefectRows(eq(WS), eq(PROJECT), eq(excludeTaskId), eq(200)))
                .thenReturn(Collections.singletonList(similar));
        when(defects.selectOwnerMembers(eq(WS), anyList())).thenReturn(Arrays.asList(
                member("R1", "王强", "member", "后端开发"),
                member("C0", "李雷", "member", "后端开发"),
                member("H1", "张敏", "member", "前端开发"),
                member("S1", "赵六", "member", "测试开发")));
        AiDefectOwnerLoadRow load = new AiDefectOwnerLoadRow();
        load.setUserId("R1");
        load.setOpenCount(12);
        when(defects.selectOpenLoadRows(eq(WS), anyList())).thenReturn(Collections.singletonList(load));
    }

    @Test
    void ownerSuggestRanksRuleSignalsAndDegradesWhenAiOff() {
        AiDefectOwnerContextRow ctx = caseContext();
        stubOwnerLookups(ctx, null);
        when(configs.resolve(USER, WS)).thenThrow(AppException.badRequest("团队 AI 未配置"));
        AiDefectOwnerSuggestRequest req = new AiDefectOwnerSuggestRequest();
        req.setCaseId("TC1");

        AiDefectOwnerSuggestResponse out = service.suggestOwner(USER, WS, req);

        assertTrue(out.isFound());
        assertTrue(out.isDegraded());
        assertEquals("团队 AI 未配置", out.getDegradedReason());
        assertFalse(out.isModelUsed());
        assertTrue(out.isCanAssign());
        assertEquals(4, out.getCandidates().size());
        AiDefectOwnerSuggestResponse.Candidate top = out.getCandidates().get(0);
        assertEquals(AiDefectAssignService.SRC_DEMAND_REVIEWER, top.getSource());
        assertEquals("王强", top.getName());
        assertEquals("后端开发", top.getRoleLabel());
        assertEquals(0.75, top.getConfidence(), 0.0001);
        assertEquals("R1", out.getRecommendation().getUserId());
        assertEquals("关联需求评审人", top.getSourceLabel());
        assertTrue(top.getSignals().get(0).contains("关联需求评审人「DM-1024"));
        assertTrue(top.getSignals().contains("当前负载 12 个未完成工作项（偏高）"));
        assertEquals(AiDefectAssignService.SRC_DEMAND_CREATOR, out.getCandidates().get(1).getSource());
        assertEquals(AiDefectAssignService.SRC_CATEGORY_HISTORY, out.getCandidates().get(2).getSource());
        assertEquals(AiDefectAssignService.SRC_SIMILAR_DEFECT, out.getCandidates().get(3).getSource());
        assertTrue(out.getCandidates().get(3).isLowConfidence(), "单条相似缺陷置信度低于 0.6");
    }

    @Test
    void ownerSuggestAcceptsOnlyModelPicksWithinCandidates() {
        AiDefectOwnerContextRow ctx = caseContext();
        stubOwnerLookups(ctx, null);
        AiConfig cfg = mock(AiConfig.class);
        when(configs.resolve(USER, WS)).thenReturn(cfg);
        AiClient.Reply reply = new AiClient.Reply();
        reply.content = "{\"userId\":\"C0\",\"confidence\":0.92,\"reason\":\"需求创建人最了解\"}";
        when(client.chat(eq(cfg), anyString(), anyString(), eq(true))).thenReturn(reply);
        AiDefectOwnerSuggestRequest req = new AiDefectOwnerSuggestRequest();
        req.setCaseId("TC1");

        AiDefectOwnerSuggestResponse out = service.suggestOwner(USER, WS, req);

        assertTrue(out.isModelUsed());
        assertFalse(out.isDegraded());
        assertEquals("C0", out.getRecommendation().getUserId());
        assertEquals(0.92, out.getRecommendation().getConfidence());
        assertEquals("需求创建人最了解", out.getRecommendation().getReason());
    }

    @Test
    void ownerSuggestFallsBackWhenModelPicksOutsideCandidates() {
        AiDefectOwnerContextRow ctx = caseContext();
        stubOwnerLookups(ctx, null);
        AiConfig cfg = mock(AiConfig.class);
        when(configs.resolve(USER, WS)).thenReturn(cfg);
        AiClient.Reply reply = new AiClient.Reply();
        reply.content = "{\"userId\":\"UX\",\"confidence\":0.99,\"reason\":\"编造的人\"}";
        when(client.chat(eq(cfg), anyString(), anyString(), eq(true))).thenReturn(reply);
        AiDefectOwnerSuggestRequest req = new AiDefectOwnerSuggestRequest();
        req.setCaseId("TC1");

        AiDefectOwnerSuggestResponse out = service.suggestOwner(USER, WS, req);

        assertFalse(out.isModelUsed());
        assertTrue(out.isDegraded());
        assertEquals("模型返回无法解析，已按规则推荐", out.getDegradedReason());
        assertEquals("R1", out.getRecommendation().getUserId());
    }

    @Test
    void ownerSuggestTaskContextOnlyAppliesToUnownedOpenBugAndMarksReadonly() {
        AiDefectOwnerContextRow ctx = new AiDefectOwnerContextRow();
        ctx.setId("B1");
        ctx.setTitle("登录超时");
        ctx.setItemType("bug");
        ctx.setReqId(PROJECT);
        ctx.setCategoryId("CAT1");
        ctx.setDemandId("D1");
        ctx.setDemandTitle("登录优化");
        ctx.setDemandReviewerUserId("R1");
        stubOwnerLookups(ctx, "B1");
        when(access.can(WS, USER, PROJECT, AccessPolicyService.CAP_EDIT_WORKITEM)).thenReturn(false);
        when(configs.resolve(USER, WS)).thenThrow(AppException.badRequest("未配置"));
        AiDefectOwnerSuggestRequest req = new AiDefectOwnerSuggestRequest();
        req.setTaskId("B1");

        AiDefectOwnerSuggestResponse out = service.suggestOwner(USER, WS, req);
        assertTrue(out.isFound());
        assertFalse(out.isCanAssign());
        assertEquals("你对该项目只有查看权限，不能指派负责人", out.getReadonlyReason());
        assertEquals(2, out.getCandidates().size(), "评审人 + 同模块历史；标题与相似缺陷不匹配");
        assertEquals("R1", out.getRecommendation().getUserId());

        AiDefectOwnerSuggestResponse degraded = service.suggestOwnerRuleOnly(USER, WS, req, "能力已关闭");
        assertTrue(degraded.isDegraded());
        assertEquals("能力已关闭", degraded.getDegradedReason());

        ctx.setOwnerUserId("O1");
        ctx.setOwner("旧负责人");
        assertFalse(service.suggestOwner(USER, WS, req).isFound());
        ctx.setOwnerUserId(null);
        ctx.setOwner(null);
        ctx.setClosed(Integer.valueOf(1));
        assertFalse(service.suggestOwner(USER, WS, req).isFound());
        ctx.setClosed(null);
        ctx.setItemType("task");
        assertFalse(service.suggestOwner(USER, WS, req).isFound());
    }

    @Test
    void ownerSuggestValidatesIdentifiersAndVisibility() {
        AiDefectOwnerSuggestRequest req = new AiDefectOwnerSuggestRequest();
        AppException missing = assertThrows(AppException.class, () -> service.suggestOwner(USER, WS, req));
        assertEquals(400, missing.getCode());

        when(access.roleOf(WS, USER)).thenReturn(null);
        req.setCaseId("TC1");
        AppException outsider = assertThrows(AppException.class, () -> service.suggestOwner(USER, WS, req));
        assertEquals(400, outsider.getCode());

        when(access.roleOf(WS, USER)).thenReturn("member");
        AiDefectOwnerContextRow ctx = caseContext();
        when(defects.selectCaseContext(WS, "TC1")).thenReturn(ctx);
        when(access.canView(WS, USER, PROJECT)).thenReturn(false);
        AiDefectOwnerSuggestResponse hidden = service.suggestOwner(USER, WS, req);
        assertFalse(hidden.isFound());
        assertTrue(hidden.getCandidates().isEmpty());
    }

    @Test
    void ownerSuggestSkipsViewerDisabledAndInvisibleCandidates() {
        AiDefectOwnerContextRow ctx = caseContext();
        stubOwnerLookups(ctx, null);
        ctx.setDemandCreatedBy("V1");
        AiDefectOwnerMemberRow disabled = member("V1", "停用成员", "member", null);
        disabled.setDisabled(Boolean.TRUE);
        when(defects.selectOwnerMembers(eq(WS), anyList())).thenReturn(Arrays.asList(
                member("R1", "王强", "viewer", null),
                disabled,
                member("S1", "赵六", "member", null)));
        when(defects.selectOpenLoadRows(eq(WS), anyList())).thenReturn(Collections.<AiDefectOwnerLoadRow>emptyList());
        when(access.canView(WS, "S1", PROJECT)).thenReturn(false);
        when(configs.resolve(USER, WS)).thenThrow(AppException.badRequest("未配置"));
        AiDefectOwnerSuggestRequest req = new AiDefectOwnerSuggestRequest();
        req.setCaseId("TC1");

        AiDefectOwnerSuggestResponse out = service.suggestOwner(USER, WS, req);

        assertTrue(out.isFound());
        assertTrue(out.getCandidates().isEmpty());
        assertNull(out.getRecommendation());
        assertFalse(out.isDegraded(), "没有候选时不调用模型，也不标降级");
    }
}
