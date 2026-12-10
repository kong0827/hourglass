package com.hourglass.service;

import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiDefectAssignRequest;
import com.hourglass.dto.AiDefectAssignResponse;
import com.hourglass.dto.AiDefectAssignRow;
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
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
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
}
