package com.hourglass.service;

import com.hourglass.common.AiClient;
import com.hourglass.common.AiIntents;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiAssistantAttachment;
import com.hourglass.dto.AiAssistantBootstrapView;
import com.hourglass.dto.AiAssistantConfirmRequest;
import com.hourglass.dto.AiAssistantConfirmResponse;
import com.hourglass.dto.AiAssistantDemandAssignCandidate;
import com.hourglass.dto.AiAssistantDemandGap;
import com.hourglass.dto.AiAssistantDemandTaskItem;
import com.hourglass.dto.AiAssistantDraft;
import com.hourglass.dto.AiAssistantMessage;
import com.hourglass.dto.AiAssistantMissing;
import com.hourglass.dto.AiAssistantPlanConfirmRequest;
import com.hourglass.dto.AiAssistantPlanConfirmResponse;
import com.hourglass.dto.AiAssistantPreview;
import com.hourglass.dto.AiAssistantPreviewChange;
import com.hourglass.dto.AiAssistantRunView;
import com.hourglass.dto.AiAssistantPlanStep;
import com.hourglass.dto.AiAssistantPlanStepEdit;
import com.hourglass.dto.AiAssistantPlanStepResult;
import com.hourglass.dto.AiAssistantRequest;
import com.hourglass.dto.AiAssistantResponse;
import com.hourglass.dto.AiCapability;
import com.hourglass.dto.AiCaseDraft;
import com.hourglass.dto.AiImportItem;
import com.hourglass.dto.AiTableImportResponse;
import com.hourglass.dto.AiTestCaseResponse;
import com.hourglass.dto.AiTaskBatchConfirmRequest;
import com.hourglass.dto.AiTaskBatchConfirmResponse;
import com.hourglass.dto.AiTaskBatchPreviewRequest;
import com.hourglass.dto.AiTaskBatchPreviewResponse;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiConfigView;
import com.hourglass.dto.AiAssistantContext;
import com.hourglass.dto.AiAssistantOption;
import com.hourglass.dto.BoardQuery;
import com.hourglass.dto.DemandActionRequest;
import com.hourglass.dto.DemandCommentRequest;
import com.hourglass.dto.DemandCommentView;
import com.hourglass.dto.DemandPage;
import com.hourglass.dto.DemandRecycleQuery;
import com.hourglass.dto.DemandRecycleRow;
import com.hourglass.dto.DemandReorderRequest;
import com.hourglass.dto.ReqDocView;
import com.hourglass.dto.DocCategoryNode;
import com.hourglass.dto.DocCategorySaveRequest;
import com.hourglass.dto.DocCategoryVisibilityRequest;
import com.hourglass.dto.DocTemplateSaveRequest;
import com.hourglass.dto.DocTemplateView;
import com.hourglass.dto.ReqDocCommentRequest;
import com.hourglass.dto.ReqDocCommentView;
import com.hourglass.dto.ReqDocNotifyRequest;
import com.hourglass.dto.ReqDocSaveRequest;
import com.hourglass.entity.ReqDocShare;
import com.hourglass.entity.Invite;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.entity.Workspace;
import com.hourglass.dto.InviteCreateRequest;
import com.hourglass.dto.AccessPolicyDto;
import com.hourglass.dto.MemberLabelOptions;
import com.hourglass.dto.ProfileUpdateRequest;
import com.hourglass.dto.WorkHoursRequest;
import com.hourglass.dto.NotificationPreferenceItem;
import com.hourglass.dto.ReleaseAccessScopeDto;
import com.hourglass.dto.GanttDepRequest;
import com.hourglass.dto.SubtaskRequest;
import com.hourglass.entity.Subtask;
import com.hourglass.entity.TaskComment;
import com.hourglass.entity.TaskDependency;
import com.hourglass.dto.DemandQuery;
import com.hourglass.dto.DemandSaveRequest;
import com.hourglass.dto.ReqProgress;
import com.hourglass.dto.BranchOutcomeRequest;
import com.hourglass.dto.GanttResponse;
import com.hourglass.dto.ReleasePrepNotifyRequest;
import com.hourglass.dto.ReleasePrepTaskRow;
import com.hourglass.dto.CatchupDecisionRequest;
import com.hourglass.dto.CatchupDraft;
import com.hourglass.dto.CatchupRisk;
import com.hourglass.dto.CatchupTimeGrid;
import com.hourglass.dto.CatchupTimeRequest;
import com.hourglass.dto.CatchupView;
import com.hourglass.entity.WorkspacePriority;
import com.hourglass.dto.ReqDocReorderRequest;
import com.hourglass.dto.ReqDocMoveRequest;
import com.hourglass.dto.TaskListResponse;
import com.hourglass.dto.TaskMoveRequest;
import com.hourglass.dto.TaskCancelRequest;
import com.hourglass.dto.TaskReopenRequest;
import com.hourglass.dto.TaskRestoreRequest;
import com.hourglass.dto.TaskPublicationJudgementBatchRequest;
import com.hourglass.dto.TaskSaveRequest;
import com.hourglass.dto.CaseQuery;
import com.hourglass.dto.CaseRunRequest;
import com.hourglass.dto.CaseRunStepResult;
import com.hourglass.dto.CaseRunView;
import com.hourglass.dto.CaseModuleNode;
import com.hourglass.dto.CaseOrderRequest;
import com.hourglass.dto.CaseSetSaveRequest;
import com.hourglass.dto.CaseSetView;
import com.hourglass.dto.TestCaseBatchRequest;
import com.hourglass.entity.CaseComment;
import com.hourglass.dto.TestCasePage;
import com.hourglass.dto.TestCaseSaveRequest;
import com.hourglass.dto.TestCaseView;
import com.hourglass.dto.PageResult;
import com.hourglass.entity.TestCaseRun;
import com.hourglass.dto.TestPlanSaveRequest;
import com.hourglass.dto.TestPlanView;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.Demand;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.entity.TestCase;
import com.hourglass.dto.ProjectVersionSaveRequest;
import com.hourglass.dto.BranchStatusRequest;
import com.hourglass.dto.BranchSaveRequest;
import com.hourglass.dto.MilestoneActionRequest;
import com.hourglass.dto.MilestoneView;
import com.hourglass.dto.ProjectRiskView;
import com.hourglass.dto.ColumnRequest;
import com.hourglass.dto.ProjectSetSaveRequest;
import com.hourglass.dto.ReqSaveRequest;
import com.hourglass.dto.RequirementDeleteResult;
import com.hourglass.entity.BoardColumn;
import com.hourglass.entity.Category;
import com.hourglass.entity.DevBranch;
import com.hourglass.entity.ProjectSet;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.ProjectVersion;
import com.hourglass.entity.Task;
import com.hourglass.entity.VersionReleasePlan;
import com.hourglass.entity.VersionRelease;
import com.hourglass.dto.DemandDeliveryJudgementRequest;
import com.hourglass.dto.ReleaseConfirmRequest;
import com.hourglass.dto.ReleasePlanRequest;
import com.hourglass.dto.ReleasePreviewRequest;
import com.hourglass.dto.ReleasePreviewResponse;
import com.hourglass.dto.VersionMembersResponse;
import com.hourglass.dto.VersionMemberView;
import com.hourglass.dto.VersionCommentRequest;
import com.hourglass.dto.VersionCommentView;
import com.hourglass.dto.VersionTestOverviewResponse;
import com.hourglass.dto.VersionTestSubmissionView;
import com.hourglass.dto.DeliveryNoteResponse;
import com.hourglass.dto.DeliveryNoteSaveRequest;
import com.hourglass.dto.DeliveryShareResponse;
import com.hourglass.entity.ReleasePlanShare;
import com.hourglass.mapper.AiAgentMapper;
import com.hourglass.mapper.CategoryMapper;
import com.hourglass.mapper.ProjectVersionMapper;
import com.hourglass.mapper.UserMapper;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.when;

/** 助手权限边界：隐藏项目、只读项目、他人草稿凭据都不能穿过服务端校验 */
class AiAssistantServiceTest {

    private static final String WS = "W1";
    private static final String USER = "U1";
    private static final String WS_NAME = "测试空间";

    private final AiConfigService configService = mock(AiConfigService.class);
    private final AiClient client = mock(AiClient.class);
    private final RequirementService requirementService = mock(RequirementService.class);
    private final ProjectAccessService projectAccess = mock(ProjectAccessService.class);
    private final TaskCommandService taskService = mock(TaskCommandService.class);
    private final DemandService demandService = mock(DemandService.class);
    private final TaskWorkflowService taskWorkflow = mock(TaskWorkflowService.class);
    private final TaskQueryService taskQuery = mock(TaskQueryService.class);
    private final WorkspaceMetaCache metaCache = mock(WorkspaceMetaCache.class);
    private final ReleasePermissionService releasePermission = mock(ReleasePermissionService.class);
    private final ProjectVersionMapper versionMapper = mock(ProjectVersionMapper.class);
    private final ProjectVersionService versionService = mock(ProjectVersionService.class);
    private final UserMapper userMapper = mock(UserMapper.class);
    private final AiAssistantInsightService insightService = mock(AiAssistantInsightService.class);
    private final AiCapabilityRegistry capabilityRegistry = mock(AiCapabilityRegistry.class);
    private final RequirementDocService docService = mock(RequirementDocService.class);
    private final SubtaskService subtaskService = mock(SubtaskService.class);
    private final GanttService ganttService = mock(GanttService.class);
    private final TaskCommentService taskCommentService = mock(TaskCommentService.class);
    private final DemandCommentService demandCommentService = mock(DemandCommentService.class);
    private final TimeLogService timeLogService = mock(TimeLogService.class);
    private final TestPlanService testPlanService = mock(TestPlanService.class);
    private final TestCaseService testCaseService = mock(TestCaseService.class);
    private final AiAgentPlanStore planStore = new MemoryPlanStore();
    private final AiAgentGovernanceService governance = mock(AiAgentGovernanceService.class);
    private final AiOpsService opsService = mock(AiOpsService.class);
    private final ProjectRiskService riskService = mock(ProjectRiskService.class);
    private final AiAssistantService service = new AiAssistantService(
            configService, client, requirementService, projectAccess, taskService, new AssistantFaqService(),
            new AssistantManualService(),
            demandService, taskWorkflow, taskQuery, metaCache, releasePermission, versionMapper, versionService,
            userMapper, insightService, capabilityRegistry, docService, subtaskService, ganttService, taskCommentService,
            demandCommentService, timeLogService, planStore, governance, null, new AiToolRegistry(), testPlanService, testCaseService, riskService, opsService);

    @org.junit.jupiter.api.BeforeEach
    void stubGovernancePreferences() {
        when(governance.preferences(anyString(), anyString())).thenReturn(new java.util.LinkedHashMap<String, String>());
    }

    // ==================== 固定模板只读查询 ====================

    @Test
    void queryRoutingIsStrictAboutOwnWorkOnly() {
        assertEquals("overdue", AiAssistantService.queryTypeOf("我有哪些逾期的任务？"));
        assertEquals("today", AiAssistantService.queryTypeOf("今天有什么到期的工作项"));
        assertEquals("soon", AiAssistantService.queryTypeOf("三天内要到期的有哪些"));
        assertEquals("blocked", AiAssistantService.queryTypeOf("我有被阻塞的任务吗"));
        assertEquals("open", AiAssistantService.queryTypeOf("我手上还有哪些没完成的活"));
        assertNull(AiAssistantService.queryTypeOf("逾期任务怎么设置提醒？"), "咨询类交给 FAQ");
        assertNull(AiAssistantService.queryTypeOf("团队里有哪些逾期的任务"), "只查本人负责的");
        assertNull(AiAssistantService.queryTypeOf("有哪些逾期的需求"), "需求不在模板范围");
        assertNull(AiAssistantService.queryTypeOf("把逾期的任务移到进行中"), "写动作不走查询");
        assertNull(AiAssistantService.queryTypeOf("帮我建一个本周五截止的任务"));
    }

    @Test
    void ownWorkNounPhrasesRouteWithoutQuestionWords() {
        assertEquals("overdue", AiAssistantService.queryTypeOf("我逾期的工作项"));
        assertEquals("overdue", AiAssistantService.queryTypeOf("我的逾期任务"));
        assertEquals("today", AiAssistantService.queryTypeOf("我今天到期的任务"));
        assertEquals("blocked", AiAssistantService.queryTypeOf("我被阻塞的工作项"));
        assertEquals("open", AiAssistantService.queryTypeOf("我的待办"));
        assertNull(AiAssistantService.queryTypeOf("逾期的工作项"), "不带「我」仍需疑问词");
        assertNull(AiAssistantService.queryTypeOf("我新建的逾期任务"), "写动作词不走查询");
        assertNull(AiAssistantService.queryTypeOf("我团队的逾期任务"), "团队范围不走本人模板");
        assertNull(AiAssistantService.queryTypeOf("我逾期的工作项，帮我移到进行中"), "带写动作不走查询");
    }

    @Test
    void overdueQueryIsOwnScopedAndKeepsTitlesOutOfAnswer() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        allow("P9", false, false);
        AppUser me = new AppUser();
        me.setDisplayName("张伟");
        when(userMapper.selectById(USER)).thenReturn(me);
        Task mine = task("K1", WS, "doing");
        mine.setOwnerUserId(USER);
        mine.setDueDate(LocalDate.of(2026, 11, 1));
        Task legacy = task("K2", WS, "backlog");
        Task sameName = task("K3", WS, "doing");
        sameName.setOwnerUserId("U2");
        Task hidden = task("K4", WS, "doing");
        hidden.setReqId("P9");
        TaskListResponse list = new TaskListResponse();
        list.getItems().addAll(Arrays.asList(mine, legacy, sameName, hidden));
        ArgumentCaptor<BoardQuery> bq = ArgumentCaptor.forClass(BoardQuery.class);
        when(taskQuery.list(eq(WS), eq(USER), bq.capture(), eq("due"), anyInt(), anyInt(), eq(false))).thenReturn(list);

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME, request("我有哪些逾期的任务？"));

        verifyNoInteractions(client);
        assertEquals("query", res.getIntent());
        assertEquals("over", bq.getValue().getDue());
        assertEquals(Arrays.asList("张伟"), bq.getValue().getOwners());
        assertEquals(2, res.getTotal(), "同名他人与隐藏项目里的工作项都不算");
        assertEquals("K1", res.getTasks().get(0).getId());
        assertEquals("项目甲", res.getTasks().get(0).getProjectName());
        assertEquals("2026-11-01", res.getTasks().get(0).getDueDate());
        assertEquals("#/board?task=K1", res.getTasks().get(0).getHref());
        assertTrue(res.getAnswer().contains("2 条"));
        assertFalse(res.getAnswer().contains("登录页"), "回答会回灌给模型，不能带工作项标题");
    }

    @Test
    void bootstrapOnlyReturnsWritableVisibleProjects() {
        member(USER);
        when(configService.view(USER, WS)).thenReturn(readyView());
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(
                project("P1", "可写项目"), project("P2", "只读项目"), project("P3", "隐藏项目")));
        allow("P1", true, true);
        allow("P2", true, false);
        allow("P3", false, false);

        AiAssistantBootstrapView view = service.bootstrap(USER, WS, WS_NAME);

        assertTrue(view.isAiReady());
        assertTrue(view.isCanCreate());
        assertEquals(1, view.getProjects().size());
        assertEquals("P1", view.getProjects().get(0).getId());
        assertEquals(4, view.getSuggestions().size());
        for (String s : view.getSuggestions().subList(0, 2)) {
            assertNotNull(AiAssistantService.queryTypeOf(s), "示例查询必须命中固定模板：" + s);
        }
    }

    @Test
    void viewerGetsNoWritableProjects() {
        when(projectAccess.roleOf(WS, USER)).thenReturn(ProjectAccessService.ROLE_VIEWER);
        when(configService.view(USER, WS)).thenReturn(readyView());
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目")));
        allow("P1", true, false);

        AiAssistantBootstrapView view = service.bootstrap(USER, WS, WS_NAME);

        assertFalse(view.isCanCreate());
        assertTrue(view.getProjects().isEmpty());
    }

    @Test
    void faqHitDoesNotCallModel() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(new ArrayList<ReqProgress>());

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME, request("如何创建一个任务？"));

        assertEquals("answer", res.getIntent());
        assertTrue(res.getAnswer().contains("新建"));
        assertTrue(res.isDegraded());
        assertEquals("内置说明（未调用模型）", res.getDegradedReason());
        assertNull(res.getUsage());
        assertTrue(res.getLinks().stream().anyMatch(l -> "#/board?new=1".equals(l.getHref())));
        verifyNoInteractions(client);
        verify(configService, never()).resolve(anyString(), anyString());
    }

    @Test
    void configMissingFallsBackToFaq() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(new ArrayList<ReqProgress>());
        when(configService.resolve(USER, WS)).thenThrow(AppException.badRequest(
                "你还没配置 AI：请先在「个人设置 → AI 设置」里选模型、填 API Key 并打开开关"));

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME,
                pageScopedRequest("这个版本的提测流程是什么？", "P1", "V1"));

        assertEquals("answer", res.getIntent());
        assertTrue(res.isDegraded());
        assertTrue(res.getAnswer().contains("提测"));
        assertTrue(res.getDegradedReason().startsWith("AI 暂不可用，以下为内置说明："));
        assertTrue(res.getDegradedReason().contains("你还没配置 AI"));
        verifyNoInteractions(client);
    }

    @Test
    void modelFailureFallsBackToFaq() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(new ArrayList<ReqProgress>());
        when(configService.resolve(USER, WS)).thenReturn(config());
        when(client.chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any()))
                .thenThrow(new AppException(502, "AI 服务调用失败（401）：API Key 无效"));

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME,
                pageScopedRequest("这个版本的提测流程是什么？", "P1", "V1"));

        assertEquals("answer", res.getIntent());
        assertTrue(res.isDegraded());
        assertTrue(res.getAnswer().contains("提测"));
        assertTrue(res.getDegradedReason().contains("AI 服务调用失败（401）"));
    }

    @Test
    void modelFailureWithoutFaqMatchStillFails() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(new ArrayList<ReqProgress>());
        when(configService.resolve(USER, WS)).thenReturn(config());
        when(client.chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any()))
                .thenThrow(new AppException(502, "AI 服务调用失败"));

        AppException e = assertThrows(AppException.class,
                () -> service.chat(USER, WS, WS_NAME, request("版本列表")));

        assertEquals(502, e.getCode());
    }

    @Test
    void streamFailureAfterDeltaDoesNotFallback() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(new ArrayList<ReqProgress>());
        when(configService.resolve(USER, WS)).thenReturn(config());
        when(client.chatStream(any(AiConfig.class), anyString(), anyString(), any(), any()))
                .thenAnswer(invocation -> {
                    Consumer<String> delta = invocation.getArgument(4);
                    delta.accept("{\"intent\":\"answer\",\"answer\":\"部分");
                    throw new AppException(502, "AI 服务返回错误：连接中断");
                });

        assertThrows(AppException.class, () -> service.chat(USER, WS, WS_NAME,
                pageScopedRequest("这个版本的提测流程是什么？", "P1", "V1"), text -> { }));
    }

    @Test
    void pageScopedQuestionSkipsFaqAndCallsModel() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "外接")));
        allow("P1", true, false);
        modelSays("{\"intent\":\"answer\",\"answer\":\"这个版本下有 3 张测试用例，2 张已执行。\"}");

        AiAssistantRequest req = request("这个版本测试用例");
        AiAssistantContext ctx = new AiAssistantContext();
        ctx.setView("version");
        ctx.setProjectId("P1");
        ctx.setVersionId("V1");
        req.setContext(ctx);

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME, req);

        assertEquals("answer", res.getIntent());
        assertTrue(res.getAnswer().contains("测试用例"));
        verify(client).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());
    }

    @Test
    void dataQuestionPromptOmitsFaqDigest() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(new ArrayList<ReqProgress>());
        when(configService.resolve(USER, WS)).thenReturn(config());
        when(client.chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any()))
                .thenReturn(reply("{\"intent\":\"answer\",\"answer\":\"版本列表在发布页\"}"));

        service.chat(USER, WS, WS_NAME, request("版本列表"));

        ArgumentCaptor<String> system = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<String> prompt = ArgumentCaptor.forClass(String.class);
        verify(client).chat(any(AiConfig.class), system.capture(), prompt.capture(), anyBoolean(), any());
        assertFalse(prompt.getValue().contains("帮助摘录（精选 FAQ"), "数据问题不要把 FAQ 概述喂给模型");
        assertTrue(system.getValue().contains("一律先只读查询取数"), "系统提示词要求数据问题先取数");
    }

    @Test
    void versionPlanCoversEachProjectAndDateAndNeverInventsNames() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(
                project("P1", "外接"), project("P2", "主机托管")));
        allow("P1", true, true);
        allow("P2", true, true);
        modelSays("{\"intent\":\"plan\",\"plan\":{\"steps\":["
                + "{\"action\":\"create_version\",\"draft\":{\"reqId\":\"P1\",\"targetDate\":\"2026-12-10\"}},"
                + "{\"action\":\"create_version\",\"draft\":{\"reqId\":\"P1\",\"targetDate\":\"2026-12-29\"}},"
                + "{\"action\":\"create_version\",\"draft\":{\"reqId\":\"P2\",\"targetDate\":\"2026-12-10\"}},"
                + "{\"action\":\"create_version\",\"draft\":{\"reqId\":\"P2\",\"targetDate\":\"2026-12-29\"}}]}}");
        Map<String, ProjectVersion> created = new HashMap<String, ProjectVersion>();
        when(versionService.create(eq(USER), eq(WS), any(ProjectVersionSaveRequest.class))).thenAnswer(invocation -> {
            ProjectVersionSaveRequest save = invocation.getArgument(2);
            ProjectVersion v = new ProjectVersion();
            v.setId("V-" + save.getReqId() + "-" + save.getTargetDate());
            v.setReqId(save.getReqId());
            v.setName(save.getName());
            v.setTargetDate(save.getTargetDate());
            created.put(v.getId(), v);
            return v;
        });
        when(versionService.detail(eq(WS), anyString(), eq(USER)))
                .thenAnswer(invocation -> created.get(invocation.getArgument(1)));

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME,
                request("为外接，主机托管创建两个版本，预计发布时间是12月10号和12月29日"));

        verify(configService).resolve(USER, WS);
        assertEquals("plan", chat.getIntent());
        assertEquals(4, chat.getPlan().getSteps().size());
        for (int i = 0; i < 4; i++) {
            AiAssistantPlanStep step = chat.getPlan().getSteps().get(i);
            assertEquals("create_version", step.getAction());
            assertTrue(step.getDraft().getTitle() == null || step.getDraft().getTitle().isEmpty(),
                    "名称不能按日期或序号自行编造");
            assertTrue(step.getMissing().stream().anyMatch(m -> "版本名称".equals(m.getLabel())),
                    "缺少名称时每一步都要标出");
        }
        assertEquals(LocalDate.of(2026, 12, 10), chat.getPlan().getSteps().get(0).getDraft().getTargetDate());
        assertEquals(LocalDate.of(2026, 12, 29), chat.getPlan().getSteps().get(3).getDraft().getTargetDate());

        AiAssistantPlanConfirmRequest req = planConfirm(chat.getRequestId());
        List<AiAssistantPlanStepEdit> edits = new ArrayList<AiAssistantPlanStepEdit>();
        String[] names = {"外接 12-10 发布", "外接 12-29 发布", "主机托管 12-10 发布", "主机托管 12-29 发布"};
        for (int i = 0; i < 4; i++) {
            AiAssistantPlanStepEdit edit = new AiAssistantPlanStepEdit();
            edit.setIndex(i);
            edit.setTitle(names[i]);
            edits.add(edit);
        }
        req.setSteps(edits);

        AiAssistantPlanConfirmResponse out = service.confirmPlan(USER, WS, req);

        assertEquals(4, out.getResults().size());
        for (AiAssistantPlanStepResult result : out.getResults()) {
            assertEquals("ok", result.getStatus(), result.getMessage());
        }
        ArgumentCaptor<ProjectVersionSaveRequest> saves =
                ArgumentCaptor.forClass(ProjectVersionSaveRequest.class);
        verify(versionService, org.mockito.Mockito.times(4)).create(eq(USER), eq(WS), saves.capture());
        assertEquals(Arrays.asList("P1", "P1", "P2", "P2"),
                Arrays.asList(saves.getAllValues().get(0).getReqId(), saves.getAllValues().get(1).getReqId(),
                        saves.getAllValues().get(2).getReqId(), saves.getAllValues().get(3).getReqId()));
        assertEquals(Arrays.asList(LocalDate.of(2026, 12, 10), LocalDate.of(2026, 12, 29),
                        LocalDate.of(2026, 12, 10), LocalDate.of(2026, 12, 29)),
                Arrays.asList(saves.getAllValues().get(0).getTargetDate(), saves.getAllValues().get(1).getTargetDate(),
                        saves.getAllValues().get(2).getTargetDate(), saves.getAllValues().get(3).getTargetDate()));
        assertEquals(names[3], saves.getAllValues().get(3).getName());
    }

    @Test
    void versionAttachQuickPromptsMapToDeterministicIntents() {
        assertEquals("attach_version_demands",
                AiAssistantService.versionAttachIntentOf("把本版本工作项对应的需求关联到这个版本"));
        assertEquals("attach_demand_tasks",
                AiAssistantService.versionAttachIntentOf("把本版本需求下的工作项补进版本范围"));
        assertEquals("attach_version_cases",
                AiAssistantService.versionAttachIntentOf("把本版本工作项关联的用例带入测试计划"));
        assertNull(AiAssistantService.versionAttachIntentOf("这个版本的需求还缺什么？"), "问句不能当写操作");
        assertNull(AiAssistantService.versionAttachIntentOf("工作项怎么关联需求"), "咨询不能当写操作");
        assertNull(AiAssistantService.versionAttachIntentOf("把支付网关 V2.1 工作项对应的需求关联到这个版本"),
                "点名其他版本的句子交给模型解析");
    }

    @Test
    void versionAttachQuickActionBuildsDraftWithoutModel() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        ProjectVersion version = new ProjectVersion();
        version.setId("V1");
        version.setWorkspaceId(WS);
        version.setReqId("P1");
        version.setName("V1.3");
        version.setStatus("planned");
        Task linked = task("K1", WS, "doing");
        linked.setDemandId("D1");
        version.setTasks(new ArrayList<Task>(Arrays.asList(linked)));
        when(versionService.list(WS, "P1", USER, true)).thenReturn(Arrays.asList(version));
        Demand demand = new Demand();
        demand.setId("D1");
        demand.setTitle("登录页改版");
        demand.setStatus("review");
        demand.setCanSchedule(Boolean.TRUE);
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(demand);

        AiAssistantRequest req = request("把本版本工作项对应的需求关联到这个版本");
        AiAssistantContext ctx = new AiAssistantContext();
        ctx.setView("version");
        ctx.setProjectId("P1");
        ctx.setVersionId("V1");
        req.setContext(ctx);

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME, req);

        assertEquals("attach_version_demands", res.getIntent());
        assertNotNull(res.getDraft(), "应直接出草稿卡片");
        assertEquals("P1", res.getDraft().getReqId());
        assertEquals("V1", res.getDraft().getVersionId());
        assertEquals(Arrays.asList("D1"), res.getDraft().getAttachDemandIds());
        verifyNoInteractions(client);
    }

    @Test
    void versionAttachDemandTasksListsCandidatesAndExplainsSkips() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        ProjectVersion version = version("V1", "P1", "V1.3", "planned", 1L);
        when(versionService.list(WS, "P1", USER, true)).thenReturn(Arrays.asList(version));
        when(versionService.coverageProjectIds(WS, version)).thenReturn(Arrays.asList("P1"));
        when(opsService.versionTaskIds(WS, "V1")).thenReturn(Arrays.asList("K1"));
        Demand demand = new Demand();
        demand.setId("D1");
        demand.setTitle("尽调字段必填");
        demand.setStatus("plan");
        DemandPage page = new DemandPage();
        page.setItems(new ArrayList<Demand>(Arrays.asList(demand)));
        when(demandService.page(eq(WS), eq(USER), any(DemandQuery.class))).thenReturn(page);
        Task inVersion = task("K1", WS, "doing");
        inVersion.setTitle("补必填校验");
        inVersion.setDemandId("D1");
        Task canceled = task("K2", WS, "canceled");
        canceled.setTitle("旧方案");
        canceled.setDemandId("D1");
        Task fresh = task("K3", WS, "todo");
        fresh.setTitle("新增导出");
        fresh.setDemandId("D1");
        when(demandService.tasks(WS, USER, "D1", 0, 100)).thenReturn(
                PageResult.of(new ArrayList<Task>(Arrays.asList(inVersion, canceled, fresh)), 3, 0, 100));

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME,
                pageScopedRequest("把本版本需求下的工作项补进版本范围", "P1", "V1"));

        assertEquals("attach_demand_tasks", res.getIntent());
        assertNotNull(res.getDraft());
        assertEquals(Arrays.asList("K3"), res.getDraft().getAttachTaskIds());
        assertTrue(res.getDraft().getAttachTaskSkipped().contains("「补必填校验」已在版本范围内"));
        assertTrue(res.getDraft().getAttachTaskSkipped().contains("「旧方案」已取消"));
        verifyNoInteractions(client);
    }

    @Test
    void versionAttachDemandTasksSaysWhenVersionHasNoPlannedDemand() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        ProjectVersion version = version("V1", "P1", "V1.3", "planned", 1L);
        when(versionService.list(WS, "P1", USER, true)).thenReturn(Arrays.asList(version));
        when(versionService.coverageProjectIds(WS, version)).thenReturn(Arrays.asList("P1"));
        when(opsService.versionTaskIds(WS, "V1")).thenReturn(new ArrayList<String>());
        when(demandService.page(eq(WS), eq(USER), any(DemandQuery.class))).thenReturn(new DemandPage());

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME,
                pageScopedRequest("把本版本需求下的工作项补进版本范围", "P1", "V1"));

        assertEquals("attach_demand_tasks", res.getIntent());
        assertTrue(res.getDraft().getAttachTaskIds().isEmpty());
        assertEquals(Arrays.asList("本版本还没有已排期的需求"), res.getDraft().getAttachTaskSkipped());
        verifyNoInteractions(client);
    }

    @Test
    void versionAttachPreviewOnlyCountsSelectedRows() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        ProjectVersion version = new ProjectVersion();
        version.setId("V1");
        version.setWorkspaceId(WS);
        version.setReqId("P1");
        version.setName("V1.3");
        version.setStatus("planned");
        Task linked1 = task("K1", WS, "doing");
        linked1.setDemandId("D1");
        Task linked2 = task("K2", WS, "doing");
        linked2.setDemandId("D2");
        version.setTasks(new ArrayList<Task>(Arrays.asList(linked1, linked2)));
        when(versionService.list(WS, "P1", USER, true)).thenReturn(Arrays.asList(version));
        Demand d1 = new Demand();
        d1.setId("D1");
        d1.setTitle("登录页改版");
        d1.setStatus("review");
        d1.setCanSchedule(Boolean.TRUE);
        Demand d2 = new Demand();
        d2.setId("D2");
        d2.setTitle("账单导出");
        d2.setStatus("review");
        d2.setCanSchedule(Boolean.TRUE);
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(d1);
        when(demandService.getVisible(WS, USER, "D2")).thenReturn(d2);

        AiAssistantRequest req = request("把本版本工作项对应的需求关联到这个版本");
        AiAssistantContext ctx = new AiAssistantContext();
        ctx.setView("version");
        ctx.setProjectId("P1");
        ctx.setVersionId("V1");
        req.setContext(ctx);
        AiAssistantResponse res = service.chat(USER, WS, WS_NAME, req);
        assertEquals(Arrays.asList("D1", "D2"), res.getDraft().getAttachDemandIds());

        AiAssistantConfirmRequest confirm = new AiAssistantConfirmRequest();
        confirm.setRequestId(res.getRequestId());
        confirm.setAttachDemandIds(Arrays.asList("D1"));
        AiAssistantPreview preview = service.preview(USER, WS, confirm);

        /* 版本名称 + 仅勾选的 D1；未勾选的 D2 不在预检里 */
        assertEquals(2, preview.getChanges().size());
        assertEquals("登录页改版", preview.getChanges().get(1).getLabel());
        assertFalse(preview.getChanges().stream().anyMatch(c -> "账单导出".equals(c.getLabel())));
    }

    @Test
    void versionNameSuggestionsFollowExistingNamesAndAreMarkedAsSuggestions() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(
                project("P1", "外接"), project("P2", "主机托管")));
        allow("P1", true, true);
        allow("P2", true, true);
        when(versionMapper.selectByReq(WS, "P1")).thenReturn(Arrays.asList(
                version("V1", "P1", "V1.0", "released", 1L),
                version("V2", "P1", "V1.1", "planned", 2L)));
        when(versionMapper.selectByReq(WS, "P2")).thenReturn(new ArrayList<ProjectVersion>());
        modelSays("{\"intent\":\"plan\",\"plan\":{\"summary\":\"为两个项目各创建一个版本\",\"steps\":["
                + "{\"action\":\"create_version\",\"draft\":{\"reqId\":\"P1\",\"title\":\"V1.2\",\"targetDate\":\"2026-12-03\"}},"
                + "{\"action\":\"create_version\",\"draft\":{\"reqId\":\"P2\",\"title\":\"V1.0\",\"targetDate\":\"2026-12-03\"}}]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME,
                request("帮我把外接项目和主机托管项目各创建一个版本"));

        ArgumentCaptor<String> prompt = ArgumentCaptor.forClass(String.class);
        verify(client).chat(any(AiConfig.class), anyString(), prompt.capture(), anyBoolean(), any());
        assertTrue(prompt.getValue().contains("现有版本"), "生成前要把目标项目的现有版本交给模型参考");
        assertTrue(prompt.getValue().contains("V1.0、V1.1"));
        assertTrue(prompt.getValue().contains("下一个候选：V1.2"), "统一 V主.次 命名时给出下一个候选");
        assertEquals("plan", chat.getIntent());
        assertTrue(chat.getPlan().getSteps().get(0).getDraft().getTitleSuggested(),
                "用户没说的名称只能算建议");
        assertTrue(chat.getPlan().getSteps().get(1).getDraft().getTitleSuggested(),
                "没有历史命名的项目更不能把自拟名称当规则");
        assertTrue(chat.getPlan().getSummary().contains("建议"), "摘要要标明名称只是建议");

        modelSays("{\"intent\":\"create_version\",\"draft\":{\"reqId\":\"P1\",\"title\":\"V2.0\","
                + "\"targetDate\":\"2026-12-03\"}}");
        AiAssistantResponse explicit = service.chat(USER, WS, WS_NAME,
                request("在外接项目建一个版本，名称用 V2.0"));
        assertNull(explicit.getDraft().getTitleSuggested(), "用户原话明确给出的名称不打建议标记");
    }

    @Test
    void createVersionWithoutMentionedDateAsksForItInsteadOfUsingModelDate() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        modelSays("{\"intent\":\"create_version\",\"draft\":{\"reqId\":\"P1\",\"title\":\"V1.0\","
                + "\"targetDate\":\"2026-12-03\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("帮我在项目甲建一个版本"));

        assertEquals("clarify", chat.getIntent());
        assertNull(chat.getDraft().getTargetDate(), "用户没提日期时不能采信模型自拟的发布日期");
        assertTrue(chat.getMissing().stream().anyMatch(m -> "目标发布日期".equals(m.getLabel())));
    }

    @Test
    void planWithoutDateDropsModelSuppliedTargetDates() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(
                project("P1", "项目甲"), project("P2", "项目乙")));
        allow("P1", true, true);
        allow("P2", true, true);
        modelSays("{\"intent\":\"plan\",\"plan\":{\"steps\":["
                + "{\"action\":\"create_version\",\"draft\":{\"reqId\":\"P1\",\"targetDate\":\"2026-12-03\"}},"
                + "{\"action\":\"create_version\",\"draft\":{\"reqId\":\"P2\",\"targetDate\":\"2026-12-03\"}}]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("给项目甲和项目乙各建一个版本"));

        assertEquals("plan", chat.getIntent());
        for (AiAssistantPlanStep step : chat.getPlan().getSteps()) {
            assertNull(step.getDraft().getTargetDate(), "计划里也不能用模型按今天补的日期");
            assertTrue(step.getMissing().stream().anyMatch(m -> "目标发布日期".equals(m.getLabel())));
        }
    }

    @Test
    void updateVersionNameNotInUserWordsIsMarkedAsSuggestion() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        ProjectVersion original = version("V1", "P1", "V1.0", "planned", 4L);
        when(versionService.list(WS, "P1", USER, true)).thenReturn(Arrays.asList(original));
        when(versionService.detail(WS, "V1", USER)).thenReturn(original);
        modelSays("{\"intent\":\"update_version\",\"draft\":{\"versionId\":\"V1\",\"reqId\":\"P1\","
                + "\"title\":\"V1.1\",\"targetDate\":\"2026-12-20\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把 V1.0 推迟到 12 月 20 日"));

        assertEquals("update_version", chat.getIntent());
        assertEquals(Boolean.TRUE, chat.getDraft().getTitleSuggested(), "用户没说改名时，模型补的名称只能算建议");
        assertEquals(LocalDate.of(2026, 12, 20), chat.getDraft().getTargetDate(), "用户明确给出的日期要保留");
    }

    @Test
    void versionDraftFlagsMissingNameAndRejectsReadOnlyOrHiddenProject() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(
                project("P1", "可写甲"), project("P2", "只读项目")));
        allow("P1", true, true);
        allow("P2", true, false);
        modelSays("{\"intent\":\"create_version\",\"draft\":{\"projectName\":\"只读项目\","
                + "\"targetDate\":\"2026-12-10\"}}");

        AiAssistantResponse readOnly = service.chat(USER, WS, WS_NAME, request("给只读项目建一个版本"));
        assertEquals("clarify", readOnly.getIntent(), "缺名称先追问，确认时再按当前权限复核");
        assertEquals("P1", readOnly.getDraft().getReqId(), "只读项目不能进草稿，回落到唯一可写项目");
        assertTrue(readOnly.getMissing().stream().anyMatch(m -> "版本名称".equals(m.getLabel())));
        AiAssistantConfirmRequest deny = confirmOf(readOnly.getRequestId());
        deny.setTitle("只读版本");
        deny.setReqId("P2");
        AppException denied = assertThrows(AppException.class,
                () -> service.confirm(USER, WS, deny));
        assertEquals(403, denied.getCode(), "确认时按请求里的项目重新校验写权限");

        modelSays("{\"intent\":\"create_version\",\"draft\":{\"reqId\":\"P1\","
                + "\"targetDate\":\"2026-12-10\"}}");
        AiAssistantResponse noName = service.chat(USER, WS, WS_NAME, request("建一个 12 月 10 日发布的版本"));
        AiAssistantConfirmRequest blank = confirmOf(noName.getRequestId());
        AppException missingName = assertThrows(AppException.class,
                () -> service.confirm(USER, WS, blank));
        assertEquals(400, missingName.getCode());
        verifyNoInteractions(versionService);
    }

    @Test
    void flowQuestionGetsManualExcerptInPrompt() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(new ArrayList<ReqProgress>());
        when(configService.resolve(USER, WS)).thenReturn(config());
        when(client.chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any()))
                .thenReturn(reply("{\"intent\":\"answer\",\"answer\":\"缺陷随看板列流转\"}"));

        service.chat(USER, WS, WS_NAME, request("缺陷和任务的状态有什么区别？"));

        ArgumentCaptor<String> prompt = ArgumentCaptor.forClass(String.class);
        verify(client).chat(any(AiConfig.class), anyString(), prompt.capture(), anyBoolean(), any());
        assertTrue(prompt.getValue().contains("手册节选"), "流程类问题要带上手册原文");
        assertTrue(prompt.getValue().contains("9.2 缺陷"), "应命中手册「9.2 缺陷」");
        assertTrue(prompt.getValue().contains("回归"), "摘录要覆盖回归状态口径");
    }

    @Test
    void hiddenProjectNeverEntersPromptAndReadOnlyProjectIsNotDrafted() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(
                project("P1", "可写甲"), project("P4", "可写乙"),
                project("P2", "只读项目"), project("P3", "隐藏项目")));
        allow("P1", true, true);
        allow("P4", true, true);
        allow("P2", true, false);
        allow("P3", false, false);
        when(configService.resolve(USER, WS)).thenReturn(config());
        when(client.chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any()))
                .thenReturn(reply("{\"intent\":\"create_task\",\"answer\":\"整理好了\","
                        + "\"links\":[{\"href\":\"#/board\"},{\"href\":\"javascript:alert(1)\"}],"
                        + "\"draft\":{\"title\":\"修复登录页\",\"itemType\":\"task\",\"reqId\":\"P2\","
                        + "\"priority\":\"P1\",\"dueDate\":\"2026-11-13\"}}"));

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME, request("帮我建一个周五截止的登录页任务"));

        ArgumentCaptor<String> prompt = ArgumentCaptor.forClass(String.class);
        verify(client).chat(any(AiConfig.class), anyString(), prompt.capture(), anyBoolean(), any());
        assertTrue(prompt.getValue().contains("可写甲"));
        assertFalse(prompt.getValue().contains("隐藏项目"), "隐藏项目不能进入提示词");
        assertTrue(prompt.getValue().contains("只读项目"), "可见只读项目可以作为上下文，但不能被选");

        assertEquals("clarify", res.getIntent());
        assertNotNull(res.getDraft());
        assertNull(res.getDraft().getReqId(), "只读项目不能被模型指定为草稿项目");
        AiAssistantMissing missing = res.getMissing().get(0);
        assertEquals("reqId", missing.getField());
        assertEquals(2, missing.getOptions().size());
        assertTrue(missing.getOptions().stream().noneMatch(o -> "P2".equals(o.getValue())));
        assertEquals(1, res.getLinks().size(), "白名单外链接必须丢弃");
        assertEquals("#/board", res.getLinks().get(0).getHref());
    }

    @Test
    void confirmUsesServerCachedDraftAndCreatesTask() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(configService.resolve(USER, WS)).thenReturn(config());
        when(client.chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any()))
                .thenReturn(reply("{\"intent\":\"create_task\",\"answer\":\"整理好了\","
                        + "\"draft\":{\"title\":\"登录页改版上线\",\"description\":\"完成改版并上线\","
                        + "\"itemType\":\"task\",\"reqId\":\"P1\",\"priority\":\"P1\",\"dueDate\":\"2026-11-13\"}}"));

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("帮我建一个周五截止的登录页改版任务"));
        assertNotNull(chat.getRequestId());
        assertEquals("create_task", chat.getIntent());

        Task task = new Task();
        task.setId("K100");
        task.setTitle("登录页改版上线");
        when(taskService.create(eq(USER), eq(WS), any(TaskSaveRequest.class))).thenReturn(task);

        AiAssistantConfirmRequest confirm = new AiAssistantConfirmRequest();
        confirm.setRequestId(chat.getRequestId());
        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirm);

        assertEquals("K100", out.getTaskId());
        assertEquals("#/board?task=K100", out.getHref());

        ArgumentCaptor<TaskSaveRequest> save = ArgumentCaptor.forClass(TaskSaveRequest.class);
        verify(taskService).create(eq(USER), eq(WS), save.capture());
        assertEquals("P1", save.getValue().getReqId());
        assertEquals("backlog", save.getValue().getBoardColumn());
        assertEquals("P1", save.getValue().getPriority());
        assertEquals(LocalDate.of(2026, 11, 13), save.getValue().getDueDate());
        assertNull(save.getValue().getOwnerUserId(), "助手不替用户猜负责人");

        /* 重复点击同一次确认只能创建一次 */
        AiAssistantConfirmResponse again = service.confirm(USER, WS, confirm);
        assertEquals("K100", again.getTaskId());
        verify(taskService).create(eq(USER), eq(WS), any(TaskSaveRequest.class));
    }

    @Test
    void createTaskResolvesOwnerNameAndAppliesInlineFieldEdits() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        assignableMembers();
        when(configService.resolve(USER, WS)).thenReturn(config());
        modelSays("{\"intent\":\"create_task\",\"draft\":{\"title\":\"登录页改版\","
                + "\"reqId\":\"P1\",\"ownerUserId\":\"张三\",\"priority\":\"P2\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("建一个登录页改版任务交给张三"));
        assertEquals("create_task", chat.getIntent());
        assertEquals("U2", chat.getDraft().getOwnerUserId());
        assertEquals("张三", chat.getDraft().getOwnerName());
        assertEquals(2, chat.getDraft().getOwnerOptions().size());

        Task created = task("K9", WS, "backlog");
        created.setTitle("登录页改版");
        when(taskService.create(eq(USER), eq(WS), any(TaskSaveRequest.class))).thenReturn(created);
        AiAssistantConfirmRequest confirm = confirmOf(chat.getRequestId());
        confirm.setOwnerUserId("U3");
        confirm.setPriority("P1");
        confirm.setStartDate(LocalDate.of(2026, 12, 2));
        confirm.setDueDate(LocalDate.of(2026, 12, 4));
        confirm.setDescription("行内补充描述");
        service.confirm(USER, WS, confirm);

        ArgumentCaptor<TaskSaveRequest> save = ArgumentCaptor.forClass(TaskSaveRequest.class);
        verify(taskService).create(eq(USER), eq(WS), save.capture());
        assertEquals("U3", save.getValue().getOwnerUserId());
        assertEquals("李四", save.getValue().getOwner());
        assertEquals("P1", save.getValue().getPriority());
        assertEquals(LocalDate.of(2026, 12, 2), save.getValue().getStartDate());
        assertEquals(LocalDate.of(2026, 12, 4), save.getValue().getDueDate());
        assertEquals("行内补充描述", save.getValue().getDescription());
    }

    @Test
    void duplicateOwnerNameRequiresSelectionInsteadOfGuessing() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        assignableMembers();
        AppUser duplicate = new AppUser();
        duplicate.setId("U4");
        duplicate.setUsername("zhangsan2");
        duplicate.setDisplayName("张三");
        when(userMapper.selectWorkspaceAssignable(WS)).thenReturn(Arrays.asList(
                user("U2", "zhangsan", "张三"), user("U3", "lisi", "李四"), duplicate));
        when(configService.resolve(USER, WS)).thenReturn(config());
        modelSays("{\"intent\":\"create_task\",\"draft\":{\"title\":\"登录页改版\","
                + "\"reqId\":\"P1\",\"ownerUserId\":\"张三\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("建一个登录页改版任务交给张三"));

        assertEquals("clarify", chat.getIntent());
        assertNull(chat.getDraft().getOwnerUserId());
        assertEquals("ownerUserId", chat.getMissing().get(0).getField());
        assertEquals(3, chat.getMissing().get(0).getOptions().size());
        verifyNoInteractions(taskService);
    }

    @Test
    void createTaskRejectsOwnerWhoLeftWorkspaceBeforeConfirmation() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        assignableMembers();
        when(configService.resolve(USER, WS)).thenReturn(config());
        modelSays("{\"intent\":\"create_task\",\"draft\":{\"title\":\"登录页改版\","
                + "\"reqId\":\"P1\",\"ownerUserId\":\"U2\"}}");
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("建任务交给张三"));
        when(userMapper.selectWorkspaceAssignable(WS)).thenReturn(Arrays.asList(user("U3", "lisi", "李四")));

        AppException error = assertThrows(AppException.class,
                () -> service.confirm(USER, WS, confirmOf(chat.getRequestId())));

        assertEquals(400, error.getCode());
        verifyNoInteractions(taskService);
    }

    @Test
    void updateTaskResolvesOwnerNameAndPreservesStatusAndCas() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        assignableMembers();
        Task old = task("K1", WS, "doing");
        old.setOwnerUserId("U3");
        old.setUpdatedAt(java.time.LocalDateTime.of(2026, 12, 1, 9, 0));
        when(taskQuery.forDeepLink(USER, "K1")).thenReturn(old);
        when(taskService.update(eq(USER), eq(WS), eq("K1"), any(TaskSaveRequest.class))).thenAnswer(invocation -> {
            TaskSaveRequest save = invocation.getArgument(3);
            Task updated = task("K1", WS, "doing");
            updated.setOwnerUserId(save.getOwnerUserId());
            return updated;
        });
        when(configService.resolve(USER, WS)).thenReturn(config());
        modelSays("{\"intent\":\"update_task\",\"draft\":{\"taskId\":\"K1\",\"ownerUserId\":\"张三\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把登录页改版分配给张三"));
        assertEquals("update_task", chat.getIntent());
        service.confirm(USER, WS, confirmOf(chat.getRequestId()));

        ArgumentCaptor<TaskSaveRequest> save = ArgumentCaptor.forClass(TaskSaveRequest.class);
        verify(taskService).update(eq(USER), eq(WS), eq("K1"), save.capture());
        assertEquals("U2", save.getValue().getOwnerUserId());
        assertEquals("doing", save.getValue().getBoardColumn());
        assertEquals(old.getUpdatedAt(), save.getValue().getOldUpdatedAt());
    }

    @Test
    void updateTaskResolvesSameProjectDemandQueryAndLinksOnConfirm() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Task old = task("K1", WS, "doing");
        when(taskQuery.forDeepLink(USER, "K1")).thenReturn(old);
        searchReturns(demand("D1", "P1", "pass", 7L));
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(demand("D1", "P1", "pass", 7L));
        modelSays("{\"intent\":\"update_task\",\"draft\":{\"taskId\":\"K1\",\"linkDemandQuery\":\"对账\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把登录页改版关联到对账那条需求"));

        assertEquals("update_task", chat.getIntent());
        assertEquals("D1", chat.getDraft().getLinkDemandId(), "同项目唯一命中应直接解析成确认值");
        assertEquals("需求 D1", chat.getDraft().getLinkDemandTitle());
        assertTrue(values(chat.getDraft().getDemandCandidates()).contains("D1"));

        AiAssistantPreview preview = service.preview(USER, WS, confirmOf(chat.getRequestId()));
        assertEquals("未关联", changeOf(preview, "linkDemandId").getBefore());
        assertEquals("需求 D1", changeOf(preview, "linkDemandId").getAfter());

        when(taskService.update(eq(USER), eq(WS), eq("K1"), any(TaskSaveRequest.class))).thenReturn(old);
        service.confirm(USER, WS, confirmOf(chat.getRequestId()));

        ArgumentCaptor<TaskSaveRequest> save = ArgumentCaptor.forClass(TaskSaveRequest.class);
        verify(taskService).update(eq(USER), eq(WS), eq("K1"), save.capture());
        assertEquals("D1", save.getValue().getDemandId());
    }

    @Test
    void updateTaskLinkDemandRejectsCrossProjectHitAndAsksToChooseAgain() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Task old = task("K1", WS, "doing");
        when(taskQuery.forDeepLink(USER, "K1")).thenReturn(old);
        /* 搜到了别的项目的需求：不能自动关联，也不能塞进候选 */
        searchReturns(demand("D2", "P2", "pass", 3L));
        modelSays("{\"intent\":\"update_task\",\"draft\":{\"taskId\":\"K1\",\"linkDemandQuery\":\"对账\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把登录页改版关联到对账那条需求"));

        assertNull(chat.getDraft().getLinkDemandId());
        assertEquals("对账", chat.getDraft().getLinkDemandQuery());
        assertTrue(chat.getDraft().getDemandCandidates().isEmpty(), "跨项目需求不能出现在候选里");
        /* 预检只读，把问题放进 warnings 而不是抛给调用方 */
        AiAssistantPreview preview = service.preview(USER, WS, confirmOf(chat.getRequestId()));
        assertFalse(preview.isCanExecute());
        assertTrue(preview.getWarnings().get(0).contains("没有唯一匹配"));
        AppException confirm = assertThrows(AppException.class,
                () -> service.confirm(USER, WS, confirmOf(chat.getRequestId())));
        assertEquals(400, confirm.getCode());
        assertTrue(confirm.getMessage().contains("重新选择"));
        verifyNoInteractions(taskService);
    }

    @Test
    void updateTaskLinkDemandCanBeChosenOnCardAfterQueryMissed() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Task old = task("K1", WS, "doing");
        when(taskQuery.forDeepLink(USER, "K1")).thenReturn(old);
        searchReturns();
        modelSays("{\"intent\":\"update_task\",\"draft\":{\"taskId\":\"K1\",\"linkDemandQuery\":\"对账\"}}");
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把登录页改版关联到对账那条需求"));
        assertNull(chat.getDraft().getLinkDemandId());
        Demand chosen = demand("D1", "P1", "pass", 7L);
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(chosen);

        AiAssistantConfirmRequest confirm = confirmOf(chat.getRequestId());
        confirm.setLinkDemandId("D1");
        AiAssistantPreview preview = service.preview(USER, WS, confirm);
        assertEquals("需求 D1", changeOf(preview, "linkDemandId").getAfter());
        when(taskService.update(eq(USER), eq(WS), eq("K1"), any(TaskSaveRequest.class))).thenReturn(old);
        service.confirm(USER, WS, confirm);

        ArgumentCaptor<TaskSaveRequest> save = ArgumentCaptor.forClass(TaskSaveRequest.class);
        verify(taskService).update(eq(USER), eq(WS), eq("K1"), save.capture());
        assertEquals("D1", save.getValue().getDemandId());
    }

    @Test
    void oneSentencePlanCreatesMovesAndReassignsNewTask() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        assignableMembers();
        Task created = task("K9", WS, "backlog");
        created.setTitle("登录页改版");
        when(taskService.create(eq(USER), eq(WS), any(TaskSaveRequest.class))).thenReturn(created);
        when(taskQuery.forDeepLink(USER, "K9")).thenReturn(created);
        when(taskWorkflow.move(eq(USER), eq(WS), eq("K9"), any(TaskMoveRequest.class))).thenAnswer(invocation -> {
            Map<String, Object> moved = new HashMap<String, Object>();
            Task movedTask = task("K9", WS, "doing");
            moved.put("task", movedTask);
            moved.put("to", "doing");
            when(taskQuery.forDeepLink(USER, "K9")).thenReturn(movedTask);
            return moved;
        });
        when(taskService.update(eq(USER), eq(WS), eq("K9"), any(TaskSaveRequest.class))).thenAnswer(invocation -> {
            TaskSaveRequest save = invocation.getArgument(3);
            Task updated = task("K9", WS, "doing");
            updated.setOwnerUserId(save.getOwnerUserId());
            return updated;
        });
        when(configService.resolve(USER, WS)).thenReturn(config());
        modelSays("{\"intent\":\"plan\",\"plan\":{\"steps\":["
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"登录页改版\",\"reqId\":\"P1\",\"ownerUserId\":\"张三\"}},"
                + "{\"action\":\"move_task\",\"draft\":{\"taskIdFromStep\":0,\"targetColumn\":\"doing\"}},"
                + "{\"action\":\"update_task\",\"draft\":{\"taskIdFromStep\":0,\"ownerUserId\":\"李四\"}}]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME,
                request("建一个登录页改版任务交给张三，移到进行中再分配给李四"));
        assertEquals(Integer.valueOf(0), chat.getPlan().getSteps().get(2).getDraft().getTaskIdFromStep());
        AiAssistantPlanConfirmResponse out = service.confirmPlan(USER, WS, planConfirm(chat.getRequestId()));

        assertEquals(3, out.getResults().size());
        for (AiAssistantPlanStepResult result : out.getResults()) {
            assertEquals("ok", result.getStatus(), result.getMessage());
        }
        ArgumentCaptor<TaskSaveRequest> create = ArgumentCaptor.forClass(TaskSaveRequest.class);
        verify(taskService).create(eq(USER), eq(WS), create.capture());
        assertEquals("U2", create.getValue().getOwnerUserId());
        verify(taskWorkflow).move(eq(USER), eq(WS), eq("K9"), any(TaskMoveRequest.class));
        ArgumentCaptor<TaskSaveRequest> update = ArgumentCaptor.forClass(TaskSaveRequest.class);
        verify(taskService).update(eq(USER), eq(WS), eq("K9"), update.capture());
        assertEquals("U3", update.getValue().getOwnerUserId());
        assertEquals("doing", update.getValue().getBoardColumn());
    }

    @Test
    void completeAutoGrantExecutesInteractiveDraftWithoutConfirmation() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        assignableMembers();
        when(configService.resolve(USER, WS)).thenReturn(config());
        modelSays("{\"intent\":\"create_task\",\"draft\":{\"title\":\"登录页改版\","
                + "\"reqId\":\"P1\",\"ownerUserId\":\"张三\"}}");
        AiAgentGovernanceService governance = mock(AiAgentGovernanceService.class);
        when(governance.autoApproved(USER, WS, "create_task", "P1")).thenReturn(true);
        AiAssistantService autoService = new AiAssistantService(configService, client, requirementService,
                projectAccess, taskService, new AssistantFaqService(), new AssistantManualService(), demandService,
                taskWorkflow, taskQuery, metaCache, releasePermission, versionMapper, versionService, userMapper,
                insightService, capabilityRegistry, docService, subtaskService, ganttService, taskCommentService,
                demandCommentService, timeLogService, planStore, governance, null, new AiToolRegistry(), null, testCaseService, null, null);
        Task created = task("K9", WS, "backlog");
        when(taskService.create(eq(USER), eq(WS), any(TaskSaveRequest.class))).thenReturn(created);

        AiAssistantResponse res = autoService.chat(USER, WS, WS_NAME, request("建一个登录页改版任务交给张三"));

        assertEquals("answer", res.getIntent());
        assertNull(res.getDraft());
        assertNotNull(res.getExecuted());
        assertEquals("K9", res.getExecuted().getTaskId());
        verify(governance).assertAutoAllowed(USER, WS, "create_task", "P1");
        verify(taskService).create(eq(USER), eq(WS), any(TaskSaveRequest.class));
    }

    @Test
    void updateDemandUsesLatestRevisionAndPreservesUnchangedFields() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Demand old = demand("D1", "P1", "review", 12L);
        old.setDescription("原说明");
        old.setAcceptText("原验收");
        old.setProposedDate(LocalDate.of(2026, 11, 1));
        old.setCategoryId("C1");
        old.setReviewerUserId("U2");
        old.setWsjfBusiness(8);
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(old);
        modelSays("{\"intent\":\"update_demand\",\"draft\":{\"demandId\":\"D1\",\"priority\":\"P0\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把这条需求优先级改成P0"));
        assertEquals("update_demand", chat.getIntent());
        Demand updated = demand("D1", "P1", "review", 13L);
        when(demandService.update(eq(USER), eq(WS), eq("D1"), any(DemandSaveRequest.class))).thenReturn(updated);

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));

        ArgumentCaptor<DemandSaveRequest> save = ArgumentCaptor.forClass(DemandSaveRequest.class);
        verify(demandService).update(eq(USER), eq(WS), eq("D1"), save.capture());
        assertEquals(Long.valueOf(12L), save.getValue().getRevision());
        assertEquals("P0", save.getValue().getPriority());
        assertEquals("原说明", save.getValue().getDescription());
        assertEquals("原验收", save.getValue().getAcceptText());
        assertEquals(LocalDate.of(2026, 11, 1), save.getValue().getProposedDate());
        assertEquals("C1", save.getValue().getCategoryId());
        assertEquals("U2", save.getValue().getReviewerUserId());
        assertEquals(Integer.valueOf(8), save.getValue().getWsjfBusiness());
    }

    @Test
    void updateTaskExplicitlyClearsNullableFieldsAndLeavesOwnerUntouched() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Task old = task("K1", WS, "doing");
        old.setOwnerUserId("U2");
        old.setPriority("P2");
        old.setStartDate(LocalDate.of(2026, 12, 3));
        old.setDueDate(LocalDate.of(2026, 12, 5));
        old.setDescription("原描述");
        when(taskQuery.forDeepLink(USER, "K1")).thenReturn(old);
        modelSays("{\"intent\":\"update_task\",\"draft\":{\"taskId\":\"K1\","
                + "\"ownerUserId\":\"U3\",\"priority\":\"P0\",\"description\":\"新描述\"}}");
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("修改工作项"));
        when(taskService.update(eq(USER), eq(WS), eq("K1"), any(TaskSaveRequest.class)))
                .thenAnswer(invocation -> old);
        AiAssistantConfirmRequest confirm = confirmOf(chat.getRequestId());
        confirm.setClearFields(Arrays.asList("ownerUserId", "priority", "startDate", "dueDate", "description"));

        service.confirm(USER, WS, confirm);

        ArgumentCaptor<TaskSaveRequest> save = ArgumentCaptor.forClass(TaskSaveRequest.class);
        verify(taskService).update(eq(USER), eq(WS), eq("K1"), save.capture());
        assertEquals("U2", save.getValue().getOwnerUserId());
        assertEquals("P2", save.getValue().getPriority());
        assertNull(save.getValue().getStartDate());
        assertNull(save.getValue().getDueDate());
        assertNull(save.getValue().getDescription());
    }

    @Test
    void updateDemandExplicitlyClearsNullableFieldsWithoutClearingTitleOrType() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Demand old = demand("D1", "P1", "review", 12L);
        old.setDescription("原说明");
        old.setAcceptText("原验收");
        old.setSource("客户");
        old.setItemKind("新功能");
        old.setPriority("P2");
        old.setExpectDate(LocalDate.of(2026, 12, 8));
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(old);
        modelSays("{\"intent\":\"update_demand\",\"draft\":{\"demandId\":\"D1\","
                + "\"title\":\"新标题\",\"itemKind\":\"缺陷\",\"priority\":\"P0\",\"source\":\"运营\"}}");
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("修改需求"));
        when(demandService.update(eq(USER), eq(WS), eq("D1"), any(DemandSaveRequest.class))).thenReturn(old);
        AiAssistantConfirmRequest confirm = confirmOf(chat.getRequestId());
        confirm.setClearFields(Arrays.asList("title", "itemKind", "priority", "description",
                "acceptText", "source", "expectDate"));

        service.confirm(USER, WS, confirm);

        ArgumentCaptor<DemandSaveRequest> save = ArgumentCaptor.forClass(DemandSaveRequest.class);
        verify(demandService).update(eq(USER), eq(WS), eq("D1"), save.capture());
        assertEquals("需求 D1", save.getValue().getTitle());
        assertEquals("新功能", save.getValue().getItemKind());
        assertEquals("P2", save.getValue().getPriority());
        assertNull(save.getValue().getDescription());
        assertNull(save.getValue().getAcceptText());
        assertNull(save.getValue().getSource());
        assertNull(save.getValue().getExpectDate());
    }

    @Test
    void updateDocRenamesAndMovesWithSingleReorder() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        RequirementDoc original = doc("R1", "P1", "登录页文档", null, 5);
        original.setCategoryId("C10");
        final RequirementDoc[] current = { original };
        when(docService.getVisible(WS, USER, "R1")).thenAnswer(invocation -> current[0]);
        when(docService.rename(eq(USER), eq(WS), eq("R1"), anyString())).thenAnswer(invocation -> {
            RequirementDoc renamed = doc("R1", "P1", invocation.getArgument(3),
                    current[0].getParentId(), current[0].getSortOrder());
            renamed.setCategoryId(current[0].getCategoryId());
            current[0] = renamed;
            return renamed;
        });
        org.mockito.Mockito.doAnswer(invocation -> {
            ReqDocReorderRequest.Item item = ((ReqDocReorderRequest) invocation.getArgument(2)).getItems().get(0);
            current[0].setSortOrder(item.getSortOrder());
            current[0].setParentId("".equals(item.getParentId()) ? null : item.getParentId());
            current[0].setCategoryId("".equals(item.getCategoryId()) ? null : item.getCategoryId());
            return null;
        }).when(docService).reorder(eq(USER), eq(WS), any(ReqDocReorderRequest.class));
        modelSays("{\"intent\":\"update_doc\",\"draft\":{\"docId\":\"R1\",\"title\":\"登录页方案\","
                + "\"categoryId\":\"C11\",\"parentDocId\":\"R3\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把登录页文档改名并移到接口文档下"));
        assertEquals("update_doc", chat.getIntent());
        assertEquals("R1", chat.getDraft().getDocId());
        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));

        verify(docService).rename(USER, WS, "R1", "登录页方案");
        ArgumentCaptor<ReqDocReorderRequest> reorder = ArgumentCaptor.forClass(ReqDocReorderRequest.class);
        verify(docService).reorder(eq(USER), eq(WS), reorder.capture());
        assertEquals(1, reorder.getValue().getItems().size());
        assertEquals("R1", reorder.getValue().getItems().get(0).getId());
        assertEquals(Integer.valueOf(5), reorder.getValue().getItems().get(0).getSortOrder(), "排序序号沿用原值");
        assertEquals("R3", reorder.getValue().getItems().get(0).getParentId());
        assertEquals("C11", reorder.getValue().getItems().get(0).getCategoryId());
        assertEquals("doc", out.getKind());
        assertEquals("登录页方案", out.getTitle());
        assertEquals("#/requirements?doc=R1&view=read", out.getHref());
    }

    @Test
    void updateDocCategoryOnlyKeepsExistingParentAndSkipsRename() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        RequirementDoc original = doc("R1", "P1", "登录页文档", "R9", 2);
        original.setCategoryId("C10");
        final RequirementDoc[] current = { original };
        when(docService.getVisible(WS, USER, "R1")).thenAnswer(invocation -> current[0]);
        org.mockito.Mockito.doAnswer(invocation -> {
            ReqDocReorderRequest.Item item = ((ReqDocReorderRequest) invocation.getArgument(2)).getItems().get(0);
            current[0].setCategoryId("".equals(item.getCategoryId()) ? null : item.getCategoryId());
            return null;
        }).when(docService).reorder(eq(USER), eq(WS), any(ReqDocReorderRequest.class));
        modelSays("{\"intent\":\"update_doc\",\"draft\":{\"docId\":\"R1\",\"categoryId\":\"C11\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把登录页文档移到设计分类"));
        service.confirm(USER, WS, confirmOf(chat.getRequestId()));

        ArgumentCaptor<ReqDocReorderRequest> reorder = ArgumentCaptor.forClass(ReqDocReorderRequest.class);
        verify(docService).reorder(eq(USER), eq(WS), reorder.capture());
        assertEquals("R9", reorder.getValue().getItems().get(0).getParentId(), "只改分类不能把父文档重置到根级");
        assertEquals("C11", reorder.getValue().getItems().get(0).getCategoryId());
        verify(docService, never()).rename(anyString(), anyString(), anyString(), anyString());
    }

    @Test
    void updateCaseReplacesFieldsAndStepsAndPreservesLinks() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        TestCase original = testCase("TC1", "P1", "登录校验-正常");
        original.setDemandId("D9");
        original.setPrecondition("已登录");
        original.setTestData("账号 A");
        original.setPriority("P2");
        original.setCaseType("functional");
        original.setStage("regress");
        original.setModuleId("M1");
        original.setModule("登录");
        original.setTags("[\"登录\"]");
        original.setSteps("[{\"action\":\"打开登录页\",\"expected\":\"看到表单\"}]");
        final TestCase[] current = { original };
        when(testCaseService.get(WS, "TC1")).thenAnswer(invocation -> current[0]);
        when(testCaseService.update(eq(USER), eq(WS), eq("TC1"), any(TestCaseSaveRequest.class)))
                .thenAnswer(invocation -> {
                    TestCaseSaveRequest save = invocation.getArgument(3);
                    TestCase updated = testCase("TC1", "P1", save.getTitle());
                    updated.setDemandId(save.getDemandId());
                    updated.setPrecondition(save.getPrecondition());
                    updated.setTestData(save.getTestData());
                    updated.setPriority(save.getPriority());
                    updated.setCaseType(save.getCaseType());
                    updated.setStage(save.getStage());
                    updated.setModuleId(save.getModuleId());
                    current[0] = updated;
                    return updated;
                });
        modelSays("{\"intent\":\"update_case\",\"draft\":{\"caseId\":\"TC1\",\"reqId\":\"P1\","
                + "\"title\":\"登录校验-正常（改）\",\"testData\":\"账号 B\",\"priority\":\"P1\","
                + "\"caseType\":\"api\",\"stage\":\"accept\",\"moduleId\":\"M2\","
                + "\"steps\":[{\"action\":\"输入账号密码\",\"expected\":\"登录成功\"},"
                + "{\"action\":\"刷新页面\",\"expected\":\"保持登录\"}]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("改用例"));
        assertEquals("update_case", chat.getIntent());
        AiAssistantConfirmRequest confirm = confirmOf(chat.getRequestId());
        /* 卡片上把前置条件留空：以空串表达清空，不靠 clearFields */
        confirm.setPrecondition("");
        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirm);

        ArgumentCaptor<TestCaseSaveRequest> save = ArgumentCaptor.forClass(TestCaseSaveRequest.class);
        verify(testCaseService).update(eq(USER), eq(WS), eq("TC1"), save.capture());
        assertEquals("P1", save.getValue().getReqId());
        assertEquals("D9", save.getValue().getDemandId(), "整单保存不能顺带清空主需求");
        assertEquals(Arrays.asList("登录"), save.getValue().getTags());
        assertNull(save.getValue().getPrecondition(), "留空并确认后应清空前置条件");
        assertEquals("账号 B", save.getValue().getTestData());
        assertEquals("P1", save.getValue().getPriority());
        assertEquals("api", save.getValue().getCaseType());
        assertEquals("accept", save.getValue().getStage());
        assertEquals("M2", save.getValue().getModuleId());
        assertEquals(2, save.getValue().getSteps().size());
        assertEquals("刷新页面", save.getValue().getSteps().get(1).getAction());
        assertNull(save.getValue().getTaskIds(), "保持原有工作项关联");
        assertEquals("case", out.getKind());
        assertEquals("#/testcases", out.getHref());
    }

    @Test
    void updateVersionCommitsNameAndClearsDescriptionAndStartDate() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        ProjectVersion original = version("V1", "P1", "V1.0", "planned", 4L);
        original.setDescription("旧说明");
        original.setStartDate(LocalDate.of(2026, 11, 1));
        original.setTargetDate(LocalDate.of(2026, 12, 1));
        final ProjectVersion[] current = { original };
        when(versionService.list(WS, "P1", USER, true)).thenReturn(Arrays.asList(original));
        when(versionService.detail(WS, "V1", USER)).thenAnswer(invocation -> current[0]);
        when(versionService.update(eq(USER), eq(WS), eq("V1"), any(ProjectVersionSaveRequest.class)))
                .thenAnswer(invocation -> {
                    ProjectVersionSaveRequest save = invocation.getArgument(3);
                    ProjectVersion updated = version("V1", "P1", save.getName(), save.getStatus(), 5L);
                    updated.setDescription(save.getDescription());
                    updated.setStartDate(save.getStartDate());
                    updated.setTargetDate(save.getTargetDate());
                    current[0] = updated;
                    return updated;
                });
        modelSays("{\"intent\":\"update_version\",\"draft\":{\"versionId\":\"V1\",\"reqId\":\"P1\","
                + "\"title\":\"V1.1\",\"targetDate\":\"2026-12-20\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把 V1.0 改名并推迟到 12 月 20 日"));
        assertEquals("update_version", chat.getIntent());
        AiAssistantConfirmRequest confirm = confirmOf(chat.getRequestId());
        confirm.setClearFields(Arrays.asList("description", "startDate"));
        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirm);

        ArgumentCaptor<ProjectVersionSaveRequest> save = ArgumentCaptor.forClass(ProjectVersionSaveRequest.class);
        verify(versionService).update(eq(USER), eq(WS), eq("V1"), save.capture());
        assertEquals("V1.1", save.getValue().getName());
        assertNull(save.getValue().getDescription());
        assertNull(save.getValue().getStartDate());
        assertEquals(LocalDate.of(2026, 12, 20), save.getValue().getTargetDate());
        assertEquals("planned", save.getValue().getStatus(), "非进行中的版本保持计划中");
        assertEquals(Long.valueOf(4L), save.getValue().getRevision(), "沿用原版本号做并发保护");
        assertEquals("version", out.getKind());
        assertEquals("#/version?id=V1&reqId=P1", out.getHref());
    }

    @Test
    void updateVersionRejectsReleasedAndLockedContent() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        ProjectVersion released = version("V1", "P1", "V1.0", "released", 3L);
        when(versionService.list(WS, "P1", USER, true)).thenReturn(Arrays.asList(released));
        when(versionService.detail(WS, "V1", USER)).thenReturn(released);
        modelSays("{\"intent\":\"update_version\",\"draft\":{\"versionId\":\"V1\",\"reqId\":\"P1\",\"title\":\"V1.1\"}}");
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("帮我改一下已发布版本的名称"));
        AppException releasedError = assertThrows(AppException.class,
                () -> service.confirm(USER, WS, confirmOf(chat.getRequestId())));
        assertEquals(400, releasedError.getCode());
        assertTrue(releasedError.getMessage().contains("已发布"));

        ProjectVersion locked = version("V2", "P1", "V2.0", "active", 6L);
        locked.setContentLocked(true);
        when(versionService.list(WS, "P1", USER, true)).thenReturn(Arrays.asList(locked));
        when(versionService.detail(WS, "V2", USER)).thenReturn(locked);
        modelSays("{\"intent\":\"update_version\",\"draft\":{\"versionId\":\"V2\",\"reqId\":\"P1\",\"title\":\"V2.1\"}}");
        AiAssistantResponse second = service.chat(USER, WS, WS_NAME, request("帮我改一下已交付版本的名称"));
        AppException lockedError = assertThrows(AppException.class,
                () -> service.confirm(USER, WS, confirmOf(second.getRequestId())));
        assertTrue(lockedError.getMessage().contains("只读"));
        verify(versionService, never()).update(anyString(), anyString(), anyString(),
                any(ProjectVersionSaveRequest.class));
    }

    @Test
    void versionActionStartsPlannedVersion() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        ProjectVersion planned = version("V1", "P1", "V1.0", "planned", 4L);
        when(versionService.list(WS, "P1", USER, true)).thenReturn(Arrays.asList(planned));
        ProjectVersion active = version("V1", "P1", "V1.0", "active", 5L);
        when(versionService.start(USER, WS, "V1")).thenReturn(active);
        modelSays("{\"intent\":\"version_action\",\"draft\":{\"reqId\":\"P1\",\"lifecycleAction\":\"start\","
                + "\"versionQuery\":\"V1.0\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("开始 V1.0 的开发"));
        assertEquals("version_action", chat.getIntent());
        assertEquals("V1", chat.getDraft().getVersionId());
        assertEquals("planned", chat.getDraft().getVersionCurrentStatus(), "草稿回填当前状态");
        assertTrue(chat.getMissing().isEmpty(), "计划中的版本开始不需要多余字段");

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(versionService).start(USER, WS, "V1");
        assertEquals("version", out.getKind());
        assertEquals("进行中", out.getStatusName());
        assertEquals("#/version?id=V1&reqId=P1", out.getHref());
    }

    @Test
    void versionActionCloseRequiresReason() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(versionService.list(WS, "P1", USER, true))
                .thenReturn(Arrays.asList(version("V1", "P1", "V1.0", "active", 4L)));
        modelSays("{\"intent\":\"version_action\",\"draft\":{\"reqId\":\"P1\",\"lifecycleAction\":\"close\","
                + "\"versionQuery\":\"V1.0\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("关闭 V1.0"));
        assertEquals("clarify", chat.getIntent(), "缺原因时下发追问卡片");
        assertNotNull(chat.getDraft());
        assertTrue(chat.getMissing().stream().anyMatch(m -> "versionLifecycleReason".equals(m.getField())));
        assertTrue(chat.getMissing().stream().anyMatch(m -> "关闭原因".equals(m.getLabel())));

        AppException error = assertThrows(AppException.class,
                () -> service.confirm(USER, WS, confirmOf(chat.getRequestId())));
        assertEquals(400, error.getCode());
        assertTrue(error.getMessage().contains("关闭原因"));
        verify(versionService, never()).end(anyString(), anyString(), anyString(), anyString(), anyString());
    }

    @Test
    void setBranchStatusResolvesAndConfirms() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        BranchService branchService = mock(BranchService.class);
        DevBranch branch = branch("B1", "P1", "feature/login", "dev");
        when(branchService.list(WS, USER, "P1")).thenReturn(Arrays.asList(branch));
        AiOpsService ops = new AiOpsService(null, null, null, null, branchService,
                null, null, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null, null);
        AiAssistantService withOps = serviceWithOps(ops);
        modelSays("{\"intent\":\"set_branch_status\",\"draft\":{\"reqId\":\"P1\","
                + "\"branchQuery\":\"feature/login\",\"status\":\"testing\",\"note\":\"测试环境已部署\"}}");

        AiAssistantResponse chat = withOps.chat(USER, WS, WS_NAME, request("把 feature/login 改成待测试"));
        assertEquals("set_branch_status", chat.getIntent());
        assertEquals("B1", chat.getDraft().getBranchId());
        assertEquals("dev", chat.getDraft().getBranchCurrentStatus());

        DevBranch updated = branch("B1", "P1", "feature/login", "testing");
        when(branchService.changeStatus(eq(USER), eq(WS), eq("B1"), any(BranchStatusRequest.class)))
                .thenReturn(updated);
        AiAssistantConfirmResponse out = withOps.confirm(USER, WS, confirmOf(chat.getRequestId()));

        ArgumentCaptor<BranchStatusRequest> req = ArgumentCaptor.forClass(BranchStatusRequest.class);
        verify(branchService).changeStatus(eq(USER), eq(WS), eq("B1"), req.capture());
        assertEquals("testing", req.getValue().getStatus());
        assertEquals("测试环境已部署", req.getValue().getNote());
        assertEquals("branch", out.getKind());
        assertEquals("#/branches", out.getHref());
        assertEquals("待测试", out.getStatusName());
    }

    @Test
    void publicationJudgeMarksProjectScopeAndConfirms() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        TaskListResponse scope = new TaskListResponse();
        scope.setTotal(2);
        scope.getItems().addAll(Arrays.asList(task("K1", WS, "done"), task("K2", WS, "done")));
        when(taskQuery.list(eq(WS), eq(USER), any(BoardQuery.class), eq("updated"), anyInt(), anyInt(), eq(true)))
                .thenReturn(scope);
        TaskPublicationJudgementService publicationService = mock(TaskPublicationJudgementService.class);
        Map<String, Integer> marked = new HashMap<String, Integer>();
        marked.put("marked", 2);
        when(publicationService.markBatch(eq(USER), eq(WS), any(TaskPublicationJudgementBatchRequest.class)))
                .thenReturn(marked);
        AiOpsService ops = new AiOpsService(null, null, null, null, null, null, null, null, null, null,
                null, publicationService, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null);
        AiAssistantService withOps = serviceWithOps(ops);
        modelSays("{\"intent\":\"publication_judge\",\"draft\":{\"judgeAction\":\"mark\",\"reqId\":\"P1\","
                + "\"scopeCompletion\":\"done\",\"scopePubState\":\"unpublished\",\"note\":\"历史数据补录\"}}");

        AiAssistantResponse chat = withOps.chat(USER, WS, WS_NAME,
                request("把项目甲已完成的工作项标记为已发布，原因历史数据补录"));
        assertEquals("publication_judge", chat.getIntent());
        assertEquals("mark", chat.getDraft().getPublicationAction());
        assertEquals("project", chat.getDraft().getPublicationMode());
        assertEquals(2, chat.getDraft().getPublicationCount());
        assertEquals(Arrays.asList("K1", "K2"), chat.getDraft().getPublicationTaskIds());
        assertTrue(chat.getMissing().isEmpty());

        AiAssistantConfirmResponse out = withOps.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<TaskPublicationJudgementBatchRequest> body =
                ArgumentCaptor.forClass(TaskPublicationJudgementBatchRequest.class);
        verify(publicationService).markBatch(eq(USER), eq(WS), body.capture());
        assertEquals(Arrays.asList("K1", "K2"), body.getValue().getTaskIds());
        assertEquals("历史数据补录", body.getValue().getNote());
        assertEquals(LocalDate.now(), body.getValue().getEffectiveOn());
        assertEquals("publication", out.getKind());
        assertEquals("已发布（人工）", out.getStatusName());
        assertTrue(out.getMessage().contains("2"));
    }

    @Test
    void publicationJudgeAsksReasonForPointedTask() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        TaskListResponse hits = new TaskListResponse();
        hits.getItems().add(task("K1", WS, "done"));
        when(taskQuery.list(eq(WS), eq(USER), any(BoardQuery.class), eq("updated"), anyInt(), anyInt(), eq(true)))
                .thenReturn(hits);
        AiAssistantService withOps = serviceWithOps(mock(AiOpsService.class));
        modelSays("{\"intent\":\"publication_judge\",\"draft\":{\"judgeAction\":\"mark\","
                + "\"taskQueries\":[\"登录页\"]}}");

        AiAssistantResponse chat = withOps.chat(USER, WS, WS_NAME, request("把登录页改版标记为已发布"));
        assertEquals("clarify", chat.getIntent());
        assertEquals("tasks", chat.getDraft().getPublicationMode());
        assertEquals(Arrays.asList("K1"), chat.getDraft().getPublicationTaskIds());
        assertEquals(1, chat.getMissing().size());
        assertEquals("publicationNote", chat.getMissing().get(0).getField());

        AppException error = assertThrows(AppException.class,
                () -> withOps.confirm(USER, WS, confirmOf(chat.getRequestId())));
        assertEquals(400, error.getCode());
        assertTrue(error.getMessage().contains("原因"));
    }

    @Test
    void publicationJudgeBlocksScopeOverBatchLimit() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        TaskListResponse scope = new TaskListResponse();
        scope.setTotal(120);
        when(taskQuery.list(eq(WS), eq(USER), any(BoardQuery.class), eq("updated"), anyInt(), anyInt(), eq(true)))
                .thenReturn(scope);
        AiAssistantService withOps = serviceWithOps(mock(AiOpsService.class));
        modelSays("{\"intent\":\"publication_judge\",\"draft\":{\"judgeAction\":\"mark\",\"reqId\":\"P1\","
                + "\"scopeCompletion\":\"done\",\"note\":\"历史数据补录\"}}");

        AiAssistantResponse chat = withOps.chat(USER, WS, WS_NAME, request("把项目甲已完成的工作项都标记为已发布"));
        assertEquals("clarify", chat.getIntent());
        assertEquals(120, chat.getDraft().getPublicationCount());
        assertTrue(chat.getDraft().getPublicationTaskIds().isEmpty());
        assertEquals("publicationTaskIds", chat.getMissing().get(0).getField());
        assertTrue(chat.getMissing().get(0).getHint().contains("超过"));

        AppException error = assertThrows(AppException.class,
                () -> withOps.confirm(USER, WS, confirmOf(chat.getRequestId())));
        assertEquals(400, error.getCode());
        assertTrue(error.getMessage().contains("超过"));
    }

    @Test
    void recordReleasePreviewsAndConfirms() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        ProjectVersion version = version("V1", "P1", "1.2", "active", 3L);
        Task released = task("K1", WS, "done");
        version.setTasks(Arrays.asList(released));
        when(versionService.list(WS, "P1", USER, true)).thenReturn(Arrays.asList(version));
        AiOpsService ops = mock(AiOpsService.class);
        ReleasePreviewResponse preview = new ReleasePreviewResponse();
        preview.getCandidates().add(released);
        preview.setPlanRevision(3L);
        preview.setScopeToken("0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef");
        preview.setCanPublish(true);
        when(ops.previewRelease(eq(USER), eq(WS), eq("V1"), any(ReleasePreviewRequest.class))).thenReturn(preview);
        VersionRelease record = new VersionRelease();
        record.setReqId("P1");
        record.setVersionName("1.2");
        record.setResult("success");
        when(ops.confirmRelease(eq(USER), eq(WS), eq("V1"), any(ReleaseConfirmRequest.class))).thenReturn(record);
        AiAssistantService withOps = serviceWithOps(ops);
        modelSays("{\"intent\":\"record_release\",\"draft\":{\"reqId\":\"P1\",\"versionQuery\":\"1.2\","
                + "\"result\":\"success\",\"notes\":\"灰度全量\"}}");

        AiAssistantResponse chat = withOps.chat(USER, WS, WS_NAME,
                request("把项目甲 1.2 版本记录为生产发布成功，说明：灰度全量"));
        assertEquals("record_release", chat.getIntent());
        assertEquals("V1", chat.getDraft().getVersionId());
        assertEquals(Arrays.asList("K1"), chat.getDraft().getReleaseTaskIds());
        assertEquals(1, chat.getDraft().getReleaseTaskCount());
        assertEquals("success", chat.getDraft().getReleaseResult());
        assertTrue(chat.getMissing().isEmpty());

        AiAssistantConfirmResponse out = withOps.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<ReleaseConfirmRequest> body = ArgumentCaptor.forClass(ReleaseConfirmRequest.class);
        verify(ops).confirmRelease(eq(USER), eq(WS), eq("V1"), body.capture());
        assertEquals("success", body.getValue().getResult());
        assertEquals(Arrays.asList("K1"), body.getValue().getActualTaskIds());
        assertEquals(preview.getScopeToken(), body.getValue().getScopeToken());
        assertEquals(Long.valueOf(3L), body.getValue().getPlanRevision());
        assertNotNull(body.getValue().getIdempotencyKey());
        assertFalse(body.getValue().getIdempotencyKey().isEmpty());
        assertEquals("release", out.getKind());
        assertEquals("已发布", out.getStatusName());
        assertEquals("#/version?id=V1&reqId=P1", out.getHref());
        assertTrue(out.getMessage().contains("1"));
    }

    @Test
    void releasePlanActionCompletesAndConfirms() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(versionService.list(WS, "P1", USER, true))
                .thenReturn(Arrays.asList(version("V1", "P1", "1.2", "active", 3L)));
        AiOpsService ops = mock(AiOpsService.class);
        VersionReleasePlan plan = new VersionReleasePlan();
        plan.setId("RP1");
        plan.setWorkspaceId(WS);
        plan.setVersionId("V1");
        plan.setName("1.2 回归发布");
        plan.setStatus("ready");
        plan.setRevision(1L);
        when(ops.releasePlans(USER, WS, "V1")).thenReturn(Arrays.asList(plan));
        VersionReleasePlan completed = new VersionReleasePlan();
        completed.setId("RP1");
        completed.setName("1.2 回归发布");
        completed.setStatus("completed");
        when(ops.planAction(USER, WS, "V1", "RP1", "complete", "发布已全部完成")).thenReturn(completed);
        AiAssistantService withOps = serviceWithOps(ops);
        modelSays("{\"intent\":\"release_plan_action\",\"draft\":{\"action\":\"complete\",\"reqId\":\"P1\","
                + "\"versionQuery\":\"1.2\",\"planQuery\":\"回归\",\"note\":\"发布已全部完成\"}}");

        AiAssistantResponse chat = withOps.chat(USER, WS, WS_NAME,
                request("把项目甲 1.2 版本的发布计划按事实收口，原因：发布已全部完成"));
        assertEquals("release_plan_action", chat.getIntent());
        assertEquals("complete", chat.getDraft().getReleasePlanAction());
        assertEquals("V1", chat.getDraft().getVersionId());
        assertEquals("RP1", chat.getDraft().getReleasePlanId());
        assertEquals("1.2 回归发布", chat.getDraft().getReleasePlanName());
        assertTrue(chat.getMissing().isEmpty());

        AiAssistantConfirmResponse out = withOps.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(ops).planAction(USER, WS, "V1", "RP1", "complete", "发布已全部完成");
        assertEquals("release_plan", out.getKind());
        assertEquals("completed", out.getStatusName());
        assertEquals("1.2 回归发布", out.getTitle());
    }

    @Test
    void demandDeliveryJudgeConfirmsStageAndRevision() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(demand("D1", "P1", "done", 20L));
        DemandDeliveryJudgementService deliveryService = mock(DemandDeliveryJudgementService.class);
        AiOpsService ops = new AiOpsService(null, null, null, null, null, null, null, null, null,
                null, null, null, deliveryService, null, null, null, null,
                null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null);
        AiAssistantService withOps = serviceWithOps(ops);
        modelSays("{\"intent\":\"demand_delivery_judge\",\"draft\":{\"demandId\":\"D1\",\"action\":\"judge\","
                + "\"stage\":\"delivered\",\"effectiveOn\":\"2026-12-12\",\"note\":\"线下验收完成\"}}");

        AiAssistantResponse chat = withOps.chat(USER, WS, WS_NAME,
                request("把需求 D1 人工判定为已交付，原因：线下验收完成"));
        assertEquals("demand_delivery_judge", chat.getIntent());
        assertEquals("D1", chat.getDraft().getDemandId());
        assertEquals("delivered", chat.getDraft().getDeliveryStage());
        assertEquals("已交付", chat.getDraft().getDeliveryStageName());
        assertEquals(LocalDate.of(2026, 12, 12), chat.getDraft().getDeliveryEffectiveOn());
        assertEquals(Long.valueOf(20L), chat.getDraft().getDeliveryRevision());
        assertTrue(chat.getMissing().isEmpty());

        AiAssistantConfirmResponse out = withOps.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<DemandDeliveryJudgementRequest> body =
                ArgumentCaptor.forClass(DemandDeliveryJudgementRequest.class);
        verify(deliveryService).judge(eq(USER), eq(WS), eq("D1"), body.capture());
        assertEquals("delivered", body.getValue().getStage());
        assertEquals(LocalDate.of(2026, 12, 12), body.getValue().getEffectiveOn());
        assertEquals("线下验收完成", body.getValue().getNote());
        assertEquals(Long.valueOf(20L), body.getValue().getRevision());
        assertEquals("demand", out.getKind());
        assertEquals("已交付", out.getStatusName());
        assertEquals("#/demands?demand=D1", out.getHref());
    }

    @Test
    void taskLifecycleCancelConfirmsReasonAndNote() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Task target = task("K1", WS, "doing");
        when(taskQuery.forDeepLink(USER, "K1")).thenAnswer(invocation -> target);
        taskSearchReturns(target);
        modelSays("{\"intent\":\"task_lifecycle\",\"draft\":{\"action\":\"cancel\",\"taskQuery\":\"登录页改版\","
                + "\"reason\":\"dup\",\"note\":\"与 K2 重复\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把登录页改版取消，原因是重复"));
        assertEquals("task_lifecycle", chat.getIntent());
        assertEquals("cancel", chat.getDraft().getTaskLifecycleAction());
        assertEquals("K1", chat.getDraft().getTaskId());
        assertTrue(chat.getMissing().isEmpty());

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<TaskCancelRequest> body = ArgumentCaptor.forClass(TaskCancelRequest.class);
        verify(taskWorkflow).cancel(eq(USER), eq(WS), eq("K1"), body.capture());
        assertEquals("dup", body.getValue().getReason());
        assertEquals("与 K2 重复", body.getValue().getNote());
        assertEquals("task", out.getKind());
        assertEquals("已取消", out.getStatusName());
        assertEquals("#/board?task=K1", out.getHref());
    }

    @Test
    void copyTaskConfirmsNewItemAtBacklog() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Task source = task("K1", WS, "doing");
        when(taskQuery.forDeepLink(USER, "K1")).thenAnswer(invocation -> source);
        taskSearchReturns(source);
        Task created = task("K2", WS, "backlog");
        created.setTitle("登录页改版（副本）");
        when(taskService.copy(USER, WS, "K1", "登录页改版（副本）")).thenReturn(created);
        when(taskQuery.forDeepLink(USER, "K2")).thenAnswer(invocation -> created);
        modelSays("{\"intent\":\"copy_task\",\"draft\":{\"taskQuery\":\"登录页改版\",\"title\":\"登录页改版（副本）\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("复制一份登录页改版，改名登录页改版（副本）"));
        assertEquals("copy_task", chat.getIntent());
        assertEquals("K1", chat.getDraft().getTaskId());
        assertTrue(chat.getMissing().isEmpty());

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(taskService).copy(USER, WS, "K1", "登录页改版（副本）");
        assertEquals("task", out.getKind());
        assertEquals("K2", out.getTaskId());
        assertEquals("待处理", out.getStatusName());
    }

    @Test
    void moveTaskProjectClearsCategoryAndVersionBinding() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(
                project("P1", "项目甲"), project("P2", "项目乙")));
        allow("P1", true, true);
        allow("P2", true, true);
        Task original = task("K1", WS, "doing");
        original.setCategoryId("C1");
        original.setVersionIds(new ArrayList<String>(Arrays.asList("V1")));
        Task moved = task("K1", WS, "doing");
        moved.setReqId("P2");
        final Task[] current = { original };
        when(taskQuery.forDeepLink(USER, "K1")).thenAnswer(invocation -> current[0]);
        taskSearchReturns(original);
        when(taskService.update(eq(USER), eq(WS), eq("K1"), any(TaskSaveRequest.class))).thenAnswer(invocation -> {
            current[0] = moved;
            return moved;
        });
        modelSays("{\"intent\":\"move_task_project\",\"draft\":{\"taskQuery\":\"登录页改版\","
                + "\"targetProjectQuery\":\"项目乙\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把登录页改版移到项目乙"));
        assertEquals("move_task_project", chat.getIntent());
        assertEquals("K1", chat.getDraft().getTaskId());
        assertEquals("P2", chat.getDraft().getTaskMoveProjectId());
        assertTrue(chat.getMissing().isEmpty());

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<TaskSaveRequest> body = ArgumentCaptor.forClass(TaskSaveRequest.class);
        verify(taskService).update(eq(USER), eq(WS), eq("K1"), body.capture());
        assertEquals("P2", body.getValue().getReqId());
        assertEquals("", body.getValue().getCategoryId());
        assertTrue(body.getValue().getVersionIds().isEmpty());
        assertNotNull(body.getValue().getVersionChangeReason());
        assertEquals("P2", out.getReqId());
    }

    @Test
    void claimTestAndTimerControlUseWorkflowServices() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Task testing = task("K1", WS, "testing");
        when(taskQuery.forDeepLink(USER, "K1")).thenAnswer(invocation -> testing);
        taskSearchReturns(testing);
        modelSays("{\"intent\":\"claim_test\",\"draft\":{\"action\":\"claim\",\"taskQuery\":\"登录页改版\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("我来认领登录页改版的测试"));
        assertEquals("claim_test", chat.getIntent());
        assertTrue(chat.getMissing().isEmpty());
        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(taskWorkflow).claimTest(USER, WS, "K1");

        modelSays("{\"intent\":\"timer_control\",\"draft\":{\"action\":\"start\",\"taskQuery\":\"登录页改版\"}}");
        AiAssistantResponse timer = service.chat(USER, WS, WS_NAME, request("开始给登录页改版计时"));
        assertEquals("timer_control", timer.getIntent());
        assertTrue(timer.getMissing().isEmpty());
        service.confirm(USER, WS, confirmOf(timer.getRequestId()));
        verify(timeLogService).startManual(USER, WS, "K1");
    }

    @Test
    void manageWatchersAddsTaskWatcher() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Task target = task("K1", WS, "doing");
        when(taskQuery.forDeepLink(USER, "K1")).thenAnswer(invocation -> target);
        taskSearchReturns(target);
        AppUser watcher = new AppUser();
        watcher.setId("U2");
        watcher.setUsername("lilei");
        watcher.setDisplayName("李雷");
        when(userMapper.selectWorkspaceAssignable(WS)).thenReturn(Arrays.asList(watcher));
        AiOpsService ops = mock(AiOpsService.class);
        AiAssistantService withOps = serviceWithOps(ops);
        modelSays("{\"intent\":\"manage_watchers\",\"draft\":{\"targetType\":\"task\",\"targetQuery\":\"登录页改版\","
                + "\"action\":\"add\",\"memberQuery\":\"李雷\"}}");

        AiAssistantResponse chat = withOps.chat(USER, WS, WS_NAME, request("让李雷关注登录页改版"));
        assertEquals("manage_watchers", chat.getIntent());
        assertEquals("K1", chat.getDraft().getWatcherTargetId());
        assertEquals("U2", chat.getDraft().getWatcherUserId());
        assertTrue(chat.getMissing().isEmpty());

        AiAssistantConfirmResponse out = withOps.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(ops).addTaskWatcher(USER, WS, "K1", "U2");
        assertEquals("watch", out.getKind());
        assertTrue(out.getMessage().contains("李雷"));
    }

    @Test
    void demandTrashRestoresFromRecycleBin() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        DemandRecycleRow row = new DemandRecycleRow();
        row.setId("D9");
        row.setTitle("登录页改版");
        row.setReqId("P1");
        row.setStatus("review");
        when(demandService.recyclePage(eq(WS), eq(USER), any(DemandRecycleQuery.class)))
                .thenReturn(PageResult.of(Arrays.asList(row), 1, 0, 20));
        modelSays("{\"intent\":\"demand_trash\",\"draft\":{\"action\":\"undelete\",\"demandQuery\":\"登录页改版\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把登录页改版从回收站恢复"));
        assertEquals("demand_trash", chat.getIntent());
        assertEquals("D9", chat.getDraft().getDemandId());
        assertTrue(chat.getMissing().isEmpty());

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(demandService).restoreDeleted(USER, WS, "D9");
        assertEquals("demand", out.getKind());
        assertTrue(out.getMessage().contains("恢复"));
    }

    @Test
    void demandTrashDeletesWithReason() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Demand target = demand("D1", "P1", "done", 1L);
        searchReturns(target);
        modelSays("{\"intent\":\"demand_trash\",\"draft\":{\"action\":\"delete\",\"demandQuery\":\"需求 D1\","
                + "\"note\":\"与 DR-12 重复\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把需求 D1 移入回收站，重复了"));
        assertEquals("demand_trash", chat.getIntent());
        assertEquals("D1", chat.getDraft().getDemandId());
        assertTrue(chat.getMissing().isEmpty());

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(demandService).delete(USER, WS, "D1", "与 DR-12 重复");
    }

    @Test
    void manageDemandDocsDetachesLinkedDoc() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Demand target = demand("D1", "P1", "review", 1L);
        searchReturns(target);
        ReqDocView doc = new ReqDocView();
        doc.setId("R1");
        doc.setReqId("P1");
        doc.setTitle("登录页方案");
        when(docService.docsOfDemand(WS, "D1", USER, 0, 100))
                .thenReturn(PageResult.of(Arrays.asList(doc), 1, 0, 100));
        modelSays("{\"intent\":\"manage_demand_docs\",\"draft\":{\"action\":\"detach\",\"demandQuery\":\"需求 D1\","
                + "\"docQuery\":\"登录页方案\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把登录页方案从需求 D1 上解除关联"));
        assertEquals("manage_demand_docs", chat.getIntent());
        assertEquals("D1", chat.getDraft().getDemandId());
        assertEquals("R1", chat.getDraft().getDocId());
        assertTrue(chat.getMissing().isEmpty());

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(docService).unlinkDemand(WS, "D1", "R1", USER);
    }

    @Test
    void manageDemandDocsAttachesSameProjectDoc() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Demand target = demand("D1", "P1", "review", 1L);
        searchReturns(target);
        ReqDocView view = new ReqDocView();
        view.setId("R1");
        view.setReqId("P1");
        view.setTitle("登录页方案");
        when(docService.list(WS, USER, "登录页方案")).thenReturn(Arrays.asList(view));
        when(docService.getVisible(WS, USER, "R1")).thenReturn(doc("R1", "P1", "登录页方案", null, 1));
        modelSays("{\"intent\":\"manage_demand_docs\",\"draft\":{\"action\":\"attach\",\"demandQuery\":\"需求 D1\","
                + "\"docQuery\":\"登录页方案\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把登录页方案关联到需求 D1"));
        assertEquals("manage_demand_docs", chat.getIntent());
        assertEquals("R1", chat.getDraft().getDocId());
        assertTrue(chat.getMissing().isEmpty());

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(docService).linkDemand(WS, "D1", "R1", USER);
    }

    @Test
    void reorderDemandMovesToEndOfSameStatusLane() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Demand d1 = demand("D1", "P1", "plan", 1L);
        Demand d2 = demand("D2", "P1", "plan", 1L);
        Demand d3 = demand("D3", "P1", "plan", 1L);
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(d1);
        DemandPage lane = new DemandPage();
        lane.getItems().addAll(Arrays.asList(d1, d2, d3));
        when(demandService.page(eq(WS), eq(USER), any(DemandQuery.class))).thenReturn(lane);
        modelSays("{\"intent\":\"reorder_demand\",\"draft\":{\"demandId\":\"D1\",\"position\":\"last\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把需求 D1 移到同列最后"));
        assertEquals("reorder_demand", chat.getIntent());
        assertTrue(chat.getMissing().isEmpty());

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<DemandReorderRequest> body = ArgumentCaptor.forClass(DemandReorderRequest.class);
        verify(demandService).reorder(eq(USER), eq(WS), body.capture());
        assertEquals("plan", body.getValue().getStatus());
        assertEquals(Arrays.asList("D2", "D3", "D1"), body.getValue().getIds());
    }

    @Test
    void manageCommentEditsTaskComment() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Task target = task("K1", WS, "doing");
        when(taskQuery.forDeepLink(USER, "K1")).thenAnswer(invocation -> target);
        taskSearchReturns(target);
        TaskComment comment = new TaskComment();
        comment.setId(501L);
        comment.setTaskId("K1");
        comment.setWorkspaceId(WS);
        comment.setContent("请确认下这一版的按钮文案");
        when(taskCommentService.list(WS, USER, "K1", 0, 100))
                .thenReturn(PageResult.of(Arrays.asList(comment), 1, 0, 100));
        modelSays("{\"intent\":\"manage_comment\",\"draft\":{\"targetType\":\"task\",\"action\":\"edit\","
                + "\"targetQuery\":\"登录页改版\",\"commentQuery\":\"按钮文案\",\"content\":\"已按意见更新\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把登录页改版那条按钮文案的评论改成已按意见更新"));
        assertEquals("manage_comment", chat.getIntent(), missingText(chat));
        assertEquals("501", chat.getDraft().getCommentId());
        assertTrue(chat.getMissing().isEmpty());

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(taskCommentService).update(USER, WS, 501L, "已按意见更新");
    }

    @Test
    void manageCommentTurnsDemandCommentIntoTask() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Demand target = demand("D1", "P1", "review", 1L);
        searchReturns(target);
        DemandCommentView comment = new DemandCommentView();
        comment.setId("C1");
        comment.setContent("按钮文案要改成提交");
        when(demandCommentService.list(WS, USER, "D1", false, 0, 100))
                .thenReturn(PageResult.of(Arrays.asList(comment), 1, 0, 100));
        Map<String, Object> created = new HashMap<String, Object>();
        created.put("taskId", "K9");
        created.put("title", "按钮文案要改成提交");
        when(demandCommentService.toTask(USER, WS, "D1", "C1")).thenReturn(created);
        modelSays("{\"intent\":\"manage_comment\",\"draft\":{\"targetType\":\"demand\",\"action\":\"to_task\","
                + "\"targetQuery\":\"需求 D1\",\"commentQuery\":\"按钮文案\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把需求 D1 里按钮文案那条评论转成工作项"));
        assertEquals("manage_comment", chat.getIntent());
        assertEquals("C1", chat.getDraft().getCommentId());
        assertTrue(chat.getMissing().isEmpty());

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(demandCommentService).toTask(USER, WS, "D1", "C1");
        assertEquals("K9", out.getTaskId());
    }

    @Test
    void updateTaskAcceptsEstimateHours() {        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Task original = task("K1", WS, "doing");
        original.setItemType("task");
        final Task[] current = { original };
        when(taskQuery.forDeepLink(USER, "K1")).thenAnswer(invocation -> current[0]);
        taskSearchReturns(original);
        when(taskService.update(eq(USER), eq(WS), eq("K1"), any(TaskSaveRequest.class))).thenAnswer(invocation -> {
            TaskSaveRequest save = invocation.getArgument(3);
            Task updated = task("K1", WS, "doing");
            updated.setEstimateMinutes(save.getEstimateMinutes());
            updated.setTestEstimateMinutes(save.getTestEstimateMinutes());
            current[0] = updated;
            return updated;
        });
        modelSays("{\"intent\":\"update_task\",\"draft\":{\"taskQuery\":\"登录页改版\","
                + "\"estimateHours\":\"1.5\",\"testEstimateHours\":\"1\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把登录页改版的预估改成 1.5 小时，测试预估 1 小时"));
        assertEquals("update_task", chat.getIntent());
        assertEquals(Integer.valueOf(90), chat.getDraft().getTaskEstimateMinutes());
        assertEquals(Integer.valueOf(60), chat.getDraft().getTaskTestEstimateMinutes());
        assertTrue(chat.getMissing().isEmpty());

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<TaskSaveRequest> body = ArgumentCaptor.forClass(TaskSaveRequest.class);
        verify(taskService).update(eq(USER), eq(WS), eq("K1"), body.capture());
        assertEquals(Integer.valueOf(90), body.getValue().getEstimateMinutes());
        assertEquals(Integer.valueOf(60), body.getValue().getTestEstimateMinutes());
    }

    @Test
    void updateTaskExtendsTitleTypeSeverityAndCategory() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Task original = task("K1", WS, "doing");
        original.setItemType("task");
        original.setCategoryId("C1");
        original.setPriority("P2");
        final Task[] current = { original };
        when(taskQuery.forDeepLink(USER, "K1")).thenAnswer(invocation -> current[0]);
        when(taskService.update(eq(USER), eq(WS), eq("K1"), any(TaskSaveRequest.class))).thenAnswer(invocation -> {
            TaskSaveRequest save = invocation.getArgument(3);
            Task updated = task("K1", WS, "doing");
            updated.setTitle(save.getTitle());
            updated.setItemType(save.getItemType());
            updated.setSeverity(save.getSeverity());
            updated.setCategoryId(save.getCategoryId());
            updated.setPriority(save.getPriority());
            current[0] = updated;
            return updated;
        });
        modelSays("{\"intent\":\"update_task\",\"draft\":{\"taskId\":\"K1\",\"title\":\"登录页表单必填校验\","
                + "\"itemType\":\"bug\",\"severity\":\"critical\",\"categoryId\":\"C2\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把这条改成缺陷"));
        assertEquals("update_task", chat.getIntent());
        service.confirm(USER, WS, confirmOf(chat.getRequestId()));

        ArgumentCaptor<TaskSaveRequest> save = ArgumentCaptor.forClass(TaskSaveRequest.class);
        verify(taskService).update(eq(USER), eq(WS), eq("K1"), save.capture());
        assertEquals("登录页表单必填校验", save.getValue().getTitle());
        assertEquals("bug", save.getValue().getItemType());
        assertEquals("critical", save.getValue().getSeverity());
        assertEquals("C2", save.getValue().getCategoryId());
        assertEquals("doing", save.getValue().getBoardColumn());
        assertEquals("P2", save.getValue().getPriority());
    }

    @Test
    void updateTaskRejectsSeverityWhenTypeStaysNonBug() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Task original = task("K1", WS, "doing");
        original.setItemType("task");
        when(taskQuery.forDeepLink(USER, "K1")).thenReturn(original);
        modelSays("{\"intent\":\"update_task\",\"draft\":{\"taskId\":\"K1\",\"severity\":\"critical\"}}");
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("给任务设置严重度"));

        AppException error = assertThrows(AppException.class,
                () -> service.confirm(USER, WS, confirmOf(chat.getRequestId())));
        assertEquals(400, error.getCode());
        assertTrue(error.getMessage().contains("只有缺陷"));
        verify(taskService, never()).update(anyString(), anyString(), anyString(), any(TaskSaveRequest.class));
    }

    @Test
    void updateDemandDoneStateAllowsContentButRejectsExpectDate() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Demand original = demand("D1", "P1", "done", 20L);
        original.setDescription("原说明");
        Demand updated = demand("D1", "P1", "done", 21L);
        updated.setTitle("新标题");
        updated.setAcceptText("补充验收");
        updated.setDescription("原说明");
        final Demand[] current = { original };
        when(demandService.getVisible(WS, USER, "D1")).thenAnswer(invocation -> current[0]);
        when(demandService.update(eq(USER), eq(WS), eq("D1"), any(DemandSaveRequest.class))).thenAnswer(invocation -> {
            current[0] = updated;
            return updated;
        });
        modelSays("{\"intent\":\"update_demand\",\"draft\":{\"demandId\":\"D1\","
                + "\"title\":\"新标题\",\"acceptText\":\"补充验收\"}}");
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("改已完成需求的标题"));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<DemandSaveRequest> save = ArgumentCaptor.forClass(DemandSaveRequest.class);
        verify(demandService).update(eq(USER), eq(WS), eq("D1"), save.capture());
        assertEquals("新标题", save.getValue().getTitle());
        assertEquals("补充验收", save.getValue().getAcceptText());
        assertEquals("原说明", save.getValue().getDescription());
        assertEquals(Long.valueOf(20L), save.getValue().getRevision());
        assertEquals("demand", out.getKind());
        assertEquals("已完成", out.getStatusName());

        modelSays("{\"intent\":\"update_demand\",\"draft\":{\"demandId\":\"D1\",\"expectDate\":\"2026-12-30\"}}");
        AiAssistantResponse second = service.chat(USER, WS, WS_NAME, request("改已完成需求的期望交付到 12 月 30 日"));
        AppException error = assertThrows(AppException.class,
                () -> service.confirm(USER, WS, confirmOf(second.getRequestId())));
        assertEquals(400, error.getCode());
        assertTrue(error.getMessage().contains("期望交付"));
    }

    @Test
    void updateDemandDoneStatePriorityUsesQuickActionWithLatestRevision() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Demand original = demand("D1", "P1", "done", 20L);
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(original);
        Demand updated = demand("D1", "P1", "done", 21L);
        when(demandService.quickPriority(eq(USER), eq(WS), eq("D1"), any(DemandActionRequest.class)))
                .thenReturn(updated);
        modelSays("{\"intent\":\"update_demand\",\"draft\":{\"demandId\":\"D1\",\"priority\":\"P0\"}}");
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把已完成需求优先级调到 P0"));

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));

        ArgumentCaptor<DemandActionRequest> action = ArgumentCaptor.forClass(DemandActionRequest.class);
        verify(demandService).quickPriority(eq(USER), eq(WS), eq("D1"), action.capture());
        assertEquals(Long.valueOf(20L), action.getValue().getRevision(), "快捷动作要带最新版本号");
        assertEquals("P0", action.getValue().getPriority());
        verify(demandService, never()).update(anyString(), anyString(), anyString(), any(DemandSaveRequest.class));
    }

    @Test
    void rolledBackSingleStepCanRetryWithoutReturningCachedSuccess() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(taskQuery.forDeepLink(USER, "K1")).thenReturn(task("K1", WS, "doing"));
        modelSays("{\"intent\":\"update_task\",\"draft\":{\"taskId\":\"K1\",\"priority\":\"P0\"}}");
        when(taskService.update(eq(USER), eq(WS), eq("K1"), any(TaskSaveRequest.class)))
                .thenAnswer(invocation -> task("K1", WS, "doing"));
        org.springframework.transaction.PlatformTransactionManager tx =
                mock(org.springframework.transaction.PlatformTransactionManager.class);
        org.springframework.transaction.TransactionDefinition definition =
                mock(org.springframework.transaction.TransactionDefinition.class);
        when(tx.getTransaction(any(org.springframework.transaction.TransactionDefinition.class)))
                .thenReturn(new org.springframework.transaction.support.SimpleTransactionStatus());
        java.util.concurrent.atomic.AtomicInteger commits = new java.util.concurrent.atomic.AtomicInteger();
        org.mockito.Mockito.doAnswer(invocation -> {
            if (commits.incrementAndGet() == 1) throw new org.springframework.transaction.TransactionSystemException("rollback");
            return null;
        }).when(tx).commit(any(org.springframework.transaction.TransactionStatus.class));
        AiAssistantService transactional = new AiAssistantService(configService, client, requirementService,
                projectAccess, taskService, new AssistantFaqService(), new AssistantManualService(), demandService,
                taskWorkflow, taskQuery, metaCache, releasePermission, versionMapper, versionService, userMapper,
                insightService, capabilityRegistry, docService, subtaskService, ganttService, taskCommentService,
                demandCommentService, timeLogService, planStore, null, tx, new AiToolRegistry(), null, testCaseService, null, null);
        AiAssistantResponse chat = transactional.chat(USER, WS, WS_NAME, request("优先级改为紧急"));
        assertEquals("update_task", chat.getIntent());
        assertNotNull(chat.getDraft());
        assertNotNull(chat.getRequestId());

        assertThrows(org.springframework.transaction.TransactionSystemException.class,
                () -> transactional.confirm(USER, WS, confirmOf(chat.getRequestId())));
        transactional.confirm(USER, WS, confirmOf(chat.getRequestId()));
        transactional.confirm(USER, WS, confirmOf(chat.getRequestId()));

        verify(taskService, org.mockito.Mockito.times(2)).update(eq(USER), eq(WS), eq("K1"), any(TaskSaveRequest.class));
    }

    @Test
    void addSubtaskRechecksWritableTargetAtConfirm() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Task target = task("K1", WS, "doing");
        target.setTitle("登录页");
        when(taskQuery.forDeepLink(USER, "K1")).thenReturn(target);
        modelSays("{\"intent\":\"add_subtask\",\"draft\":{\"taskId\":\"K1\",\"title\":\"补异常提示\"}}");
        String requestId = service.chat(USER, WS, WS_NAME, request("给登录页加一个补异常提示子任务")).getRequestId();
        doThrow(new AppException(403, "只读")).when(projectAccess).assertWriteForUpdate(WS, USER, "P1");

        assertEquals(403, assertThrows(AppException.class,
                () -> service.confirm(USER, WS, confirmOf(requestId))).getCode());
        verifyNoInteractions(subtaskService);
    }

    @Test
    void addDependencyPassesBothEndsAndDefaultsToServiceValidation() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Task from = task("K1", WS, "done");
        from.setTitle("接口");
        Task to = task("K2", WS, "backlog");
        to.setTitle("登录页");
        when(taskQuery.forDeepLink(USER, "K1")).thenReturn(from);
        when(taskQuery.forDeepLink(USER, "K2")).thenReturn(to);
        TaskDependency created = new TaskDependency();
        created.setId("DEP1");
        when(ganttService.createDep(eq(WS), eq(USER), any(GanttDepRequest.class))).thenReturn(created);
        modelSays("{\"intent\":\"add_dependency\",\"draft\":{\"taskId\":\"K2\",\"dependsOnTaskId\":\"K1\",\"dependencyType\":\"FS\",\"lagDays\":2}}");
        String requestId = service.chat(USER, WS, WS_NAME, request("让登录页等待接口完成两天")).getRequestId();

        service.confirm(USER, WS, confirmOf(requestId));

        ArgumentCaptor<GanttDepRequest> save = ArgumentCaptor.forClass(GanttDepRequest.class);
        verify(ganttService).createDep(eq(WS), eq(USER), save.capture());
        assertEquals("K1", save.getValue().getFromTaskId());
        assertEquals("K2", save.getValue().getToTaskId());
        assertEquals("FS", save.getValue().getDepType());
        assertEquals(Integer.valueOf(2), save.getValue().getLagDays());
    }

    @Test
    void demandCommentFiltersMentionsAgainstCurrentWorkspaceMembers() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        assignableMembers();
        Demand target = demand("D1", "P1", "review", 1L);
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(target);
        DemandCommentView created = new DemandCommentView();
        created.setContent("请张三确认");
        when(demandCommentService.create(eq(USER), eq(WS), eq("D1"), any(DemandCommentRequest.class))).thenReturn(created);
        modelSays("{\"intent\":\"add_comment\",\"draft\":{\"commentTargetType\":\"demand\",\"demandId\":\"D1\","
                + "\"content\":\"请张三确认\",\"mentionUserIds\":[\"张三\",\" outsider \"]}}");
        String requestId = service.chat(USER, WS, WS_NAME, request("评论需求并@张三")).getRequestId();

        service.confirm(USER, WS, confirmOf(requestId));

        ArgumentCaptor<DemandCommentRequest> save = ArgumentCaptor.forClass(DemandCommentRequest.class);
        verify(demandCommentService).create(eq(USER), eq(WS), eq("D1"), save.capture());
        assertEquals("请张三确认", save.getValue().getContent());
        assertEquals(Arrays.asList("U2"), save.getValue().getMentionUserIds());
    }

    @Test
    void logTimeRequiresExplicitPastDateAndValidMinutes() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Task target = task("K1", WS, "doing");
        when(taskQuery.forDeepLink(USER, "K1")).thenReturn(target);
        modelSays("{\"intent\":\"log_time\",\"draft\":{\"taskId\":\"K1\",\"minutes\":90}}");
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("给登录页补记90分钟"));
        assertEquals("timeDate", chat.getMissing().get(0).getField());
        AiAssistantConfirmRequest missing = confirmOf(chat.getRequestId());
        assertEquals(400, assertThrows(AppException.class, () -> service.confirm(USER, WS, missing)).getCode());
        missing.setTimeDate(LocalDate.now().minusDays(1));
        missing.setMinutes(1441);
        assertEquals(400, assertThrows(AppException.class, () -> service.confirm(USER, WS, missing)).getCode());
        missing.setMinutes(90);
        missing.setTimeDate(LocalDate.now().plusDays(1));
        assertEquals(400, assertThrows(AppException.class, () -> service.confirm(USER, WS, missing)).getCode());
        verifyNoInteractions(timeLogService);
    }

    @Test
    void logTimeIgnoresModelDateWhenUserDidNotMentionOne() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Task target = task("K1", WS, "doing");
        when(taskQuery.forDeepLink(USER, "K1")).thenReturn(target);
        modelSays("{\"intent\":\"log_time\",\"draft\":{\"taskId\":\"K1\","
                + "\"timeDate\":\"2026-12-03\",\"minutes\":90}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("给登录页补记90分钟"));

        assertNull(chat.getDraft().getTimeDate(), "没提日期就不能用今天或模型自拟的日期顶替");
        assertEquals("timeDate", chat.getMissing().get(0).getField());
    }

    @Test
    void dailyActionsComposeWithCreatedTaskDependencies() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        assignableMembers();
        Task first = task("K1", WS, "backlog");
        first.setTitle("接口");
        Task second = task("K2", WS, "backlog");
        second.setTitle("登录页");
        when(taskService.create(eq(USER), eq(WS), any(TaskSaveRequest.class))).thenReturn(first, second);
        when(taskQuery.forDeepLink(USER, "K1")).thenReturn(first);
        when(taskQuery.forDeepLink(USER, "K2")).thenReturn(second);
        when(ganttService.createDep(eq(WS), eq(USER), any(GanttDepRequest.class))).thenReturn(new TaskDependency());
        Subtask subtask = new Subtask();
        subtask.setTitle("补提示");
        when(subtaskService.create(eq(USER), eq(WS), eq("K2"), any(SubtaskRequest.class))).thenReturn(subtask);
        TaskComment comment = new TaskComment();
        comment.setContent("请确认");
        when(taskCommentService.create(eq(USER), eq(WS), eq("K2"), eq("请确认"), anyList())).thenReturn(comment);
        modelSays("{\"intent\":\"plan\",\"plan\":{\"steps\":["
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"接口\",\"reqId\":\"P1\"}},"
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"登录页\",\"reqId\":\"P1\"}},"
                + "{\"action\":\"add_dependency\",\"draft\":{\"taskIdFromStep\":1,\"dependsOnTaskIdFromStep\":0}},"
                + "{\"action\":\"add_subtask\",\"draft\":{\"taskIdFromStep\":1,\"title\":\"补提示\"}},"
                + "{\"action\":\"add_comment\",\"draft\":{\"commentTargetType\":\"task\",\"taskIdFromStep\":1,\"content\":\"请确认\"}},"
                + "{\"action\":\"log_time\",\"draft\":{\"taskIdFromStep\":1,\"timeDate\":\"2026-11-30\",\"minutes\":30}}]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("建接口和登录页，登录页等接口完成，加子任务评论并记 11 月 30 日 30 分钟工时"));
        assertEquals("plan", chat.getIntent());
        AiAssistantPlanConfirmResponse out = service.confirmPlan(USER, WS, planConfirm(chat.getRequestId()));

        assertEquals(6, out.getResults().size());
        for (AiAssistantPlanStepResult result : out.getResults()) assertEquals("ok", result.getStatus(), result.getMessage());
        ArgumentCaptor<GanttDepRequest> dep = ArgumentCaptor.forClass(GanttDepRequest.class);
        verify(ganttService).createDep(eq(WS), eq(USER), dep.capture());
        assertEquals("K1", dep.getValue().getFromTaskId());
        assertEquals("K2", dep.getValue().getToTaskId());
        verify(timeLogService).addManual(eq(USER), eq(WS), eq("K2"), any(), eq(LocalDate.of(2026, 11, 30)), eq(30), any());
    }

    private void assignableMembers() {
        when(userMapper.selectWorkspaceAssignable(WS)).thenReturn(Arrays.asList(
                user("U2", "zhangsan", "张三"), user("U3", "lisi", "李四")));
    }

    private static AppUser user(String id, String username, String displayName) {
        AppUser user = new AppUser();
        user.setId(id);
        user.setUsername(username);
        user.setDisplayName(displayName);
        return user;
    }

    @Test
    void otherUserCannotUseDraftRequestId() {
        member(USER);
        String requestId = createDraft();
        member("U2");
        when(requirementService.list(WS, "U2")).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);

        AiAssistantConfirmRequest confirm = new AiAssistantConfirmRequest();
        confirm.setRequestId(requestId);

        AppException error = assertThrows(AppException.class, () -> service.confirm("U2", WS, confirm));
        assertEquals(404, error.getCode());
        verify(taskService, never()).create(anyString(), anyString(), any(TaskSaveRequest.class));
    }

    @Test
    void readonlyProjectCannotBeConfirmed() {
        member(USER);
        String requestId = createDraft();
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(
                project("P1", "项目甲"), project("P2", "只读项目")));
        allow("P1", true, true);
        allow("P2", true, false);

        AiAssistantConfirmRequest confirm = new AiAssistantConfirmRequest();
        confirm.setRequestId(requestId);
        confirm.setReqId("P2");

        AppException error = assertThrows(AppException.class, () -> service.confirm(USER, WS, confirm));
        assertEquals(403, error.getCode());
        verify(taskService, never()).create(anyString(), anyString(), any(TaskSaveRequest.class));
    }

    @Test
    void hiddenProjectReturnsNotFoundWithoutRevealingExistence() {
        member(USER);
        String requestId = createDraft();
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(
                project("P1", "项目甲"), project("P3", "隐藏项目")));
        allow("P1", true, true);
        allow("P3", false, false);

        AiAssistantConfirmRequest confirm = new AiAssistantConfirmRequest();
        confirm.setRequestId(requestId);
        confirm.setReqId("P3");

        AppException error = assertThrows(AppException.class, () -> service.confirm(USER, WS, confirm));
        assertEquals(404, error.getCode(), "不可见项目必须按不存在处理");
        verify(taskService, never()).create(anyString(), anyString(), any(TaskSaveRequest.class));
    }

    // ==================== 提需求 ====================

    @Test
    void createDemandConfirmGoesThroughDemandServiceOnWritableProject() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        modelSays("{\"intent\":\"create_demand\",\"draft\":{\"title\":\"导出对账单\",\"reqId\":\"P1\","
                + "\"itemKind\":\"功能\",\"source\":\"财务 · 刘\",\"priority\":\"P1\",\"expectDate\":\"2026-12-01\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("帮我在项目甲提一个导出对账单的需求，期望 12 月 1 日交付"));
        assertEquals("create_demand", chat.getIntent());
        assertEquals("项目甲", chat.getDraft().getProjectName());

        Demand created = demand("D1", "P1", "review", 0L);
        created.setTitle("导出对账单");
        when(demandService.create(eq(USER), eq(WS), any(DemandSaveRequest.class))).thenReturn(created);

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));

        assertEquals("demand", out.getKind());
        assertEquals("D1", out.getDemandId());
        assertEquals("待评审", out.getStatusName());
        ArgumentCaptor<DemandSaveRequest> save = ArgumentCaptor.forClass(DemandSaveRequest.class);
        verify(demandService).create(eq(USER), eq(WS), save.capture());
        assertEquals("P1", save.getValue().getReqId());
        assertEquals("新功能", save.getValue().getItemKind());
        assertEquals("P1", save.getValue().getPriority());
        assertEquals(LocalDate.of(2026, 12, 1), save.getValue().getExpectDate());
    }

    @Test
    void createDemandOnReadonlyOrHiddenProjectIsRejected() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(
                project("P1", "项目甲"), project("P2", "只读项目"), project("P3", "隐藏项目")));
        allow("P1", true, true);
        allow("P2", true, false);
        allow("P3", false, false);
        modelSays("{\"intent\":\"create_demand\",\"draft\":{\"title\":\"导出对账单\",\"reqId\":\"P1\"}}");
        String requestId = service.chat(USER, WS, WS_NAME, request("帮我提一个导出对账单的需求")).getRequestId();

        AiAssistantConfirmRequest readonly = confirmOf(requestId);
        readonly.setReqId("P2");
        assertEquals(403, assertThrows(AppException.class, () -> service.confirm(USER, WS, readonly)).getCode());

        AiAssistantConfirmRequest hidden = confirmOf(requestId);
        hidden.setReqId("P3");
        assertEquals(404, assertThrows(AppException.class, () -> service.confirm(USER, WS, hidden)).getCode());

        verify(demandService, never()).create(anyString(), anyString(), any(DemandSaveRequest.class));
    }

    // ==================== 需求流转 ====================

    @Test
    void demandTargetResolvedServerSideAndTitleNeverEntersPrompt() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Demand target = demand("D1", "P1", "review", 7L);
        target.setTitle("登录页改版（内部代号 SECRET）");
        searchReturns(target);
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(target);
        when(releasePermission.canManageProject(USER, WS, "P1")).thenReturn(false);
        modelSays("{\"intent\":\"demand_action\",\"draft\":{\"demandQuery\":\"登录页\",\"demandAction\":\"pass\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把登录页那条需求通过"));

        ArgumentCaptor<String> prompt = ArgumentCaptor.forClass(String.class);
        verify(client).chat(any(AiConfig.class), anyString(), prompt.capture(), anyBoolean(), any());
        assertFalse(prompt.getValue().contains("SECRET"), "需求标题只在服务端解析，不能进提示词");
        assertTrue(prompt.getValue().contains("用户：把登录页那条需求通过"), "用户本轮消息必须标成用户发言");

        assertEquals("demand_action", chat.getIntent());
        AiAssistantDraft draft = chat.getDraft();
        assertEquals("D1", draft.getDemandId());
        assertEquals("pass", draft.getDemandAction());
        assertEquals("已通过", draft.getTargetStatusName());
        assertEquals(Arrays.asList("pass", "rej", "claim_review"), values(draft.getAllowedActions()),
                "没有管理权时不能出现取消等排期类动作，但可写用户仍可认领评审");

        Demand passed = demand("D1", "P1", "pass", 8L);
        when(demandService.pass(eq(USER), eq(WS), eq("D1"), any(DemandActionRequest.class))).thenReturn(passed);

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        assertEquals("已通过", out.getStatusName());
        ArgumentCaptor<DemandActionRequest> body = ArgumentCaptor.forClass(DemandActionRequest.class);
        verify(demandService).pass(eq(USER), eq(WS), eq("D1"), body.capture());
        assertEquals(Long.valueOf(7L), body.getValue().getRevision(), "必须用服务端刚读到的 revision 做并发保护");

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(demandService).pass(eq(USER), eq(WS), eq("D1"), any(DemandActionRequest.class));
    }

    @Test
    void scheduleActionNeedsManagePermissionEvenIfClientForcesIt() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Demand target = demand("D1", "P1", "pass", 3L);
        searchReturns(target);
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(target);
        when(releasePermission.canManageProject(USER, WS, "P1")).thenReturn(false);
        modelSays("{\"intent\":\"demand_action\",\"draft\":{\"demandQuery\":\"对账\",\"demandAction\":\"plan\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把对账需求排期"));

        assertEquals("clarify", chat.getIntent());
        assertNull(chat.getDraft().getDemandAction(), "无权的动作不能留在草稿里");
        assertTrue(chat.getAnswer().contains("不能执行「排期」"), "被丢弃的动作要由服务端说明原因，不能沿用模型原话");
        assertEquals(Arrays.asList("unpass"), values(chat.getDraft().getAllowedActions()));

        AiAssistantConfirmRequest forced = confirmOf(chat.getRequestId());
        forced.setDemandAction("plan");
        AppException error = assertThrows(AppException.class, () -> service.confirm(USER, WS, forced));
        assertEquals(403, error.getCode());
        verify(demandService, never()).plan(anyString(), anyString(), anyString(), any(DemandActionRequest.class));
    }

    @Test
    void replanKeepsCurrentScheduleAndRejectsUnschedulableVersion() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Demand target = demand("D1", "P1", "plan", 5L);
        target.setVersionId("V1");
        target.setVersionName("v1.0");
        target.setPlannedStart(LocalDate.of(2026, 11, 2));
        target.setPlannedEnd(LocalDate.of(2026, 11, 20));
        searchReturns(target);
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(target);
        when(releasePermission.canManageProject(USER, WS, "P1")).thenReturn(true);
        ProjectVersion open = new ProjectVersion();
        open.setId("V1");
        open.setName("v1.0");
        ProjectVersion released = new ProjectVersion();
        released.setId("V0");
        released.setName("v0.9");
        released.setStatus("released");
        /* 排期候选=本项目版本 ∪ 覆盖本项目的集级版本 */
        when(versionMapper.selectByReqCovering(WS, "P1")).thenReturn(Arrays.asList(open, released));
        modelSays("{\"intent\":\"demand_action\",\"draft\":{\"demandQuery\":\"对账\",\"demandAction\":\"replan\",\"note\":\"依赖延期\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("对账需求调期，依赖延期"));
        assertEquals("demand_action", chat.getIntent());
        assertEquals(Arrays.asList("V1"), values(chat.getDraft().getVersions()), "已发布版本不能作为排期目标");

        AiAssistantConfirmRequest bad = confirmOf(chat.getRequestId());
        bad.setVersionId("V0");
        assertEquals(400, assertThrows(AppException.class, () -> service.confirm(USER, WS, bad)).getCode());
        bad.setVersionId("VX");
        assertEquals(400, assertThrows(AppException.class, () -> service.confirm(USER, WS, bad)).getCode());

        when(demandService.replan(eq(USER), eq(WS), eq("D1"), any(DemandActionRequest.class))).thenReturn(target);
        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<DemandActionRequest> body = ArgumentCaptor.forClass(DemandActionRequest.class);
        verify(demandService).replan(eq(USER), eq(WS), eq("D1"), body.capture());
        assertEquals("V1", body.getValue().getVersionId(), "没改版本时沿用当前版本，不能被清空");
        assertEquals(LocalDate.of(2026, 11, 2), body.getValue().getPlannedStart());
        assertEquals(LocalDate.of(2026, 11, 20), body.getValue().getPlannedEnd());
        assertEquals("依赖延期", body.getValue().getNote());
    }

    @Test
    void claimReviewIsOfferedToWriterAndDelegatesWithRevision() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Demand target = demand("D1", "P1", "review", 9L);
        target.setCreatedBy("U9");
        searchReturns(target);
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(target);
        when(releasePermission.canManageProject(USER, WS, "P1")).thenReturn(false);
        modelSays("{\"intent\":\"demand_action\",\"draft\":{\"demandQuery\":\"需求\",\"demandAction\":\"claim_review\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("我来评审这条需求"));
        assertEquals("demand_action", chat.getIntent());
        assertTrue(values(chat.getDraft().getAllowedActions()).contains("claim_review"),
                "可写且无评审人时由服务端提供认领评审");

        when(demandService.claimReview(USER, WS, "D1")).thenReturn(target);
        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(demandService).claimReview(USER, WS, "D1");
        assertEquals("需求已认领评审，当前「待评审」。", out.getMessage());
    }

    @Test
    void candidateHoldAndDeferCarryVersionAndDates() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Demand target = demand("D1", "P1", "review", 12L);
        searchReturns(target);
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(target);
        when(releasePermission.canManageProject(USER, WS, "P1")).thenReturn(true);
        ProjectVersion v = new ProjectVersion();
        v.setId("V1");
        v.setName("v1.0");
        when(versionMapper.selectByReqCovering(WS, "P1")).thenReturn(Arrays.asList(v));

        modelSays("{\"intent\":\"demand_action\",\"draft\":{\"demandQuery\":\"需求\",\"demandAction\":\"candidate\",\"versionId\":\"V1\"}}");
        AiAssistantResponse candidate = service.chat(USER, WS, WS_NAME, request("把需求列入 v1.0 候选"));
        assertTrue(values(candidate.getDraft().getAllowedActions()).contains("candidate"));
        assertEquals(Arrays.asList("V1"), values(candidate.getDraft().getVersions()), "候选版本来自项目可排期版本");
        when(demandService.candidate(eq(USER), eq(WS), eq("D1"), any(DemandActionRequest.class))).thenReturn(target);
        service.confirm(USER, WS, confirmOf(candidate.getRequestId()));
        ArgumentCaptor<DemandActionRequest> candidateBody = ArgumentCaptor.forClass(DemandActionRequest.class);
        verify(demandService).candidate(eq(USER), eq(WS), eq("D1"), candidateBody.capture());
        assertEquals("V1", candidateBody.getValue().getVersionId());

        modelSays("{\"intent\":\"demand_action\",\"draft\":{\"demandQuery\":\"需求\",\"demandAction\":\"hold\",\"note\":\"等接口联调\",\"holdUntil\":\"2026-12-20\"}}");
        AiAssistantResponse hold = service.chat(USER, WS, WS_NAME, request("冻结这条需求，等接口联调"));
        when(demandService.hold(eq(USER), eq(WS), eq("D1"), any(DemandActionRequest.class))).thenReturn(target);
        service.confirm(USER, WS, confirmOf(hold.getRequestId()));
        ArgumentCaptor<DemandActionRequest> holdBody = ArgumentCaptor.forClass(DemandActionRequest.class);
        verify(demandService).hold(eq(USER), eq(WS), eq("D1"), holdBody.capture());
        assertEquals("等接口联调", holdBody.getValue().getNote());
        assertEquals(LocalDate.of(2026, 12, 20), holdBody.getValue().getHoldUntil());

        modelSays("{\"intent\":\"demand_action\",\"draft\":{\"demandQuery\":\"需求\",\"demandAction\":\"defer\",\"note\":\"等预算确认\",\"decisionDueDate\":\"2027-01-05\"}}");
        AiAssistantResponse defer = service.chat(USER, WS, WS_NAME, request("先暂缓这条需求，明年一月再复核"));
        assertTrue(values(defer.getDraft().getAllowedActions()).contains("defer"));
        when(demandService.defer(eq(USER), eq(WS), eq("D1"), any(DemandActionRequest.class))).thenReturn(target);
        service.confirm(USER, WS, confirmOf(defer.getRequestId()));
        ArgumentCaptor<DemandActionRequest> deferBody = ArgumentCaptor.forClass(DemandActionRequest.class);
        verify(demandService).defer(eq(USER), eq(WS), eq("D1"), deferBody.capture());
        assertEquals(LocalDate.of(2027, 1, 5), deferBody.getValue().getDecisionDueDate());
        assertEquals("等预算确认", deferBody.getValue().getNote());
    }

    @Test
    void uncandidateAndUnholdOnlyAppearWhenApplicable() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Demand target = demand("D1", "P1", "review", 4L);
        target.setCandidateVersionId("V1");
        target.setHeld(true);
        searchReturns(target);
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(target);
        when(releasePermission.canManageProject(USER, WS, "P1")).thenReturn(true);
        modelSays("{\"intent\":\"demand_action\",\"draft\":{\"demandQuery\":\"需求\",\"demandAction\":\"unhold\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("解冻这条需求"));
        List<String> allowed = values(chat.getDraft().getAllowedActions());
        assertTrue(allowed.contains("unhold"));
        assertTrue(allowed.contains("uncandidate"));
        assertFalse(allowed.contains("hold"), "已冻结时不再提供冻结");
        assertFalse(allowed.contains("defer"), "已冻结时先解冻再暂缓");

        when(demandService.unhold(eq(USER), eq(WS), eq("D1"), any(DemandActionRequest.class))).thenReturn(target);
        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(demandService).unhold(eq(USER), eq(WS), eq("D1"), any(DemandActionRequest.class));
    }

    @Test
    void declarativeFlowCommandIsNotHijackedByFaq() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        modelSays("{\"intent\":\"answer\",\"answer\":\"好的\"}");

        service.chat(USER, WS, WS_NAME, request("需求「明细支持导出Excel」调期，原因：依赖接口延期"));

        verify(client).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());
    }

    @Test
    void readonlyMemberCannotReviewDemand() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, false);

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把对账需求通过"));

        assertEquals("answer", chat.getIntent(), "只读成员没有任何可执行流转时只给说明");
        assertNull(chat.getRequestId(), "不下发可确认的草稿凭据");
        assertTrue(chat.getAnswer().contains("没有可写的项目"));
        assertFalse(chat.getAnswer().contains("对账"), "回答会回灌给模型，不能带服务端解析出的需求标题");
        verifyNoInteractions(client);
        verify(demandService, never()).getVisible(anyString(), anyString(), anyString());
    }

    // ==================== 从需求拆分工作项 ====================

    @Test
    void splitFromDemandForcesDemandProjectAndInheritsFields() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲"), project("P2", "项目乙")));
        allow("P1", true, true);
        allow("P2", true, true);
        Demand target = demand("D1", "P1", "pass", 1L);
        target.setTitle("对账明细导出");
        target.setCategoryId("C1");
        target.setPlannedStart(LocalDate.of(2026, 11, 12));
        target.setPlannedEnd(LocalDate.of(2026, 11, 20));
        searchReturns(target);
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(target);
        modelSays("{\"intent\":\"create_task\",\"draft\":{\"demandQuery\":\"对账\",\"reqId\":\"P2\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把对账需求拆一个开发任务"));
        assertEquals("create_task", chat.getIntent());
        assertTrue(chat.getDraft().isFromDemand());
        assertEquals("D1", chat.getDraft().getDemandId());
        assertEquals("P1", chat.getDraft().getReqId(), "项目固定为需求所在项目，模型给的 P2 不生效");
        assertEquals("对账明细导出", chat.getDraft().getTitle(), "没给标题时用需求标题");
        assertEquals(LocalDate.of(2026, 11, 20), chat.getDraft().getDueDate());

        AiAssistantConfirmRequest forced = confirmOf(chat.getRequestId());
        forced.setReqId("P2");
        assertEquals(400, assertThrows(AppException.class, () -> service.confirm(USER, WS, forced)).getCode());

        Task created = task("K1", WS, "backlog");
        when(taskService.create(eq(USER), eq(WS), any(TaskSaveRequest.class))).thenReturn(created);
        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        assertEquals("K1", out.getTaskId());
        ArgumentCaptor<TaskSaveRequest> save = ArgumentCaptor.forClass(TaskSaveRequest.class);
        verify(taskService).create(eq(USER), eq(WS), save.capture());
        assertEquals("D1", save.getValue().getDemandId());
        assertEquals("P1", save.getValue().getReqId());
        assertEquals("C1", save.getValue().getCategoryId());
        assertEquals(LocalDate.of(2026, 11, 12), save.getValue().getStartDate());
        assertEquals("backlog", save.getValue().getBoardColumn());
    }

    @Test
    void demandCanceledAfterDraftCannotBeSplit() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Demand target = demand("D1", "P1", "review", 1L);
        searchReturns(target);
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(target);
        modelSays("{\"intent\":\"create_task\",\"draft\":{\"demandQuery\":\"对账\",\"title\":\"导出接口\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把对账需求拆一个任务"));
        assertEquals("D1", chat.getDraft().getDemandId());

        target.setStatus("canceled");
        assertEquals(400, assertThrows(AppException.class,
                () -> service.confirm(USER, WS, confirmOf(chat.getRequestId()))).getCode());
        verify(taskService, never()).create(anyString(), anyString(), any(TaskSaveRequest.class));
    }

    @Test
    void demandDoneAfterDraftCannotBeSplit() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Demand target = demand("D1", "P1", "plan", 1L);
        searchReturns(target);
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(target);
        modelSays("{\"intent\":\"create_task\",\"draft\":{\"demandQuery\":\"对账\",\"title\":\"导出接口\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把对账需求拆一个任务"));
        assertEquals("D1", chat.getDraft().getDemandId());

        target.setStatus("done");
        assertEquals(400, assertThrows(AppException.class,
                () -> service.confirm(USER, WS, confirmOf(chat.getRequestId()))).getCode());
        verify(taskService, never()).create(anyString(), anyString(), any(TaskSaveRequest.class));
    }

    @Test
    void readonlyOrCanceledDemandIsNotOfferedForSplit() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "可写项目"), project("P2", "只读项目")));
        allow("P1", true, true);
        allow("P2", true, false);
        Demand readonly = demand("D1", "P2", "pass", 1L);
        readonly.setTitle("只读项目里的对账");
        Demand canceled = demand("D2", "P1", "canceled", 1L);
        searchReturns(readonly, canceled);
        modelSays("{\"intent\":\"create_task\",\"draft\":{\"demandQuery\":\"对账\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把对账需求拆一个任务"));

        assertEquals("answer", chat.getIntent());
        assertNull(chat.getRequestId(), "没有可拆分的需求时不下发草稿凭据");
        assertFalse(chat.getAnswer().contains("对账"));
    }

    @Test
    void multipleSplittableDemandsAskUserToPick() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        searchReturns(demand("D1", "P1", "review", 1L), demand("D2", "P1", "plan", 1L));
        modelSays("{\"intent\":\"create_task\",\"draft\":{\"demandQuery\":\"需求\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把这个需求拆一个任务"));

        assertEquals("clarify", chat.getIntent());
        assertNull(chat.getDraft().getDemandId());
        assertNull(chat.getDraft().getReqId(), "需求未定时项目也不预选");
        assertEquals("demandId", chat.getMissing().get(0).getField());
        assertEquals(Arrays.asList("D1", "D2"), values(chat.getDraft().getDemandCandidates()));

        AiAssistantConfirmRequest pick = confirmOf(chat.getRequestId());
        pick.setDemandId("D9");
        pick.setTitle("导出接口");
        when(demandService.getVisible(WS, USER, "D9")).thenThrow(AppException.notFound("需求不存在"));
        assertEquals(404, assertThrows(AppException.class, () -> service.confirm(USER, WS, pick)).getCode());
        verify(taskService, never()).create(anyString(), anyString(), any(TaskSaveRequest.class));
    }

    @Test
    void readonlyMemberGetsNoCreateDraft() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, false);

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("在项目甲提一个需求：对账导出"));

        assertEquals("answer", chat.getIntent());
        assertNull(chat.getRequestId(), "没有可写项目时不下发可确认的草稿凭据");
        assertNull(chat.getDraft());
        assertTrue(chat.getAnswer().contains("没有可写的项目"));
        verifyNoInteractions(client);
        verify(configService, never()).resolve(anyString(), anyString());
    }

    @Test
    void clearWriteRequestsAreRecognizedNarrowly() {
        assertTrue(AiAssistantService.isClearWriteRequest("帮我在风控规则引擎建一个工作项：登录页修复"));
        assertTrue(AiAssistantService.isClearWriteRequest("把对账导出这个需求驳回"));
        assertTrue(AiAssistantService.isClearWriteRequest("把登录页任务移到进行中"));
        assertTrue(AiAssistantService.isClearWriteRequest("为这个项目新建一条用例"), "页面建议新建用例是写动作");
        assertTrue(AiAssistantService.isClearWriteRequest("登记一条这个项目的风险"), "页面建议登记风险是写动作");
        assertFalse(AiAssistantService.isClearWriteRequest("帮我看看已完成的任务"), "只读请求");
        assertFalse(AiAssistantService.isClearWriteRequest("帮我设置任务提醒"), "不是工作项写动作");
        assertFalse(AiAssistantService.isClearWriteRequest("怎么新建工作项？"), "咨询交给 FAQ");
        assertFalse(AiAssistantService.isClearWriteRequest("帮我解释一下 WSJF"));
    }

    @Test
    void invalidStatusAndMissingNoteAreRejectedBeforeWrite() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Demand target = demand("D1", "P1", "review", 1L);
        searchReturns(target);
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(target);
        modelSays("{\"intent\":\"demand_action\",\"draft\":{\"demandQuery\":\"对账\",\"demandAction\":\"rej\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把对账需求拒绝"));
        assertEquals("clarify", chat.getIntent());
        assertEquals("note", chat.getMissing().get(0).getField(), "拒绝必须填写原因");

        AppException noNote = assertThrows(AppException.class,
                () -> service.confirm(USER, WS, confirmOf(chat.getRequestId())));
        assertEquals(400, noNote.getCode());

        /* 草稿生成后需求被别人通过了：按当前状态重新校验，不能再拒绝 */
        target.setStatus("pass");
        AiAssistantConfirmRequest stale = confirmOf(chat.getRequestId());
        stale.setNote("范围不清");
        AppException wrongStatus = assertThrows(AppException.class, () -> service.confirm(USER, WS, stale));
        assertEquals(400, wrongStatus.getCode());

        verify(demandService, never()).reject(anyString(), anyString(), anyString(), any(DemandActionRequest.class));
    }

    @Test
    void invisibleDemandIsNeverResolvedAndConfirmReturnsNotFound() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(demandService.getVisible(WS, USER, "D9")).thenThrow(AppException.notFound("需求不存在"));
        modelSays("{\"intent\":\"demand_action\",\"draft\":{\"demandId\":\"D9\",\"demandAction\":\"pass\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把这条需求通过"));
        assertEquals("clarify", chat.getIntent());
        assertNull(chat.getDraft().getDemandId(), "模型给的不可见 id 不能进草稿");
        assertEquals("demandId", chat.getMissing().get(0).getField());

        AiAssistantConfirmRequest forced = confirmOf(chat.getRequestId());
        forced.setDemandId("D9");
        assertEquals(404, assertThrows(AppException.class, () -> service.confirm(USER, WS, forced)).getCode());
        verify(demandService, never()).pass(anyString(), anyString(), anyString(), any(DemandActionRequest.class));
    }

    // ==================== 工作项流转 ====================

    @Test
    void moveTaskNeverForcesAndGoesThroughWorkflowService() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Task t = task("K1", WS, "backlog");
        TaskListResponse list = new TaskListResponse();
        list.getItems().add(t);
        when(taskQuery.list(eq(WS), eq(USER), any(BoardQuery.class), anyString(), anyInt(), anyInt(), anyBoolean()))
                .thenReturn(list);
        modelSays("{\"intent\":\"move_task\",\"draft\":{\"taskQuery\":\"登录页\",\"targetColumn\":\"进行中\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把登录页任务移到进行中"));
        assertEquals("move_task", chat.getIntent());
        assertEquals("K1", chat.getDraft().getTaskId());
        assertEquals("doing", chat.getDraft().getTargetColumn());
        assertEquals("待处理", chat.getDraft().getCurrentColumnName());

        Map<String, Object> moved = new HashMap<String, Object>();
        moved.put("task", t);
        moved.put("to", "doing");
        when(taskWorkflow.move(eq(USER), eq(WS), eq("K1"), any(TaskMoveRequest.class))).thenReturn(moved);

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        assertEquals("进行中", out.getStatusName());
        ArgumentCaptor<TaskMoveRequest> move = ArgumentCaptor.forClass(TaskMoveRequest.class);
        verify(taskWorkflow).move(eq(USER), eq(WS), eq("K1"), move.capture());
        assertEquals("doing", move.getValue().getColumn());
        assertEquals(Boolean.FALSE, move.getValue().getForce(), "助手永不强制越过流转规则");
    }

    @Test
    void moveMessageReportsAutoTimerSideEffects() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Task t = task("K1", WS, "backlog");
        TaskListResponse list = new TaskListResponse();
        list.getItems().add(t);
        when(taskQuery.list(eq(WS), eq(USER), any(BoardQuery.class), anyString(), anyInt(), anyInt(), anyBoolean()))
                .thenReturn(list);
        modelSays("{\"intent\":\"move_task\",\"draft\":{\"taskQuery\":\"登录页\",\"targetColumn\":\"doing\"}}");
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把登录页任务移到进行中"));

        Map<String, Object> moved = new HashMap<String, Object>();
        moved.put("task", t);
        moved.put("to", "doing");
        moved.put("autoTimerStarted", Boolean.TRUE);
        when(taskWorkflow.move(eq(USER), eq(WS), eq("K1"), any(TaskMoveRequest.class))).thenReturn(moved);

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        assertTrue(out.getMessage().contains("已开始计时"), "页面拖动会提示自动计时，助手也要告知");
    }

    @Test
    void taskFromAnotherWorkspaceIsIgnoredAndWorkflowDenialPropagates() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(taskQuery.forDeepLink(USER, "K9")).thenReturn(task("K9", "W2", "backlog"));
        AiAssistantRequest req = request("把这个工作项移到进行中");
        AiAssistantContext ctx = new AiAssistantContext();
        ctx.setTaskId("K9");
        req.setContext(ctx);
        modelSays("{\"intent\":\"move_task\",\"draft\":{\"targetColumn\":\"doing\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, req);
        assertEquals("clarify", chat.getIntent());
        assertNull(chat.getDraft().getTaskId(), "别的空间的工作项不能成为目标");

        AiAssistantConfirmRequest forced = confirmOf(chat.getRequestId());
        forced.setTaskId("K9");
        when(taskWorkflow.move(eq(USER), eq(WS), eq("K9"), any(TaskMoveRequest.class)))
                .thenThrow(AppException.notFound("任务不存在"));
        assertEquals(404, assertThrows(AppException.class, () -> service.confirm(USER, WS, forced)).getCode());
    }

    // ==================== 页面能力与绑定工作项 ====================

    @Test
    void capabilityDetectionIsStrictAndNeedsPageTarget() {
        AiAssistantContext doc = new AiAssistantContext();
        doc.setDocId("DOC1");
        assertEquals("reqdoc.testcases", AiAssistantService.capabilityIdOf("生成测试用例", doc));
        assertEquals("reqdoc.testcases", AiAssistantService.capabilityIdOf("帮我补一下测试用例", doc));
        assertEquals("reqdoc.audit", AiAssistantService.capabilityIdOf("检查一下完成度", doc));
        assertEquals("reqdoc.split", AiAssistantService.capabilityIdOf("拆成工作项", doc));
        assertNull(AiAssistantService.capabilityIdOf("怎么生成测试用例", doc), "咨询不执行");
        assertNull(AiAssistantService.capabilityIdOf("这个文档拆成哪些任务", doc), "疑问词不执行");
        assertNull(AiAssistantService.capabilityIdOf("生成测试用例", new AiAssistantContext()), "没有文档上下文不路由");
        AiAssistantContext demand = new AiAssistantContext();
        demand.setDemandId("D1");
        assertEquals("demand.split", AiAssistantService.capabilityIdOf("帮我拆成工作项", demand));
        assertNull(AiAssistantService.capabilityIdOf("给这个工作项建一个需求并绑定", demand), "建需求绑定不是页面能力");
    }

    @Test
    void docSummaryAndAskRouteToDocCapabilities() {
        AiAssistantContext doc = new AiAssistantContext();
        doc.setDocId("DOC1");
        assertEquals("reqdoc.summary", AiAssistantService.capabilityIdOf("总结下这个文档", doc));
        assertEquals("reqdoc.summary", AiAssistantService.capabilityIdOf("帮我总结一下", doc));
        assertEquals("reqdoc.summary", AiAssistantService.capabilityIdOf("这篇文档讲了什么", doc));
        assertEquals("reqdoc.summary", AiAssistantService.capabilityIdOf("提炼一下要点", doc));
        assertEquals("reqdoc.ask", AiAssistantService.capabilityIdOf("文档里的验收标准是什么", doc));
        assertEquals("reqdoc.ask", AiAssistantService.capabilityIdOf("当前文档有哪些风险", doc));
        assertNull(AiAssistantService.capabilityIdOf("总结一下本周工作", doc), "周总结不是文档摘要");
        assertNull(AiAssistantService.capabilityIdOf("总结一下我的任务", doc), "我的任务不是文档摘要");
        assertNull(AiAssistantService.capabilityIdOf("怎么总结文档", doc), "操作咨询不执行");
        assertNull(AiAssistantService.capabilityIdOf("文档里的字段怎么配置", doc), "操作咨询不提问");
        assertNull(AiAssistantService.capabilityIdOf("文档里的测试用例覆盖哪些场景", doc), "能力咨询不提问");
        assertNull(AiAssistantService.capabilityIdOf("总结一下这个文档", new AiAssistantContext()),
                "没有文档上下文不路由");
    }

    @Test
    void docAskCarriesQuestionIntoPageAction() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(capabilityRegistry.resolve(USER, WS, "reqdoc.ask"))
                .thenReturn(capability("reqdoc.ask", "提问文档", "只在本篇文档的章节里检索并带引用回答", true, null));
        AiAssistantRequest req = request("文档里的验收标准是什么");
        AiAssistantContext ctx = new AiAssistantContext();
        ctx.setDocId("DOC1");
        req.setContext(ctx);

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME, req);

        assertEquals("capability", res.getIntent());
        assertNotNull(res.getUiAction());
        assertEquals("DOC1", res.getUiAction().getParams().get("docId"));
        assertEquals("文档里的验收标准是什么", res.getUiAction().getParams().get("question"));
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());
    }

    @Test
    void fieldDraftsRouteByCurrentObject() {
        AiAssistantContext task = new AiAssistantContext();
        task.setTaskId("T1");
        assertEquals("field.task_done", AiAssistantService.capabilityIdOf("帮我补几条完成标准", task));
        assertEquals("field.task_done", AiAssistantService.capabilityIdOf("生成完成标准", task));
        assertNull(AiAssistantService.capabilityIdOf("完成标准怎么写", task), "操作咨询不执行");
        assertNull(AiAssistantService.capabilityIdOf("补几条完成标准", new AiAssistantContext()), "没有对象不路由");

        AiAssistantContext demand = new AiAssistantContext();
        demand.setDemandId("D1");
        assertEquals("field.acceptance", AiAssistantService.capabilityIdOf("帮我补几条验收标准", demand));
        assertEquals("field.acceptance", AiAssistantService.capabilityIdOf("写一下验收条件", demand));
        assertNull(AiAssistantService.capabilityIdOf("验收标准怎么定", demand), "操作咨询不执行");
        assertEquals("demand.split", AiAssistantService.capabilityIdOf("把验收标准拆成工作项", demand), "拆分优先");

        AiAssistantContext testCase = new AiAssistantContext();
        testCase.setCaseId("C1");
        assertEquals("case.steps", AiAssistantService.capabilityIdOf("生成执行步骤", testCase));
        assertEquals("case.steps", AiAssistantService.capabilityIdOf("帮我补几条测试步骤", testCase));
        assertEquals("case.steps", AiAssistantService.capabilityIdOf("这条用例还缺什么步骤？", testCase),
                "页面建议的「还缺什么步骤」要直接进步骤草稿");
        assertNull(AiAssistantService.capabilityIdOf("步骤怎么设置", testCase), "操作咨询不执行");
        assertNull(AiAssistantService.capabilityIdOf("生成的步骤有哪些", testCase), "疑问词不执行");
    }

    @Test
    void caseListAuditRoutesOnlyOnCaseListPage() {
        AiAssistantContext cases = new AiAssistantContext();
        cases.setView("testcases");
        cases.setSubView("cases");
        cases.setProjectId("P1");
        assertEquals("case.audit", AiAssistantService.capabilityIdOf("分析这批用例是否完整", cases));
        assertEquals("case.audit", AiAssistantService.capabilityIdOf("这批用例还缺哪些场景", cases));
        assertEquals("case.audit", AiAssistantService.capabilityIdOf("用例覆盖够不够", cases));
        assertEquals("case.audit", AiAssistantService.capabilityIdOf("用例是否完整覆盖需求", cases));
        assertNull(AiAssistantService.capabilityIdOf("怎么生成完整的用例", cases), "编写咨询不执行");
        assertNull(AiAssistantService.capabilityIdOf("当前用例覆盖率多少", cases), "覆盖率查询不抢");
        assertNull(AiAssistantService.capabilityIdOf("哪些需求还没有用例覆盖", cases), "需求覆盖查询不抢");

        AiAssistantContext detail = new AiAssistantContext();
        detail.setView("testcases");
        detail.setCaseId("C1");
        detail.setSubView("cases");
        assertNull(AiAssistantService.capabilityIdOf("这条用例还缺哪些场景", detail), "用例详情不按清单范围");

        AiAssistantContext plans = new AiAssistantContext();
        plans.setView("testcases");
        plans.setSubView("plans");
        plans.setProjectId("P1");
        assertNull(AiAssistantService.capabilityIdOf("这批用例是否完整", plans), "计划子页不按用例清单稽查");

        AiAssistantContext other = new AiAssistantContext();
        other.setView("requirements");
        other.setProjectId("P1");
        assertNull(AiAssistantService.capabilityIdOf("这批用例是否完整", other), "非用例页不路由");
    }

    @Test
    void demandPrdAndReleaseSummaryRouteByObject() {
        AiAssistantContext demand = new AiAssistantContext();
        demand.setDemandId("D1");
        assertEquals("demand.prd", AiAssistantService.capabilityIdOf("生成需求文档", demand));
        assertEquals("demand.prd", AiAssistantService.capabilityIdOf("把这个需求整理成PRD", demand));
        assertNull(AiAssistantService.capabilityIdOf("需求文档怎么生成", demand), "操作咨询不执行");
        assertEquals("field.acceptance", AiAssistantService.capabilityIdOf("补验收标准", demand), "验收不抢需求文档");

        AiAssistantContext version = new AiAssistantContext();
        version.setVersionId("V1");
        assertEquals("release.summary", AiAssistantService.capabilityIdOf("生成发布说明", version));
        assertEquals("release.summary", AiAssistantService.capabilityIdOf("总结这次发布", version));
        assertNull(AiAssistantService.capabilityIdOf("发布流程怎么走", version), "操作咨询不执行");
        assertNull(AiAssistantService.capabilityIdOf("生成发布说明", new AiAssistantContext()), "没有版本上下文不路由");

        AiAssistantContext plan = new AiAssistantContext();
        plan.setReleasePlanId("RP1");
        assertEquals("release.summary", AiAssistantService.capabilityIdOf("写个发布摘要", plan));
    }

    @Test
    void prdAndReleaseCarryTargetIdsIntoPageActions() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(demand("D1", "P1", "pass", 7L));
        when(versionService.detail(WS, "V1", USER)).thenReturn(new ProjectVersion());
        when(capabilityRegistry.resolve(USER, WS, "demand.prd"))
                .thenReturn(capability("demand.prd", "生成需求文档", "", true, null));
        when(capabilityRegistry.resolve(USER, WS, "release.summary"))
                .thenReturn(capability("release.summary", "生成发布说明", "", true, null));

        AiAssistantRequest prdReq = request("生成需求文档");
        AiAssistantContext prdCtx = new AiAssistantContext();
        prdCtx.setDemandId("D1");
        prdReq.setContext(prdCtx);
        AiAssistantResponse prdRes = service.chat(USER, WS, WS_NAME, prdReq);
        assertEquals("capability", prdRes.getIntent());
        assertEquals("D1", prdRes.getUiAction().getParams().get("demandId"));

        AiAssistantRequest releaseReq = request("生成发布说明");
        AiAssistantContext releaseCtx = new AiAssistantContext();
        releaseCtx.setVersionId("V1");
        releaseReq.setContext(releaseCtx);
        AiAssistantResponse releaseRes = service.chat(USER, WS, WS_NAME, releaseReq);
        assertEquals("capability", releaseRes.getIntent());
        assertEquals("V1", releaseRes.getUiAction().getParams().get("versionId"));
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());
    }

    @Test
    void caseAuditRoutesActionCardWithProjectScope() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        when(capabilityRegistry.resolve(USER, WS, "case.audit"))
                .thenReturn(capability("case.audit", "检查用例完整性", "", true, null));
        AiAssistantRequest req = request("分析这批用例是否完整");
        AiAssistantContext ctx = new AiAssistantContext();
        ctx.setView("testcases");
        ctx.setSubView("cases");
        ctx.setProjectId("P1");
        req.setContext(ctx);

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME, req);

        assertEquals("capability", res.getIntent());
        assertNotNull(res.getUiAction());
        assertEquals("case.audit", res.getUiAction().getCapabilityId());
        assertEquals("P1", res.getUiAction().getParams().get("reqId"));
        assertTrue(res.getAnswer().contains("只读取"), "只读能力不能说生成草稿");
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());
    }

    @Test
    void caseAuditWithoutProjectAsksToNarrowScope() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        when(capabilityRegistry.resolve(USER, WS, "case.audit"))
                .thenReturn(capability("case.audit", "检查用例完整性", "", true, null));
        AiAssistantRequest req = request("分析这批用例是否完整");
        AiAssistantContext ctx = new AiAssistantContext();
        ctx.setView("testcases");
        ctx.setSubView("cases");
        req.setContext(ctx);

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME, req);

        assertEquals("answer", res.getIntent());
        assertNull(res.getUiAction());
        assertTrue(res.getAnswer().contains("收窄"), "全部项目概览要引导先选项目");
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());
    }

    @Test
    void planAuditRoutesOnlyOnPlanDetail() {
        AiAssistantContext plan = new AiAssistantContext();
        plan.setView("testcases");
        plan.setSubView("plans");
        plan.setTestPlanId("TP1");
        assertEquals("plan.audit", AiAssistantService.capabilityIdOf("检查一下这份计划能不能发布", plan));
        assertEquals("plan.audit", AiAssistantService.capabilityIdOf("这份计划的必测都过了吗", plan));
        assertEquals("plan.audit", AiAssistantService.capabilityIdOf("这个计划的风险在哪", plan));
        assertEquals("plan.audit", AiAssistantService.capabilityIdOf("这个计划还有哪些必测没通过？", plan),
                "页面建议的「还有哪些必测没通过」要直接进计划检查");
        assertNull(AiAssistantService.capabilityIdOf("测试计划有哪些状态", plan), "使用说明不执行");
        assertNull(AiAssistantService.capabilityIdOf("这个计划的覆盖率怎么样", plan), "覆盖率查询不抢");
        assertNull(AiAssistantService.capabilityIdOf("怎么新建测试计划", plan), "操作咨询不执行");

        AiAssistantContext cases = new AiAssistantContext();
        cases.setView("testcases");
        cases.setSubView("cases");
        cases.setProjectId("P1");
        assertNull(AiAssistantService.capabilityIdOf("这份计划能不能发布", cases), "没有计划目标不路由");
    }

    @Test
    void planAuditRoutesActionCardWithPlanScope() {
        member(USER);
        when(capabilityRegistry.resolve(USER, WS, "plan.audit"))
                .thenReturn(capability("plan.audit", "检查测试计划", "", true, null));
        AiAssistantRequest req = request("检查一下这份计划能不能发布");
        AiAssistantContext ctx = new AiAssistantContext();
        ctx.setView("testcases");
        ctx.setSubView("plans");
        ctx.setTestPlanId("TP1");
        ctx.setProjectId("P1");
        req.setContext(ctx);

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME, req);

        assertEquals("capability", res.getIntent());
        assertNotNull(res.getUiAction());
        assertEquals("plan.audit", res.getUiAction().getCapabilityId());
        assertEquals("TP1", res.getUiAction().getParams().get("planId"));
        assertTrue(res.getAnswer().contains("只读取当前计划"), "只读能力不能说读取筛选范围");
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());
    }

    @Test
    void fieldCapabilitiesCarryObjectIdsIntoPageActions() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(taskQuery.forDeepLink(USER, "T1")).thenReturn(task("T1", WS, "doing"));
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(demand("D1", "P1", "pass", 7L));
        when(testCaseService.get(WS, "C1")).thenReturn(testCase("C1", "P1", "登录用例"));
        when(capabilityRegistry.resolve(USER, WS, "field.task_done"))
                .thenReturn(capability("field.task_done", "完成标准草稿", "", true, null));
        when(capabilityRegistry.resolve(USER, WS, "field.acceptance"))
                .thenReturn(capability("field.acceptance", "验收标准草稿", "", true, null));
        when(capabilityRegistry.resolve(USER, WS, "case.steps"))
                .thenReturn(capability("case.steps", "生成执行步骤", "", true, null));

        AiAssistantRequest taskReq = request("帮我补几条完成标准");
        AiAssistantContext taskCtx = new AiAssistantContext();
        taskCtx.setTaskId("T1");
        taskReq.setContext(taskCtx);
        AiAssistantResponse taskRes = service.chat(USER, WS, WS_NAME, taskReq);
        assertEquals("capability", taskRes.getIntent());
        assertEquals("T1", taskRes.getUiAction().getParams().get("taskId"));

        AiAssistantRequest demandReq = request("帮我补几条验收标准");
        AiAssistantContext demandCtx = new AiAssistantContext();
        demandCtx.setDemandId("D1");
        demandReq.setContext(demandCtx);
        AiAssistantResponse demandRes = service.chat(USER, WS, WS_NAME, demandReq);
        assertEquals("capability", demandRes.getIntent());
        assertEquals("D1", demandRes.getUiAction().getParams().get("demandId"));

        AiAssistantRequest caseReq = request("生成执行步骤");
        AiAssistantContext caseCtx = new AiAssistantContext();
        caseCtx.setCaseId("C1");
        caseReq.setContext(caseCtx);
        AiAssistantResponse caseRes = service.chat(USER, WS, WS_NAME, caseReq);
        assertEquals("capability", caseRes.getIntent());
        assertEquals("C1", caseRes.getUiAction().getParams().get("caseId"));
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());
    }

    @Test
    void reportCapabilitiesRouteByViewAndSubView() {
        AiAssistantContext me = new AiAssistantContext();
        me.setView("review");
        me.setSubView("me");
        assertEquals("report.weekly", AiAssistantService.capabilityIdOf("帮我润色周报", me));
        assertEquals("report.weekly", AiAssistantService.capabilityIdOf("总结本周", me));
        assertNull(AiAssistantService.capabilityIdOf("周报怎么写", me), "操作咨询不执行");
        assertEquals("report.team_draft", AiAssistantService.capabilityIdOf("总结团队本周", me), "团队口径优先");

        AiAssistantContext team = new AiAssistantContext();
        team.setView("review");
        team.setSubView("team");
        assertEquals("report.team_draft", AiAssistantService.capabilityIdOf("起草团队周回顾", team));
        assertEquals("report.team_draft", AiAssistantService.capabilityIdOf("帮我写下周关注点", team));
        assertEquals("report.team_draft", AiAssistantService.capabilityIdOf("总结本周", team), "团队范围落到起草");

        AiAssistantContext investment = new AiAssistantContext();
        investment.setView("investment");
        assertEquals("report.investment", AiAssistantService.capabilityIdOf("生成投入总结", investment));
        assertEquals("report.investment", AiAssistantService.capabilityIdOf("总结一下这个周期的工时投入", investment));
        assertNull(AiAssistantService.capabilityIdOf("工时口径怎么算", investment), "操作咨询不执行");
        assertNull(AiAssistantService.capabilityIdOf("生成投入总结", new AiAssistantContext()), "没有视图不路由");

        AiAssistantContext portfolio = new AiAssistantContext();
        portfolio.setView("portfolio");
        assertEquals("report.portfolio", AiAssistantService.capabilityIdOf("生成组合分析", portfolio));
        assertEquals("report.portfolio", AiAssistantService.capabilityIdOf("分析一下所有项目风险", portfolio));
        assertNull(AiAssistantService.capabilityIdOf("组合分析怎么看", portfolio), "操作咨询不执行");
        assertNull(AiAssistantService.capabilityIdOf("生成组合分析", new AiAssistantContext()), "没有视图不路由");
    }

    @Test
    void reportCapabilitiesReturnCardsOnlyOnTheirPages() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(capabilityRegistry.resolve(USER, WS, "report.weekly"))
                .thenReturn(capability("report.weekly", "润色周报", "", true, null));
        when(capabilityRegistry.resolve(USER, WS, "report.team_draft"))
                .thenReturn(capability("report.team_draft", "起草周回顾", "", true, null));
        when(capabilityRegistry.resolve(USER, WS, "report.investment"))
                .thenReturn(capability("report.investment", "生成投入总结", "", true, null));
        when(capabilityRegistry.resolve(USER, WS, "report.portfolio"))
                .thenReturn(capability("report.portfolio", "生成组合分析", "", true, null));

        AiAssistantRequest weeklyReq = request("帮我润色周报");
        AiAssistantContext weeklyCtx = new AiAssistantContext();
        weeklyCtx.setView("review");
        weeklyCtx.setSubView("me");
        weeklyReq.setContext(weeklyCtx);
        AiAssistantResponse weeklyRes = service.chat(USER, WS, WS_NAME, weeklyReq);
        assertEquals("capability", weeklyRes.getIntent());
        assertEquals("report.weekly", weeklyRes.getUiAction().getCapabilityId());

        AiAssistantRequest teamReq = request("起草团队周回顾");
        AiAssistantContext teamCtx = new AiAssistantContext();
        teamCtx.setView("review");
        teamCtx.setSubView("team");
        teamReq.setContext(teamCtx);
        AiAssistantResponse teamRes = service.chat(USER, WS, WS_NAME, teamReq);
        assertEquals("capability", teamRes.getIntent());
        assertEquals("report.team_draft", teamRes.getUiAction().getCapabilityId());

        AiAssistantRequest invReq = request("生成投入总结");
        AiAssistantContext invCtx = new AiAssistantContext();
        invCtx.setView("investment");
        invReq.setContext(invCtx);
        AiAssistantResponse invRes = service.chat(USER, WS, WS_NAME, invReq);
        assertEquals("capability", invRes.getIntent());
        assertEquals("report.investment", invRes.getUiAction().getCapabilityId());

        AiAssistantRequest pfReq = request("生成组合分析");
        AiAssistantContext pfCtx = new AiAssistantContext();
        pfCtx.setView("portfolio");
        pfReq.setContext(pfCtx);
        AiAssistantResponse pfRes = service.chat(USER, WS, WS_NAME, pfReq);
        assertEquals("capability", pfRes.getIntent());
        assertEquals("report.portfolio", pfRes.getUiAction().getCapabilityId());
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());
    }

    @Test
    void docCommentTocAndRefreshRouteByDocContext() {
        AiAssistantContext doc = new AiAssistantContext();
        doc.setDocId("DOC1");
        assertEquals("reqdoc.comment_summary", AiAssistantService.capabilityIdOf("总结一下评论", doc));
        assertEquals("reqdoc.comment_summary", AiAssistantService.capabilityIdOf("把评论区讨论汇总一下", doc));
        assertNull(AiAssistantService.capabilityIdOf("评论怎么总结", doc), "操作咨询不执行");
        assertEquals("reqdoc.toc", AiAssistantService.capabilityIdOf("整理一下目录", doc));
        assertEquals("reqdoc.toc", AiAssistantService.capabilityIdOf("优化章节结构", doc));
        assertNull(AiAssistantService.capabilityIdOf("目录怎么整理", doc), "操作咨询不执行");
        assertEquals("reqdoc.refresh", AiAssistantService.capabilityIdOf("按最新变更修订文档", doc));
        assertEquals("reqdoc.refresh", AiAssistantService.capabilityIdOf("文档内容过时了，帮我更新", doc));
        assertNull(AiAssistantService.capabilityIdOf("更新一下文档", doc), "普通更新交给写操作");
        assertEquals("reqdoc.format", AiAssistantService.capabilityIdOf("把全文格式化一下", doc));
        assertEquals("reqdoc.format", AiAssistantService.capabilityIdOf("统一一下文档排版", doc));
        assertNull(AiAssistantService.capabilityIdOf("全文格式化怎么用", doc), "操作咨询不执行");
        assertNull(AiAssistantService.capabilityIdOf("整理一下目录", new AiAssistantContext()), "没有文档上下文不路由");
    }

    @Test
    void demandAndTaskCommentSummaryRouteByContext() {
        AiAssistantContext demand = new AiAssistantContext();
        demand.setDemandId("D1");
        assertEquals("demand.comment_summary", AiAssistantService.capabilityIdOf("总结一下评论", demand));
        assertEquals("demand.comment_summary", AiAssistantService.capabilityIdOf("把评论区讨论汇总一下", demand));
        assertNull(AiAssistantService.capabilityIdOf("评论怎么总结", demand), "操作咨询不执行");
        assertEquals("demand.split", AiAssistantService.capabilityIdOf("把评论里的建议拆成工作项", demand), "拆分优先");

        AiAssistantContext task = new AiAssistantContext();
        task.setTaskId("T1");
        assertEquals("task.comment_summary", AiAssistantService.capabilityIdOf("总结一下评论", task));
        assertEquals("task.comment_summary", AiAssistantService.capabilityIdOf("汇总讨论要点", task));
        assertNull(AiAssistantService.capabilityIdOf("评论在哪看", task), "操作咨询不执行");
        assertNull(AiAssistantService.capabilityIdOf("总结一下评论", new AiAssistantContext()), "没有对象不路由");
    }

    @Test
    void demandAndTaskCommentSummaryReturnCardsWithTargetId() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(capabilityRegistry.resolve(USER, WS, "demand.comment_summary"))
                .thenReturn(capability("demand.comment_summary", "总结评论", "", true, null));
        when(capabilityRegistry.resolve(USER, WS, "task.comment_summary"))
                .thenReturn(capability("task.comment_summary", "总结评论", "", true, null));
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(demand("D1", "P1", "pass", 7L));
        when(taskQuery.forDeepLink(USER, "T1")).thenReturn(task("T1", WS, "doing"));

        AiAssistantRequest demReq = request("总结一下评论");
        AiAssistantContext demCtx = new AiAssistantContext();
        demCtx.setDemandId("D1");
        demReq.setContext(demCtx);
        AiAssistantResponse demRes = service.chat(USER, WS, WS_NAME, demReq);
        assertEquals("capability", demRes.getIntent());
        assertEquals("demand.comment_summary", demRes.getUiAction().getCapabilityId());
        assertEquals("D1", demRes.getUiAction().getParams().get("demandId"));
        assertTrue(demRes.getAnswer().contains("不会修改评论或解决状态"));

        AiAssistantRequest taskReq = request("总结一下评论");
        AiAssistantContext taskCtx = new AiAssistantContext();
        taskCtx.setTaskId("T1");
        taskReq.setContext(taskCtx);
        AiAssistantResponse taskRes = service.chat(USER, WS, WS_NAME, taskReq);
        assertEquals("capability", taskRes.getIntent());
        assertEquals("task.comment_summary", taskRes.getUiAction().getCapabilityId());
        assertEquals("T1", taskRes.getUiAction().getParams().get("taskId"));
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());
    }

    @Test
    void docRemainingCapabilitiesReturnCardsWithDocId() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(capabilityRegistry.resolve(USER, WS, "reqdoc.comment_summary"))
                .thenReturn(capability("reqdoc.comment_summary", "总结评论", "", true, null));
        when(capabilityRegistry.resolve(USER, WS, "reqdoc.toc"))
                .thenReturn(capability("reqdoc.toc", "整理目录", "", true, null));
        when(capabilityRegistry.resolve(USER, WS, "reqdoc.refresh"))
                .thenReturn(capability("reqdoc.refresh", "修订过时内容", "", true, null));

        AiAssistantRequest cmtReq = request("总结一下评论");
        AiAssistantContext cmtCtx = new AiAssistantContext();
        cmtCtx.setDocId("DOC1");
        cmtReq.setContext(cmtCtx);
        AiAssistantResponse cmtRes = service.chat(USER, WS, WS_NAME, cmtReq);
        assertEquals("capability", cmtRes.getIntent());
        assertEquals("reqdoc.comment_summary", cmtRes.getUiAction().getCapabilityId());
        assertEquals("DOC1", cmtRes.getUiAction().getParams().get("docId"));

        AiAssistantRequest tocReq = request("整理一下目录");
        AiAssistantContext tocCtx = new AiAssistantContext();
        tocCtx.setDocId("DOC1");
        tocReq.setContext(tocCtx);
        AiAssistantResponse tocRes = service.chat(USER, WS, WS_NAME, tocReq);
        assertEquals("capability", tocRes.getIntent());
        assertEquals("reqdoc.toc", tocRes.getUiAction().getCapabilityId());

        AiAssistantRequest refreshReq = request("按最新变更修订文档");
        AiAssistantContext refreshCtx = new AiAssistantContext();
        refreshCtx.setDocId("DOC1");
        refreshReq.setContext(refreshCtx);
        AiAssistantResponse refreshRes = service.chat(USER, WS, WS_NAME, refreshReq);
        assertEquals("capability", refreshRes.getIntent());
        assertEquals("reqdoc.refresh", refreshRes.getUiAction().getCapabilityId());
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());
    }

    @Test
    void capabilityRequestRoutesToPageActionWithoutCallingModel() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(capabilityRegistry.resolve(USER, WS, "reqdoc.testcases"))
                .thenReturn(capability("reqdoc.testcases", "生成测试用例", "从文档生成测试用例草稿", true, null));
        AiAssistantRequest req = request("生成测试用例");
        AiAssistantContext ctx = new AiAssistantContext();
        ctx.setDocId("DOC1");
        req.setContext(ctx);

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME, req);

        assertEquals("capability", res.getIntent());
        assertNotNull(res.getUiAction());
        assertEquals("DOC1", res.getUiAction().getParams().get("docId"));
        assertEquals("生成测试用例", res.getUiAction().getLabel());
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());
    }

    @Test
    void unavailableCapabilityExplainsReasonInsteadOfCallingModel() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(capabilityRegistry.resolve(USER, WS, "reqdoc.testcases")).thenReturn(capability(
                "reqdoc.testcases", "生成测试用例", "", false, "今日 AI 次数已用完（0 次），明天再试"));
        AiAssistantRequest req = request("生成测试用例");
        AiAssistantContext ctx = new AiAssistantContext();
        ctx.setDocId("DOC1");
        req.setContext(ctx);

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME, req);

        assertEquals("answer", res.getIntent());
        assertNull(res.getUiAction());
        assertTrue(res.getAnswer().contains("今日 AI 次数已用完"));
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());
    }

    @Test
    void modelCapabilityIsDroppedWhenCurrentPageHasNoTarget() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(capabilityRegistry.resolve(USER, WS, "reqdoc.testcases"))
                .thenReturn(capability("reqdoc.testcases", "生成测试用例", "", true, null));
        modelSays("{\"intent\":\"capability\",\"draft\":{\"capabilityId\":\"reqdoc.testcases\"}}");

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME, request("给这个文档生成测试用例"));

        assertEquals("answer", res.getIntent(), "当前页没有文档目标就不能下发动作卡");
        assertNull(res.getUiAction());
    }

    @Test
    void modelCapabilityWithPageTargetReturnsActionCard() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(capabilityRegistry.resolve(USER, WS, "reqdoc.audit"))
                .thenReturn(capability("reqdoc.audit", "检查完成度", "", true, null));
        modelSays("{\"intent\":\"capability\",\"draft\":{\"capabilityId\":\"reqdoc.audit\"}}");
        AiAssistantRequest req = request("看看这个文档还缺什么");
        AiAssistantContext ctx = new AiAssistantContext();
        ctx.setDocId("DOC1");
        req.setContext(ctx);

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME, req);

        assertEquals("capability", res.getIntent());
        assertNotNull(res.getUiAction());
        assertEquals("DOC1", res.getUiAction().getParams().get("docId"));
        assertTrue(res.getAnswer().contains("检查完成度"), "说明里要给出能力名称");
    }

    @Test
    void capabilityWithGoneDocExplainsInsteadOfActionCard() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(capabilityRegistry.resolve(USER, WS, "reqdoc.testcases"))
                .thenReturn(capability("reqdoc.testcases", "生成测试用例", "", true, null));
        when(docService.getVisible(eq(WS), eq(USER), eq("DOC1")))
                .thenThrow(AppException.notFound("文档不存在：DOC1"));
        AiAssistantRequest req = request("生成测试用例");
        AiAssistantContext ctx = new AiAssistantContext();
        ctx.setDocId("DOC1");
        req.setContext(ctx);

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME, req);

        assertEquals("answer", res.getIntent());
        assertNull(res.getUiAction(), "目标文档已不可见时不能下发能力卡");
        assertTrue(res.getAnswer().contains("找不到当前页"));
    }

    @Test
    void negatedBindRequestDoesNotAutoBindCurrentTask() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(taskQuery.forDeepLink(USER, "K1")).thenReturn(task("K1", WS, "doing"));
        modelSays("{\"intent\":\"create_demand\",\"draft\":{\"title\":\"登录页改版需求\"}}");
        AiAssistantRequest req = request("给这个工作项建一个需求，先不要绑定任何工作项");
        AiAssistantContext ctx = new AiAssistantContext();
        ctx.setTaskId("K1");
        req.setContext(ctx);

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, req);

        assertEquals("create_demand", chat.getIntent());
        assertFalse(chat.getDraft().isBindTask(), "明确说不要绑定时不能自动绑定当前工作项");
        assertNull(chat.getDraft().getBindTaskId());
    }

    @Test
    void createDemandCanBindCurrentTaskAndConfirmBindsAfterCreate() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(taskQuery.forDeepLink(USER, "K1")).thenReturn(task("K1", WS, "doing"));
        modelSays("{\"intent\":\"create_demand\",\"draft\":{\"title\":\"登录页改版需求\",\"bindTask\":\"true\"}}");
        AiAssistantRequest req = request("给这个工作项建一个需求并绑定");
        AiAssistantContext ctx = new AiAssistantContext();
        ctx.setTaskId("K1");
        req.setContext(ctx);

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, req);

        assertEquals("create_demand", chat.getIntent());
        assertEquals("K1", chat.getDraft().getBindTaskId());
        assertEquals("P1", chat.getDraft().getReqId(), "需求项目强制跟随工作项");
        assertTrue(chat.getMissing().isEmpty(), "工作项已解析，不再追问绑定目标");

        Demand created = demand("D9", "P1", "review", 0L);
        created.setTitle("登录页改版需求");
        when(demandService.create(eq(USER), eq(WS), any(DemandSaveRequest.class))).thenReturn(created);
        when(taskService.bindDemand(USER, WS, "K1", "D9")).thenReturn(task("K1", WS, "doing"));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));

        assertEquals("D9", out.getDemandId());
        assertEquals("K1", out.getTaskId());
        assertTrue(out.getMessage().contains("绑定"), "确认结果要说明已绑定到工作项");
        ArgumentCaptor<DemandSaveRequest> save = ArgumentCaptor.forClass(DemandSaveRequest.class);
        verify(demandService).create(eq(USER), eq(WS), save.capture());
        assertEquals("P1", save.getValue().getReqId());
        verify(taskService).bindDemand(USER, WS, "K1", "D9");
    }

    @Test
    void bindRequestWithoutKnownTaskAsksWhichTask() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲"), project("P2", "项目乙")));
        allow("P1", true, true);
        allow("P2", true, true);
        modelSays("{\"intent\":\"create_demand\",\"draft\":{\"title\":\"登录页改版需求\",\"bindTask\":\"true\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("提一个登录页改版需求并绑定工作项"));

        assertEquals("clarify", chat.getIntent());
        assertEquals("bindTaskId", chat.getMissing().get(0).getField());
        assertTrue(chat.getQuestion().contains("绑定到哪个工作项"));
    }

    @Test
    void singleStepUpdateTaskReusesDraftConfirmationAndPreservesUnchangedFields() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Task old = task("K1", WS, "doing");
        old.setUpdatedAt(java.time.LocalDateTime.of(2026, 12, 1, 9, 0));
        old.setDescription("原描述");
        when(taskQuery.forDeepLink(USER, "K1")).thenReturn(old);
        when(taskService.update(eq(USER), eq(WS), eq("K1"), any(TaskSaveRequest.class)))
                .thenAnswer(invocation -> {
                    TaskSaveRequest save = invocation.getArgument(3);
                    Task updated = task("K1", WS, "doing");
                    updated.setPriority(save.getPriority());
                    updated.setDescription(save.getDescription());
                    return updated;
                });
        modelSays("{\"intent\":\"update_task\",\"draft\":{\"taskId\":\"K1\","
                + "\"priority\":\"high\",\"description\":\"新描述\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把登录页改版优先级改为高、描述改成新描述"));

        assertEquals("update_task", chat.getIntent());
        assertNull(chat.getPlan());
        assertNotNull(chat.getDraft());
        assertEquals("K1", chat.getDraft().getTaskId());
        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        assertEquals("K1", out.getTaskId());
        ArgumentCaptor<TaskSaveRequest> save = ArgumentCaptor.forClass(TaskSaveRequest.class);
        verify(taskService).update(eq(USER), eq(WS), eq("K1"), save.capture());
        assertEquals("登录页改版", save.getValue().getTitle());
        assertEquals("P1", save.getValue().getPriority());
        assertEquals("新描述", save.getValue().getDescription());
        assertEquals(old.getUpdatedAt(), save.getValue().getOldUpdatedAt());
    }

    @Test
    void planUpdateTaskUsesVisibleTaskAndRecordsBeforeAfterFacts() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Task old = task("K1", WS, "doing");
        old.setUpdatedAt(java.time.LocalDateTime.of(2026, 12, 1, 9, 0));
        old.setDescription("原描述");
        when(taskQuery.forDeepLink(USER, "K1")).thenReturn(old);
        when(taskService.update(eq(USER), eq(WS), eq("K1"), any(TaskSaveRequest.class)))
                .thenAnswer(invocation -> {
                    TaskSaveRequest save = invocation.getArgument(3);
                    Task updated = task("K1", WS, "doing");
                    updated.setPriority(save.getPriority());
                    updated.setDescription(save.getDescription());
                    return updated;
                });
        modelSays("{\"intent\":\"plan\",\"plan\":{\"steps\":[{\"action\":\"update_task\","
                + "\"draft\":{\"taskId\":\"K1\",\"priority\":\"high\",\"description\":\"新描述\"}},"
                + "{\"action\":\"query\",\"queryTool\":\"open\"}]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把登录页改版优先级改为高、描述改成新描述，再查我的待办"));
        assertEquals("plan", chat.getIntent());
        AiAssistantPlanConfirmResponse out = service.confirmPlan(USER, WS, planConfirm(chat.getRequestId()));

        assertEquals("ok", out.getResults().get(0).getStatus(), out.getResults().get(0).getMessage());
        ArgumentCaptor<TaskSaveRequest> save = ArgumentCaptor.forClass(TaskSaveRequest.class);
        verify(taskService).update(eq(USER), eq(WS), eq("K1"), save.capture());
        assertEquals("登录页改版", save.getValue().getTitle(), "未指定字段不能丢失旧值");
        assertEquals("新描述", save.getValue().getDescription());
        assertEquals(old.getUpdatedAt(), save.getValue().getOldUpdatedAt());
        com.hourglass.entity.AiAgentStep trace = planStore.steps(chat.getRequestId(), 1).get(0);
        assertTrue(trace.getBeforeJson().contains("原描述"));
        assertTrue(trace.getAfterJson().contains("K1"));
    }

    @Test
    void planQueryStepUsesConstrainedInsightToolAndPersistsAnswer() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(insightService.supports("overdue")).thenReturn(true);
        when(insightService.supports("open")).thenReturn(true);
        AiAssistantResponse query = new AiAssistantResponse();
        query.setQueryType("overdue");
        query.setAnswer("你有 1 项逾期工作");
        when(insightService.run(anyString(), eq(USER), eq(WS), any(),
                anyString(), anyMap())).thenReturn(query);
        modelSays("{\"intent\":\"plan\",\"plan\":{\"steps\":[{\"action\":\"query\",\"queryTool\":\"overdue\"},"
                + "{\"action\":\"query\",\"queryTool\":\"open\"}]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("先查我的逾期任务"));
        assertEquals("plan", chat.getIntent(), chat.getAnswer());
        AiAssistantPlanConfirmResponse out = service.confirmPlan(USER, WS, planConfirm(chat.getRequestId()));

        assertEquals("ok", out.getResults().get(0).getStatus(), out.getResults().get(0).getMessage());
        assertTrue(planStore.steps(chat.getRequestId(), 1).get(0).getResultJson().contains("你有 1 项"));
        verify(insightService).run(eq("overdue"), eq(USER), eq(WS), any(),
                anyString(), anyMap());
        verifyNoInteractions(taskService, demandService);
    }

    // ==================== 多步计划 ====================

    @Test
    void planExecutesStepsInOrderAndInjectsEarlierDemand() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(taskQuery.forDeepLink(USER, "K1")).thenReturn(task("K1", WS, "doing"));
        modelSays("{\"intent\":\"plan\",\"answer\":\"可以分 3 步\",\"plan\":{\"title\":\"建需求并拆分\",\"steps\":["
                + "{\"action\":\"create_demand\",\"draft\":{\"title\":\"登录页改版需求\",\"bindTask\":\"true\",\"bindTaskId\":\"K1\"}},"
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"表单必填校验\",\"demandIdFromStep\":0}},"
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"错误提示文案\",\"demandIdFromStep\":0}}]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("给这个工作项建一个需求并绑定，然后拆成两个任务"));

        assertEquals("plan", chat.getIntent());
        assertNull(chat.getDraft());
        assertNotNull(chat.getRequestId());
        assertEquals(3, chat.getPlan().getSteps().size());
        AiAssistantPlanStep first = chat.getPlan().getSteps().get(0);
        assertEquals("create_demand", first.getAction());
        assertTrue(first.getDraft().isBindTask());
        assertEquals("K1", first.getDraft().getBindTaskId());
        assertEquals("P1", first.getDraft().getReqId(), "绑定工作项后项目随之确定");
        AiAssistantPlanStep second = chat.getPlan().getSteps().get(1);
        assertEquals("create_task", second.getAction());
        assertTrue(second.getDraft().isFromDemand());
        assertEquals(Integer.valueOf(0), second.getDraft().getDemandIdFromStep());
        assertTrue(second.getMissing().isEmpty(), "依赖前序需求时不再追问拆分目标与项目");
        assertTrue(second.getLabel().contains("第 1 步"));

        Demand created = demand("D9", "P1", "review", 1L);
        created.setTitle("登录页改版需求");
        when(demandService.create(eq(USER), eq(WS), any(DemandSaveRequest.class))).thenReturn(created);
        when(demandService.getVisible(WS, USER, "D9")).thenReturn(created);
        when(taskService.create(eq(USER), eq(WS), any(TaskSaveRequest.class)))
                .thenReturn(task("K7", WS, "backlog"), task("K8", WS, "backlog"));

        AiAssistantPlanConfirmResponse out = service.confirmPlan(USER, WS, planConfirm(chat.getRequestId()));

        assertEquals(3, out.getResults().size());
        for (AiAssistantPlanStepResult r : out.getResults()) {
            assertEquals("ok", r.getStatus(), r.getMessage());
        }
        assertEquals("D9", out.getResults().get(0).getId());
        assertEquals("K7", out.getResults().get(1).getId());
        assertEquals("K8", out.getResults().get(2).getId());
        assertFalse(out.isFailed());
        verify(demandService).create(eq(USER), eq(WS), any(DemandSaveRequest.class));
        verify(taskService).bindDemand(USER, WS, "K1", "D9");
        ArgumentCaptor<TaskSaveRequest> saves = ArgumentCaptor.forClass(TaskSaveRequest.class);
        verify(taskService, org.mockito.Mockito.times(2)).create(eq(USER), eq(WS), saves.capture());
        assertEquals("D9", saves.getAllValues().get(0).getDemandId(), "拆分工作项必须用第 1 步新建的需求");
        assertEquals("D9", saves.getAllValues().get(1).getDemandId());
        assertEquals("completed", service.planStatus(USER, WS, chat.getRequestId()).getStatus());
        List<com.hourglass.entity.AiAgentStep> trace = planStore.steps(chat.getRequestId(), 1);
        assertEquals(3, trace.size());
        assertTrue(trace.get(0).getAfterJson().contains("D9"));
        assertTrue(trace.get(0).getResultJson().contains("D9"), "结果与轨迹一并持久化");
        assertEquals("ok", trace.get(0).getStatus());
    }

    @Test
    void planChainsNewVersionIntoReleasePlanAndDefaultsTaskScope() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        modelSays("{\"intent\":\"plan\",\"plan\":{\"steps\":["
                + "{\"action\":\"create_version\",\"draft\":{\"title\":\"1.2.0\",\"reqId\":\"P1\",\"targetDate\":\"2026-12-30\"}},"
                + "{\"action\":\"save_release_plan\",\"draft\":{\"versionIdFromStep\":0,\"planStatus\":\"draft\"}}]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("建 1.2.0 版本并给它建发布计划"));

        assertEquals("plan", chat.getIntent(), chat.getAnswer());
        assertEquals(2, chat.getPlan().getSteps().size());
        AiAssistantPlanStep planStep = chat.getPlan().getSteps().get(1);
        assertEquals("save_release_plan", planStep.getAction());
        assertEquals(Integer.valueOf(0), planStep.getDraft().getVersionIdFromStep());
        assertTrue(planStep.getMissing().isEmpty(), "版本由前一步创建，不再追问项目与版本");

        ProjectVersion created = version("V9", "P1", "1.2.0", "planning", 1L);
        created.setTasks(new ArrayList<Task>());
        when(versionService.create(eq(USER), eq(WS), any(ProjectVersionSaveRequest.class))).thenReturn(created);
        when(versionService.detail(WS, "V9", USER)).thenReturn(created);
        VersionReleasePlan saved = new VersionReleasePlan();
        saved.setId("RP1");
        saved.setName("1.2.0 发布计划");
        saved.setStatus("draft");
        when(opsService.saveReleasePlan(eq(USER), eq(WS), eq("V9"), any(ReleasePlanRequest.class))).thenReturn(saved);

        AiAssistantPlanConfirmResponse out = service.confirmPlan(USER, WS, planConfirm(chat.getRequestId()));

        assertEquals(2, out.getResults().size());
        for (AiAssistantPlanStepResult r : out.getResults()) {
            assertEquals("ok", r.getStatus(), r.getMessage());
        }
        ArgumentCaptor<ReleasePlanRequest> planSave = ArgumentCaptor.forClass(ReleasePlanRequest.class);
        verify(opsService).saveReleasePlan(eq(USER), eq(WS), eq("V9"), planSave.capture());
        assertTrue(planSave.getValue().getPlannedTaskIds().isEmpty(), "新版本初始为空，任务范围为空而不是追问");
    }

    @Test
    void planStepEditAppliesReleasePlanEnvironmentAndCoverage() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        modelSays("{\"intent\":\"plan\",\"plan\":{\"steps\":["
                + "{\"action\":\"create_version\",\"draft\":{\"title\":\"1.2.0\",\"reqId\":\"P1\",\"targetDate\":\"2026-12-30\"}},"
                + "{\"action\":\"save_release_plan\",\"draft\":{\"versionIdFromStep\":0,\"planStatus\":\"draft\"}}]}}");
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("建 1.2.0 版本并给它建发布计划"));

        ProjectVersion created = version("V9", "P1", "1.2.0", "planning", 1L);
        created.setTasks(new ArrayList<Task>());
        when(versionService.create(eq(USER), eq(WS), any(ProjectVersionSaveRequest.class))).thenReturn(created);
        when(versionService.detail(WS, "V9", USER)).thenReturn(created);
        VersionReleasePlan saved = new VersionReleasePlan();
        saved.setId("RP1");
        saved.setName("1.2.0 发布计划");
        saved.setStatus("draft");
        when(opsService.saveReleasePlan(eq(USER), eq(WS), eq("V9"), any(ReleasePlanRequest.class))).thenReturn(saved);

        AiAssistantPlanConfirmRequest req = planConfirm(chat.getRequestId());
        AiAssistantPlanStepEdit edit = new AiAssistantPlanStepEdit();
        edit.setIndex(1);
        edit.setReleasePlanEnvironment("staging");
        edit.setReleasePlanCoverage("partial");
        req.setSteps(Arrays.asList(edit));

        AiAssistantPlanConfirmResponse out = service.confirmPlan(USER, WS, req);
        for (AiAssistantPlanStepResult r : out.getResults()) {
            assertEquals("ok", r.getStatus(), r.getMessage());
        }
        ArgumentCaptor<ReleasePlanRequest> planSave = ArgumentCaptor.forClass(ReleasePlanRequest.class);
        verify(opsService).saveReleasePlan(eq(USER), eq(WS), eq("V9"), planSave.capture());
        assertEquals("staging", planSave.getValue().getEnvironment(), "计划卡改的发布环境要生效");
        assertEquals("partial", planSave.getValue().getCoverage(), "计划卡改的覆盖率要生效");
    }

    @Test
    void followUpPromptCarriesPreviousReleasePlanFields() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(configService.resolve(USER, WS)).thenReturn(config());
        when(client.chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any()))
                .thenReturn(reply("{\"intent\":\"answer\",\"answer\":\"已按新环境重排\"}"));

        AiAssistantRequest req = request("把发布环境改成预发，覆盖范围调成部分");
        AiAssistantDraft draft = new AiAssistantDraft();
        draft.setAction("save_release_plan");
        draft.setVersionId("V1");
        draft.setReleasePlanName("1.2.0 发布计划");
        draft.setReleasePlanStatus("draft");
        draft.setReleasePlanEnvironment("staging");
        draft.setReleasePlanCoverage("partial");
        draft.setReleasePlanPlannedAt(LocalDateTime.of(2026, 12, 20, 10, 0));
        draft.setReleasePlanTargets(Arrays.asList("应用 A", "网关"));
        draft.setReleasePlanTaskIds(Arrays.asList("K1", "K2"));
        draft.setReleasePlanNotes("先灰度");
        draft.setReleasePlanRisks("回滚窗口短");
        draft.setReleasePlanReason("避开月末");
        req.setDraft(draft);

        service.chat(USER, WS, WS_NAME, req);

        ArgumentCaptor<String> prompt = ArgumentCaptor.forClass(String.class);
        verify(client).chat(any(AiConfig.class), anyString(), prompt.capture(), anyBoolean(), any());
        String text = prompt.getValue();
        assertTrue(text.contains("目标版本ID：V1"), "版本目标要带回");
        assertTrue(text.contains("发布计划名称：1.2.0 发布计划"), "计划名称要带回");
        assertTrue(text.contains("发布环境：staging"), "发布环境要带回");
        assertTrue(text.contains("覆盖范围：partial"), "覆盖范围要带回");
        assertTrue(text.contains("计划发布时间：2026-12-20"), "计划发布时间要带回");
        assertTrue(text.contains("发布目标：应用 A、网关"), "发布目标要带回");
        assertTrue(text.contains("计划工作项ID"), "任务范围要带回");
        assertTrue(text.contains("发布说明：先灰度"));
        assertTrue(text.contains("风险说明：回滚窗口短"));
        assertTrue(text.contains("调整原因：避开月末"));
    }

    @Test
    void planRejectsReleasePlanDependingOnNonVersionStep() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        modelSays("{\"intent\":\"plan\",\"plan\":{\"steps\":["
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"表单必填校验\",\"reqId\":\"P1\"}},"
                + "{\"action\":\"save_release_plan\",\"draft\":{\"versionIdFromStep\":0}}]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("建一个任务并给它建发布计划"));

        assertEquals("answer", chat.getIntent());
        assertNull(chat.getPlan());
        verifyNoInteractions(opsService);
    }

    @Test
    void planRejectsTaskDependencyPointingToNonTaskStep() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        modelSays("{\"intent\":\"plan\",\"plan\":{\"steps\":["
                + "{\"action\":\"create_version\",\"draft\":{\"title\":\"1.2.0\",\"reqId\":\"P1\",\"targetDate\":\"2026-12-30\"}},"
                + "{\"action\":\"move_task\",\"draft\":{\"taskIdFromStep\":0,\"targetColumn\":\"doing\"}}]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("建版本再把上一步移到进行中"));

        assertEquals("answer", chat.getIntent());
        assertNull(chat.getPlan());
    }

    @Test
    void failedPlanRevisionCopiesSuccessfulStepAndRequiresFreshConfirmation() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        String original = "{\"intent\":\"plan\",\"plan\":{\"steps\":["
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"表单必填校验\",\"reqId\":\"P1\"}},"
                + "{\"action\":\"move_task\",\"draft\":{\"taskIdFromStep\":0,\"targetColumn\":\"doing\"}}]}}";
        String revised = "{\"intent\":\"plan\",\"plan\":{\"steps\":["
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"表单必填校验\",\"reqId\":\"P1\"}},"
                + "{\"action\":\"move_task\",\"draft\":{\"taskIdFromStep\":0,\"targetColumn\":\"done\"}}]}}";
        when(configService.resolve(USER, WS)).thenReturn(config());
        when(client.chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any()))
                .thenReturn(reply(original), reply(revised));
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("建一个任务再移到进行中"));
        Task created = task("K7", WS, "backlog");
        when(taskService.create(eq(USER), eq(WS), any(TaskSaveRequest.class))).thenReturn(created);
        when(taskWorkflow.move(eq(USER), eq(WS), eq("K7"), any(TaskMoveRequest.class)))
                .thenThrow(new AppException(403, "当前状态不能移动"));
        assertEquals("failed", service.confirmPlan(USER, WS, planConfirm(chat.getRequestId())).getStatus());

        AiAssistantResponse revision = service.revisePlan(USER, WS, chat.getRequestId(), "改为完成后移动");

        assertEquals("plan", revision.getIntent());
        assertEquals("draft", planStore.get(chat.getRequestId()).getStatus());
        assertEquals(Integer.valueOf(2), planStore.get(chat.getRequestId()).getVersion());
        assertEquals("ok", planStore.steps(chat.getRequestId(), 2).get(0).getStatus());
        Map<String, Object> moved = new HashMap<String, Object>();
        moved.put("task", created);
        moved.put("to", "done");
        when(taskWorkflow.move(eq(USER), eq(WS), eq("K7"), any(TaskMoveRequest.class))).thenReturn(moved);

        AiAssistantPlanConfirmResponse retry = service.confirmPlan(USER, WS, planConfirm(chat.getRequestId()));

        assertEquals("completed", retry.getStatus());
        verify(taskService).create(eq(USER), eq(WS), any(TaskSaveRequest.class));
        verify(taskWorkflow, org.mockito.Mockito.times(2)).move(eq(USER), eq(WS), eq("K7"), any(TaskMoveRequest.class));
        assertEquals(409, assertThrows(AppException.class,
                () -> service.revisePlan(USER, WS, chat.getRequestId(), "再改一次")).getCode());
        verify(client, org.mockito.Mockito.times(2)).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());
    }

    @Test
    void queuedPlanCanBeCanceledBeforeExecutorStarts() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        modelSays("{\"intent\":\"plan\",\"plan\":{\"steps\":["
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"表单必填校验\",\"reqId\":\"P1\"}},"
                + "{\"action\":\"query\",\"queryTool\":\"open\"}]}}");
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("建一个任务再查我的待办"));

        AiAssistantPlanConfirmRequest queued = planConfirm(chat.getRequestId());
        queued.setSkip(Arrays.asList(1));
        assertEquals("queued", service.queuePlan(USER, WS, queued).getStatus());
        assertEquals("canceled", service.cancelPlan(USER, WS, chat.getRequestId()).getStatus());
        assertEquals(400, assertThrows(AppException.class,
                () -> service.confirmPlan(USER, WS, planConfirm(chat.getRequestId()))).getCode());
        verify(taskService, never()).create(anyString(), anyString(), any(TaskSaveRequest.class));
    }

    @Test
    void cancellationDuringRunningPlanSkipsRemainingSteps() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        modelSays("{\"intent\":\"plan\",\"plan\":{\"steps\":["
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"表单必填校验\",\"reqId\":\"P1\"}},"
                + "{\"action\":\"query\",\"queryTool\":\"open\"}]}}");
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("建一个任务再查我的待办"));
        when(taskService.create(eq(USER), eq(WS), any(TaskSaveRequest.class))).thenAnswer(invocation -> {
            service.cancelPlan(USER, WS, chat.getRequestId());
            return task("K7", WS, "backlog");
        });

        AiAssistantPlanConfirmResponse out = service.confirmPlan(USER, WS, planConfirm(chat.getRequestId()));

        assertEquals("canceled", out.getStatus());
        assertTrue(out.isCancelRequested());
        assertEquals("ok", out.getResults().get(0).getStatus());
        assertEquals("skipped", out.getResults().get(1).getStatus());
        assertTrue(out.getResults().get(1).getMessage().contains("已请求取消"));
        verify(insightService, never()).run(anyString(), anyString(), anyString(), any(), anyString(), anyMap());
    }

    @Test
    void planStopsRemainingStepsAfterFailure() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        modelSays("{\"intent\":\"plan\",\"plan\":{\"steps\":["
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"表单必填校验\",\"reqId\":\"P1\"}},"
                + "{\"action\":\"move_task\",\"draft\":{\"taskIdFromStep\":0,\"targetColumn\":\"进行中\"}},"
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"错误提示文案\",\"reqId\":\"P1\"}}]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("建一个任务，移到进行中，再建一个任务"));
        assertEquals("plan", chat.getIntent());
        assertEquals(3, chat.getPlan().getSteps().size());

        when(taskService.create(eq(USER), eq(WS), any(TaskSaveRequest.class))).thenReturn(task("K7", WS, "backlog"));
        when(taskWorkflow.move(eq(USER), eq(WS), eq("K7"), any(TaskMoveRequest.class)))
                .thenThrow(new AppException(403, "当前状态下不能移到这一列"));

        AiAssistantPlanConfirmResponse out = service.confirmPlan(USER, WS, planConfirm(chat.getRequestId()));

        assertEquals("ok", out.getResults().get(0).getStatus());
        assertEquals("failed", out.getResults().get(1).getStatus());
        assertTrue(out.getResults().get(1).getMessage().contains("不能移到"));
        assertEquals("skipped", out.getResults().get(2).getStatus());
        assertTrue(out.getResults().get(2).getMessage().contains("第 2 步失败"));
        assertTrue(out.isFailed());
        verify(taskService).create(eq(USER), eq(WS), any(TaskSaveRequest.class));
    }

    @Test
    void planRejectsDependencyOnLaterOrDroppedStep() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        modelSays("{\"intent\":\"plan\",\"plan\":{\"steps\":["
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"先拆\",\"demandIdFromStep\":1}},"
                + "{\"action\":\"create_demand\",\"draft\":{\"title\":\"后建需求\",\"reqId\":\"P1\"}}]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("拆一个任务，然后建一个需求"));

        assertEquals("answer", chat.getIntent());
        assertNull(chat.getPlan());
        assertNull(chat.getRequestId());
        assertTrue(chat.getAnswer().contains("没能把这句话拆成"));
    }

    @Test
    void planTruncatesToSixStepsAndSaysSo() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        StringBuilder steps = new StringBuilder();
        for (int i = 0; i < 8; i++) {
            if (i > 0) {
                steps.append(',');
            }
            steps.append("{\"action\":\"create_task\",\"draft\":{\"title\":\"任务").append(i + 1)
                    .append("\",\"reqId\":\"P1\"}}");
        }
        modelSays("{\"intent\":\"plan\",\"plan\":{\"steps\":[" + steps + "]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("依次建八个任务"));

        assertEquals("plan", chat.getIntent());
        assertEquals(6, chat.getPlan().getSteps().size());
        assertTrue(chat.getPlan().getSummary().contains("已保留前 6 步"));
    }

    @Test
    void singleStepPlanCollapsesIntoDraft() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        modelSays("{\"intent\":\"plan\",\"plan\":{\"steps\":["
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"登录页改版\",\"reqId\":\"P1\"}}]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("建一个登录页改版任务"));

        assertEquals("create_task", chat.getIntent());
        assertNull(chat.getPlan());
        assertNotNull(chat.getDraft());
        assertEquals("登录页改版", chat.getDraft().getTitle());
    }

    @Test
    void planSkippedStepCascadesToDependentStep() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        modelSays("{\"intent\":\"plan\",\"plan\":{\"steps\":["
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"表单必填校验\",\"reqId\":\"P1\"}},"
                + "{\"action\":\"move_task\",\"draft\":{\"taskIdFromStep\":0,\"targetColumn\":\"进行中\"}}]}}");
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("建一个任务再移到进行中"));

        AiAssistantPlanConfirmRequest skipFirst = planConfirm(chat.getRequestId());
        skipFirst.setSkip(Arrays.asList(0));
        AiAssistantPlanConfirmResponse out = service.confirmPlan(USER, WS, skipFirst);

        assertEquals("skipped", out.getResults().get(0).getStatus());
        assertEquals("skipped", out.getResults().get(1).getStatus());
        assertTrue(out.getResults().get(1).getMessage().contains("第 1 步未成功"));
        verify(taskService, never()).create(anyString(), anyString(), any(TaskSaveRequest.class));

        AiAssistantPlanConfirmRequest skipAll = planConfirm(chat.getRequestId());
        skipAll.setSkip(Arrays.asList(0, 1));
        assertEquals(400, assertThrows(AppException.class,
                () -> service.confirmPlan(USER, WS, skipAll)).getCode());
    }

    @Test
    void planRetryOnlyRunsUnfinishedSteps() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        modelSays("{\"intent\":\"plan\",\"plan\":{\"steps\":["
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"表单必填校验\",\"reqId\":\"P1\"}},"
                + "{\"action\":\"move_task\",\"draft\":{\"taskIdFromStep\":0,\"targetColumn\":\"进行中\"}}]}}");
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("建一个任务再移到进行中"));

        Task created = task("K7", WS, "backlog");
        when(taskService.create(eq(USER), eq(WS), any(TaskSaveRequest.class))).thenReturn(created);
        when(taskWorkflow.move(eq(USER), eq(WS), eq("K7"), any(TaskMoveRequest.class)))
                .thenThrow(new AppException(409, "状态已变化，请刷新后重试"));

        AiAssistantPlanConfirmResponse firstRun = service.confirmPlan(USER, WS, planConfirm(chat.getRequestId()));
        assertEquals("ok", firstRun.getResults().get(0).getStatus());
        assertEquals("failed", firstRun.getResults().get(1).getStatus());

        Map<String, Object> moved = new HashMap<String, Object>();
        moved.put("task", created);
        moved.put("to", "doing");
        when(taskWorkflow.move(eq(USER), eq(WS), eq("K7"), any(TaskMoveRequest.class))).thenReturn(moved);

        AiAssistantPlanConfirmResponse retry = service.confirmPlan(USER, WS, planConfirm(chat.getRequestId()));

        assertEquals("ok", retry.getResults().get(0).getStatus());
        assertEquals("ok", retry.getResults().get(1).getStatus());
        assertFalse(retry.isFailed());
        verify(taskService).create(eq(USER), eq(WS), any(TaskSaveRequest.class));
        verify(taskWorkflow, org.mockito.Mockito.times(2)).move(eq(USER), eq(WS), eq("K7"), any(TaskMoveRequest.class));
    }

    @Test
    void planStepEditAppliesInlineChanges() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        modelSays("{\"intent\":\"plan\",\"plan\":{\"steps\":["
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"表单必填校验\",\"reqId\":\"P1\"}},"
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"错误提示文案\",\"reqId\":\"P1\"}}]}}");
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("建两个任务"));

        when(taskService.create(eq(USER), eq(WS), any(TaskSaveRequest.class)))
                .thenReturn(task("K7", WS, "backlog"), task("K8", WS, "backlog"));
        AiAssistantPlanConfirmRequest req = planConfirm(chat.getRequestId());
        AiAssistantPlanStepEdit edit = new AiAssistantPlanStepEdit();
        edit.setIndex(1);
        edit.setTitle("错误提示文案（含空态）");
        req.setSteps(Arrays.asList(edit));

        service.confirmPlan(USER, WS, req);

        ArgumentCaptor<TaskSaveRequest> saves = ArgumentCaptor.forClass(TaskSaveRequest.class);
        verify(taskService, org.mockito.Mockito.times(2)).create(eq(USER), eq(WS), saves.capture());
        assertEquals("错误提示文案（含空态）", saves.getAllValues().get(1).getTitle(), "行内改过的标题要生效");
    }

    @Test
    void planInlineTargetSelectionExecutesChosenDemand() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        searchReturns(demand("D1", "P1", "review", 1L), demand("D2", "P1", "review", 1L));
        modelSays("{\"intent\":\"plan\",\"plan\":{\"steps\":["
                + "{\"action\":\"demand_action\",\"draft\":{\"demandQuery\":\"对账\",\"demandAction\":\"pass\"}},"
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"跟进\",\"reqId\":\"P1\"}}]}}");
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把对账需求评审通过，再建个跟进任务"));
        assertEquals("plan", chat.getIntent());
        AiAssistantPlanStep first = chat.getPlan().getSteps().get(0);
        assertNull(first.getDraft().getDemandId(), "命中多条需求时不猜目标");
        assertEquals("demandId", first.getMissing().get(0).getField());
        assertEquals(2, first.getMissing().get(0).getOptions().size());

        Demand target = demand("D2", "P1", "review", 3L);
        when(demandService.getVisible(WS, USER, "D2")).thenReturn(target);
        when(demandService.pass(eq(USER), eq(WS), eq("D2"), any(DemandActionRequest.class))).thenReturn(target);
        when(taskService.create(eq(USER), eq(WS), any(TaskSaveRequest.class))).thenReturn(task("K7", WS, "backlog"));

        AiAssistantPlanConfirmRequest req = planConfirm(chat.getRequestId());
        AiAssistantPlanStepEdit edit = new AiAssistantPlanStepEdit();
        edit.setIndex(0);
        edit.setDemandId("D2");
        req.setSteps(Arrays.asList(edit));

        AiAssistantPlanConfirmResponse out = service.confirmPlan(USER, WS, req);

        assertEquals("ok", out.getResults().get(0).getStatus(), out.getResults().get(0).getMessage());
        verify(demandService).pass(eq(USER), eq(WS), eq("D2"), any(DemandActionRequest.class));
        verify(demandService, never()).pass(eq(USER), eq(WS), eq("D1"), any(DemandActionRequest.class));
    }

    @Test
    void planInlineTargetSelectionExecutesChosenTask() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Task t1 = task("K1", WS, "backlog");
        Task t2 = task("K2", WS, "backlog");
        TaskListResponse list = new TaskListResponse();
        list.getItems().add(t1);
        list.getItems().add(t2);
        when(taskQuery.list(eq(WS), eq(USER), any(BoardQuery.class), anyString(), anyInt(), anyInt(), anyBoolean()))
                .thenReturn(list);
        modelSays("{\"intent\":\"plan\",\"plan\":{\"steps\":["
                + "{\"action\":\"move_task\",\"draft\":{\"taskQuery\":\"登录页\",\"targetColumn\":\"进行中\"}},"
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"收尾\",\"reqId\":\"P1\"}}]}}");
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把登录页任务移到进行中，再建个收尾任务"));
        assertEquals("plan", chat.getIntent());
        AiAssistantPlanStep first = chat.getPlan().getSteps().get(0);
        assertNull(first.getDraft().getTaskId(), "命中多个工作项时不猜目标");
        assertEquals(2, first.getMissing().get(0).getOptions().size());

        Map<String, Object> moved = new HashMap<String, Object>();
        moved.put("task", t2);
        moved.put("to", "doing");
        when(taskWorkflow.move(eq(USER), eq(WS), eq("K2"), any(TaskMoveRequest.class))).thenReturn(moved);
        when(taskService.create(eq(USER), eq(WS), any(TaskSaveRequest.class))).thenReturn(task("K9", WS, "backlog"));

        AiAssistantPlanConfirmRequest req = planConfirm(chat.getRequestId());
        AiAssistantPlanStepEdit edit = new AiAssistantPlanStepEdit();
        edit.setIndex(0);
        edit.setTaskId("K2");
        req.setSteps(Arrays.asList(edit));

        AiAssistantPlanConfirmResponse out = service.confirmPlan(USER, WS, req);

        assertEquals("ok", out.getResults().get(0).getStatus(), out.getResults().get(0).getMessage());
        verify(taskWorkflow).move(eq(USER), eq(WS), eq("K2"), any(TaskMoveRequest.class));
        verify(taskWorkflow, never()).move(eq(USER), eq(WS), eq("K1"), any(TaskMoveRequest.class));
    }

    @Test
    void planInlineProjectSelectionCreatesInChosenProject() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(
                project("P1", "项目甲"), project("P3", "项目丙")));
        allow("P1", true, true);
        allow("P3", true, true);
        modelSays("{\"intent\":\"plan\",\"plan\":{\"steps\":["
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"表单必填校验\"}},"
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"错误提示文案\"}}]}}");
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("建两个任务"));
        assertEquals("plan", chat.getIntent());
        AiAssistantPlanStep first = chat.getPlan().getSteps().get(0);
        assertNull(first.getDraft().getReqId());
        assertEquals("reqId", first.getMissing().get(0).getField());
        assertEquals(2, first.getMissing().get(0).getOptions().size(), "候选只含可写项目");

        when(taskService.create(eq(USER), eq(WS), any(TaskSaveRequest.class)))
                .thenReturn(task("K7", WS, "backlog"), task("K8", WS, "backlog"));
        AiAssistantPlanStepEdit e1 = new AiAssistantPlanStepEdit();
        e1.setIndex(0);
        e1.setReqId("P3");
        AiAssistantPlanStepEdit e2 = new AiAssistantPlanStepEdit();
        e2.setIndex(1);
        e2.setReqId("P3");
        AiAssistantPlanConfirmRequest req = planConfirm(chat.getRequestId());
        req.setSteps(Arrays.asList(e1, e2));

        AiAssistantPlanConfirmResponse out = service.confirmPlan(USER, WS, req);

        assertEquals("ok", out.getResults().get(0).getStatus(), out.getResults().get(0).getMessage());
        assertEquals("ok", out.getResults().get(1).getStatus(), out.getResults().get(1).getMessage());
        ArgumentCaptor<TaskSaveRequest> saves = ArgumentCaptor.forClass(TaskSaveRequest.class);
        verify(taskService, org.mockito.Mockito.times(2)).create(eq(USER), eq(WS), saves.capture());
        assertEquals("P3", saves.getAllValues().get(0).getReqId(), "行内补选的项目要生效");
        assertEquals("P3", saves.getAllValues().get(1).getReqId());
    }

    @Test
    void planDependencyWinsOverConflictingInlineTargetEdit() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(taskService.create(eq(USER), eq(WS), any(TaskSaveRequest.class))).thenReturn(task("K7", WS, "backlog"));
        Map<String, Object> moved = new HashMap<String, Object>();
        moved.put("task", task("K7", WS, "doing"));
        moved.put("to", "doing");
        when(taskWorkflow.move(eq(USER), eq(WS), eq("K7"), any(TaskMoveRequest.class))).thenReturn(moved);
        modelSays("{\"intent\":\"plan\",\"plan\":{\"steps\":["
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"表单必填校验\",\"reqId\":\"P1\"}},"
                + "{\"action\":\"move_task\",\"draft\":{\"taskIdFromStep\":0,\"targetColumn\":\"进行中\"}}]}}");
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("建个任务再移到进行中"));
        assertEquals("plan", chat.getIntent());

        AiAssistantPlanStepEdit edit = new AiAssistantPlanStepEdit();
        edit.setIndex(1);
        edit.setTaskId("K9");
        AiAssistantPlanConfirmRequest req = planConfirm(chat.getRequestId());
        req.setSteps(Arrays.asList(edit));

        AiAssistantPlanConfirmResponse out = service.confirmPlan(USER, WS, req);

        assertEquals("ok", out.getResults().get(1).getStatus(), out.getResults().get(1).getMessage());
        verify(taskWorkflow).move(eq(USER), eq(WS), eq("K7"), any(TaskMoveRequest.class));
        verify(taskWorkflow, never()).move(eq(USER), eq(WS), eq("K9"), any(TaskMoveRequest.class));
    }

    @Test
    void planInlineTargetEditRejectsInvisibleTargetWithoutLeak() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        searchReturns(demand("D1", "P1", "review", 1L), demand("D2", "P1", "review", 1L));
        modelSays("{\"intent\":\"plan\",\"plan\":{\"steps\":["
                + "{\"action\":\"demand_action\",\"draft\":{\"demandQuery\":\"对账\",\"demandAction\":\"pass\"}},"
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"跟进\",\"reqId\":\"P1\"}}]}}");
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把对账需求评审通过，再建个跟进任务"));
        assertEquals("plan", chat.getIntent());

        when(demandService.getVisible(WS, USER, "D9"))
                .thenThrow(AppException.notFound("需求不存在或你没有访问权限"));
        AiAssistantPlanStepEdit edit = new AiAssistantPlanStepEdit();
        edit.setIndex(0);
        edit.setDemandId("D9");
        AiAssistantPlanConfirmRequest req = planConfirm(chat.getRequestId());
        req.setSteps(Arrays.asList(edit));

        AiAssistantPlanConfirmResponse out = service.confirmPlan(USER, WS, req);

        assertEquals("failed", out.getResults().get(0).getStatus());
        assertTrue(out.getResults().get(0).getMessage().contains("不存在或你没有访问权限"));
        assertEquals("skipped", out.getResults().get(1).getStatus());
        verify(demandService, never()).pass(anyString(), anyString(), anyString(), any(DemandActionRequest.class));
        verify(taskService, never()).create(anyString(), anyString(), any(TaskSaveRequest.class));
    }

    @Test
    void planStepTargetsHiddenProjectStayMissingAndFailWithoutLeaking() {
        member(USER);
        /* 两个可写项目：避免「唯一可写项目」兜底把隐藏项目 P2 的请求悄悄落到 P1 上 */
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(
                project("P1", "项目甲"), project("P3", "项目丙")));
        allow("P1", true, true);
        allow("P3", true, true);
        allow("P2", false, false);
        modelSays("{\"intent\":\"plan\",\"plan\":{\"steps\":["
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"登录页改版\",\"reqId\":\"P2\"}},"
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"错误提示文案\",\"reqId\":\"P3\"}}]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("建两个任务"));

        assertEquals("plan", chat.getIntent());
        AiAssistantPlanStep first = chat.getPlan().getSteps().get(0);
        assertNull(first.getDraft().getReqId(), "隐藏项目不能成为计划步骤的目标");
        boolean reqMissing = false;
        for (AiAssistantMissing m : first.getMissing()) {
            if (!"reqId".equals(m.getField())) {
                continue;
            }
            reqMissing = true;
            for (AiAssistantOption o : m.getOptions()) {
                assertFalse("P2".equals(o.getValue()), "缺失项候选不能混入隐藏项目");
            }
        }
        assertTrue(reqMissing, "目标项目被丢弃后要按缺字段追问，而不是反推存在性");

        AiAssistantPlanConfirmResponse out = service.confirmPlan(USER, WS, planConfirm(chat.getRequestId()));

        assertEquals("failed", out.getResults().get(0).getStatus());
        assertTrue(out.getResults().get(0).getMessage().contains("项目"), "失败原因只能是缺字段，不能暴露隐藏项目");
        assertEquals("skipped", out.getResults().get(1).getStatus());
        verify(taskService, never()).create(anyString(), anyString(), any(TaskSaveRequest.class));
    }

    @Test
    void planFirstStepDoesNotBindWhenNegated() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(taskQuery.forDeepLink(USER, "K1")).thenReturn(task("K1", WS, "doing"));
        modelSays("{\"intent\":\"plan\",\"plan\":{\"steps\":["
                + "{\"action\":\"create_demand\",\"draft\":{\"title\":\"登录页改版需求\",\"bindTask\":\"true\"}},"
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"表单必填校验\",\"demandIdFromStep\":0}}]}}");
        AiAssistantRequest req = request("给这个工作项建一个需求，不要绑定，然后拆一个任务");
        AiAssistantContext ctx = new AiAssistantContext();
        ctx.setTaskId("K1");
        req.setContext(ctx);

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, req);

        assertEquals("plan", chat.getIntent());
        AiAssistantDraft first = chat.getPlan().getSteps().get(0).getDraft();
        assertFalse(first.isBindTask(), "计划里同样不能因「不要绑定」误绑当前工作项");
        assertNull(first.getBindTaskId());
        assertEquals(Integer.valueOf(0), chat.getPlan().getSteps().get(1).getDraft().getDemandIdFromStep());
    }

    @Test
    void planStepFailsWhenWritePermissionRevokedBeforeConfirm() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        modelSays("{\"intent\":\"plan\",\"plan\":{\"steps\":["
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"表单必填校验\",\"reqId\":\"P1\"}},"
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"错误提示文案\",\"reqId\":\"P1\"}}]}}");
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("建两个任务"));
        assertEquals("plan", chat.getIntent());

        /* 构建时可写，确认前被收回：该步 403，其后步骤不再执行 */
        allow("P1", true, false);

        AiAssistantPlanConfirmResponse out = service.confirmPlan(USER, WS, planConfirm(chat.getRequestId()));

        assertEquals("failed", out.getResults().get(0).getStatus());
        assertTrue(out.getResults().get(0).getMessage().contains("查看权限"));
        assertEquals("skipped", out.getResults().get(1).getStatus());
        assertTrue(out.getResults().get(1).getMessage().contains("第 1 步"));
        verify(taskService, never()).create(anyString(), anyString(), any(TaskSaveRequest.class));
    }

    @Test
    void previewUpdateTaskShowsFieldDiffAndClearSemantics() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Task old = task("K1", WS, "doing");
        old.setOwnerUserId("U2");
        old.setPriority("P2");
        old.setStartDate(LocalDate.of(2026, 12, 3));
        old.setDueDate(LocalDate.of(2026, 12, 5));
        old.setDescription("原描述");
        when(taskQuery.forDeepLink(USER, "K1")).thenReturn(old);
        modelSays("{\"intent\":\"update_task\",\"draft\":{\"taskId\":\"K1\","
                + "\"priority\":\"P0\",\"description\":\"新描述\"}}");
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("改优先级和描述"));
        AiAssistantConfirmRequest confirm = confirmOf(chat.getRequestId());
        confirm.setClearFields(Arrays.asList("startDate", "dueDate"));

        AiAssistantPreview preview = service.preview(USER, WS, confirm);

        assertEquals("update_task", preview.getAction());
        assertEquals("task", preview.getKind());
        assertTrue(preview.isCanExecute());
        assertEquals("登录页改版", preview.getTitle());
        assertEquals("P2", changeOf(preview, "priority").getBefore());
        assertEquals("P0", changeOf(preview, "priority").getAfter());
        assertEquals("（清空）", changeOf(preview, "startDate").getAfter());
        assertEquals("（清空）", changeOf(preview, "dueDate").getAfter());
        assertEquals("新描述", changeOf(preview, "description").getAfter());
        /* 未填且未留空：负责人不应被当成「清空」 */
        assertNull(changeOf(preview, "ownerUserId"));
        assertTrue(preview.getMessage().contains("项变化"));
    }

    @Test
    void previewBlocksWhenTargetProjectBecomesReadOnly() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        modelSays("{\"intent\":\"create_task\",\"draft\":{\"title\":\"登录页改版\",\"reqId\":\"P1\"}}");
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("建一个登录页改版任务"));
        /* 草稿构建后可写被收回：预检应拦下并给出不可执行提示 */
        allow("P1", true, false);

        AiAssistantPreview preview = service.preview(USER, WS, confirmOf(chat.getRequestId()));

        assertFalse(preview.isCanExecute());
        assertFalse(preview.getWarnings().isEmpty());
        assertTrue(preview.getWarnings().get(0).contains("查看权限"));
        assertTrue(preview.getMessage().contains("无法执行"));
    }

    @Test
    void confirmVerificationPassesWhenReadbackMatches() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        final Task[] current = new Task[]{ task("K1", WS, "doing") };
        current[0].setPriority("P2");
        when(taskQuery.forDeepLink(USER, "K1")).thenAnswer(invocation -> current[0]);
        when(taskService.update(eq(USER), eq(WS), eq("K1"), any(TaskSaveRequest.class))).thenAnswer(invocation -> {
            TaskSaveRequest save = invocation.getArgument(3);
            Task updated = task("K1", WS, "doing");
            updated.setPriority(save.getPriority());
            current[0] = updated;
            return updated;
        });
        modelSays("{\"intent\":\"update_task\",\"draft\":{\"taskId\":\"K1\",\"priority\":\"P0\"}}");
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("优先级改成P0"));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));

        assertEquals(Boolean.TRUE, out.getVerified());
        assertNotNull(out.getVerifyNote());
    }

    @Test
    void confirmVerificationFlagsUnreadableTargetWithoutFailingWrite() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        final Task[] current = new Task[]{ task("K1", WS, "doing") };
        when(taskQuery.forDeepLink(USER, "K1")).thenAnswer(invocation -> current[0]);
        when(taskService.update(eq(USER), eq(WS), eq("K1"), any(TaskSaveRequest.class))).thenAnswer(invocation -> {
            Task updated = task("K1", WS, "doing");
            updated.setPriority("P0");
            current[0] = null;   /* 写入成功后回读拿不到，模拟核对失败 */
            return updated;
        });
        modelSays("{\"intent\":\"update_task\",\"draft\":{\"taskId\":\"K1\",\"priority\":\"P0\"}}");
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("优先级改成P0"));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));

        assertEquals("K1", out.getTaskId());
        assertEquals(Boolean.FALSE, out.getVerified());
        assertTrue(out.getVerifyNote().contains("未回读到工作项"));
    }

    @Test
    void runsReturnsOwnPlansWithVerificationOutcome() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Task created = task("K9", WS, "backlog");
        when(taskService.create(eq(USER), eq(WS), any(TaskSaveRequest.class))).thenReturn(created);
        when(taskQuery.forDeepLink(USER, "K9")).thenReturn(created);
        modelSays("{\"intent\":\"plan\",\"plan\":{\"steps\":["
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"登录页改版\",\"reqId\":\"P1\"}},"
                + "{\"action\":\"create_task\",\"draft\":{\"title\":\"注册页改版\",\"reqId\":\"P1\"}}]}}");
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME,
                request("建一个登录页改版任务，再建一个注册页改版任务"));
        assertEquals("plan", chat.getIntent());
        service.confirmPlan(USER, WS, planConfirm(chat.getRequestId()));

        List<AiAssistantRunView> runs = service.runs(USER, WS, 20);

        assertEquals(1, runs.size());
        AiAssistantRunView view = runs.get(0);
        assertEquals("completed", view.getStatus());
        assertEquals(2, view.getSteps().size());
        AiAssistantRunView.Step step = view.getSteps().get(0);
        assertEquals("create_task", step.getAction());
        assertEquals("ok", step.getStatus());
        assertEquals(Boolean.TRUE, step.getVerified());
    }

    // ==================== 列表多选：一句话批量调整 ====================

    @Test
    void batchPreviewShowsPerTaskFieldDifferences() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        assignableMembers();
        Task k1 = task("K1", WS, "doing");
        k1.setOwner("张三");
        k1.setOwnerUserId("U2");
        k1.setPriority("P2");
        Task k2 = task("K2", WS, "doing");
        k2.setOwner("李四");
        k2.setOwnerUserId("U3");
        k2.setPriority("P1");
        k2.setDueDate(LocalDate.of(2026, 12, 10));
        when(taskQuery.forDeepLink(USER, "K1")).thenReturn(k1);
        when(taskQuery.forDeepLink(USER, "K2")).thenReturn(k2);
        modelSays("{\"owner\":\"李四\",\"priority\":\"P1\",\"dueDate\":\"2026-12-10\","
                + "\"demand\":\"\",\"answer\":\"这两个都改由李四负责\"}");

        AiTaskBatchPreviewResponse out = service.batchPreview(USER, WS, batchRequest(
                Arrays.asList("K1", "K2"), "都交给李四，优先级 P1，12 月 10 日前完成"));

        assertNotNull(out.getRequestId());
        assertEquals(2, out.getItems().size());
        AiTaskBatchPreviewResponse.Item first = out.getItems().get(0);
        assertEquals("K1", first.getTaskId());
        assertEquals("项目甲", first.getProjectName());
        assertTrue(first.isApplicable());
        assertEquals("张三", batchChangeOf(first, "owner").getBefore());
        assertEquals("李四", batchChangeOf(first, "owner").getAfter());
        assertEquals("P2", batchChangeOf(first, "priority").getBefore());
        assertEquals("P1", batchChangeOf(first, "priority").getAfter());
        assertEquals("未设置", batchChangeOf(first, "dueDate").getBefore());
        assertEquals("2026-12-10", batchChangeOf(first, "dueDate").getAfter());
        AiTaskBatchPreviewResponse.Item second = out.getItems().get(1);
        assertFalse(second.isApplicable(), "三个字段都已与目标一致，不应再产生变更");
        assertTrue(second.getChanges().isEmpty());
        assertEquals("没有需要调整的字段", second.getReason());
    }

    @Test
    void batchPreviewMatchesDemandInsideEachTaskProject() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(
                project("P1", "项目甲"), project("P2", "项目乙")));
        allow("P1", true, true);
        allow("P2", true, true);
        Task k1 = task("K1", WS, "doing");
        Task k2 = task("K2", WS, "doing");
        k2.setReqId("P2");
        when(taskQuery.forDeepLink(USER, "K1")).thenReturn(k1);
        when(taskQuery.forDeepLink(USER, "K2")).thenReturn(k2);
        Demand hit = demand("D1", "P1", "plan", 1L);
        hit.setTitle("对账中心");
        Demand finished = demand("D2", "P1", "done", 1L);
        finished.setTitle("对账中心");
        searchReturns(hit, finished);
        modelSays("{\"demand\":\"对账\",\"answer\":\"关联对账需求\"}");

        AiTaskBatchPreviewResponse out = service.batchPreview(USER, WS, batchRequest(
                Arrays.asList("K1", "K2"), "都关联对账需求"));

        AiTaskBatchPreviewResponse.Item first = out.getItems().get(0);
        assertTrue(first.isApplicable());
        assertEquals("未关联", batchChangeOf(first, "demand").getBefore());
        assertEquals("对账中心", batchChangeOf(first, "demand").getAfter());
        AiTaskBatchPreviewResponse.Item second = out.getItems().get(1);
        assertFalse(second.isApplicable(), "需求只在项目甲里，项目乙的工作项不能跨项目关联");
        assertTrue(second.getReason().contains("本项目没有匹配"));
    }

    @Test
    void batchPreviewWarnsWhenOwnerAndPriorityCannotBeResolved() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        assignableMembers();
        when(taskQuery.forDeepLink(USER, "K1")).thenReturn(task("K1", WS, "doing"));
        modelSays("{\"owner\":\"王五\",\"priority\":\"特急\",\"answer\":\"尝试调整\"}");

        AiTaskBatchPreviewResponse out = service.batchPreview(USER, WS, batchRequest(
                Arrays.asList("K1"), "交给王五，优先级特急"));

        assertTrue(out.getWarnings().contains("没找到成员「王五」，负责人未调整"));
        assertTrue(out.getWarnings().contains("无法识别优先级「特急」，优先级未调整"));
        assertFalse(out.getItems().get(0).isApplicable());
        assertEquals("没有需要调整的字段", out.getItems().get(0).getReason());
    }

    @Test
    void batchConfirmAppliesOnlyCheckedSubsetAndConsumesDraft() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Task k1 = task("K1", WS, "doing");
        k1.setPriority("P2");
        Task k2 = task("K2", WS, "doing");
        k2.setPriority("P2");
        when(taskQuery.forDeepLink(USER, "K1")).thenReturn(k1);
        when(taskQuery.forDeepLink(USER, "K2")).thenReturn(k2);
        modelSays("{\"priority\":\"P0\",\"answer\":\"都提到 P0\"}");
        AiTaskBatchPreviewResponse preview = service.batchPreview(USER, WS, batchRequest(
                Arrays.asList("K1", "K2"), "都提到 P0"));

        AiTaskBatchConfirmRequest confirm = new AiTaskBatchConfirmRequest();
        confirm.setRequestId(preview.getRequestId());
        confirm.setTaskIds(Arrays.asList("K2"));
        AiTaskBatchConfirmResponse out = service.batchConfirm(USER, WS, confirm);

        assertEquals(1, out.getUpdated());
        assertTrue(out.getFailed().isEmpty());
        verify(taskService).update(eq(USER), eq(WS), eq("K2"), any(TaskSaveRequest.class));
        verify(taskService, never()).update(eq(USER), eq(WS), eq("K1"), any(TaskSaveRequest.class));
        AppException again = assertThrows(AppException.class,
                () -> service.batchConfirm(USER, WS, confirm));
        assertEquals(400, again.getCode());
        assertTrue(again.getMessage().contains("预览已失效"));
    }

    @Test
    void batchConfirmKeepsOtherItemsWhenOneFailsAndPreservesUnchangedFields() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Task k1 = task("K1", WS, "doing");
        k1.setPriority("P2");
        Task k2 = task("K2", WS, "doing");
        k2.setPriority("P2");
        when(taskQuery.forDeepLink(USER, "K1")).thenReturn(k1);
        when(taskQuery.forDeepLink(USER, "K2")).thenReturn(k2);
        when(taskService.update(eq(USER), eq(WS), eq("K1"), any(TaskSaveRequest.class)))
                .thenThrow(new AppException(409, "状态已变化，请刷新后重试"));
        modelSays("{\"priority\":\"P0\",\"answer\":\"都提到 P0\"}");
        AiTaskBatchPreviewResponse preview = service.batchPreview(USER, WS, batchRequest(
                Arrays.asList("K1", "K2"), "都提到 P0"));

        AiTaskBatchConfirmRequest confirm = new AiTaskBatchConfirmRequest();
        confirm.setRequestId(preview.getRequestId());
        AiTaskBatchConfirmResponse out = service.batchConfirm(USER, WS, confirm);

        assertEquals(1, out.getUpdated());
        assertEquals(1, out.getFailed().size());
        assertEquals("K1", out.getFailed().get(0).getTaskId());
        assertTrue(out.getFailed().get(0).getReason().contains("状态已变化"));
        assertTrue(out.getMessage().contains("已更新 1 个工作项"));
        assertTrue(out.getMessage().contains("1 个未更新"));
        ArgumentCaptor<TaskSaveRequest> save = ArgumentCaptor.forClass(TaskSaveRequest.class);
        verify(taskService).update(eq(USER), eq(WS), eq("K2"), save.capture());
        assertEquals("doing", save.getValue().getBoardColumn(), "整单复制，不能把看板列冲掉");
        assertEquals("登录页改版", save.getValue().getTitle());
        assertEquals("P0", save.getValue().getPriority());
        assertEquals(k2.getUpdatedAt(), save.getValue().getOldUpdatedAt());
    }

    @Test
    void batchConfirmRejectsUnknownDraft() {
        member(USER);
        AiTaskBatchConfirmRequest confirm = new AiTaskBatchConfirmRequest();
        confirm.setRequestId("no-such-draft");

        AppException error = assertThrows(AppException.class,
                () -> service.batchConfirm(USER, WS, confirm));

        assertEquals(400, error.getCode());
        verifyNoInteractions(taskService);
    }

    private static AiTaskBatchPreviewRequest batchRequest(List<String> ids, String command) {
        AiTaskBatchPreviewRequest req = new AiTaskBatchPreviewRequest();
        req.setTaskIds(ids);
        req.setCommand(command);
        return req;
    }

    private static AiTaskBatchPreviewResponse.Change batchChangeOf(
            AiTaskBatchPreviewResponse.Item item, String field) {
        for (AiTaskBatchPreviewResponse.Change change : item.getChanges()) {
            if (field.equals(change.getField())) {
                return change;
            }
        }
        return null;
    }

    private static AiAssistantPreviewChange changeOf(AiAssistantPreview preview, String field) {
        for (AiAssistantPreviewChange change : preview.getChanges()) {
            if (field.equals(change.getField())) {
                return change;
            }
        }
        return null;
    }

    private static AiAssistantPlanConfirmRequest planConfirm(String requestId) {
        assertNotNull(requestId);
        AiAssistantPlanConfirmRequest req = new AiAssistantPlanConfirmRequest();
        req.setRequestId(requestId);
        return req;
    }

    private static AiCapability capability(String id, String name, String summary, boolean available, String reason) {
        AiCapability c = new AiCapability();
        c.setId(id);
        c.setName(name);
        c.setSummary(summary);
        c.setAvailable(available);
        c.setUnavailableReason(reason);
        return c;
    }

    // ==================== 测试计划（B1） ====================

    @Test
    void createTestPlanDraftUsesVisibleProjectForTesterWithoutWritePermission() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        /* 测试链路走「可测试」：可见但不可写也能建计划 */
        allow("P1", true, false);
        when(versionMapper.selectByReqCovering(WS, "P1")).thenReturn(new ArrayList<ProjectVersion>());
        modelSays("{\"intent\":\"create_test_plan\",\"draft\":{\"reqId\":\"P1\",\"title\":\"回归测试\","
                + "\"plannedStart\":\"2026-12-05\",\"plannedEnd\":\"2026-12-06\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("给项目甲建一个回归测试计划，12 月 5 日到 12 月 6 日"));
        assertEquals("create_test_plan", chat.getIntent());
        assertNotNull(chat.getRequestId());
        AiAssistantDraft draft = chat.getDraft();
        assertEquals("P1", draft.getReqId());
        assertEquals("项目甲", draft.getProjectName());
        assertTrue(chat.getMissing().isEmpty(), "可测试项目不应再追问项目");

        TestPlanView created = new TestPlanView();
        created.setId("TP1");
        created.setReqId("P1");
        created.setName("回归测试");
        created.setStatus("draft");
        when(testPlanService.create(eq(USER), eq(WS), any(TestPlanSaveRequest.class))).thenReturn(created);

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        assertEquals("test_plan", out.getKind());
        assertEquals("草稿", out.getStatusName());
        assertEquals("#/testcases", out.getHref());

        ArgumentCaptor<TestPlanSaveRequest> save = ArgumentCaptor.forClass(TestPlanSaveRequest.class);
        verify(testPlanService).create(eq(USER), eq(WS), save.capture());
        assertEquals("P1", save.getValue().getReqId());
        assertEquals("回归测试", save.getValue().getName());
        assertEquals(LocalDate.of(2026, 12, 5), save.getValue().getPlannedStart());
        assertEquals(LocalDate.of(2026, 12, 6), save.getValue().getPlannedEnd());
        assertNull(save.getValue().getStatus(), "状态由服务强制草稿，助手不传");
    }

    @Test
    void setTestPlanStatusResolvesPlanByNameAndCommits() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, false);
        when(testPlanService.page(eq(WS), eq(USER), eq("P1"), any(), eq(0), eq(100)))
                .thenReturn(PageResult.of(Arrays.asList(plan("TP1", "回归测试", "running", 5)), 1, 0, 100));
        modelSays("{\"intent\":\"set_test_plan_status\",\"draft\":{\"reqId\":\"P1\","
                + "\"planQuery\":\"回归\",\"planStatus\":\"done\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把项目甲的回归测试计划标记完成"));
        assertEquals("set_test_plan_status", chat.getIntent());
        assertEquals("TP1", chat.getDraft().getPlanId());
        assertEquals("running", chat.getDraft().getPlanCurrentStatus());
        assertTrue(chat.getMissing().isEmpty(), "计划唯一命中且无需回退原因时不应追问");

        when(testPlanService.setStatus(eq(USER), eq(WS), eq("TP1"), eq("done"), any()))
                .thenReturn(plan("TP1", "回归测试", "done", 5));
        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        assertEquals("test_plan", out.getKind());
        assertEquals("#/testcases", out.getHref());

        ArgumentCaptor<String> reason = ArgumentCaptor.forClass(String.class);
        verify(testPlanService).setStatus(eq(USER), eq(WS), eq("TP1"), eq("done"), reason.capture());
        assertNull(reason.getValue(), "进行中→完成不需要回退原因");
    }

    @Test
    void setTestPlanStatusUsesCardSelectionOverride() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, false);
        /* 同名词命中多条：草稿不带 planId，由卡片补选 */
        when(testPlanService.page(eq(WS), eq(USER), eq("P1"), any(), eq(0), eq(100)))
                .thenReturn(PageResult.of(Arrays.asList(
                        plan("TP1", "回归测试", "running", 3),
                        plan("TP2", "回归冒烟", "draft", 2)), 2, 0, 100));
        modelSays("{\"intent\":\"set_test_plan_status\",\"draft\":{\"reqId\":\"P1\",\"planQuery\":\"回归\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把项目甲的回归计划标记完成"));
        assertNull(chat.getDraft().getPlanId());
        assertTrue(chat.getMissing().stream().anyMatch(m -> "planId".equals(m.getField())));

        when(testPlanService.setStatus(eq(USER), eq(WS), eq("TP2"), eq("done"), any()))
                .thenReturn(plan("TP2", "回归冒烟", "done", 2));
        AiAssistantConfirmRequest req = confirmOf(chat.getRequestId());
        req.setPlanId("TP2");
        req.setPlanStatus("done");
        AiAssistantConfirmResponse out = service.confirm(USER, WS, req);
        assertEquals("test_plan", out.getKind());
        verify(testPlanService).setStatus(eq(USER), eq(WS), eq("TP2"), eq("done"), any());
    }

    @Test
    void addTestPlanCasesPreviewsAndCommitsVersionCandidates() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, false);
        when(testPlanService.page(eq(WS), eq(USER), eq("P1"), any(), eq(0), eq(100)))
                .thenReturn(PageResult.of(Arrays.asList(plan("TP1", "回归测试", "draft", 0)), 1, 0, 100));
        Map<String, Object> preview = new HashMap<String, Object>();
        preview.put("newCount", 3);
        preview.put("alreadyCount", 2);
        when(testPlanService.versionCasesPreview(eq(USER), eq(WS), eq("TP1"))).thenReturn(preview);
        modelSays("{\"intent\":\"add_test_plan_cases\",\"draft\":{\"reqId\":\"P1\",\"planQuery\":\"回归\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把项目甲回归计划的版本用例都带入"));
        assertEquals("add_test_plan_cases", chat.getIntent());
        assertEquals("TP1", chat.getDraft().getPlanId());

        AiAssistantPreview pre = service.preview(USER, WS, confirmOf(chat.getRequestId()));
        assertTrue(pre.isCanExecute());
        assertTrue(pre.getChanges().stream().anyMatch(c -> "3 条".equals(c.getAfter())),
                "预检应展示按版本带入的新增条数");

        Map<String, Object> result = new HashMap<String, Object>();
        result.put("added", 3);
        result.put("skipped", 2);
        result.put("planCaseCount", 5);
        when(testPlanService.addVersionCases(eq(USER), eq(WS), eq("TP1"), any())).thenReturn(result);
        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        assertEquals("test_plan", out.getKind());
        assertTrue(out.getMessage().contains("3"), "回执应包含实际带入条数");
    }

    @Test
    void assignTestPlanCasesResolvesExecutorAndCommits() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, false);
        assignableMembers();
        when(testPlanService.page(eq(WS), eq(USER), eq("P1"), any(), eq(0), eq(100)))
                .thenReturn(PageResult.of(Arrays.asList(plan("TP1", "回归测试", "running", 4)), 1, 0, 100));
        modelSays("{\"intent\":\"assign_test_plan_cases\",\"draft\":{\"reqId\":\"P1\","
                + "\"planQuery\":\"回归\",\"executorUserId\":\"张三\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把项目甲回归计划分派给张三"));
        assertEquals("assign_test_plan_cases", chat.getIntent());
        assertEquals("TP1", chat.getDraft().getPlanId());
        assertEquals("U2", chat.getDraft().getOwnerUserId());
        assertEquals("张三", chat.getDraft().getOwnerName());
        assertTrue(chat.getMissing().isEmpty());

        when(testPlanService.assignAllCases(eq(USER), eq(WS), eq("TP1"), eq("U2"))).thenReturn(4);
        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        assertEquals("test_plan", out.getKind());
        verify(testPlanService).assignAllCases(eq(USER), eq(WS), eq("TP1"), eq("U2"));
        assertTrue(out.getMessage().contains("张三"));
    }

    // ==================== 批次5：用例与测试计划写操作 ====================

    @Test
    void manageTestCaseBatchDeleteResolvesTargetsAndConfirms() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        TestCasePage page = new TestCasePage();
        page.getItems().addAll(Arrays.asList(caseView("C1", "登录页校验", "P1"), caseView("C2", "支付回调", "P1")));
        when(testCaseService.page(eq(WS), eq(USER), any(CaseQuery.class))).thenReturn(page);
        Map<String, Object> result = new HashMap<String, Object>();
        result.put("deleted", 2);
        result.put("skipped", 0);
        when(testCaseService.batchDelete(eq(USER), eq(WS), any(TestCaseBatchRequest.class))).thenReturn(result);
        modelSays("{\"intent\":\"manage_test_case\",\"draft\":{\"reqId\":\"P1\",\"caseAction\":\"batch_delete\","
                + "\"caseQueries\":[\"登录页校验\",\"支付回调\"]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把登录页校验和支付回调两条用例删掉"));
        assertEquals("manage_test_case", chat.getIntent(), missingText(chat));
        assertEquals("batch_delete", chat.getDraft().getCaseAction());
        assertEquals(Arrays.asList("C1", "C2"), chat.getDraft().getCaseTargetIds());
        assertTrue(chat.getMissing().isEmpty());

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<TestCaseBatchRequest> body = ArgumentCaptor.forClass(TestCaseBatchRequest.class);
        verify(testCaseService).batchDelete(eq(USER), eq(WS), body.capture());
        assertEquals(Arrays.asList("C1", "C2"), body.getValue().getIds());
        assertEquals("case", out.getKind());
        assertEquals("#/testcases", out.getHref());
        assertTrue(out.getMessage().contains("2"));
    }

    @Test
    void manageTestCaseReorderKeepsSingleDirectoryAndConfirms() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        TestCasePage page = new TestCasePage();
        page.getItems().add(caseView("C1", "登录页校验", "P1"));
        when(testCaseService.page(eq(WS), eq(USER), any(CaseQuery.class))).thenReturn(page);
        TestCaseView target = caseView("C1", "登录页校验", "P1");
        target.setModuleId("M1");
        when(testCaseService.view(WS, USER, "C1")).thenReturn(target);
        when(testCaseService.orderIds(USER, WS, "P1", "M1")).thenReturn(Arrays.asList("C2", "C1"));
        modelSays("{\"intent\":\"manage_test_case\",\"draft\":{\"reqId\":\"P1\",\"caseAction\":\"reorder\","
                + "\"caseQueries\":[\"登录页校验\"],\"position\":\"first\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把登录页校验这条用例排到最前"));
        assertEquals("manage_test_case", chat.getIntent(), missingText(chat));
        assertEquals("first", chat.getDraft().getCaseOrderPosition());
        assertEquals(Arrays.asList("C1"), chat.getDraft().getCaseTargetIds());
        assertTrue(chat.getMissing().isEmpty());

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<CaseOrderRequest> body = ArgumentCaptor.forClass(CaseOrderRequest.class);
        verify(testCaseService).reorder(eq(USER), eq(WS), body.capture());
        assertEquals(Arrays.asList("C1", "C2"), body.getValue().getIds());
        assertEquals("P1", body.getValue().getReqId());
        assertEquals("M1", body.getValue().getModuleId());
    }

    @Test
    void manageTestPlanBatchStatusConfirmsEachPlan() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(testPlanService.page(eq(WS), eq(USER), eq("P1"), any(), eq(0), eq(100)))
                .thenReturn(PageResult.of(Arrays.asList(
                        plan("TP1", "回归测试", "draft", 3), plan("TP2", "冒烟测试", "draft", 2)), 2, 0, 100));
        modelSays("{\"intent\":\"manage_test_plan\",\"draft\":{\"reqId\":\"P1\",\"planAction\":\"batch_status\","
                + "\"planQueries\":[\"回归\",\"冒烟\"],\"planStatus\":\"已完成\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把回归和冒烟两个测试计划都改成已完成"));
        assertEquals("manage_test_plan", chat.getIntent(), missingText(chat));
        assertEquals(Arrays.asList("TP1", "TP2"), chat.getDraft().getPlanTargetIds());
        assertEquals("done", chat.getDraft().getPlanBatchStatus());
        assertTrue(chat.getMissing().isEmpty());

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(testPlanService).setStatus(eq(USER), eq(WS), eq("TP1"), eq("done"), isNull());
        verify(testPlanService).setStatus(eq(USER), eq(WS), eq("TP2"), eq("done"), isNull());
        assertEquals("test_plan", out.getKind());
        assertEquals("#/testplans", out.getHref());
    }

    @Test
    void manageTestPlanBatchVersionUsesSchedulableVersions() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(versionMapper.selectByReqCovering(WS, "P1"))
                .thenReturn(Arrays.asList(version("V1", "P1", "V1.0", "active", 4L)));
        when(testPlanService.page(eq(WS), eq(USER), eq("P1"), any(), eq(0), eq(100)))
                .thenReturn(PageResult.of(Arrays.asList(plan("TP1", "回归测试", "draft", 3)), 1, 0, 100));
        modelSays("{\"intent\":\"manage_test_plan\",\"draft\":{\"reqId\":\"P1\",\"planAction\":\"batch_version\","
                + "\"planQueries\":[\"回归\"],\"versionQuery\":\"V1.0\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把回归测试计划关联到 V1.0"));
        assertEquals("manage_test_plan", chat.getIntent(), missingText(chat));
        assertEquals("V1", chat.getDraft().getPlanBatchVersionId());
        assertTrue(chat.getMissing().isEmpty());

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(testPlanService).setVersion(USER, WS, "TP1", "V1");
    }

    @Test
    void manageCaseSetCreateCarriesVisibilityMembersAndConfirms() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(userMapper.selectWorkspaceAssignable(WS))
                .thenReturn(Arrays.asList(memberUser("U2", "张三", "zhangsan")));
        CaseSetService caseSets = mock(CaseSetService.class);
        when(caseSets.list(WS, USER, "P1")).thenReturn(new ArrayList<CaseSetView>());
        CaseSetView created = new CaseSetView();
        created.setId("CS1");
        created.setName("支付冒烟集");
        when(caseSets.create(eq(USER), eq(WS), any(CaseSetSaveRequest.class))).thenReturn(created);
        service.setCaseSetService(caseSets);
        modelSays("{\"intent\":\"manage_case_set\",\"draft\":{\"reqId\":\"P1\",\"caseSetAction\":\"create\","
                + "\"name\":\"支付冒烟集\",\"visibility\":\"members\",\"memberIds\":[\"U2\"]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("给支付建个冒烟用例集，只给张三看"));
        assertEquals("manage_case_set", chat.getIntent(), missingText(chat));
        assertEquals(Arrays.asList("U2"), chat.getDraft().getCaseSetMemberIds());
        assertTrue(chat.getMissing().isEmpty());

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<CaseSetSaveRequest> body = ArgumentCaptor.forClass(CaseSetSaveRequest.class);
        verify(caseSets).create(eq(USER), eq(WS), body.capture());
        assertEquals("P1", body.getValue().getReqId());
        assertEquals("支付冒烟集", body.getValue().getName());
        assertEquals("members", body.getValue().getVisibility());
        assertEquals("manual", body.getValue().getKind());
        assertEquals(Arrays.asList("U2"), body.getValue().getMemberIds());
        assertEquals("支付冒烟集", out.getTitle());
    }

    @Test
    void manageTestModuleDeleteMigratesCasesAndConfirms() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(testCaseService.moduleTree(WS, USER, "P1"))
                .thenReturn(Arrays.asList(moduleNode("M1", "支付", ""), moduleNode("M2", "支付旧", "")));
        TestModuleService modules = mock(TestModuleService.class);
        service.setTestModuleService(modules);
        modelSays("{\"intent\":\"manage_test_module\",\"draft\":{\"reqId\":\"P1\",\"caseModuleAction\":\"delete\","
                + "\"moduleQuery\":\"支付旧\",\"targetQuery\":\"支付\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("删掉支付旧目录，用例迁到支付目录"));
        assertEquals("manage_test_module", chat.getIntent(), missingText(chat));
        assertEquals("M2", chat.getDraft().getCaseModuleNodeId());
        assertEquals("M1", chat.getDraft().getCaseModuleTargetId());
        assertTrue(chat.getMissing().isEmpty());

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(modules).delete(USER, WS, "M2", "M1");
        assertEquals("category", out.getKind());
    }

    @Test
    void manageCaseCommentCreateResolvesCaseAndConfirms() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        TestCasePage page = new TestCasePage();
        page.getItems().add(caseView("C1", "登录页校验", "P1"));
        when(testCaseService.page(eq(WS), eq(USER), any(CaseQuery.class))).thenReturn(page);
        when(testCaseService.get(WS, "C1")).thenReturn(testCase("C1", "P1", "登录页校验"));
        CaseCommentService comments = mock(CaseCommentService.class);
        when(comments.create(eq(USER), eq(WS), eq("C1"), eq("请补充边界场景"), anyList()))
                .thenReturn(new CaseComment());
        service.setCaseCommentService(comments);
        modelSays("{\"intent\":\"manage_case_comment\",\"draft\":{\"reqId\":\"P1\",\"caseCommentAction\":\"create\","
                + "\"caseQuery\":\"登录页校验\",\"content\":\"请补充边界场景\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("在登录页校验用例下评论：请补充边界场景"));
        assertEquals("manage_case_comment", chat.getIntent(), missingText(chat));
        assertEquals("C1", chat.getDraft().getCaseId());
        assertTrue(chat.getMissing().isEmpty());

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(comments).create(eq(USER), eq(WS), eq("C1"), eq("请补充边界场景"), anyList());
        assertEquals("comment", out.getKind());
        assertEquals("C1", out.getCaseId());
    }

    private static CaseModuleNode moduleNode(String id, String name, String parentId) {
        CaseModuleNode n = new CaseModuleNode();
        n.setId(id);
        n.setName(name);
        n.setParentId(parentId);
        return n;
    }

    private static TestPlanView plan(String id, String name, String status, int caseCount) {
        TestPlanView v = new TestPlanView();
        v.setId(id);
        v.setReqId("P1");
        v.setName(name);
        v.setStatus(status);
        v.setCaseCount(caseCount);
        return v;
    }

    // ==================== 对话上传文件转测试用例 ====================

    @Test
    void fileCaseIntentOnlyMatchesExplicitCreateRequests() {
        assertTrue(AiAssistantService.looksLikeFileCaseIntent("把表格里的内容生成为用例"));
        assertTrue(AiAssistantService.looksLikeFileCaseIntent("批量创建测试用例"));
        assertTrue(AiAssistantService.looksLikeFileCaseIntent("把这个excel转成用例"));
        assertTrue(AiAssistantService.looksLikeFileCaseIntent("给这份清单建几条用例"));
        assertFalse(AiAssistantService.looksLikeFileCaseIntent("怎么生成用例？"));
        assertFalse(AiAssistantService.looksLikeFileCaseIntent("支持导入用例吗"));
        assertFalse(AiAssistantService.looksLikeFileCaseIntent("这个表格里写了什么"));
        assertFalse(AiAssistantService.looksLikeFileCaseIntent("用例评审进度怎么样"));
        assertFalse(AiAssistantService.looksLikeFileCaseIntent(null));
    }

    @Test
    void uploadedFileWithCaseIntentReturnsDraftWithoutCallingChatModel() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(capabilityRegistry.resolve(USER, WS, "reqdoc.testcases"))
                .thenReturn(capability("reqdoc.testcases", "生成测试用例", "", true, null));
        AiAssistantAttachmentService attach = mock(AiAssistantAttachmentService.class);
        AiTestCaseService cases = mock(AiTestCaseService.class);
        AiUsageService usage = mock(AiUsageService.class);
        service.setAttachmentService(attach);
        service.setAiTestCaseService(cases);
        service.setUsageService(usage);
        AiAssistantAttachmentService.Parsed parsed = parsedFile("用例表.xlsx", "标题\t步骤\n登录\t成功");
        when(attach.parse(anyList())).thenReturn(Arrays.asList(parsed));
        when(attach.combinedText(anyList())).thenReturn("【用例表.xlsx】\n标题\t步骤\n登录\t成功");
        AiCaseDraft draft = new AiCaseDraft();
        draft.setTitle("导入表格生成用例");
        AiTestCaseResponse gen = new AiTestCaseResponse();
        gen.setSource("file");
        gen.setSourceTitle("用例表.xlsx");
        gen.setCases(Arrays.asList(draft));
        when(cases.generateFromFile(USER, WS, "P1", "用例表.xlsx",
                "【用例表.xlsx】\n标题\t步骤\n登录\t成功")).thenReturn(gen);

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME,
                fileRequest("把用例表里的内容生成为测试用例", "用例表.xlsx"));

        assertEquals("case_draft", res.getIntent());
        assertSame(gen, res.getCaseDraft());
        assertEquals("P1", gen.getReqId(), "未点名项目时取唯一可写项目");
        assertTrue(res.getAnswer().contains("项目甲"));
        assertTrue(res.getAnswer().contains("1 条测试用例草稿"));
        verify(cases).generateFromFile(USER, WS, "P1", "用例表.xlsx",
                "【用例表.xlsx】\n标题\t步骤\n登录\t成功");
        verify(usage).record(eq(WS), eq(AiIntents.REQDOC_TESTCASES), any(), eq(true), anyLong());
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());
    }

    @Test
    void uploadedTableFileUsesDeterministicImportWithoutModelOrUsage() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(capabilityRegistry.resolve(USER, WS, "reqdoc.testcases"))
                .thenReturn(capability("reqdoc.testcases", "生成测试用例", "", true, null));
        AiAssistantAttachmentService attach = mock(AiAssistantAttachmentService.class);
        AiTestCaseService cases = mock(AiTestCaseService.class);
        AiUsageService usage = mock(AiUsageService.class);
        service.setAttachmentService(attach);
        service.setAiTestCaseService(cases);
        service.setUsageService(usage);
        AiAssistantAttachmentService.Parsed parsed = parsedFile("用例表.xlsx", "表格文本摘要");
        parsed.data = "a,b\n1,2".getBytes(java.nio.charset.StandardCharsets.UTF_8);
        when(attach.parse(anyList())).thenReturn(Arrays.asList(parsed));

        AiCaseDraft draft = new AiCaseDraft();
        draft.setTitle("导入的用例");
        draft.setSourceRow(2);
        AiTestCaseResponse gen = new AiTestCaseResponse();
        gen.setSource("file");
        gen.setSourceTitle("用例表.xlsx");
        gen.setImportMode("table");
        gen.setHeaderRow(1);
        gen.setTotalRows(3);
        gen.setSkippedRows(1);
        gen.setIgnoredColumns(Arrays.asList("测试结果", "缺陷ID"));
        gen.setCases(Arrays.asList(draft));
        byte[] data = parsed.data;
        when(cases.importTable(USER, WS, "P1", "用例表.xlsx", "xlsx", data)).thenReturn(gen);

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME,
                fileRequest("把用例表里的内容生成为测试用例", "用例表.xlsx"));

        assertEquals("case_draft", res.getIntent());
        assertSame(gen, res.getCaseDraft());
        assertEquals("P1", gen.getReqId());
        assertEquals("表格解析", res.getSourceLabel());
        assertTrue(res.getAnswer().contains("按表头导入 1 条测试用例草稿"));
        assertTrue(res.getAnswer().contains("跳过 1 行"));
        assertTrue(res.getAnswer().contains("测试结果、缺陷ID"));
        verify(cases).importTable(USER, WS, "P1", "用例表.xlsx", "xlsx", data);
        verify(cases, never()).generateFromFile(anyString(), anyString(), anyString(), anyString(), anyString());
        verify(usage, never()).record(anyString(), anyString(), any(), anyBoolean(), anyLong());
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());
    }

    @Test
    void uploadedFileCaseRouteAsksProjectWhenAmbiguous() {
        member(USER);
        when(requirementService.list(WS, USER))
                .thenReturn(Arrays.asList(project("P1", "项目甲"), project("P2", "项目乙")));
        allow("P1", true, true);
        allow("P2", true, true);
        when(capabilityRegistry.resolve(USER, WS, "reqdoc.testcases"))
                .thenReturn(capability("reqdoc.testcases", "生成测试用例", "", true, null));
        AiAssistantAttachmentService attach = mock(AiAssistantAttachmentService.class);
        AiTestCaseService cases = mock(AiTestCaseService.class);
        service.setAttachmentService(attach);
        service.setAiTestCaseService(cases);
        when(attach.parse(anyList()))
                .thenReturn(Arrays.asList(parsedFile("用例表.xlsx", "标题\t步骤\n登录\t成功")));

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME,
                fileRequest("把这张表生成用例", "用例表.xlsx"));

        assertEquals("answer", res.getIntent());
        assertTrue(res.isDegraded());
        assertNull(res.getCaseDraft());
        assertTrue(res.getAnswer().contains("项目甲"));
        assertTrue(res.getAnswer().contains("项目乙"));
        verify(cases, never()).generateFromFile(anyString(), anyString(), anyString(), anyString(), anyString());
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());
    }

    @Test
    void uploadedFileWithoutCaseIntentIsSentToModelAsData() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(capabilityRegistry.resolve(USER, WS, "reqdoc.testcases"))
                .thenReturn(capability("reqdoc.testcases", "生成测试用例", "", true, null));
        AiAssistantAttachmentService attach = mock(AiAssistantAttachmentService.class);
        AiTestCaseService cases = mock(AiTestCaseService.class);
        service.setAttachmentService(attach);
        service.setAiTestCaseService(cases);
        when(attach.parse(anyList())).thenReturn(Arrays.asList(parsedFile("用例表.xlsx", "标题\t步骤\n登录\t成功")));
        when(attach.promptBlock(anyList())).thenReturn("FILES_BLOCK\n");
        modelSays("{\"intent\":\"answer\",\"answer\":\"表里有两行登录场景\"}");

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME,
                fileRequest("这张表里写了什么", "用例表.xlsx"));

        assertEquals("answer", res.getIntent());
        assertEquals("表里有两行登录场景", res.getAnswer());
        ArgumentCaptor<String> userPrompt = ArgumentCaptor.forClass(String.class);
        verify(client).chat(any(AiConfig.class), anyString(), userPrompt.capture(), anyBoolean(), any());
        assertTrue(userPrompt.getValue().contains("FILES_BLOCK"));
        verify(cases, never()).generateFromFile(anyString(), anyString(), anyString(), anyString(), anyString());
    }

    // ==================== 通用表格语义导入与多轮确认 ====================

    @Test
    void looksLikeTableImportIntentIsStrictAboutQuestions() {
        assertTrue(AiAssistantService.looksLikeTableImportIntent("把这张表转成缺陷"));
        assertTrue(AiAssistantService.looksLikeTableImportIntent("导入到项目里"));
        assertTrue(AiAssistantService.looksLikeTableImportIntent("转成需求"));
        assertTrue(AiAssistantService.looksLikeTableImportIntent("整理成文档"));
        assertFalse(AiAssistantService.looksLikeTableImportIntent("这张表里写了什么"));
        assertFalse(AiAssistantService.looksLikeTableImportIntent("怎么导入缺陷？"));
        assertFalse(AiAssistantService.looksLikeTableImportIntent("支持导入文档吗"));
        assertFalse(AiAssistantService.looksLikeTableImportIntent("分析一下这张表"));
        assertFalse(AiAssistantService.looksLikeTableImportIntent(" "));
        assertFalse(AiAssistantService.looksLikeTableImportIntent(null));
    }

    @Test
    void uploadedNonTemplateDefectTableBuildsSemanticImportDraft() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        useTableImport();
        AiAssistantAttachmentService attach = mock(AiAssistantAttachmentService.class);
        service.setAttachmentService(attach);
        String csv = "事项,说明,严重度,环境\n"
                + "支付失败,点击支付无响应,致命,生产\n"
                + "登录失败,验证码收不到,一般,预发\n";
        when(attach.parse(anyList())).thenReturn(Arrays.asList(csvFile("问题清单.csv", csv)));

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME,
                fileRequest("把这张问题清单导入一下", "问题清单.csv"));

        assertEquals("import_draft", res.getIntent());
        assertTrue(res.getAnswer().contains("按表头语义识别出 2 条缺陷草稿"));
        assertTrue(res.getAnswer().contains("项目甲"));
        assertTrue(res.getAnswer().contains("确认台"));
        assertTrue(res.getAnswer().contains("创建缺陷"));
        assertEquals("表格语义解析", res.getSourceLabel());
        assertNull(res.getPendingImportId());
        AiTableImportResponse draft = res.getImportDraft();
        assertNotNull(draft);
        assertEquals("defect", draft.getTarget());
        assertEquals("P1", draft.getReqId());
        assertEquals(2, draft.getItems().size());
        AiImportItem first = draft.getItems().get(0);
        assertEquals("支付失败", first.getTitle());
        assertEquals("点击支付无响应", first.getDescription());
        assertEquals("blocker", first.getSeverity());
        assertEquals("生产", first.getEnvironment());
        assertEquals("P2", first.getPriority());
        verify(attach).parse(anyList());
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());
    }

    @Test
    void ambiguousTableTargetClarifiesThenResumesWithPendingImportIdWithoutReupload() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        useTableImport();
        AiAssistantAttachmentService attach = mock(AiAssistantAttachmentService.class);
        service.setAttachmentService(attach);
        String csv = "标题,备注,负责人\n"
                + "登录失败,验证码收不到,张三\n"
                + "支付失败,余额不足仍可提交,李四\n";
        when(attach.parse(anyList())).thenReturn(Arrays.asList(csvFile("清单.csv", csv)));

        AiAssistantRequest firstReq = fileRequest("导入这个表格", "清单.csv");
        AiAssistantResponse first = service.chat(USER, WS, WS_NAME, firstReq);

        assertEquals("clarify", first.getIntent());
        assertNotNull(first.getPendingImportId());
        assertNull(first.getImportDraft());
        assertTrue(first.getAnswer().contains("清单.csv"));
        assertTrue(first.getAnswer().contains("标题、备注、负责人"));
        assertEquals("这张表要导入成什么？", first.getQuestion());
        assertEquals(1, first.getMissing().size());
        AiAssistantMissing targetMissing = first.getMissing().get(0);
        assertEquals("importTarget", targetMissing.getField());
        assertEquals("导入目标", targetMissing.getLabel());
        assertEquals(4, targetMissing.getOptions().size());
        List<String> values = new ArrayList<String>();
        for (AiAssistantOption opt : targetMissing.getOptions()) {
            values.add(opt.getValue());
        }
        assertTrue(values.contains("转成缺陷"));
        assertTrue(values.contains("转成需求"));
        assertTrue(values.contains("整理成文档"));
        assertTrue(values.contains("转成测试用例"));
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());

        AiAssistantRequest secondReq = request("转成需求");
        secondReq.setPendingImportId(first.getPendingImportId());
        AiAssistantResponse second = service.chat(USER, WS, WS_NAME, secondReq);

        assertEquals("import_draft", second.getIntent());
        assertNull(second.getPendingImportId());
        AiTableImportResponse draft = second.getImportDraft();
        assertNotNull(draft);
        assertEquals("demand", draft.getTarget());
        assertEquals("P1", draft.getReqId());
        assertEquals(2, draft.getItems().size());
        AiImportItem item = draft.getItems().get(0);
        assertEquals("登录失败", item.getTitle());
        assertEquals("验证码收不到", item.getDescription());
        assertEquals("P2", item.getPriority());
        assertEquals("新功能", item.getItemKind());
        assertTrue(second.getAnswer().contains("创建需求"));
        verify(attach, times(1)).parse(anyList());
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());
    }

    @Test
    void tableImportClarifiesProjectWhenMultipleProjectsThenResumes() {
        member(USER);
        when(requirementService.list(WS, USER))
                .thenReturn(Arrays.asList(project("P1", "项目甲"), project("P2", "项目乙")));
        allow("P1", true, true);
        allow("P2", true, true);
        useTableImport();
        AiAssistantAttachmentService attach = mock(AiAssistantAttachmentService.class);
        service.setAttachmentService(attach);
        String csv = "标题,严重度,复现步骤\n支付失败,严重,点击支付\n";
        when(attach.parse(anyList())).thenReturn(Arrays.asList(csvFile("缺陷.csv", csv)));

        AiAssistantResponse first = service.chat(USER, WS, WS_NAME, fileRequest("转成缺陷", "缺陷.csv"));

        assertEquals("clarify", first.getIntent());
        assertNotNull(first.getPendingImportId());
        assertEquals("要导入到哪个项目？", first.getQuestion());
        assertEquals(1, first.getMissing().size());
        AiAssistantMissing pm = first.getMissing().get(0);
        assertEquals("project", pm.getField());
        assertEquals(2, pm.getOptions().size());
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());

        AiAssistantRequest secondReq = request("导入到项目乙");
        secondReq.setPendingImportId(first.getPendingImportId());
        AiAssistantResponse second = service.chat(USER, WS, WS_NAME, secondReq);

        assertEquals("import_draft", second.getIntent());
        assertNull(second.getPendingImportId());
        AiTableImportResponse draft = second.getImportDraft();
        assertNotNull(draft);
        assertEquals("defect", draft.getTarget());
        assertEquals("P2", draft.getReqId());
        assertEquals(1, draft.getItems().size());
        assertEquals("支付失败", draft.getItems().get(0).getTitle());
        assertEquals("critical", draft.getItems().get(0).getSeverity());
        assertEquals("点击支付", draft.getItems().get(0).getReproduceSteps());
        assertTrue(second.getAnswer().contains("项目乙"));
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());
    }

    @Test
    void tableImportClarifiesTitleColumnWhenNoHeaderThenResumesWithColumnChoice() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        useTableImport();
        AiAssistantAttachmentService attach = mock(AiAssistantAttachmentService.class);
        service.setAttachmentService(attach);
        String csv = "登录失败,验证码收不到\n支付失败,余额不足\n";
        when(attach.parse(anyList())).thenReturn(Arrays.asList(csvFile("无表头.csv", csv)));

        AiAssistantResponse first = service.chat(USER, WS, WS_NAME, fileRequest("导入成缺陷", "无表头.csv"));

        assertEquals("clarify", first.getIntent());
        assertNotNull(first.getPendingImportId());
        assertEquals("哪一列作为标题？", first.getQuestion());
        AiAssistantMissing tm = first.getMissing().get(0);
        assertEquals("titleColumn", tm.getField());
        assertEquals(2, tm.getOptions().size());
        assertEquals("第1列作为标题", tm.getOptions().get(0).getValue());
        assertEquals("第1列", tm.getOptions().get(0).getLabel());
        assertEquals("示例：登录失败", tm.getOptions().get(0).getHint());
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());

        AiAssistantRequest secondReq = request(tm.getOptions().get(0).getValue());
        secondReq.setPendingImportId(first.getPendingImportId());
        AiAssistantResponse second = service.chat(USER, WS, WS_NAME, secondReq);

        assertEquals("import_draft", second.getIntent());
        assertNull(second.getPendingImportId());
        AiTableImportResponse draft = second.getImportDraft();
        assertNotNull(draft);
        assertEquals("defect", draft.getTarget());
        assertEquals(2, draft.getItems().size());
        assertEquals("登录失败", draft.getItems().get(0).getTitle());
        assertEquals("支付失败", draft.getItems().get(1).getTitle());
        assertEquals("major", draft.getItems().get(0).getSeverity());
        assertEquals("P2", draft.getItems().get(0).getPriority());
        assertNull(draft.getHeaderRow());
        verify(attach, times(1)).parse(anyList());
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());
    }

    @Test
    void unknownPendingImportIdReturnsDegradedAnswerWithoutCallingModel() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        useTableImport();
        AiAssistantRequest req = request("转成需求");
        req.setPendingImportId("missing-token");

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME, req);

        assertEquals("answer", res.getIntent());
        assertTrue(res.isDegraded());
        assertNull(res.getImportDraft());
        assertTrue(res.getAnswer().contains("失效或不存在"));
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());
    }

    @Test
    void pendingImportTokenIsScopedToUser() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        useTableImport();
        AiAssistantAttachmentService attach = mock(AiAssistantAttachmentService.class);
        service.setAttachmentService(attach);
        String csv = "标题,备注,负责人\n登录失败,验证码收不到,张三\n";
        when(attach.parse(anyList())).thenReturn(Arrays.asList(csvFile("清单.csv", csv)));
        AiAssistantResponse first = service.chat(USER, WS, WS_NAME, fileRequest("导入这个表格", "清单.csv"));
        assertEquals("clarify", first.getIntent());
        assertNotNull(first.getPendingImportId());

        member("U2");
        when(requirementService.list(WS, "U2")).thenReturn(Arrays.asList(project("P1", "项目甲")));
        AiAssistantRequest req = request("转成需求");
        req.setPendingImportId(first.getPendingImportId());
        AiAssistantResponse res = service.chat("U2", WS, WS_NAME, req);

        assertEquals("answer", res.getIntent());
        assertTrue(res.isDegraded());
        assertTrue(res.getAnswer().contains("不属于当前账号或空间"));
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());
    }

    @Test
    void tableImportInfersCaseTargetAndDelegatesToCaseImportChannel() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(capabilityRegistry.resolve(USER, WS, "reqdoc.testcases"))
                .thenReturn(capability("reqdoc.testcases", "生成测试用例", "", true, null));
        AiAssistantAttachmentService attach = mock(AiAssistantAttachmentService.class);
        AiTestCaseService cases = mock(AiTestCaseService.class);
        service.setAttachmentService(attach);
        service.setAiTestCaseService(cases);
        useTableImport();
        String csv = "用例标题,前置条件,测试步骤,预期结果\n登录成功,已注册账号,输入账号密码,进入首页\n";
        AiAssistantAttachmentService.Parsed parsed = csvFile("用例.csv", csv);
        when(attach.parse(anyList())).thenReturn(Arrays.asList(parsed));
        AiCaseDraft draft = new AiCaseDraft();
        draft.setTitle("登录成功");
        AiTestCaseResponse gen = new AiTestCaseResponse();
        gen.setSource("file");
        gen.setSourceTitle("用例.csv");
        gen.setImportMode("table");
        gen.setCases(Arrays.asList(draft));
        when(cases.importTable(USER, WS, "P1", "用例.csv", "csv", parsed.data)).thenReturn(gen);

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME, fileRequest("导入到项目里", "用例.csv"));

        assertEquals("case_draft", res.getIntent());
        assertSame(gen, res.getCaseDraft());
        assertNull(res.getImportDraft());
        assertNull(res.getPendingImportId());
        verify(cases).importTable(USER, WS, "P1", "用例.csv", "csv", parsed.data);
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());
    }

    @Test
    void tableFileWithoutImportIntentStaysOnModelPath() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        useTableImport();
        AiAssistantAttachmentService attach = mock(AiAssistantAttachmentService.class);
        service.setAttachmentService(attach);
        String csv = "事项,说明,严重度,环境\n支付失败,点击支付无响应,致命,生产\n";
        when(attach.parse(anyList())).thenReturn(Arrays.asList(csvFile("问题清单.csv", csv)));
        when(attach.promptBlock(anyList())).thenReturn("FILES_BLOCK\n");
        modelSays("{\"intent\":\"answer\",\"answer\":\"表里有 1 条支付问题\"}");

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME,
                fileRequest("分析一下这张表", "问题清单.csv"));

        assertEquals("answer", res.getIntent());
        assertEquals("表里有 1 条支付问题", res.getAnswer());
        assertNull(res.getImportDraft());
        verify(client).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());
    }

    @Test
    void defectImportAllowsReadOnlyProjectWithFileDefectCapability() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, false);
        when(projectAccess.can(WS, USER, "P1", AccessPolicyService.CAP_FILE_DEFECT)).thenReturn(true);
        useTableImport();
        AiAssistantAttachmentService attach = mock(AiAssistantAttachmentService.class);
        service.setAttachmentService(attach);
        String csv = "标题,严重度,复现步骤\n支付失败,严重,点击支付\n";
        when(attach.parse(anyList())).thenReturn(Arrays.asList(csvFile("缺陷.csv", csv)));

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME, fileRequest("转成缺陷", "缺陷.csv"));

        assertEquals("import_draft", res.getIntent());
        assertNotNull(res.getImportDraft());
        assertEquals("P1", res.getImportDraft().getReqId());
        assertEquals("defect", res.getImportDraft().getTarget());
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());
    }

    @Test
    void uploadedFileWithCreateDemandIntentBuildsDemandDraftFromModelText() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        AiAssistantAttachmentService attach = mock(AiAssistantAttachmentService.class);
        service.setAttachmentService(attach);
        when(attach.parse(anyList())).thenReturn(Arrays.asList(parsedFile("需求清单.docx", "1. 支持批量导入\n2. 支持导出")));
        when(attach.promptBlock(anyList())).thenReturn("FILES_BLOCK\n");
        modelSays("{\"intent\":\"create_demand\",\"answer\":\"已根据文件整理需求草稿\",\"draft\":{"
                + "\"title\":\"支持批量导入与导出\",\"description\":\"来源文件：需求清单.docx\",\"reqId\":\"P1\","
                + "\"itemKind\":\"功能\",\"priority\":\"P1\",\"acceptText\":\"可批量导入并导出\"}}");

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME,
                fileRequest("根据上传的文件生成一条需求", "需求清单.docx"));

        assertEquals("create_demand", res.getIntent());
        assertNotNull(res.getDraft());
        assertEquals("create_demand", res.getDraft().getAction());
        assertEquals("支持批量导入与导出", res.getDraft().getTitle());
        assertEquals("P1", res.getDraft().getReqId());
        assertEquals("P1", res.getDraft().getPriority());
        assertEquals("可批量导入并导出", res.getDraft().getAcceptText());
        assertNotNull(res.getRequestId(), "草稿应可确认");
        ArgumentCaptor<String> userPrompt = ArgumentCaptor.forClass(String.class);
        verify(client).chat(any(AiConfig.class), anyString(), userPrompt.capture(), anyBoolean(), any());
        assertTrue(userPrompt.getValue().contains("FILES_BLOCK"));
    }

    @Test
    void uploadedFileWithCreateDocIntentFillsDocBodyAndSourceFromFile() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        AiAssistantAttachmentService attach = mock(AiAssistantAttachmentService.class);
        service.setAttachmentService(attach);
        AiAssistantAttachmentService.Parsed file = parsedFile("支付说明.md", "# 支付回调\n步骤一");
        when(attach.parse(anyList())).thenReturn(Arrays.asList(file));
        when(attach.promptBlock(anyList())).thenReturn("FILES_BLOCK\n");
        when(attach.docBody(anyList())).thenReturn("# 支付回调\n步骤一");
        when(attach.sourceFilesJson(anyList()))
                .thenReturn("[{\"name\":\"支付说明.md\",\"ext\":\"md\",\"chars\":10,\"truncated\":false}]");
        when(attach.docTitleHint(anyList())).thenReturn("支付说明");
        modelSays("{\"intent\":\"create_doc\",\"answer\":\"已整理文档草稿\",\"draft\":{"
                + "\"title\":\"支付回调说明\",\"reqId\":\"P1\",\"docType\":\"technical\",\"visibility\":\"team\"}}");

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME,
                fileRequest("把上传的文件整理成一篇文档", "支付说明.md"));

        assertEquals("create_doc", res.getIntent());
        assertNotNull(res.getDraft());
        assertEquals("create_doc", res.getDraft().getAction());
        assertEquals("支付回调说明", res.getDraft().getTitle());
        assertEquals("P1", res.getDraft().getReqId());
        assertEquals("team", res.getDraft().getDocVisibility());
        assertEquals("technical", res.getDraft().getDocType());
        assertEquals("# 支付回调\n步骤一", res.getDraft().getContent(), "正文直接来自文件，不依赖模型转写");
        assertEquals("markdown", res.getDraft().getDocFormat());
        assertEquals(AiAssistantAttachmentService.SOURCE_AI_FILE, res.getDraft().getDocSourceKind());
        assertTrue(res.getDraft().getDocSourceFiles().contains("支付说明.md"));
        assertEquals(Integer.valueOf(1), res.getDraft().getDocSourceFileCount());
        ArgumentCaptor<String> userPrompt = ArgumentCaptor.forClass(String.class);
        verify(client).chat(any(AiConfig.class), anyString(), userPrompt.capture(), anyBoolean(), any());
        assertTrue(userPrompt.getValue().contains("FILES_BLOCK"));

        when(docService.create(eq(USER), eq(WS), any(ReqDocSaveRequest.class))).thenAnswer(inv -> {
            ReqDocSaveRequest save = inv.getArgument(2);
            RequirementDoc created = doc("D9", save.getReqId(), save.getTitle(), null, 0);
            created.setContent(save.getContent());
            created.setFormat(save.getFormat());
            created.setSourceKind(save.getSourceKind());
            created.setSourceFiles(save.getSourceFiles());
            return created;
        });
        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(res.getRequestId()));
        ArgumentCaptor<ReqDocSaveRequest> save = ArgumentCaptor.forClass(ReqDocSaveRequest.class);
        verify(docService).create(eq(USER), eq(WS), save.capture());
        assertEquals("# 支付回调\n步骤一", save.getValue().getContent());
        assertEquals("markdown", save.getValue().getFormat());
        assertEquals(AiAssistantAttachmentService.SOURCE_AI_FILE, save.getValue().getSourceKind());
        assertTrue(save.getValue().getSourceFiles().contains("支付说明.md"));
        assertEquals("D9", out.getDocId());
        assertTrue(out.getMessage().contains("生成文档"));
        assertTrue(out.getMessage().contains("来源"));
    }

    @Test
    void uploadedFileWithUpdateDocBodyIntentWritesFileBodyAndSource() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        RequirementDoc target = doc("D1", "P1", "支付回调", null, 10);
        target.setFormat("markdown");
        target.setContent("旧正文");
        when(docService.getVisible(WS, USER, "D1")).thenReturn(target);
        when(docService.update(eq(USER), eq(WS), eq("D1"), any(ReqDocSaveRequest.class))).thenReturn(target);
        searchReturnsDoc("D1", "支付回调");
        AiAssistantAttachmentService attach = mock(AiAssistantAttachmentService.class);
        service.setAttachmentService(attach);
        when(attach.parse(anyList())).thenReturn(Arrays.asList(parsedFile("新说明.md", "新增内容")));
        when(attach.promptBlock(anyList())).thenReturn("FILES_BLOCK\n");
        when(attach.docBody(anyList())).thenReturn("新增内容");
        when(attach.sourceFilesJson(anyList()))
                .thenReturn("[{\"name\":\"新说明.md\",\"ext\":\"md\",\"chars\":4,\"truncated\":false}]");
        modelSays("{\"intent\":\"update_doc_body\",\"draft\":{\"docQuery\":\"支付回调\",\"mode\":\"append\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME,
                fileRequest("把上传的文件追加到支付回调文档", "新说明.md"));
        assertEquals("update_doc_body", chat.getIntent(), missingText(chat));
        assertEquals("D1", chat.getDraft().getDocId());
        assertEquals("新增内容", chat.getDraft().getContent());
        assertEquals(AiAssistantAttachmentService.SOURCE_AI_FILE, chat.getDraft().getDocSourceKind());
        assertTrue(chat.getMissing().isEmpty());

        AiAssistantConfirmRequest confirm = confirmOf(chat.getRequestId());
        confirm.setContent("别的内容");
        service.confirm(USER, WS, confirm);
        ArgumentCaptor<ReqDocSaveRequest> save = ArgumentCaptor.forClass(ReqDocSaveRequest.class);
        verify(docService).update(eq(USER), eq(WS), eq("D1"), save.capture());
        assertEquals("旧正文\n\n新增内容", save.getValue().getContent(), "文件来源正文优先于请求里另填的内容");
        assertEquals(AiAssistantAttachmentService.SOURCE_AI_FILE, save.getValue().getSourceKind());
        assertTrue(save.getValue().getSourceFiles().contains("新说明.md"));
    }

    // ==================== create_demand_tasks：需求缺口候选补齐工作项 ====================

    @Test
    void createDemandTasksDraftBuildsPerRowItemsWithDisabledReasons() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(
                project("P1", "项目甲"), project("P2", "只读项目")));
        allow("P1", true, true);
        allow("P2", true, false);
        Demand d1 = demand("D1", "P1", "plan", 0L);
        d1.setTitle("登录埋点");
        d1.setPriority("P0");
        d1.setTaskCount(0);
        d1.setCaseCount(0);
        d1.setDeliveryStage("无工作项、无用例");
        d1.setPlannedStart(LocalDate.of(2026, 12, 10));
        d1.setPlannedEnd(LocalDate.of(2026, 12, 20));
        Demand d2 = demand("D2", "P1", "pass", 1L);
        d2.setTitle("导出报表");
        d2.setTaskCount(1);
        Demand d3 = demand("D3", "P1", "done", 2L);
        d3.setTitle("已完成需求");
        d3.setTaskCount(0);
        Demand d4 = demand("D4", "P2", "review", 3L);
        d4.setTitle("只读项目需求");
        d4.setTaskCount(0);
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(d1);
        when(demandService.getVisible(WS, USER, "D2")).thenReturn(d2);
        when(demandService.getVisible(WS, USER, "D3")).thenReturn(d3);
        when(demandService.getVisible(WS, USER, "D4")).thenReturn(d4);

        AiAssistantResponse res = service.demandTasksDraft(USER, WS,
                Arrays.asList("D1", "D2", "D3", "D4", "D1"), null);

        assertEquals("create_demand_tasks", res.getIntent());
        assertTrue(res.isDegraded());
        assertNotNull(res.getRequestId());
        AiAssistantDraft draft = res.getDraft();
        assertNotNull(draft);
        assertEquals("create_demand_tasks", draft.getAction());
        assertEquals("为缺口需求新建工作项", draft.getActionName());
        assertEquals(4, draft.getDemandTaskTotal());
        List<AiAssistantDemandTaskItem> items = draft.getDemandTaskItems();
        assertEquals(4, items.size(), "重复 demandId 去重");

        AiAssistantDemandTaskItem first = items.get(0);
        assertEquals("D1", first.getDemandId());
        assertEquals("登录埋点", first.getDemandTitle());
        assertEquals("实现：登录埋点", first.getTitle());
        assertEquals("P1", first.getReqId());
        assertEquals("项目甲", first.getProjectName());
        assertEquals("已排期", first.getStatusName());
        assertEquals(Boolean.TRUE, first.getSelected());
        assertNull(first.getDisabledReason());
        assertTrue(first.getGaps().contains("无工作项"));
        assertEquals("2026-12-10", first.getPlannedStart());
        assertEquals("2026-12-20", first.getPlannedEnd());

        assertEquals("已有工作项", items.get(1).getDisabledReason());
        assertEquals(Boolean.FALSE, items.get(1).getSelected());
        assertEquals("需求已完成，不能新建工作项", items.get(2).getDisabledReason());
        assertEquals("所在项目只读或不可写", items.get(3).getDisabledReason());
        assertEquals(Boolean.FALSE, items.get(3).getSelected());
    }

    @Test
    void createDemandTasksDraftRejectsInvalidSelectionsAndAllDisabled() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);

        AppException empty = assertThrows(AppException.class,
                () -> service.demandTasksDraft(USER, WS, new ArrayList<String>(), null));
        assertEquals(400, empty.getCode());
        assertTrue(empty.getMessage().contains("请先选择"));

        List<String> tooMany = new ArrayList<String>();
        for (int i = 1; i <= 21; i++) {
            tooMany.add("D" + i);
        }
        AppException over = assertThrows(AppException.class,
                () -> service.demandTasksDraft(USER, WS, tooMany, null));
        assertEquals(400, over.getCode());
        assertTrue(over.getMessage().contains("20"));

        Demand closed = demand("D1", "P1", "closed", 0L);
        closed.setTitle("已关闭需求");
        closed.setTaskCount(0);
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(closed);
        AiAssistantResponse res = service.demandTasksDraft(USER, WS, Arrays.asList("D1"), null);
        assertEquals("answer", res.getIntent());
        assertTrue(res.getAnswer().contains("选中的需求当前都不能新建工作项"));
        assertTrue(res.getLinks().stream().anyMatch(l -> "#/demands".equals(l.getHref())));
        assertNull(res.getRequestId());

        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P2", "只读项目")));
        allow("P2", true, false);
        AiAssistantResponse noWritable = service.demandTasksDraft(USER, WS, Arrays.asList("D1"), null);
        assertEquals("answer", noWritable.getIntent());
        assertTrue(noWritable.getAnswer().contains("没有可写的项目"));
        assertNull(noWritable.getRequestId());
    }

    @Test
    void demandTasksFollowUpUsesGapSnapshotIndexesWithoutModel() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(insightService.lastDemandGaps(USER, WS)).thenReturn(Arrays.asList(
                gap("D1", "登录埋点", true, null),
                gap("D2", "导出报表", false, "已有工作项"),
                gap("D3", "权限改造", true, null)));
        Demand d1 = demand("D1", "P1", "plan", 0L);
        d1.setTitle("登录埋点");
        d1.setTaskCount(0);
        Demand d3 = demand("D3", "P1", "plan", 1L);
        d3.setTitle("权限改造");
        d3.setTaskCount(0);
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(d1);
        when(demandService.getVisible(WS, USER, "D3")).thenReturn(d3);

        AiAssistantResponse indexed = service.chat(USER, WS, WS_NAME, request("给第 1、3 条建工作项"));

        assertEquals("create_demand_tasks", indexed.getIntent());
        assertTrue(indexed.isDegraded());
        assertNotNull(indexed.getRequestId());
        assertEquals(2, indexed.getDraft().getDemandTaskItems().size());
        assertEquals("D1", indexed.getDraft().getDemandTaskItems().get(0).getDemandId());
        assertEquals("实现：登录埋点", indexed.getDraft().getDemandTaskItems().get(0).getTitle());
        assertEquals("D3", indexed.getDraft().getDemandTaskItems().get(1).getDemandId());
        verifyNoInteractions(client);

        AiAssistantResponse all = service.chat(USER, WS, WS_NAME, request("全部补齐"));

        assertEquals("create_demand_tasks", all.getIntent());
        assertEquals(2, all.getDraft().getDemandTaskItems().size(), "已有工作项的候选不参与全部补齐");
        verifyNoInteractions(client);
    }

    @Test
    void demandTasksFollowUpOverLimitAsksToNarrow() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        List<AiAssistantDemandGap> rows = new ArrayList<AiAssistantDemandGap>();
        for (int i = 1; i <= 21; i++) {
            rows.add(gap("D" + i, "需求" + i, true, null));
        }
        when(insightService.lastDemandGaps(USER, WS)).thenReturn(rows);

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME, request("全部补齐"));

        assertEquals("answer", res.getIntent());
        assertTrue(res.isDegraded());
        assertTrue(res.getAnswer().contains("21 条"));
        assertTrue(res.getAnswer().contains("单次最多为 20 条"));
        assertNull(res.getRequestId());
        verifyNoInteractions(client);
    }

    @Test
    void demandGapReadQuestionIsNotHijackedByFollowUp() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(insightService.lastDemandGaps(USER, WS)).thenReturn(Arrays.asList(gap("D1", "登录埋点", true, null)));
        when(insightService.detect(eq("哪些需求还缺少工作项"), isNull())).thenReturn("demand_gaps");
        AiAssistantResponse read = new AiAssistantResponse();
        read.setIntent("query");
        read.setQueryType("demand_gaps");
        when(insightService.run(eq("demand_gaps"), eq(USER), eq(WS), isNull(),
                eq("哪些需求还缺少工作项"), isNull())).thenReturn(read);

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME, request("哪些需求还缺少工作项"));

        assertEquals("query", res.getIntent());
        verify(insightService).run(eq("demand_gaps"), eq(USER), eq(WS), isNull(),
                eq("哪些需求还缺少工作项"), isNull());
        verifyNoInteractions(client);
    }

    @Test
    void modelCreateDemandTasksIntentBuildsDraftByDemandIds() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Demand d1 = demand("D1", "P1", "plan", 0L);
        d1.setTitle("登录埋点");
        d1.setTaskCount(0);
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(d1);
        modelSays("{\"intent\":\"create_demand_tasks\",\"draft\":{\"demandIds\":[\"D1\"]}}");

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME, request("把这两条缺工作项的需求各建一个工作项"));

        assertEquals("create_demand_tasks", res.getIntent());
        assertNotNull(res.getRequestId());
        assertEquals("实现：登录埋点", res.getDraft().getDemandTaskItems().get(0).getTitle());
        ArgumentCaptor<String> sys = ArgumentCaptor.forClass(String.class);
        verify(client).chat(any(AiConfig.class), sys.capture(), anyString(), anyBoolean(), any());
        assertTrue(sys.getValue().contains("create_demand_tasks"));
    }

    @Test
    void confirmCreateDemandTasksRevalidatesPerRowAndReportsPartialFailure() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        assignableMembers();
        when(projectAccess.canView(WS, "U3", "P1")).thenReturn(true);
        Demand d1 = demand("D1", "P1", "plan", 0L);
        d1.setTitle("登录埋点");
        d1.setPriority("P0");
        d1.setTaskCount(0);
        d1.setPlannedStart(LocalDate.of(2026, 12, 10));
        d1.setPlannedEnd(LocalDate.of(2026, 12, 20));
        Demand d2 = demand("D2", "P1", "pass", 1L);
        d2.setTitle("导出报表");
        d2.setTaskCount(0);
        Demand d3 = demand("D3", "P1", "review", 2L);
        d3.setTitle("权限改造");
        d3.setPriority("P1");
        d3.setTaskCount(0);
        d3.setExpectDate(LocalDate.of(2026, 12, 25));
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(d1);
        when(demandService.getVisible(WS, USER, "D2")).thenReturn(d2);
        when(demandService.getVisible(WS, USER, "D3")).thenReturn(d3);

        AiAssistantResponse draft = service.demandTasksDraft(USER, WS,
                Arrays.asList("D1", "D2", "D3"), "张三");
        assertEquals("create_demand_tasks", draft.getIntent());
        assertEquals("U2", draft.getDraft().getOwnerUserId());
        AiAssistantConfirmRequest confirm = confirmOf(draft.getRequestId());
        confirm.setOwnerUserId("U3");
        AiAssistantDemandTaskItem i1 = new AiAssistantDemandTaskItem();
        i1.setDemandId("D1");
        i1.setTitle("");
        i1.setSelected(true);
        AiAssistantDemandTaskItem i2 = new AiAssistantDemandTaskItem();
        i2.setDemandId("D2");
        i2.setTitle("导出报表工作项");
        i2.setSelected(true);
        AiAssistantDemandTaskItem i3 = new AiAssistantDemandTaskItem();
        i3.setDemandId("D3");
        i3.setTitle("自定义权限改造");
        i3.setSelected(true);
        confirm.setDemandTasks(Arrays.asList(i1, i2, i3));

        /* 草稿生成后 D2 被补了工作项：确认时必须逐条复核并只跳过这一条 */
        d2.setTaskCount(1);
        AiAssistantPreview preview = service.preview(USER, WS, confirm);
        assertEquals(2, preview.getChanges().size());
        assertTrue(preview.getWarnings().stream().anyMatch(w -> w.contains("已有工作项")));

        final int[] seq = new int[] { 1 };
        when(taskService.create(eq(USER), eq(WS), any(TaskSaveRequest.class))).thenAnswer(invocation -> {
            TaskSaveRequest save = invocation.getArgument(2);
            Task created = task("K" + seq[0]++, WS, "backlog");
            created.setTitle(save.getTitle());
            created.setReqId(save.getReqId());
            return created;
        });
        when(taskQuery.forDeepLink(USER, "K1")).thenReturn(task("K1", WS, "backlog"));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirm);

        assertEquals("task", out.getKind());
        assertEquals(2, out.getItems().size());
        assertEquals("K1", out.getTaskId());
        assertEquals("#/board?task=K1", out.getHref());
        assertEquals("共新建 2 个工作项", out.getTitle());
        assertTrue(out.getMessage().contains("已为 2 条需求新建工作项"), out.getMessage());
        assertTrue(out.getMessage().contains("1 条未新建"), out.getMessage());
        assertTrue(out.getMessage().contains("已有工作项"), out.getMessage());
        assertEquals("D1", out.getItems().get(0).getDemandId());
        assertEquals("K1", out.getItems().get(0).getTaskId());
        assertEquals("D3", out.getItems().get(1).getDemandId());
        assertEquals("K2", out.getItems().get(1).getTaskId());
        assertEquals(Boolean.TRUE, out.getVerified());

        ArgumentCaptor<TaskSaveRequest> saves = ArgumentCaptor.forClass(TaskSaveRequest.class);
        verify(taskService, times(2)).create(eq(USER), eq(WS), saves.capture());
        TaskSaveRequest s1 = saves.getAllValues().get(0);
        assertEquals("实现：登录埋点", s1.getTitle());
        assertEquals("task", s1.getItemType());
        assertEquals("P1", s1.getReqId());
        assertEquals("D1", s1.getDemandId());
        assertEquals("P0", s1.getPriority());
        assertEquals("backlog", s1.getBoardColumn());
        assertEquals("U3", s1.getOwnerUserId());
        assertEquals("李四", s1.getOwner());
        assertEquals(LocalDate.of(2026, 12, 10), s1.getStartDate());
        assertEquals(LocalDate.of(2026, 12, 20), s1.getDueDate());
        TaskSaveRequest s3 = saves.getAllValues().get(1);
        assertEquals("自定义权限改造", s3.getTitle());
        assertEquals("D3", s3.getDemandId());
        assertEquals("P1", s3.getPriority());
        assertEquals(LocalDate.of(2026, 12, 25), s3.getDueDate());

        /* 重复确认只返回首次结果，不重复写库 */
        AiAssistantConfirmResponse again = service.confirm(USER, WS, confirm);
        assertEquals("K1", again.getTaskId());
        verify(taskService, times(2)).create(eq(USER), eq(WS), any(TaskSaveRequest.class));
    }

    @Test
    void createDemandTasksDraftPrefillsRecommendedOwners() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        assignableMembers();
        Demand d1 = demand("D1", "P1", "plan", 0L);
        d1.setTitle("登录埋点");
        d1.setTaskCount(0);
        Demand d2 = demand("D2", "P1", "plan", 1L);
        d2.setTitle("导出报表");
        d2.setTaskCount(0);
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(d1);
        when(demandService.getVisible(WS, USER, "D2")).thenReturn(d2);
        Map<String, AiAssistantDemandAssignCandidate> recs = new HashMap<String, AiAssistantDemandAssignCandidate>();
        AiAssistantDemandAssignCandidate rec = new AiAssistantDemandAssignCandidate();
        rec.setUserId("U2");
        rec.setName("张三");
        rec.setSource("demand_reviewer");
        rec.setConfidence(0.85);
        rec.setReason("当前需求的评审人");
        recs.put("D1", rec);
        when(insightService.recommendDemandOwners(eq(WS), eq(USER), anyList())).thenReturn(recs);

        AiAssistantResponse res = service.demandTasksDraft(USER, WS, Arrays.asList("D1", "D2"), null);

        assertEquals("create_demand_tasks", res.getIntent());
        AiAssistantDemandTaskItem first = res.getDraft().getDemandTaskItems().get(0);
        assertEquals("U2", first.getOwnerUserId(), "推荐负责人预填到对应行");
        assertEquals("张三", first.getOwnerName());
        assertEquals("当前需求的评审人", first.getOwnerReason());
        AiAssistantDemandTaskItem second = res.getDraft().getDemandTaskItems().get(1);
        assertNull(second.getOwnerUserId(), "无推荐的行保持未指定");
        assertNull(second.getOwnerReason());

        /* 显式指定统一负责人时，每行都预填该负责人且不显示推荐依据 */
        AiAssistantResponse explicit = service.demandTasksDraft(USER, WS, Arrays.asList("D1", "D2"), "张三");
        assertEquals("U2", explicit.getDraft().getOwnerUserId());
        for (AiAssistantDemandTaskItem it : explicit.getDraft().getDemandTaskItems()) {
            assertEquals("U2", it.getOwnerUserId());
            assertEquals("张三", it.getOwnerName());
            assertNull(it.getOwnerReason());
        }
    }

    @Test
    void confirmCreateDemandTasksUsesPerRowOwnersAndValidatesEachRow() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(userMapper.selectWorkspaceAssignable(WS)).thenReturn(Arrays.asList(
                user("U2", "zhangsan", "张三"), user("U3", "lisi", "李四"), user("U4", "wangwu", "王五")));
        when(projectAccess.canView(WS, "U2", "P1")).thenReturn(true);
        when(projectAccess.canView(WS, "U3", "P1")).thenReturn(true);
        when(projectAccess.canView(WS, "U4", "P1")).thenReturn(false);
        Demand d1 = demand("D1", "P1", "plan", 0L);
        d1.setTitle("登录埋点");
        d1.setTaskCount(0);
        Demand d2 = demand("D2", "P1", "plan", 1L);
        d2.setTitle("导出报表");
        d2.setTaskCount(0);
        Demand d3 = demand("D3", "P1", "plan", 2L);
        d3.setTitle("权限改造");
        d3.setTaskCount(0);
        Demand d4 = demand("D4", "P1", "plan", 3L);
        d4.setTitle("通知中心");
        d4.setTaskCount(0);
        when(demandService.getVisible(WS, USER, "D1")).thenReturn(d1);
        when(demandService.getVisible(WS, USER, "D2")).thenReturn(d2);
        when(demandService.getVisible(WS, USER, "D3")).thenReturn(d3);
        when(demandService.getVisible(WS, USER, "D4")).thenReturn(d4);
        when(insightService.recommendDemandOwners(eq(WS), eq(USER), anyList()))
                .thenReturn(new HashMap<String, AiAssistantDemandAssignCandidate>());

        AiAssistantResponse draft = service.demandTasksDraft(USER, WS,
                Arrays.asList("D1", "D2", "D3", "D4"), null);

        AiAssistantConfirmRequest confirm = confirmOf(draft.getRequestId());
        AiAssistantDemandTaskItem i1 = new AiAssistantDemandTaskItem();
        i1.setDemandId("D1");
        i1.setTitle("实现：登录埋点");
        i1.setSelected(true);
        i1.setOwnerUserId("U2");
        AiAssistantDemandTaskItem i2 = new AiAssistantDemandTaskItem();
        i2.setDemandId("D2");
        i2.setTitle("实现：导出报表");
        i2.setSelected(true);
        i2.setOwnerUserId("UX");
        AiAssistantDemandTaskItem i3 = new AiAssistantDemandTaskItem();
        i3.setDemandId("D3");
        i3.setTitle("实现：权限改造");
        i3.setSelected(true);
        i3.setOwnerUserId("U4");
        AiAssistantDemandTaskItem i4 = new AiAssistantDemandTaskItem();
        i4.setDemandId("D4");
        i4.setTitle("不建也不报错");
        i4.setSelected(true);
        i4.setOwnerUserId("");
        confirm.setDemandTasks(Arrays.asList(i1, i2, i3, i4));

        AiAssistantPreview preview = service.preview(USER, WS, confirm);
        assertEquals(2, preview.getChanges().size());
        assertTrue(preview.getChanges().stream().anyMatch(c -> c.getAfter() != null
                && c.getAfter().contains("负责人：张三")));

        final int[] seq = new int[] { 1 };
        when(taskService.create(eq(USER), eq(WS), any(TaskSaveRequest.class))).thenAnswer(invocation -> {
            TaskSaveRequest save = invocation.getArgument(2);
            Task created = task("K" + seq[0]++, WS, "backlog");
            created.setTitle(save.getTitle());
            created.setReqId(save.getReqId());
            return created;
        });
        when(taskQuery.forDeepLink(USER, "K1")).thenReturn(task("K1", WS, "backlog"));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirm);

        assertEquals(2, out.getItems().size());
        assertTrue(out.getMessage().contains("2 条未新建"), out.getMessage());
        assertTrue(out.getMessage().contains("负责人不属于当前空间或已停用"), out.getMessage());
        assertTrue(out.getMessage().contains("负责人对项目没有访问权限"), out.getMessage());
        ArgumentCaptor<TaskSaveRequest> saves = ArgumentCaptor.forClass(TaskSaveRequest.class);
        verify(taskService, times(2)).create(eq(USER), eq(WS), saves.capture());
        TaskSaveRequest s1 = saves.getAllValues().get(0);
        assertEquals("D1", s1.getDemandId());
        assertEquals("U2", s1.getOwnerUserId());
        assertEquals("张三", s1.getOwner());
        TaskSaveRequest s4 = saves.getAllValues().get(1);
        assertEquals("D4", s4.getDemandId());
        assertNull(s4.getOwnerUserId());
        assertNull(s4.getOwner());
    }

    private static AiAssistantDemandGap gap(String id, String title, boolean canCreate, String disabledReason) {
        AiAssistantDemandGap g = new AiAssistantDemandGap();
        g.setDemandId(id);
        g.setTitle(title);
        g.setCanCreateTask(canCreate);
        g.setDisabledReason(disabledReason);
        return g;
    }

    private static AiAssistantRequest fileRequest(String message, String fileName) {
        AiAssistantRequest req = request(message);
        AiAssistantAttachment att = new AiAssistantAttachment();
        att.setName(fileName);
        att.setData("ZGF0YQ==");
        req.getMessages().get(0).setAttachments(Arrays.asList(att));
        return req;
    }

    private static AiAssistantAttachmentService.Parsed parsedFile(String name, String text) {
        AiAssistantAttachmentService.Parsed p = new AiAssistantAttachmentService.Parsed();
        p.name = name;
        p.ext = "xlsx";
        p.chars = text.length();
        p.text = text;
        return p;
    }

    private static AiAssistantAttachmentService.Parsed csvFile(String name, String csv) {
        AiAssistantAttachmentService.Parsed p = parsedFile(name, csv);
        p.ext = "csv";
        p.data = csv.getBytes(java.nio.charset.StandardCharsets.UTF_8);
        return p;
    }

    private void useTableImport() {
        service.setTableImportService(new AiTableImportService(taskService, demandService, docService,
                mock(CategoryMapper.class)));
    }

    private void modelSays(String json) {
        when(configService.resolve(USER, WS)).thenReturn(config());
        when(client.chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any())).thenReturn(reply(json));
    }

    private void searchReturns(Demand... items) {
        DemandPage page = new DemandPage();
        page.getItems().addAll(Arrays.asList(items));
        when(demandService.page(eq(WS), eq(USER), any(DemandQuery.class))).thenReturn(page);
    }

    private void taskSearchReturns(Task... items) {
        TaskListResponse resp = new TaskListResponse();
        resp.getItems().addAll(Arrays.asList(items));
        when(taskQuery.list(eq(WS), eq(USER), any(BoardQuery.class), eq("updated"), anyInt(), anyInt(), eq(true)))
                .thenReturn(resp);
    }

    private static AiAssistantConfirmRequest confirmOf(String requestId) {
        assertNotNull(requestId);
        AiAssistantConfirmRequest c = new AiAssistantConfirmRequest();
        c.setRequestId(requestId);
        return c;
    }

    private static String missingText(AiAssistantResponse res) {
        StringBuilder sb = new StringBuilder("missing=");
        if (res.getMissing() != null) {
            for (AiAssistantMissing m : res.getMissing()) {
                sb.append(m.getField()).append('[').append(m.getLabel()).append("] ");
            }
        }
        sb.append("draft=").append(res.getDraft());
        return sb.toString();
    }

    private static Demand demand(String id, String reqId, String status, Long revision) {
        Demand d = new Demand();
        d.setId(id);
        d.setWorkspaceId(WS);
        d.setReqId(reqId);
        d.setStatus(status);
        d.setRevision(revision);
        d.setTitle("需求 " + id);
        return d;
    }

    private static Task task(String id, String workspaceId, String column) {
        Task t = new Task();
        t.setId(id);
        t.setWorkspaceId(workspaceId);
        t.setReqId("P1");
        t.setBoardColumn(column);
        t.setTitle("登录页改版");
        return t;
    }

    private static RequirementDoc doc(String id, String reqId, String title, String parentId, Integer sortOrder) {
        RequirementDoc d = new RequirementDoc();
        d.setId(id);
        d.setWorkspaceId(WS);
        d.setReqId(reqId);
        d.setTitle(title);
        d.setParentId(parentId);
        d.setSortOrder(sortOrder);
        return d;
    }

    private static TestCase testCase(String id, String reqId, String title) {
        TestCase c = new TestCase();
        c.setId(id);
        c.setWorkspaceId(WS);
        c.setReqId(reqId);
        c.setTitle(title);
        return c;
    }

    private static ProjectVersion version(String id, String reqId, String name, String status, Long revision) {
        ProjectVersion v = new ProjectVersion();
        v.setId(id);
        v.setWorkspaceId(WS);
        v.setReqId(reqId);
        v.setName(name);
        v.setStatus(status);
        v.setRevision(revision);
        return v;
    }

    private static List<String> values(List<AiAssistantOption> options) {
        List<String> out = new ArrayList<String>();
        for (AiAssistantOption o : options) {
            out.add(o.getValue());
        }
        return out;
    }

    @Test
    void streamFailureAfterPartialDoesNotRetryNonStream() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(configService.resolve(USER, WS)).thenReturn(config());
        final List<String> partials = new ArrayList<String>();
        when(client.chatStream(any(AiConfig.class), anyString(), anyString(), any(), any(Consumer.class)))
                .thenAnswer(invocation -> {
                    Consumer<String> consumer = invocation.getArgument(4);
                    consumer.accept("{\"intent\":\"answer\",\"answer\":\"正在整理");
                    throw new AppException(502, "客户端已断开");
                });

        assertThrows(AppException.class, () -> service.chat(USER, WS, WS_NAME,
                request("帮我总结一下这个版本的进展"), new Consumer<String>() {
                    @Override
                    public void accept(String text) {
                        partials.add(text);
                    }
                }));

        assertEquals(Arrays.asList("正在整理"), partials);
        verify(client, never()).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());
    }

    @Test
    void streamFailureBeforeAnyDeltaFallsBackToNonStream() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(configService.resolve(USER, WS)).thenReturn(config());
        when(client.chatStream(any(AiConfig.class), anyString(), anyString(), any(), any(Consumer.class)))
                .thenThrow(new AppException(400, "stream 不被支持"));
        when(client.chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any()))
                .thenReturn(reply("{\"intent\":\"answer\",\"answer\":\"整段回答\"}"));

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME,
                request("帮我总结一下这个版本的进展"), new Consumer<String>() {
                    @Override
                    public void accept(String text) {
                        /* 无需断言增量 */
                    }
                });

        assertEquals("整段回答", res.getAnswer());
        verify(client).chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any());
    }

    private String createDraft() {
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(configService.resolve(USER, WS)).thenReturn(config());
        when(client.chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any()))
                .thenReturn(reply("{\"intent\":\"create_task\",\"answer\":\"整理好了\","
                        + "\"draft\":{\"title\":\"登录页改版上线\",\"itemType\":\"task\",\"reqId\":\"P1\"}}"));
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("帮我建一个登录页改版任务"));
        assertNotNull(chat.getRequestId());
        return chat.getRequestId();
    }

    @Test
    void runTestCaseDraftCarriesStepsAndConfirmSendsStepResults() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(configService.resolve(USER, WS)).thenReturn(config());
        TestCase c = new TestCase();
        c.setId("C1");
        c.setWorkspaceId(WS);
        c.setReqId("P1");
        c.setTitle("支付回调幂等");
        c.setSteps("[{\"action\":\"打开回调页\",\"expected\":\"显示订单\"},"
                + "{\"action\":\"重复发送回调\",\"expected\":\"只入账一次\"}]");
        when(testCaseService.get(WS, "C1")).thenReturn(c);
        when(client.chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any()))
                .thenReturn(reply("{\"intent\":\"run_test_case\",\"answer\":\"整理好了\","
                        + "\"draft\":{\"caseId\":\"C1\",\"runStatus\":\"failed\"}}"));

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把支付回调幂等用例记为失败"));
        assertEquals("run_test_case", chat.getIntent());
        assertEquals(2, chat.getDraft().getRunSteps().size(), "草稿要带上用例步骤供逐步勾选");
        assertEquals("打开回调页", chat.getDraft().getRunSteps().get(0).get("action"));

        TestCaseRun saved = new TestCaseRun();
        saved.setId("R1");
        saved.setStatus("failed");
        when(testCaseService.run(eq(USER), eq(WS), eq("C1"), any(CaseRunRequest.class))).thenReturn(saved);

        AiAssistantConfirmRequest confirm = new AiAssistantConfirmRequest();
        confirm.setRequestId(chat.getRequestId());
        CaseRunStepResult step1 = new CaseRunStepResult();
        step1.setIdx(1);
        step1.setStatus("passed");
        CaseRunStepResult step2 = new CaseRunStepResult();
        step2.setIdx(2);
        step2.setStatus("failed");
        step2.setNote("重复入账");
        confirm.setStepResults(Arrays.asList(step1, step2));
        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirm);

        ArgumentCaptor<CaseRunRequest> captor = ArgumentCaptor.forClass(CaseRunRequest.class);
        verify(testCaseService).run(eq(USER), eq(WS), eq("C1"), captor.capture());
        assertEquals(2, captor.getValue().getStepResults().size(), "逐步结果要随确认提交");
        assertEquals("failed", captor.getValue().getStepResults().get(1).getStatus());
        assertEquals("失败", out.getStatusName(), "提示文案以落库后的推导结果为准");
    }

    @Test
    void failureDiagnosisFeedsRunHistoryToModel() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);

        TestCase c = new TestCase();
        c.setId("C1");
        c.setWorkspaceId(WS);
        c.setReqId("P1");
        c.setCaseNo(1);
        c.setTitle("支付回调幂等");
        c.setSteps("[{\"action\":\"重复发送回调\",\"expected\":\"只入账一次\"}]");
        when(testCaseService.get(WS, "C1")).thenReturn(c);
        TestCasePage page = new TestCasePage();
        page.getItems().add(caseView("C1", "支付回调幂等", "P1"));
        page.setTotal(1);
        when(testCaseService.page(eq(WS), eq(USER), any(CaseQuery.class))).thenReturn(page);

        CaseRunView run = new CaseRunView();
        run.setId("R1");
        run.setStatus("failed");
        run.setNote("第2步没有提示");
        run.setEnvironment("iOS 18");
        run.setCreatedAt(LocalDateTime.of(2026, 12, 4, 10, 0));
        CaseRunStepResult failedStep = new CaseRunStepResult();
        failedStep.setIdx(2);
        failedStep.setStatus("failed");
        failedStep.setNote("无提示");
        run.setStepResults(Arrays.asList(failedStep));
        when(testCaseService.runs(WS, USER, "C1", 0, 8))
                .thenReturn(PageResult.of(Arrays.asList(run), 1, 0, 8));

        when(configService.resolve(USER, WS)).thenReturn(config());
        when(client.chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any()))
                .thenReturn(reply("{\"intent\":\"answer\",\"answer\":\"失败集中在第 2 步，建议先核对测试数据\"}"));

        AiAssistantResponse res = service.chat(USER, WS, WS_NAME,
                request("「支付回调幂等」用例为什么第2步一直失败？"));

        assertTrue(res.getAnswer().contains("第 2 步"), "诊断回答直接返回给用户");
        ArgumentCaptor<String> prompt = ArgumentCaptor.forClass(String.class);
        verify(client).chat(any(AiConfig.class), anyString(), prompt.capture(), anyBoolean(), any());
        String evidence = prompt.getValue();
        assertTrue(evidence.contains("最近执行记录"), "诊断提示词要带执行历史");
        assertTrue(evidence.contains("第2步没有提示"), "执行备注要进入证据");
        assertTrue(evidence.contains("连续失败 1 次"), "统计连续失败次数");
        assertTrue(evidence.contains("第 2 步失败最集中"), "统计失败最集中的步骤");
    }

    @Test
    void rememberWritesPreferenceWithoutModel() {
        member(USER);
        AiAssistantResponse res = service.chat(USER, WS, WS_NAME, request("记住：回答尽量简短，先给结论"));

        verifyNoInteractions(client);
        verify(governance).savePreference(USER, WS, "记忆1", "回答尽量简短，先给结论");
        assertEquals("answer", res.getIntent());
        assertTrue(res.getAnswer().contains("已记住"));
        assertEquals("#/profile", res.getLinks().get(0).getHref(), "回答里给出查看/删除入口");
    }

    @Test
    void rememberRejectsSecretsAndWriteCommands() {
        member(USER);
        AiAssistantResponse secret = service.chat(USER, WS, WS_NAME, request("记住我的密码是 abc123"));
        assertTrue(secret.getAnswer().contains("敏感"));
        verifyNoInteractions(client);

        when(configService.resolve(USER, WS)).thenReturn(config());
        when(client.chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any()))
                .thenReturn(reply("{\"intent\":\"answer\",\"answer\":\"需要先确认用例\"}"));
        AiAssistantResponse command = service.chat(USER, WS, WS_NAME, request("记住把登录页需求改成已完成"));

        verify(governance, never()).savePreference(eq(USER), eq(WS), anyString(), anyString());
        assertEquals("需要先确认用例", command.getAnswer(), "带写动作的口令不能被静默存成偏好");
    }

    @Test
    void runTestCaseUsesCasePageContextWhenTargetOmitted() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        TestCase c = new TestCase();
        c.setId("C1");
        c.setWorkspaceId(WS);
        c.setReqId("P1");
        c.setTitle("支付回调幂等");
        c.setSteps("[{\"action\":\"打开回调页\",\"expected\":\"显示订单\"}]");
        when(testCaseService.get(WS, "C1")).thenReturn(c);
        when(configService.resolve(USER, WS)).thenReturn(config());
        when(client.chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any()))
                .thenReturn(reply("{\"intent\":\"run_test_case\",\"answer\":\"整理好了\","
                        + "\"draft\":{\"runStatus\":\"passed\"}}"));

        AiAssistantRequest req = request("把这个用例记为通过");
        AiAssistantContext ctx = new AiAssistantContext();
        ctx.setView("testcases");
        ctx.setProjectId("P1");
        ctx.setCaseId("C1");
        req.setContext(ctx);
        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, req);

        assertEquals("run_test_case", chat.getIntent());
        assertEquals("C1", chat.getDraft().getCaseId(), "详情页省略目标时用当前用例兜底");
        assertEquals("支付回调幂等", chat.getDraft().getCaseTitle());
    }

    @Test
    void failureDiagnosisPrefersCasePageContext() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        TestCase c = new TestCase();
        c.setId("C1");
        c.setWorkspaceId(WS);
        c.setReqId("P1");
        c.setCaseNo(1);
        c.setTitle("支付回调幂等");
        c.setSteps("[{\"action\":\"重复发送回调\",\"expected\":\"只入账一次\"}]");
        when(testCaseService.get(WS, "C1")).thenReturn(c);
        when(testCaseService.runs(WS, USER, "C1", 0, 8))
                .thenReturn(PageResult.of(new ArrayList<CaseRunView>(), 0, 0, 8));
        when(configService.resolve(USER, WS)).thenReturn(config());
        when(client.chat(any(AiConfig.class), anyString(), anyString(), anyBoolean(), any()))
                .thenReturn(reply("{\"intent\":\"answer\",\"answer\":\"第 2 步失败，先核对回调幂等测试数据\"}"));

        AiAssistantRequest req = request("第2步为什么一直失败？");
        AiAssistantContext ctx = new AiAssistantContext();
        ctx.setView("testcases");
        ctx.setProjectId("P1");
        ctx.setCaseId("C1");
        req.setContext(ctx);
        AiAssistantResponse res = service.chat(USER, WS, WS_NAME, req);

        assertTrue(res.getAnswer().contains("第 2 步"));
        verify(testCaseService, never()).page(anyString(), anyString(), any(CaseQuery.class));
        ArgumentCaptor<String> prompt = ArgumentCaptor.forClass(String.class);
        verify(client).chat(any(AiConfig.class), anyString(), prompt.capture(), anyBoolean(), any());
        assertTrue(prompt.getValue().contains("【用例】TC-001 「支付回调幂等」"), "直接使用当前页用例");
    }

    @Test
    void manageProfileUpdatesNameAndClearsEmail() {
        member(USER);
        AppUser current = user(USER, "kong", "孔祥金");
        current.setEmail("old@example.com");
        when(userMapper.selectById(USER)).thenReturn(current);
        AiOpsService ops = mock(AiOpsService.class);
        AppUser saved = user(USER, "kong", "张三");
        when(ops.updateProfile(eq(USER), any(ProfileUpdateRequest.class))).thenReturn(saved);
        AiAssistantService withOps = serviceWithOps(ops);
        modelSays("{\"intent\":\"manage_profile\",\"draft\":{\"displayName\":\"张三\",\"email\":\"\"}}");

        AiAssistantResponse chat = withOps.chat(USER, WS, WS_NAME, request("显示名改成张三，清空邮箱"));
        assertEquals("manage_profile", chat.getIntent());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = withOps.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<ProfileUpdateRequest> captor = ArgumentCaptor.forClass(ProfileUpdateRequest.class);
        verify(ops).updateProfile(eq(USER), captor.capture());
        assertEquals("张三", captor.getValue().getDisplayName());
        assertNull(captor.getValue().getEmail());
        assertEquals("profile", out.getKind());
        assertEquals("#/profile", out.getHref());
    }

    @Test
    void manageNotificationPrefsSavesOnlyNamedEvent() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        AiOpsService ops = mock(AiOpsService.class);
        when(ops.notificationPreferences(USER)).thenReturn(Arrays.asList(
                new NotificationPreferenceItem("task_assigned", true, false, true),
                new NotificationPreferenceItem("task_comment", true, false, null)));
        AiAssistantService withOps = serviceWithOps(ops);
        modelSays("{\"intent\":\"manage_notification_prefs\",\"draft\":{\"eventType\":\"task_comment\","
                + "\"inApp\":false,\"email\":true}}");

        AiAssistantResponse chat = withOps.chat(USER, WS, WS_NAME, request("工作项评论的站内通知关掉，邮件打开"));
        assertEquals("manage_notification_prefs", chat.getIntent());
        assertEquals("task_comment", chat.getDraft().getNotifyPrefEventType());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = withOps.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(ops).saveNotificationPreference(USER, "task_comment", false, true, null);
        assertEquals("notification_pref", out.getKind());
        assertEquals("#/profile", out.getHref());
    }

    @Test
    void manageWorkHoursValidatesRangeAndConfirms() {
        member(USER);
        AppUser current = user(USER, "kong", "孔祥金");
        current.setWorkStartHour(9);
        current.setWorkEndHour(18);
        current.setWorkMaxHours(8);
        when(userMapper.selectById(USER)).thenReturn(current);
        AiOpsService ops = mock(AiOpsService.class);
        AiAssistantService withOps = serviceWithOps(ops);
        modelSays("{\"intent\":\"manage_work_hours\",\"draft\":{\"startHour\":10,\"endHour\":19,\"maxHours\":6}}");

        AiAssistantResponse chat = withOps.chat(USER, WS, WS_NAME, request("上班时间改成 10 点到 19 点，每天最多计 6 小时"));
        assertEquals("manage_work_hours", chat.getIntent());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = withOps.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<WorkHoursRequest> captor = ArgumentCaptor.forClass(WorkHoursRequest.class);
        verify(ops).updateWorkHours(eq(USER), captor.capture());
        assertEquals(10, captor.getValue().getStartHour().intValue());
        assertEquals(19, captor.getValue().getEndHour().intValue());
        assertEquals(6, captor.getValue().getMaxHours().intValue());
        assertEquals("work_hours", out.getKind());
        assertTrue(out.getMessage().contains("10:00–19:00"));
    }

    @Test
    void manageAutomationRulesSendsOnlyChangedRules() {
        member(USER);
        AiOpsService ops = mock(AiOpsService.class);
        Map<String, Object> view = new HashMap<String, Object>();
        List<Map<String, Object>> rules = new ArrayList<Map<String, Object>>();
        Map<String, Object> r1 = new HashMap<String, Object>();
        r1.put("key", "overdue_reminder");
        r1.put("name", "逾期提醒");
        r1.put("enabled", true);
        r1.put("days", 3);
        Map<String, Object> r2 = new HashMap<String, Object>();
        r2.put("key", "release_notify");
        r2.put("name", "发布通知");
        r2.put("enabled", true);
        rules.add(r1);
        rules.add(r2);
        view.put("rules", rules);
        when(ops.automationView(WS)).thenReturn(view);
        AiAssistantService withOps = serviceWithOps(ops);
        modelSays("{\"intent\":\"manage_automation\",\"draft\":{\"automationAction\":\"rules\","
                + "\"rules\":{\"release_notify\":false},\"overdueDays\":5}}");

        AiAssistantResponse chat = withOps.chat(USER, WS, WS_NAME, request("关掉发布通知，逾期提醒改成 5 天"));
        assertEquals("manage_automation", chat.getIntent());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = withOps.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<Map> captor = ArgumentCaptor.forClass(Map.class);
        verify(ops).updateAutomationRules(eq(USER), eq(WS), captor.capture());
        Map<?, ?> body = captor.getValue();
        Map<?, ?> savedRules = (Map<?, ?>) body.get("rules");
        assertEquals(Boolean.FALSE, savedRules.get("release_notify"));
        assertEquals(Boolean.TRUE, savedRules.get("overdue_reminder"));
        assertEquals(5, body.get("overdueDays"));
        assertEquals("automation", out.getKind());
    }

    @Test
    void manageAutomationReportSubscribesWeekly() {
        member(USER);
        AiOpsService ops = mock(AiOpsService.class);
        Map<String, Object> view = new HashMap<String, Object>();
        Map<String, Object> weekly = new HashMap<String, Object>();
        weekly.put("enabled", false);
        weekly.put("channels", "inapp");
        weekly.put("weekday", 5);
        weekly.put("sendHour", 17);
        view.put("weekly", weekly);
        view.put("mailEnabled", true);
        when(ops.reportView(USER, WS)).thenReturn(view);
        AiAssistantService withOps = serviceWithOps(ops);
        modelSays("{\"intent\":\"manage_automation\",\"draft\":{\"automationAction\":\"report\","
                + "\"reportType\":\"weekly\",\"enabled\":true,\"channels\":\"email\",\"weekday\":3,\"sendHour\":9}}");

        AiAssistantResponse chat = withOps.chat(USER, WS, WS_NAME, request("每周三 9 点邮件订阅周报"));
        assertEquals("manage_automation", chat.getIntent());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        withOps.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<Map> captor = ArgumentCaptor.forClass(Map.class);
        verify(ops).updateReport(eq(USER), eq(WS), eq("weekly"), captor.capture());
        Map<?, ?> body = captor.getValue();
        assertEquals(Boolean.TRUE, body.get("enabled"));
        assertEquals("email", body.get("channels"));
        assertEquals(3, body.get("weekday"));
        assertEquals(9, body.get("sendHour"));
    }

    @Test
    void manageAutomationSendsReportNow() {
        member(USER);
        AiOpsService ops = mock(AiOpsService.class);
        Map<String, Object> result = new HashMap<String, Object>();
        result.put("sent", true);
        result.put("message", "周报已发送");
        when(ops.sendReport(eq(USER), eq(WS), eq("weekly"), isNull())).thenReturn(result);
        AiAssistantService withOps = serviceWithOps(ops);
        modelSays("{\"intent\":\"manage_automation\",\"draft\":{\"automationAction\":\"report_send\","
                + "\"reportType\":\"weekly\"}}");

        AiAssistantResponse chat = withOps.chat(USER, WS, WS_NAME, request("现在给我发一份周报"));
        assertEquals("manage_automation", chat.getIntent());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = withOps.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(ops).sendReport(eq(USER), eq(WS), eq("weekly"), isNull());
        assertEquals("automation", out.getKind());
        assertEquals("已发送每周工作小结", out.getTitle());
    }

    @Test
    void managerNudgeResolvesOverdueTaskAndConfirms() {
        member(USER);
        AiOpsService ops = mock(AiOpsService.class);
        Map<String, Object> risks = new HashMap<String, Object>();
        List<Map<String, Object>> overdue = new ArrayList<Map<String, Object>>();
        Map<String, Object> task = new HashMap<String, Object>();
        task.put("id", "K1");
        task.put("title", "登录页改版");
        task.put("owner", "李雷");
        task.put("dueDate", "2026-12-01");
        overdue.add(task);
        risks.put("overdue", overdue);
        when(ops.managerRisks(WS, USER)).thenReturn(risks);
        Map<String, Object> result = new HashMap<String, Object>();
        result.put("sent", 1);
        result.put("skipped", 0);
        result.put("deduped", 0);
        result.put("failed", 0);
        when(ops.nudge(eq(WS), eq(USER), eq(Arrays.asList("K1")))).thenReturn(result);
        AiAssistantService withOps = serviceWithOps(ops);
        modelSays("{\"intent\":\"manager_nudge\",\"draft\":{\"nudgeQueries\":[\"登录页\"]}}");

        AiAssistantResponse chat = withOps.chat(USER, WS, WS_NAME, request("催办一下登录页改版"));
        assertEquals("manager_nudge", chat.getIntent());
        assertEquals(Arrays.asList("K1"), chat.getDraft().getNudgeTaskIds());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = withOps.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(ops).nudge(eq(WS), eq(USER), eq(Arrays.asList("K1")));
        assertEquals("nudge", out.getKind());
        assertEquals("#/risks", out.getHref());
        assertTrue(out.getMessage().contains("发出 1 条"));
    }

    @Test
    void manageNotifyUpdatesSwitchesWithoutCredentials() {
        member(USER);
        AiOpsService ops = mock(AiOpsService.class);
        Workspace ws = new Workspace();
        ws.setType("shared");
        ws.setNotifyEnabled(false);
        ws.setNotifyInAppEnabled(true);
        ws.setNotifyChannel("webhook");
        ws.setNotifyWebhook("https://example.com/hook");
        when(ops.requireMember(USER, WS)).thenReturn(ws);
        when(ops.updateNotifySettings(eq(USER), eq(WS), eq(true), eq(false), eq("serverchan"))).thenReturn(ws);
        AiAssistantService withOps = serviceWithOps(ops);
        modelSays("{\"intent\":\"manage_notify\",\"draft\":{\"enabled\":true,\"inAppEnabled\":false,"
                + "\"channel\":\"serverchan\"}}");

        AiAssistantResponse chat = withOps.chat(USER, WS, WS_NAME, request("打开外部推送，关掉站内推送，渠道换 Server 酱"));
        assertEquals("manage_notify", chat.getIntent());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = withOps.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(ops).updateNotifySettings(eq(USER), eq(WS), eq(true), eq(false), eq("serverchan"));
        assertEquals("notify", out.getKind());
        assertEquals("#/settings", out.getHref());
    }

    @Test
    void manageGanttShareCreatesReadOnlyLink() {
        member(USER);
        AiOpsService ops = mock(AiOpsService.class);
        when(ops.ganttShareInfo(USER, WS)).thenReturn(null);
        com.hourglass.entity.GanttShare share = new com.hourglass.entity.GanttShare();
        share.setToken("tok123");
        share.setExpiresAt(LocalDateTime.of(2026, 12, 20, 0, 0));
        when(ops.createGanttShare(USER, WS)).thenReturn(share);
        AiAssistantService withOps = serviceWithOps(ops);
        modelSays("{\"intent\":\"manage_gantt_share\",\"draft\":{\"shareAction\":\"create\"}}");

        AiAssistantResponse chat = withOps.chat(USER, WS, WS_NAME, request("生成一个甘特分享链接"));
        assertEquals("manage_gantt_share", chat.getIntent());
        assertEquals("create", chat.getDraft().getGanttShareAction());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = withOps.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(ops).createGanttShare(USER, WS);
        assertEquals("gantt_share", out.getKind());
        assertEquals("#/gantt", out.getHref());
        assertTrue(out.getMessage().contains("share.html?token=tok123"));
    }

    @Test
    void riskFromTaskCreatesRiskAndReportsReuse() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(taskQuery.forDeepLink(USER, "K1")).thenReturn(task("K1", WS, "doing"));
        ProjectRiskView item = new ProjectRiskView();
        item.setId("R1");
        item.setReqId("P1");
        item.setTitle("登录页改版 阻塞风险");
        Map<String, Object> created = new HashMap<String, Object>();
        created.put("created", Boolean.TRUE);
        created.put("item", item);
        when(riskService.fromTask(USER, WS, "K1", "blocked")).thenReturn(created);
        modelSays("{\"intent\":\"risk_from_task\",\"draft\":{\"taskId\":\"K1\",\"kind\":\"blocked\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把登录页改版登记为阻塞风险"));
        assertEquals("risk_from_task", chat.getIntent());
        assertEquals("K1", chat.getDraft().getTaskId());
        assertEquals("blocked", chat.getDraft().getRiskKind());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        assertEquals("risk", out.getKind());
        assertEquals("P1", out.getReqId());
        assertEquals("登录页改版 阻塞风险", out.getTitle());
        assertEquals("#/riskregister", out.getHref());
        assertTrue(out.getMessage().contains("登记为阻塞风险"));

        Map<String, Object> reused = new HashMap<String, Object>();
        reused.put("created", Boolean.FALSE);
        reused.put("item", item);
        when(riskService.fromTask(USER, WS, "K1", "blocked")).thenReturn(reused);
        AiAssistantResponse again = service.chat(USER, WS, WS_NAME, request("把登录页改版登记为阻塞风险"));
        AiAssistantConfirmResponse reuseOut = service.confirm(USER, WS, confirmOf(again.getRequestId()));
        assertTrue(reuseOut.getMessage().contains("直接复用，未重复创建"));
    }

    @Test
    void branchOutcomeMarksSingleBranchWithReason() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        List<DevBranch> branches = Arrays.asList(
                branch("B1", "P1", "feat/login", "open"),
                branch("B2", "P1", "feat/pay", "open"));
        DevBranch decided = branch("B1", "P1", "feat/login", "merged");
        AiOpsService ops = mock(AiOpsService.class);
        when(ops.branches(USER, WS, "P1")).thenReturn(branches);
        when(ops.decideBranchOutcome(eq(USER), eq(WS), eq("B1"), any(BranchOutcomeRequest.class)))
                .thenReturn(decided);
        AiAssistantService withOps = serviceWithOps(ops);
        modelSays("{\"intent\":\"branch_outcome\",\"draft\":{\"reqId\":\"P1\",\"outcome\":\"canceled\","
                + "\"reason\":\"需求取消\",\"branchQueries\":[\"feat/login\"]}}");

        AiAssistantResponse chat = withOps.chat(USER, WS, WS_NAME, request("feat/login 分支取消掉，需求取消"));
        assertEquals("branch_outcome", chat.getIntent());
        assertEquals("canceled", chat.getDraft().getBranchOutcome());
        assertEquals(Arrays.asList("B1"), chat.getDraft().getBranchOutcomeIds());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = withOps.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<BranchOutcomeRequest> body = ArgumentCaptor.forClass(BranchOutcomeRequest.class);
        verify(ops).decideBranchOutcome(eq(USER), eq(WS), eq("B1"), body.capture());
        assertEquals("canceled", body.getValue().getDecision());
        assertEquals("需求取消", body.getValue().getReason());
        assertEquals("branch", out.getKind());
        assertEquals("feat/login", out.getTitle());
    }

    @Test
    void ganttBaselineCaptureWarnsAboutOverwrite() {
        member(USER);
        AiOpsService ops = mock(AiOpsService.class);
        GanttResponse.BaselinePointMapHolder holder = new GanttResponse.BaselinePointMapHolder();
        holder.getBaseline().put("K1", null);
        holder.getBaseline().put("K2", null);
        when(ganttService.baselineInfo(WS, USER)).thenReturn(holder);
        GanttResponse.BaselinePointMapHolder captured = new GanttResponse.BaselinePointMapHolder();
        captured.getBaseline().put("K1", null);
        when(ops.captureGanttBaseline(USER, WS)).thenReturn(captured);
        AiAssistantService withOps = serviceWithOps(ops);
        modelSays("{\"intent\":\"manage_gantt_baseline\",\"draft\":{\"baselineAction\":\"capture\"}}");

        AiAssistantResponse chat = withOps.chat(USER, WS, WS_NAME, request("按现在的计划重拍甘特基线"));
        assertEquals("manage_gantt_baseline", chat.getIntent());
        assertEquals("capture", chat.getDraft().getBaselineAction());
        assertEquals(Integer.valueOf(2), chat.getDraft().getBaselineCount());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = withOps.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(ops).captureGanttBaseline(USER, WS);
        assertEquals("gantt", out.getKind());
        assertTrue(out.getMessage().contains("共 1 个工作项"));
    }

    @Test
    void releasePrepNotifyPassesChannelsAndScope() {
        member(USER);
        AiOpsService ops = mock(AiOpsService.class);
        Map<String, Object> mine = new HashMap<String, Object>();
        mine.put("totalMine", 3);
        mine.put("pendingMine", 2);
        ReleasePrepTaskRow row = new ReleasePrepTaskRow();
        row.setId("K1");
        row.setTitle("登录页联调");
        mine.put("items", Arrays.asList(row));
        when(ops.releasePrepMine(USER, WS, "RP1")).thenReturn(mine);
        Map<String, Object> rec = new HashMap<String, Object>();
        rec.put("total", 4);
        rec.put("emailAvailable", Boolean.TRUE);
        when(ops.releasePrepRecipients(eq(USER), eq(WS), eq("RP1"), eq("owners"), eq(true))).thenReturn(rec);
        Map<String, Object> pushed = new HashMap<String, Object>();
        pushed.put("recipientCount", 4);
        pushed.put("duplicate", Boolean.FALSE);
        when(ops.releasePrepNotify(eq(USER), eq(WS), eq("RP1"), any(ReleasePrepNotifyRequest.class)))
                .thenReturn(pushed);
        AiAssistantService withOps = serviceWithOps(ops);
        modelSays("{\"intent\":\"manage_release_prep\",\"draft\":{\"prepAction\":\"notify\",\"planId\":\"RP1\","
                + "\"prepScope\":\"owners\",\"prepOnlyUnconfirmed\":true,\"prepChannels\":[\"email\"]}}");

        AiAssistantResponse chat = withOps.chat(USER, WS, WS_NAME, request("只提醒计划负责人里还没确认的，发邮件"));
        assertEquals("manage_release_prep", chat.getIntent());
        assertEquals("notify", chat.getDraft().getPrepAction());
        assertEquals("RP1", chat.getDraft().getReleasePlanId());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = withOps.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<ReleasePrepNotifyRequest> body = ArgumentCaptor.forClass(ReleasePrepNotifyRequest.class);
        verify(ops).releasePrepNotify(eq(USER), eq(WS), eq("RP1"), body.capture());
        assertEquals("owners", body.getValue().getScope());
        assertEquals(Boolean.TRUE, body.getValue().getOnlyUnconfirmed());
        assertEquals(Arrays.asList("email"), body.getValue().getChannels());
        assertEquals("release_prep", out.getKind());
        assertTrue(out.getMessage().contains("4 位成员"));
    }

    @Test
    void managePrioritiesUpdatesDisplayNameAndColor() {
        member(USER);
        AiOpsService ops = mock(AiOpsService.class);
        when(ops.priorities(WS)).thenReturn(Arrays.asList(
                priority("P0", "紧急", "#C4453C"),
                priority("P1", "高", "#B4752F")));
        when(ops.updatePriority(USER, WS, "P0", "立刻", "#FF0000"))
                .thenReturn(priority("P0", "立刻", "#FF0000"));
        AiAssistantService withOps = serviceWithOps(ops);
        modelSays("{\"intent\":\"manage_priorities\",\"draft\":{\"priorityAction\":\"update\","
                + "\"priorityCode\":\"P0\",\"priorityName\":\"立刻\",\"priorityColor\":\"#FF0000\"}}");

        AiAssistantResponse chat = withOps.chat(USER, WS, WS_NAME, request("把 P0 显示名改成「立刻」，颜色 #FF0000"));
        assertEquals("manage_priorities", chat.getIntent());
        assertEquals("update", chat.getDraft().getPriorityAction());
        assertEquals("P0", chat.getDraft().getPriorityCode());
        assertEquals("紧急", chat.getDraft().getPriorityCurrentName());
        assertEquals(2, chat.getDraft().getPriorityRows().size());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantPreview preview = withOps.preview(USER, WS, confirmOf(chat.getRequestId()));
        assertEquals("#/settings", preview.getTargetHref());
        assertEquals("priorityName", preview.getChanges().get(0).getField());
        assertEquals("紧急", preview.getChanges().get(0).getBefore());
        assertEquals("立刻", preview.getChanges().get(0).getAfter());

        AiAssistantConfirmResponse out = withOps.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(ops).updatePriority(USER, WS, "P0", "立刻", "#FF0000");
        assertEquals("priority", out.getKind());
        assertEquals("#/settings", out.getHref());
        assertTrue(out.getMessage().contains("立刻"));
        assertTrue(out.getMessage().contains("仅影响显示"));
    }

    @Test
    void manageCatchupDecisionRecordsAccept() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        AiOpsService ops = mock(AiOpsService.class);
        CatchupView view = catchupView();
        when(ops.catchupView(eq(USER), eq(WS), any())).thenReturn(view);
        when(ops.catchupDecide(eq(USER), eq(WS), any(CatchupDecisionRequest.class))).thenReturn(view);
        AiAssistantService withOps = serviceWithOps(ops);
        modelSays("{\"intent\":\"manage_catchup\",\"draft\":{\"catchupAction\":\"decision\","
                + "\"taskQuery\":\"登录页联调\",\"decision\":\"accept\"}}");

        AiAssistantResponse chat = withOps.chat(USER, WS, WS_NAME, request("登录页联调算完成"));
        assertEquals("manage_catchup", chat.getIntent());
        assertEquals("task:K1", chat.getDraft().getCatchupDraftKey());
        assertEquals("work", chat.getDraft().getCatchupKind());
        assertEquals("accept", chat.getDraft().getCatchupDecision());
        assertEquals("2026-12-07", chat.getDraft().getCatchupWeek());
        assertEquals(Integer.valueOf(1), chat.getDraft().getCatchupPendingCount());
        assertEquals(2, chat.getDraft().getCatchupDraftOptions().size());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantPreview preview = withOps.preview(USER, WS, confirmOf(chat.getRequestId()));
        assertEquals("#/catchup", preview.getTargetHref());
        assertEquals("确认完成", preview.getChanges().get(1).getAfter());

        AiAssistantConfirmResponse out = withOps.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<CatchupDecisionRequest> body = ArgumentCaptor.forClass(CatchupDecisionRequest.class);
        verify(ops).catchupDecide(eq(USER), eq(WS), body.capture());
        assertEquals("task:K1", body.getValue().getDraftKey());
        assertEquals("work", body.getValue().getKind());
        assertEquals("accept", body.getValue().getAction());
        assertEquals("2026-12-07", body.getValue().getWeek());
        assertEquals("catchup", out.getKind());
        assertEquals("#/catchup", out.getHref());
        assertTrue(out.getMessage().contains("确认完成"));
    }

    @Test
    void manageCatchupTimeMergesIntoWeeklyGrid() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        AiOpsService ops = mock(AiOpsService.class);
        CatchupView view = catchupView();
        when(ops.catchupView(eq(USER), eq(WS), any())).thenReturn(view);
        when(ops.catchupTime(eq(USER), eq(WS), any(CatchupTimeRequest.class))).thenReturn(view);
        AiAssistantService withOps = serviceWithOps(ops);
        modelSays("{\"intent\":\"manage_catchup\",\"draft\":{\"catchupAction\":\"time\","
                + "\"timeCells\":[{\"projectName\":\"项目甲\",\"day\":\"周三\",\"minutes\":120}]}}");

        AiAssistantResponse chat = withOps.chat(USER, WS, WS_NAME, request("周三给项目甲记 2 小时"));
        assertEquals("manage_catchup", chat.getIntent(), missingText(chat));
        assertEquals(1, chat.getDraft().getCatchupTimeCells().size());
        assertEquals("2026-12-09", chat.getDraft().getCatchupTimeCells().get(0).getDay());
        assertEquals("req:P1", chat.getDraft().getCatchupTimeCells().get(0).getRowKey());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = withOps.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<CatchupTimeRequest> body = ArgumentCaptor.forClass(CatchupTimeRequest.class);
        verify(ops).catchupTime(eq(USER), eq(WS), body.capture());
        assertEquals("2026-12-07", body.getValue().getWeek());
        int mondayMinutes = -1, wednesdayMinutes = -1;
        for (CatchupTimeRequest.Cell cell : body.getValue().getCells()) {
            if (!"req:P1".equals(cell.getRowKey())) continue;
            if ("2026-12-07".equals(cell.getDay())) mondayMinutes = cell.getMinutes();
            if ("2026-12-09".equals(cell.getDay())) wednesdayMinutes = cell.getMinutes();
        }
        assertEquals(60, mondayMinutes);
        assertEquals(120, wednesdayMinutes);
        assertEquals("catchup", out.getKind());
        assertTrue(out.getMessage().contains("2 小时"));
    }

    private static WorkspacePriority priority(String code, String name, String color) {
        WorkspacePriority p = new WorkspacePriority();
        p.setCode(code);
        p.setName(name);
        p.setColor(color);
        return p;
    }

    private static CatchupView catchupView() {
        CatchupView view = new CatchupView();
        view.setWeekStart("2026-12-07");
        view.setWeekEnd("2026-12-11");
        view.getSession().put("status", "draft");
        CatchupDraft draft = new CatchupDraft();
        draft.setKey("task:K1");
        draft.setTaskId("K1");
        draft.setTitle("登录页联调");
        draft.setDecision("pending");
        view.getDrafts().add(draft);
        CatchupRisk risk = new CatchupRisk();
        risk.setKey("risk:blocked:K1");
        risk.setKind("danger");
        risk.setTitle("登录页阻塞");
        risk.setDecision("pending");
        view.getRisks().add(risk);
        view.getCounts().put("pending", 1);
        view.getCounts().put("total", 1);
        view.getCounts().put("riskTotal", 1);
        view.getCounts().put("riskHandled", 0);
        view.getTime().getDays().addAll(Arrays.asList(
                "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"));
        CatchupTimeGrid.Row row = new CatchupTimeGrid.Row();
        row.setKey("req:P1");
        row.setReqId("P1");
        row.setName("项目甲");
        row.setKind("project");
        row.setMinutes(new ArrayList<Integer>(Arrays.asList(60, 0, 0, 0, 0)));
        view.getTime().getRows().add(row);
        return view;
    }

    private void member(String userId) {
        when(projectAccess.roleOf(WS, userId)).thenReturn(ProjectAccessService.ROLE_MEMBER);
    }

    private void allow(String projectId, boolean canView, boolean canWrite) {
        when(projectAccess.canView(WS, USER, projectId)).thenReturn(canView);
        when(projectAccess.canWrite(WS, USER, projectId)).thenReturn(canWrite);
    }

    /** 带分支治理门面的服务实例，供 set_branch_status 的确认路径使用 */
    private AiAssistantService serviceWithOps(AiOpsService opsService) {
        return new AiAssistantService(
                configService, client, requirementService, projectAccess, taskService, new AssistantFaqService(),
                new AssistantManualService(),
                demandService, taskWorkflow, taskQuery, metaCache, releasePermission, versionMapper, versionService,
                userMapper, insightService, capabilityRegistry, docService, subtaskService, ganttService, taskCommentService,
                demandCommentService, timeLogService, planStore, null, null, new AiToolRegistry(), testPlanService,
                testCaseService, null, opsService);
    }

    private static DevBranch branch(String id, String reqId, String name, String status) {
        DevBranch b = new DevBranch();
        b.setId(id);
        b.setWorkspaceId(WS);
        b.setReqId(reqId);
        b.setName(name);
        b.setStatus(status);
        return b;
    }

    private static AiAssistantRequest request(String message) {
        AiAssistantMessage m = new AiAssistantMessage();
        m.setRole("user");
        m.setContent(message);
        List<AiAssistantMessage> list = new ArrayList<AiAssistantMessage>();
        list.add(m);
        AiAssistantRequest req = new AiAssistantRequest();
        req.setMessages(list);
        return req;
    }

    private static AiAssistantRequest pageScopedRequest(String message, String projectId, String versionId) {
        AiAssistantRequest req = request(message);
        AiAssistantContext ctx = new AiAssistantContext();
        ctx.setView("version");
        ctx.setProjectId(projectId);
        ctx.setVersionId(versionId);
        req.setContext(ctx);
        return req;
    }

    private static AiConfig config() {
        AiConfig c = new AiConfig();
        c.setProvider("deepseek");
        c.setBaseUrl("https://api.deepseek.com/v1");
        c.setModel("deepseek-chat");
        c.setApiKey("sk-test");
        return c;
    }

    private static class MemoryPlanStore extends AiAgentPlanStore {
        private MemoryPlanStore() {
            super(memoryMapper(), new com.fasterxml.jackson.databind.ObjectMapper()
                    .findAndRegisterModules());
        }

        private static AiAgentMapper memoryMapper() {
            final java.util.Map<String, com.hourglass.entity.AiAgentRun> runs =
                    new java.util.concurrent.ConcurrentHashMap<String, com.hourglass.entity.AiAgentRun>();
            final java.util.Map<String, com.hourglass.entity.AiAgentStep> steps =
                    new java.util.concurrent.ConcurrentHashMap<String, com.hourglass.entity.AiAgentStep>();
            AiAgentMapper mapper = mock(AiAgentMapper.class);
            when(mapper.insertRun(any(com.hourglass.entity.AiAgentRun.class))).thenAnswer(invocation -> {
                com.hourglass.entity.AiAgentRun run = invocation.getArgument(0);
                runs.put(run.getId(), run);
                return 1;
            });
            when(mapper.selectRun(anyString())).thenAnswer(invocation -> runs.get(invocation.getArgument(0)));
            when(mapper.selectRunForUpdate(anyString())).thenAnswer(invocation -> runs.get(invocation.getArgument(0)));
            when(mapper.updateRun(any(com.hourglass.entity.AiAgentRun.class))).thenAnswer(invocation -> 1);
            when(mapper.claimRun(anyString(), anyString(), any(java.time.LocalDateTime.class),
                    any(java.time.LocalDateTime.class))).thenAnswer(invocation -> {
                        com.hourglass.entity.AiAgentRun run = runs.get(invocation.getArgument(0));
                        if (run == null || Boolean.TRUE.equals(run.getCancelRequested())
                                || "running".equals(run.getStatus())) {
                            return 0;
                        }
                        run.setStatus("running");
                        run.setLockedBy(invocation.getArgument(1));
                        run.setLockedUntil(invocation.getArgument(3));
                        return 1;
                    });
            when(mapper.releaseRun(anyString(), anyString())).thenAnswer(invocation -> {
                com.hourglass.entity.AiAgentRun run = runs.get(invocation.getArgument(0));
                if (run != null && invocation.getArgument(1).equals(run.getLockedBy())) {
                    if ("running".equals(run.getStatus())) {
                        run.setStatus(Boolean.TRUE.equals(run.getCancelRequested()) ? "canceled" : "queued");
                    }
                    run.setLockedBy(null);
                    run.setLockedUntil(null);
                }
                return 1;
            });
            when(mapper.requestCancel(anyString())).thenAnswer(invocation -> {
                com.hourglass.entity.AiAgentRun run = runs.get(invocation.getArgument(0));
                if (run != null && !"completed".equals(run.getStatus()) && !"canceled".equals(run.getStatus())) {
                    run.setCancelRequested(Boolean.TRUE);
                }
                return 1;
            });
            when(mapper.resetCancellation(anyString())).thenAnswer(invocation -> {
                com.hourglass.entity.AiAgentRun run = runs.get(invocation.getArgument(0));
                if (run != null) run.setCancelRequested(Boolean.FALSE);
                return 1;
            });
            when(mapper.finishRun(anyString(), anyString(), anyString(), any(), any(java.time.LocalDateTime.class)))
                    .thenAnswer(invocation -> {
                        com.hourglass.entity.AiAgentRun run = runs.get(invocation.getArgument(0));
                        if (run == null || !invocation.getArgument(1).equals(run.getLockedBy())
                                || !"running".equals(run.getStatus())) {
                            return 0;
                        }
                        run.setStatus(Boolean.TRUE.equals(run.getCancelRequested()) ? "canceled" : invocation.getArgument(2));
                        run.setLastError(invocation.getArgument(3));
                        run.setFinishedAt(invocation.getArgument(4));
                        run.setLockedBy(null);
                        run.setLockedUntil(null);
                        return 1;
                    });
            when(mapper.selectResumable(any(java.time.LocalDateTime.class), anyInt())).thenAnswer(invocation -> {
                java.util.List<com.hourglass.entity.AiAgentRun> out = new java.util.ArrayList<com.hourglass.entity.AiAgentRun>();
                for (com.hourglass.entity.AiAgentRun run : runs.values()) {
                    if ("queued".equals(run.getStatus())) out.add(run);
                }
                return out;
            });
            when(mapper.selectRecentRuns(anyString(), anyString(), anyInt())).thenAnswer(invocation -> {
                java.util.List<com.hourglass.entity.AiAgentRun> out = new java.util.ArrayList<com.hourglass.entity.AiAgentRun>();
                for (com.hourglass.entity.AiAgentRun run : runs.values()) {
                    if (run.getWorkspaceId().equals(invocation.getArgument(0))
                            && run.getUserId().equals(invocation.getArgument(1))) out.add(run);
                }
                out.sort((a, b) -> b.getCreatedAt().compareTo(a.getCreatedAt()));
                return out;
            });
            when(mapper.insertStep(any(com.hourglass.entity.AiAgentStep.class))).thenAnswer(invocation -> {
                com.hourglass.entity.AiAgentStep step = invocation.getArgument(0);
                steps.put(step.getRunId() + ":" + step.getVersion() + ":" + step.getStepNo(), step);
                return 1;
            });
            when(mapper.selectSteps(anyString(), anyInt())).thenAnswer(invocation -> {
                java.util.List<com.hourglass.entity.AiAgentStep> out = new java.util.ArrayList<com.hourglass.entity.AiAgentStep>();
                for (com.hourglass.entity.AiAgentStep step : steps.values()) {
                    if (step.getRunId().equals(invocation.getArgument(0))
                            && step.getVersion() == ((Integer) invocation.getArgument(1)).intValue()) {
                        out.add(step);
                    }
                }
                java.util.Collections.sort(out, java.util.Comparator.comparingInt(com.hourglass.entity.AiAgentStep::getStepNo));
                return out;
            });
            when(mapper.selectStepForUpdate(anyString(), anyInt(), anyInt())).thenAnswer(invocation ->
                    steps.get(invocation.getArgument(0) + ":" + invocation.getArgument(1) + ":" + invocation.getArgument(2)));
            when(mapper.updateStep(any(com.hourglass.entity.AiAgentStep.class), anyString())).thenAnswer(invocation -> {
                com.hourglass.entity.AiAgentRun run = runs.get(((com.hourglass.entity.AiAgentStep) invocation.getArgument(0)).getRunId());
                return run != null && "running".equals(run.getStatus())
                        && invocation.getArgument(1).equals(run.getLockedBy()) ? 1 : 0;
            });
            return mapper;
        }
    }

    private static AiConfigView readyView() {
        AiConfigView v = new AiConfigView();
        v.setProvider("deepseek");
        v.setBaseUrl("https://api.deepseek.com/v1");
        v.setModel("deepseek-chat");
        v.setHasKey(true);
        v.setEnabled(true);
        v.setStatus("已就绪");
        v.setSource("personal");
        v.setSourceName("我的 API Key");
        v.setAllowPersonal(true);
        return v;
    }

    private static AiClient.Reply reply(String content) {
        AiClient.Reply r = new AiClient.Reply();
        r.content = content;
        r.model = "deepseek-chat";
        r.promptTokens = 100;
        r.completionTokens = 50;
        r.jsonModeUsed = true;
        return r;
    }

    private static ReqProgress project(String id, String name) {
        ReqProgress p = new ReqProgress();
        p.setId(id);
        p.setName(name);
        return p;
    }

    private static TestCaseView caseView(String id, String title, String reqId) {
        TestCaseView v = new TestCaseView();
        v.setId(id);
        v.setTitle(title);
        v.setReqId(reqId);
        return v;
    }

    private static ReqDocView docView(String id, String reqId, String title, String parentId, Integer sortOrder) {
        ReqDocView v = new ReqDocView();
        v.setId(id);
        v.setReqId(reqId);
        v.setTitle(title);
        v.setParentId(parentId);
        v.setSortOrder(sortOrder);
        return v;
    }

    private static AppUser memberUser(String id, String displayName, String username) {
        AppUser u = new AppUser();
        u.setId(id);
        u.setDisplayName(displayName);
        u.setUsername(username);
        return u;
    }

    private static WorkspaceMember workspaceMember(String userId, String displayName, String username) {
        WorkspaceMember m = new WorkspaceMember();
        m.setUserId(userId);
        m.setDisplayName(displayName);
        m.setUsername(username);
        return m;
    }

    private static Workspace sharedWorkspace(String name, String myRole) {
        Workspace ws = new Workspace();
        ws.setName(name);
        ws.setType("team");
        ws.setMyRole(myRole);
        return ws;
    }

    /** 文档标题检索返回唯一命中，配合 getVisible 完成 标题 → ID 解析 */
    private void searchReturnsDoc(String id, String title) {
        when(docService.list(WS, USER, title))
                .thenReturn(Arrays.asList(docView(id, "P1", title, null, 10)));
    }

    // ==================== 批次4：文档写操作 ====================

    @Test
    void updateDocBodyAppendsToMarkdownBody() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        RequirementDoc target = doc("D1", "P1", "登录页方案", null, 10);
        target.setFormat("markdown");
        target.setContent("旧正文");
        when(docService.getVisible(WS, USER, "D1")).thenReturn(target);
        when(docService.update(eq(USER), eq(WS), eq("D1"), any(ReqDocSaveRequest.class)))
                .thenReturn(target);
        searchReturnsDoc("D1", "登录页方案");
        modelSays("{\"intent\":\"update_doc_body\",\"draft\":{\"docQuery\":\"登录页方案\","
                + "\"mode\":\"append\",\"content\":\"新段落\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("给登录页方案追加一节"));
        assertEquals("update_doc_body", chat.getIntent(), missingText(chat));
        assertEquals("D1", chat.getDraft().getDocId());
        assertTrue(chat.getMissing().isEmpty());

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<ReqDocSaveRequest> save = ArgumentCaptor.forClass(ReqDocSaveRequest.class);
        verify(docService).update(eq(USER), eq(WS), eq("D1"), save.capture());
        assertEquals("旧正文\n\n新段落", save.getValue().getContent(), "追加保留原正文");
        assertEquals("登录页方案", save.getValue().getTitle());
    }

    @Test
    void updateDocBodyRejectsSnapshotFormat() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        RequirementDoc target = doc("D1", "P1", "数据表", null, 10);
        target.setFormat("sheet");
        when(docService.getVisible(WS, USER, "D1")).thenReturn(target);
        searchReturnsDoc("D1", "数据表");
        modelSays("{\"intent\":\"update_doc_body\",\"draft\":{\"docQuery\":\"数据表\",\"content\":\"新内容\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("覆盖数据表正文"));
        assertEquals("update_doc_body", chat.getIntent(), missingText(chat));

        AppException e = assertThrows(AppException.class,
                () -> service.confirm(USER, WS, confirmOf(chat.getRequestId())));
        assertTrue(e.getMessage().contains("表格"));
        verify(docService, never()).update(anyString(), anyString(), anyString(), any(ReqDocSaveRequest.class));
    }

    @Test
    void manageDocPublishesAndFavorites() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        RequirementDoc target = doc("D1", "P1", "登录页方案", null, 10);
        when(docService.getVisible(WS, USER, "D1")).thenReturn(target);
        searchReturnsDoc("D1", "登录页方案");
        modelSays("{\"intent\":\"manage_doc\",\"draft\":{\"docQuery\":\"登录页方案\",\"docAction\":\"publish\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("发布登录页方案"));
        assertEquals("manage_doc", chat.getIntent(), missingText(chat));
        assertEquals("D1", chat.getDraft().getDocId());

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(docService).publish(USER, WS, "D1", true);
        assertEquals("doc", out.getKind());
        assertTrue(out.getMessage().contains("已发布"));
    }

    @Test
    void manageDocDuplicatesWithNewTitle() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        RequirementDoc target = doc("D1", "P1", "登录页方案", null, 10);
        when(docService.getVisible(WS, USER, "D1")).thenReturn(target);
        RequirementDoc copy = doc("D2", "P1", "登录页方案（副本）", null, 20);
        when(docService.duplicate(USER, WS, "D1")).thenReturn(copy);
        RequirementDoc renamed = doc("D2", "P1", "登录页方案（二期）", null, 20);
        when(docService.rename(USER, WS, "D2", "登录页方案（二期）")).thenReturn(renamed);
        searchReturnsDoc("D1", "登录页方案");
        modelSays("{\"intent\":\"manage_doc\",\"draft\":{\"docQuery\":\"登录页方案\",\"docAction\":\"duplicate\","
                + "\"copyTitle\":\"登录页方案（二期）\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("复制登录页方案，改名为二期"));
        assertEquals("manage_doc", chat.getIntent(), missingText(chat));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(docService).duplicate(USER, WS, "D1");
        verify(docService).rename(USER, WS, "D2", "登录页方案（二期）");
        assertEquals("D2", out.getDocId());
    }

    @Test
    void manageDocRestoresFromRecycleBin() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        RequirementDocTrashService trash = mock(RequirementDocTrashService.class);
        service.setDocTrashService(trash);
        RequirementDoc deleted = doc("D9", "P1", "登录页方案", null, 10);
        deleted.setDeletedAt(LocalDateTime.of(2026, 12, 12, 10, 0));
        when(trash.trash(eq(WS), eq(USER), eq(0), eq(100)))
                .thenReturn(PageResult.of(Arrays.asList(deleted), 1, 0, 100));
        modelSays("{\"intent\":\"manage_doc\",\"draft\":{\"docAction\":\"restore\",\"docQuery\":\"登录页方案\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把登录页方案从回收站恢复"));
        assertEquals("manage_doc", chat.getIntent(), missingText(chat));
        assertEquals("D9", chat.getDraft().getDocId(), "回收站里按标题唯一命中");

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(trash).restore(USER, WS, "D9");
    }

    @Test
    void manageDocMovesToWritableProject() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(
                project("P1", "项目甲"), project("P2", "项目乙")));
        allow("P1", true, true);
        allow("P2", true, true);
        RequirementDoc target = doc("D1", "P1", "登录页方案", null, 10);
        when(docService.getVisible(WS, USER, "D1")).thenReturn(target);
        RequirementDoc moved = doc("D1", "P2", "登录页方案", null, 10);
        when(docService.moveToProject(eq(USER), eq(WS), eq("D1"), any(ReqDocMoveRequest.class)))
                .thenReturn(moved);
        searchReturnsDoc("D1", "登录页方案");
        modelSays("{\"intent\":\"manage_doc\",\"draft\":{\"docQuery\":\"登录页方案\",\"docAction\":\"move_project\","
                + "\"targetReqId\":\"P2\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把登录页方案移到项目乙"));
        assertEquals("manage_doc", chat.getIntent(), missingText(chat));
        assertEquals("P2", chat.getDraft().getDocMoveProjectId());

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<ReqDocMoveRequest> move = ArgumentCaptor.forClass(ReqDocMoveRequest.class);
        verify(docService).moveToProject(eq(USER), eq(WS), eq("D1"), move.capture());
        assertEquals("P2", move.getValue().getReqId());
        assertEquals("P2", out.getReqId());
    }

    @Test
    void manageDocReordersAfterSiblingAnchor() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        RequirementDoc target = doc("D1", "P1", "登录页方案", null, 10);
        when(docService.getVisible(WS, USER, "D1")).thenReturn(target);
        when(docService.list(WS, USER)).thenReturn(Arrays.asList(
                docView("D1", "P1", "登录页方案", null, 10),
                docView("D2", "P1", "按钮规范", null, 20)));
        searchReturnsDoc("D1", "登录页方案");
        modelSays("{\"intent\":\"manage_doc\",\"draft\":{\"docQuery\":\"登录页方案\",\"docAction\":\"reorder\","
                + "\"position\":\"after\",\"anchorQuery\":\"按钮规范\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把登录页方案移到按钮规范之后"));
        assertEquals("manage_doc", chat.getIntent(), missingText(chat));
        assertEquals("D2", chat.getDraft().getDocOrderAnchorId());

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<ReqDocReorderRequest> reorder = ArgumentCaptor.forClass(ReqDocReorderRequest.class);
        verify(docService).reorder(eq(USER), eq(WS), reorder.capture());
        List<ReqDocReorderRequest.Item> items = reorder.getValue().getItems();
        assertEquals("D2", items.get(0).getId(), "参照文档在前");
        assertEquals("D1", items.get(1).getId(), "目标文档排在参照之后");
    }

    @Test
    void manageDocShareCreatesLinkWithRestrictions() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        RequirementDoc target = doc("D1", "P1", "登录页方案", null, 10);
        when(docService.getVisible(WS, USER, "D1")).thenReturn(target);
        ReqDocShare share = new ReqDocShare();
        share.setDocId("D1");
        share.setExpiresAt(LocalDateTime.of(2027, 1, 12, 0, 0));
        share.setAllowCopy(false);
        when(docService.createShare(USER, WS, "D1", 7, false, null, "内部资料", 100)).thenReturn(share);
        searchReturnsDoc("D1", "登录页方案");
        modelSays("{\"intent\":\"manage_doc_share\",\"draft\":{\"docQuery\":\"登录页方案\","
                + "\"shareAction\":\"create\",\"days\":7,\"allowCopy\":false,"
                + "\"watermark\":\"内部资料\",\"maxVisits\":100}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("给登录页方案生成 7 天分享，禁止复制"));
        assertEquals("manage_doc_share", chat.getIntent(), missingText(chat));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(docService).createShare(USER, WS, "D1", 7, false, null, "内部资料", 100);
        assertTrue(out.getMessage().contains("分享链接"));
    }

    @Test
    void manageDocShareNotifiesSelectedMembers() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        RequirementDoc target = doc("D1", "P1", "登录页方案", null, 10);
        when(docService.getVisible(WS, USER, "D1")).thenReturn(target);
        when(userMapper.selectWorkspaceAssignable(WS)).thenReturn(Arrays.asList(
                memberUser("U2", "李四", "lisi")));
        Map<String, Object> result = new HashMap<String, Object>();
        result.put("sent", 1);
        result.put("skipped", 0);
        result.put("failed", 0);
        when(docService.notifyMembers(eq(USER), eq(WS), eq("D1"), any(ReqDocNotifyRequest.class)))
                .thenReturn(result);
        searchReturnsDoc("D1", "登录页方案");
        modelSays("{\"intent\":\"manage_doc_share\",\"draft\":{\"docQuery\":\"登录页方案\","
                + "\"shareAction\":\"notify\",\"notifyScope\":\"users\",\"userIds\":[\"李四\"],"
                + "\"note\":\"请确认正文\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("通知李四看登录页方案"));
        assertEquals("manage_doc_share", chat.getIntent(), missingText(chat));
        assertEquals("U2", chat.getDraft().getShareUserIds().get(0));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<ReqDocNotifyRequest> notify = ArgumentCaptor.forClass(ReqDocNotifyRequest.class);
        verify(docService).notifyMembers(eq(USER), eq(WS), eq("D1"), notify.capture());
        assertEquals("users", notify.getValue().getScope());
        assertEquals(Arrays.asList("U2"), notify.getValue().getUserIds());
        assertEquals("请确认正文", notify.getValue().getNote());
        assertTrue(out.getMessage().contains("成功 1"));
    }

    @Test
    void manageDocCommentsCreateWithMentions() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        RequirementDoc target = doc("D1", "P1", "登录页方案", null, 10);
        when(docService.getVisible(WS, USER, "D1")).thenReturn(target);
        RequirementDocCommentService comments = mock(RequirementDocCommentService.class);
        service.setDocCommentService(comments);
        when(comments.mentionCandidates(USER, WS, "D1")).thenReturn(Arrays.asList(
                workspaceMember("U2", "李四", "lisi")));
        when(comments.list(WS, USER, "D1", false, 0, 100))
                .thenReturn(PageResult.of(new ArrayList<ReqDocCommentView>(), 0, 0, 100));
        searchReturnsDoc("D1", "登录页方案");
        modelSays("{\"intent\":\"manage_doc_comments\",\"draft\":{\"docQuery\":\"登录页方案\","
                + "\"commentAction\":\"create\",\"content\":\"请补充异常提示\",\"mentionUserIds\":[\"李四\"]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("在登录页方案下评论并提醒李四"));
        assertEquals("manage_doc_comments", chat.getIntent(), missingText(chat));
        assertEquals("U2", chat.getDraft().getDocMentionUserIds().get(0));

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<ReqDocCommentRequest> comment = ArgumentCaptor.forClass(ReqDocCommentRequest.class);
        verify(comments).create(eq(USER), eq(WS), eq("D1"), comment.capture());
        assertEquals("请补充异常提示", comment.getValue().getContent());
        assertEquals(Arrays.asList("U2"), comment.getValue().getMentionUserIds());
    }

    @Test
    void manageDocCommentsReactAndResolve() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        RequirementDoc target = doc("D1", "P1", "登录页方案", null, 10);
        when(docService.getVisible(WS, USER, "D1")).thenReturn(target);
        RequirementDocCommentService comments = mock(RequirementDocCommentService.class);
        service.setDocCommentService(comments);
        ReqDocCommentView view = new ReqDocCommentView();
        view.setId("C1");
        view.setContent("按钮文案待确认");
        when(comments.list(WS, USER, "D1", false, 0, 100))
                .thenReturn(PageResult.of(Arrays.asList(view), 1, 0, 100));
        searchReturnsDoc("D1", "登录页方案");
        modelSays("{\"intent\":\"manage_doc_comments\",\"draft\":{\"docQuery\":\"登录页方案\","
                + "\"commentAction\":\"react\",\"commentId\":\"C1\",\"emoji\":\"👍\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("给按钮文案那条评论点个赞"));
        assertEquals("manage_doc_comments", chat.getIntent(), missingText(chat));

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(comments).react(USER, WS, "D1", "C1", "👍");
    }

    @Test
    void manageDocCategoryCreatesWithMembersAndDeletes() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(userMapper.selectWorkspaceAssignable(WS)).thenReturn(Arrays.asList(
                memberUser("U2", "李四", "lisi")));
        DocCategoryService categories = mock(DocCategoryService.class);
        service.setDocCategoryService(categories);
        DocCategoryNode node = new DocCategoryNode();
        node.setId("CAT1");
        node.setReqId("P1");
        node.setName("接口规范");
        when(docService.categoryOptions(WS, USER, "P1")).thenReturn(Arrays.asList(node));
        when(categories.create(eq(USER), eq(WS), any(DocCategorySaveRequest.class))).thenReturn(node);
        modelSays("{\"intent\":\"manage_doc_category\",\"draft\":{\"categoryAction\":\"create\",\"reqId\":\"P1\","
                + "\"name\":\"接口规范\",\"visibility\":\"members\",\"memberIds\":[\"李四\"]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("在项目甲下新建接口规范分类，只给李四看"));
        assertEquals("manage_doc_category", chat.getIntent(), missingText(chat));
        assertEquals("P1", chat.getDraft().getReqId());
        assertTrue(chat.getMissing().isEmpty());

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<DocCategorySaveRequest> save = ArgumentCaptor.forClass(DocCategorySaveRequest.class);
        verify(categories).create(eq(USER), eq(WS), save.capture());
        assertEquals("接口规范", save.getValue().getName());
        assertEquals("members", save.getValue().getVisibility());
        assertEquals(Arrays.asList("U2"), save.getValue().getMemberIds());
    }

    @Test
    void manageDocCategoryVisibilityAndDelete() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        DocCategoryService categories = mock(DocCategoryService.class);
        service.setDocCategoryService(categories);
        DocCategoryNode node = new DocCategoryNode();
        node.setId("CAT1");
        node.setReqId("P1");
        node.setName("接口规范");
        when(docService.categoryOptions(WS, USER, "P1")).thenReturn(Arrays.asList(node));
        when(categories.changeVisibility(eq(USER), eq(WS), eq("CAT1"), any(DocCategoryVisibilityRequest.class)))
                .thenReturn(node);
        modelSays("{\"intent\":\"manage_doc_category\",\"draft\":{\"categoryAction\":\"visibility\",\"reqId\":\"P1\","
                + "\"categoryQuery\":\"接口规范\",\"visibility\":\"team\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把接口规范分类改成团队共享"));
        assertEquals("manage_doc_category", chat.getIntent(), missingText(chat));
        assertEquals("CAT1", chat.getDraft().getDocCategoryTargetId());

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<DocCategoryVisibilityRequest> change =
                ArgumentCaptor.forClass(DocCategoryVisibilityRequest.class);
        verify(categories).changeVisibility(eq(USER), eq(WS), eq("CAT1"), change.capture());
        assertEquals("team", change.getValue().getVisibility());

        modelSays("{\"intent\":\"manage_doc_category\",\"draft\":{\"categoryAction\":\"delete\",\"reqId\":\"P1\","
                + "\"categoryQuery\":\"接口规范\"}}");
        AiAssistantResponse remove = service.chat(USER, WS, WS_NAME, request("删除接口规范分类"));
        assertEquals("manage_doc_category", remove.getIntent(), missingText(remove));

        service.confirm(USER, WS, confirmOf(remove.getRequestId()));
        verify(categories).delete(USER, WS, "CAT1");
    }

    @Test
    void manageDocTemplateCreatesUpdatesAndDeletes() {
        member(USER);
        DocTemplateService templates = mock(DocTemplateService.class);
        service.setDocTemplateService(templates);
        DocTemplateView existing = new DocTemplateView();
        existing.setId("TP1");
        existing.setName("技术方案");
        existing.setBuiltin(false);
        when(templates.list(WS, USER)).thenReturn(Arrays.asList(existing));
        DocTemplateView created = new DocTemplateView();
        created.setId("TP2");
        created.setName("发布检查");
        when(templates.create(eq(USER), eq(WS), any(DocTemplateSaveRequest.class))).thenReturn(created);
        modelSays("{\"intent\":\"manage_doc_template\",\"draft\":{\"templateAction\":\"save\","
                + "\"name\":\"发布检查\",\"content\":\"## 发布前检查\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("新建一个发布检查模板"));
        assertEquals("manage_doc_template", chat.getIntent(), missingText(chat));
        assertNull(chat.getDraft().getDocTemplateId(), "新名称不命中原有模板");

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<DocTemplateSaveRequest> save = ArgumentCaptor.forClass(DocTemplateSaveRequest.class);
        verify(templates).create(eq(USER), eq(WS), save.capture());
        assertEquals("发布检查", save.getValue().getName());
        assertEquals("## 发布前检查", save.getValue().getContent());
        assertEquals("markdown", save.getValue().getFormat());

        modelSays("{\"intent\":\"manage_doc_template\",\"draft\":{\"templateAction\":\"delete\","
                + "\"templateQuery\":\"技术方案\"}}");
        AiAssistantResponse remove = service.chat(USER, WS, WS_NAME, request("删除技术方案模板"));
        assertEquals("manage_doc_template", remove.getIntent(), missingText(remove));
        assertEquals("TP1", remove.getDraft().getDocTemplateId());

        service.confirm(USER, WS, confirmOf(remove.getRequestId()));
        verify(templates).delete(USER, WS, "TP1");
    }

    // ==================== 批次6：版本与发布补充 ====================

    @Test
    void manageVersionMemberAddResolvesWorkspaceMemberAndConfirms() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(versionService.list(WS, "P1", USER, true))
                .thenReturn(Arrays.asList(version("V1", "P1", "V1.3", "planned", 1L)));
        when(userMapper.selectWorkspaceAssignable(WS)).thenReturn(Arrays.asList(
                memberUser("U2", "李四", "lisi")));
        VersionMemberService members = mock(VersionMemberService.class);
        service.setVersionMemberService(members);
        VersionMembersResponse current = new VersionMembersResponse();
        current.setTotalCount(1);
        when(members.list(WS, "V1", USER)).thenReturn(current);
        VersionMembersResponse added = new VersionMembersResponse();
        added.setTotalCount(2);
        when(members.add(USER, WS, "V1", Arrays.asList("U2"))).thenReturn(added);
        modelSays("{\"intent\":\"manage_version_member\",\"draft\":{\"reqId\":\"P1\",\"versionQuery\":\"V1.3\","
                + "\"memberAction\":\"add\",\"memberIds\":[\"李四\"]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把李四加进 V1.3 的相关人员"));
        assertEquals("manage_version_member", chat.getIntent(), missingText(chat));
        assertEquals("V1", chat.getDraft().getVersionId());
        assertEquals(Arrays.asList("U2"), chat.getDraft().getVersionMemberIds());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(members).add(USER, WS, "V1", Arrays.asList("U2"));
        assertTrue(out.getMessage().contains("2 人"));
        assertEquals("#/version?id=V1&reqId=P1", out.getHref());
    }

    @Test
    void manageVersionCommentCreateAppendsMentions() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(versionService.list(WS, "P1", USER, true))
                .thenReturn(Arrays.asList(version("V1", "P1", "V1.3", "planned", 1L)));
        when(userMapper.selectWorkspaceAssignable(WS)).thenReturn(Arrays.asList(
                memberUser("U2", "李四", "lisi")));
        when(userMapper.selectById("U2")).thenReturn(memberUser("U2", "李四", "lisi"));
        VersionCommentService comments = mock(VersionCommentService.class);
        service.setVersionCommentService(comments);
        modelSays("{\"intent\":\"manage_version_comment\",\"draft\":{\"reqId\":\"P1\",\"versionQuery\":\"V1.3\","
                + "\"commentAction\":\"create\",\"content\":\"联调完成\",\"mentionUserIds\":[\"李四\"]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("在 V1.3 下评论联调完成并提醒李四"));
        assertEquals("manage_version_comment", chat.getIntent(), missingText(chat));
        assertEquals(Arrays.asList("U2"), chat.getDraft().getMentionUserIds());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<VersionCommentRequest> create = ArgumentCaptor.forClass(VersionCommentRequest.class);
        verify(comments).create(eq(USER), eq(WS), eq("V1"), create.capture());
        assertEquals("联调完成 @李四", create.getValue().getContent(), "@ 只作为正文补充，不重复已有 @");
        assertTrue(out.getMessage().contains("1 位成员"));
    }

    @Test
    void manageVersionDocsLinksOnlyCoverageDoc() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        ProjectVersion version = version("V1", "P1", "V1.3", "planned", 1L);
        when(versionService.list(WS, "P1", USER, true)).thenReturn(Arrays.asList(version));
        when(versionService.coverageProjectIds(WS, version))
                .thenReturn(new ArrayList<String>(Arrays.asList("P1")));
        when(docService.list(WS, USER, "验收报告"))
                .thenReturn(Arrays.asList(docView("D1", "P1", "验收报告", null, 10)));
        modelSays("{\"intent\":\"manage_version_docs\",\"draft\":{\"reqId\":\"P1\",\"versionQuery\":\"V1.3\","
                + "\"docAction\":\"link\",\"docQuery\":\"验收报告\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把验收报告挂到 V1.3"));
        assertEquals("manage_version_docs", chat.getIntent(), missingText(chat));
        assertEquals("D1", chat.getDraft().getVersionDocId());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(versionService).linkDoc(USER, WS, "V1", "D1");
        assertTrue(out.getMessage().contains("验收报告"));
    }

    @Test
    void receiveTestSubmissionAutoPicksLatestUnreceived() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(versionService.list(WS, "P1", USER, true))
                .thenReturn(Arrays.asList(version("V1", "P1", "V1.3", "planned", 1L)));
        VersionTestService tests = mock(VersionTestService.class);
        service.setVersionTestService(tests);
        VersionTestSubmissionView oldRound = submission("S1", "SUB-001", 1, 2, 2, true);
        VersionTestSubmissionView newRound = submission("S2", "SUB-002", 2, 3, 1, false);
        VersionTestOverviewResponse overview = new VersionTestOverviewResponse();
        overview.getSubmissions().addAll(Arrays.asList(newRound, oldRound));
        when(tests.overview(USER, WS, "V1")).thenReturn(overview);
        when(tests.receive(USER, WS, "S2")).thenReturn(newRound);
        modelSays("{\"intent\":\"receive_test_submission\",\"draft\":{\"reqId\":\"P1\",\"versionQuery\":\"V1.3\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("接收 V1.3 的提测"));
        assertEquals("receive_test_submission", chat.getIntent(), missingText(chat));
        assertEquals("S2", chat.getDraft().getVersionSubmissionId(), "默认挑本轮还没接收的提测单");
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(tests).receive(USER, WS, "S2");
        assertTrue(out.getMessage().contains("第2轮"));
        assertTrue(out.getMessage().contains("SUB-002"));
    }

    @Test
    void manageDeliveryNoteSharesAfterFreezingSnapshot() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(versionService.list(WS, "P1", USER, true))
                .thenReturn(Arrays.asList(version("V1", "P1", "V1.3", "planned", 1L)));
        DeliveryNoteService notes = mock(DeliveryNoteService.class);
        service.setDeliveryNoteService(notes);
        DeliveryNoteResponse current = new DeliveryNoteResponse();
        current.setRevision(3L);
        when(notes.aggregate(WS, USER, "V1", null)).thenReturn(current);
        DeliveryNoteResponse frozen = new DeliveryNoteResponse();
        frozen.setSnapshotId("SN1");
        frozen.setDocNo("DN-001");
        when(notes.createSnapshot(eq(WS), eq(USER), eq("V1"), any(DeliveryNoteSaveRequest.class)))
                .thenReturn(frozen);
        DeliveryShareResponse share = new DeliveryShareResponse();
        share.setToken("tk9");
        share.setDocNo("DN-001");
        when(notes.createShare(eq(WS), eq(USER), eq("SN1"), isNull(), eq(7), isNull(), isNull(), eq("内部资料")))
                .thenReturn(share);
        modelSays("{\"intent\":\"manage_delivery_note\",\"draft\":{\"reqId\":\"P1\",\"versionQuery\":\"V1.3\","
                + "\"noteAction\":\"share\",\"tone\":\"customer\",\"shareDays\":7,"
                + "\"shareWatermark\":\"内部资料\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("给 V1.3 生成交付说明分享链接"));
        assertEquals("manage_delivery_note", chat.getIntent(), missingText(chat));
        assertNull(chat.getDraft().getDeliveryNoteSnapshotId(), "还没有快照时先生成");
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(notes).createSnapshot(eq(WS), eq(USER), eq("V1"), any(DeliveryNoteSaveRequest.class));
        verify(notes).createShare(eq(WS), eq(USER), eq("SN1"), isNull(), eq(7), isNull(), isNull(), eq("内部资料"));
        assertTrue(out.getMessage().contains("share.html?token=tk9&kind=delivery"));
        assertTrue(out.getMessage().contains("人工设置"), "密码与域名白名单仍需人工设置");
    }

    @Test
    void manageReleasePlanShareCreatesReadOnlyLink() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(versionService.list(WS, "P1", USER, true))
                .thenReturn(Arrays.asList(version("V1", "P1", "V1.3", "planned", 1L)));
        VersionReleasePlan plan = new VersionReleasePlan();
        plan.setId("LP1");
        plan.setName("上线计划");
        plan.setStatus("planned");
        when(opsService.releasePlans(USER, WS, "V1")).thenReturn(Arrays.asList(plan));
        ReleasePlanShareService shares = mock(ReleasePlanShareService.class);
        service.setReleasePlanShareService(shares);
        ReleasePlanShare share = new ReleasePlanShare();
        share.setToken("tok9");
        when(shares.createShare(USER, WS, "LP1")).thenReturn(share);
        modelSays("{\"intent\":\"manage_release_plan_share\",\"draft\":{\"reqId\":\"P1\","
                + "\"versionQuery\":\"V1.3\",\"shareAction\":\"create\",\"planQuery\":\"上线计划\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("给 V1.3 的上线计划生成分享链接"));
        assertEquals("manage_release_plan_share", chat.getIntent(), missingText(chat));
        assertEquals("LP1", chat.getDraft().getPlanId());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(shares).createShare(USER, WS, "LP1");
        assertTrue(out.getMessage().contains("share.html?token=tok9&kind=plan"));
    }

    @Test
    void versionActionDeleteCallsVersionService() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(versionService.list(WS, "P1", USER, true))
                .thenReturn(Arrays.asList(version("V1", "P1", "V1.3", "planned", 1L)));
        modelSays("{\"intent\":\"version_action\",\"draft\":{\"reqId\":\"P1\",\"versionId\":\"V1\","
                + "\"lifecycleAction\":\"删除版本\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("删除 V1.3 版本"));
        assertEquals("version_action", chat.getIntent(), missingText(chat));
        assertEquals("delete", chat.getDraft().getLifecycleAction());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(versionService).delete(USER, WS, "V1");
        assertEquals("#/phase?reqId=P1", out.getHref());
        assertTrue(out.getMessage().contains("已删除"));
    }

    @Test
    void manageBranchCreateConfirmsBranchSaveRequest() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(opsService.createBranch(eq(USER), eq(WS), any(BranchSaveRequest.class)))
                .thenReturn(branch("B9", "P1", "feature/login", "testing"));
        modelSays("{\"intent\":\"manage_branch\",\"draft\":{\"branchAction\":\"create\",\"reqId\":\"P1\","
                + "\"name\":\"feature/login\",\"status\":\"待测试\",\"targetBranch\":\"main\",\"note\":\"登录改造\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("新建 feature/login 分支，状态待测试"));
        assertEquals("manage_branch", chat.getIntent(), missingText(chat));
        assertEquals("create", chat.getDraft().getBranchAction());
        assertEquals("testing", chat.getDraft().getBranchStatus());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<BranchSaveRequest> save = ArgumentCaptor.forClass(BranchSaveRequest.class);
        verify(opsService).createBranch(eq(USER), eq(WS), save.capture());
        assertEquals("feature/login", save.getValue().getName());
        assertEquals("testing", save.getValue().getStatus());
        assertEquals("main", save.getValue().getTargetBranch());
        assertEquals("P1", save.getValue().getReqId());
        assertEquals("登录改造", save.getValue().getNote());
        assertEquals("feature/login", out.getTitle());
        assertEquals("#/branches", out.getHref());
    }

    @Test
    void manageBranchDeleteKeepsRemoteBranchUnlessExplicitlyRequested() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(opsService.branches(USER, WS, "P1")).thenReturn(Arrays.asList(
                branch("B1", "P1", "feature/login", "dev"),
                branch("B2", "P1", "feature/login2", "dev")));
        modelSays("{\"intent\":\"manage_branch\",\"draft\":{\"branchAction\":\"delete\",\"reqId\":\"P1\","
                + "\"branchQuery\":\"feature/login\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("删掉 feature/login 分支"));
        assertEquals("delete", chat.getDraft().getBranchAction());
        assertEquals("branchId", chat.getMissing().get(0).getField(), missingText(chat));
        assertEquals(2, chat.getMissing().get(0).getOptions().size(), "同名多条分支必须让用户选择");

        AiAssistantConfirmRequest confirm = confirmOf(chat.getRequestId());
        confirm.setBranchId("B1");
        service.confirm(USER, WS, confirm);
        verify(opsService).deleteBranch(USER, WS, "B1", false, false);
    }

    @Test
    void manageBranchDeleteRemoteOnlyWhenUserAsksForIt() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(opsService.branches(USER, WS, "P1"))
                .thenReturn(Arrays.asList(branch("B1", "P1", "release/1.2", "dev")));
        modelSays("{\"intent\":\"manage_branch\",\"draft\":{\"branchAction\":\"delete\",\"reqId\":\"P1\","
                + "\"branchId\":\"B1\",\"deleteRemote\":true}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("删除 release/1.2，并删 GitLab 远程分支"));
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));
        assertEquals(Boolean.TRUE, chat.getDraft().getBranchDeleteRemote());

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(opsService).deleteBranch(USER, WS, "B1", true, false);
    }

    @Test
    void manageBranchUpdateWithoutChangesAsksForField() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(opsService.branches(USER, WS, "P1"))
                .thenReturn(Arrays.asList(branch("B1", "P1", "release/1.2", "dev")));
        modelSays("{\"intent\":\"manage_branch\",\"draft\":{\"branchAction\":\"update\",\"reqId\":\"P1\","
                + "\"branchQuery\":\"release/1.2\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("更新 release/1.2 分支"));

        assertEquals("B1", chat.getDraft().getBranchId());
        assertEquals("name", chat.getMissing().get(0).getField(), missingText(chat));
    }

    @Test
    void milestoneReschedulePassesRevisionDateAndReason() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        MilestoneView before = milestone("M1", "P1", "1.2 发布", "pending", 3L);
        before.setTargetDate(LocalDate.of(2026, 12, 15));
        when(opsService.milestones(USER, WS, "P1")).thenReturn(Arrays.asList(before));
        when(opsService.milestoneAction(eq(USER), eq(WS), eq("M1"), eq("reschedule"), any(MilestoneActionRequest.class)))
                .thenReturn(milestone("M1", "P1", "1.2 发布", "pending", 4L));
        modelSays("{\"intent\":\"milestone_action\",\"draft\":{\"milestoneAction\":\"reschedule\",\"reqId\":\"P1\","
                + "\"milestoneQuery\":\"1.2\",\"targetDate\":\"2026-12-20\",\"reason\":\"接口延期\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把 1.2 里程碑改到 12 月 20 日，原因是接口延期"));
        assertEquals("milestone_action", chat.getIntent(), missingText(chat));
        assertEquals("M1", chat.getDraft().getMilestoneId());
        assertEquals("进行中", chat.getDraft().getMilestoneCurrentStatusName());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<MilestoneActionRequest> body = ArgumentCaptor.forClass(MilestoneActionRequest.class);
        verify(opsService).milestoneAction(eq(USER), eq(WS), eq("M1"), eq("reschedule"), body.capture());
        assertEquals(Long.valueOf(3L), body.getValue().getRevision());
        assertEquals(LocalDate.of(2026, 12, 20), body.getValue().getTargetDate());
        assertEquals("接口延期", body.getValue().getReason());
        assertEquals("#/board", out.getHref());
    }

    @Test
    void milestoneCancelRequiresReason() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(opsService.milestones(USER, WS, "P1"))
                .thenReturn(Arrays.asList(milestone("M1", "P1", "1.2 发布", "pending", 3L)));
        modelSays("{\"intent\":\"milestone_action\",\"draft\":{\"milestoneAction\":\"cancel\",\"reqId\":\"P1\","
                + "\"milestoneQuery\":\"1.2\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("取消 1.2 里程碑"));

        assertEquals("cancel", chat.getDraft().getMilestoneAction());
        assertEquals("reason", chat.getMissing().get(0).getField(), missingText(chat));
    }

    @Test
    void deleteRiskResolvesByTitleAndConfirms() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        ProjectRiskView risk = new ProjectRiskView();
        risk.setId("R1");
        risk.setReqId("P1");
        risk.setTitle("上线窗口冲突");
        risk.setStatus("open");
        Map<String, Object> page = new HashMap<String, Object>();
        page.put("items", Arrays.asList(risk));
        when(riskService.list(eq(WS), eq(USER), eq("P1"), isNull(), isNull())).thenReturn(page);
        when(riskService.detail(WS, USER, "R1")).thenReturn(risk);
        modelSays("{\"intent\":\"delete_risk\",\"draft\":{\"reqId\":\"P1\",\"riskQuery\":\"窗口\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("删掉上线窗口冲突这条风险"));
        assertEquals("delete_risk", chat.getIntent(), missingText(chat));
        assertEquals("R1", chat.getDraft().getRiskId());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(riskService).delete(USER, WS, "R1");
        assertEquals("#/riskregister", out.getHref());
        assertTrue(out.getMessage().contains("上线窗口冲突"));
    }

    @Test
    void manageCategoryDeleteMigratesContentToNamedTarget() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(opsService.categories(WS, "P1")).thenReturn(Arrays.asList(
                category("C1", null, "前端", 1),
                category("C2", null, "后端", 2),
                category("C3", "C1", "子项", 1)));
        modelSays("{\"intent\":\"manage_category\",\"draft\":{\"categoryAction\":\"delete\",\"reqId\":\"P1\","
                + "\"categoryQuery\":\"前端\",\"targetQuery\":\"后端\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("删掉前端分类，内容迁到后端"));
        assertEquals("manage_category", chat.getIntent(), missingText(chat));
        assertEquals("C1", chat.getDraft().getCategoryTargetId());
        assertEquals("C2", chat.getDraft().getCategoryMoveTargetId());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(opsService).deleteCategory(WS, USER, "C1", "C2");
        assertEquals("#/board", out.getHref());
        assertTrue(out.getMessage().contains("前端"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void manageCategoryReorderMovesAfterSiblingAnchor() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(opsService.categories(WS, "P1")).thenReturn(Arrays.asList(
                category("C1", null, "前端", 1),
                category("C2", null, "后端", 2),
                category("C3", "C1", "子项", 1)));
        modelSays("{\"intent\":\"manage_category\",\"draft\":{\"categoryAction\":\"reorder\",\"reqId\":\"P1\","
                + "\"categoryQuery\":\"前端\",\"position\":\"after\",\"anchorQuery\":\"后端\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把前端分类移到后端后面"));
        assertEquals("C2", chat.getDraft().getCategoryOrderAnchorId());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<List> ids = ArgumentCaptor.forClass(List.class);
        verify(opsService).orderCategories(eq(WS), eq(USER), eq("P1"), eq(""), ids.capture());
        assertEquals(Arrays.asList("C2", "C1"), ids.getValue(), "同级只动目标分类，子分类不参与");
    }

    @Test
    void manageCategoryReorderBeforeNeedsSiblingAnchor() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(opsService.categories(WS, "P1")).thenReturn(Arrays.asList(
                category("C1", null, "前端", 1),
                category("C2", null, "后端", 2)));
        modelSays("{\"intent\":\"manage_category\",\"draft\":{\"categoryAction\":\"reorder\",\"reqId\":\"P1\","
                + "\"categoryQuery\":\"前端\",\"position\":\"before\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把前端分类移到某个分类前面"));

        assertEquals("categoryOrderAnchorId", chat.getMissing().get(0).getField(), missingText(chat));
        assertEquals(1, chat.getMissing().get(0).getOptions().size(), "只能从同级分类里选参照");
    }

    @Test
    void manageDependencyUpdateCarriesTypeAndLag() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Task from = task("K1", WS, "done");
        from.setTitle("接口");
        Task to = task("K2", WS, "backlog");
        to.setTitle("登录页");
        when(taskQuery.forDeepLink(USER, "K1")).thenReturn(from);
        when(taskQuery.forDeepLink(USER, "K2")).thenReturn(to);
        TaskDependency dep = new TaskDependency();
        dep.setId("DEP1");
        dep.setWorkspaceId(WS);
        dep.setFromTaskId("K1");
        dep.setToTaskId("K2");
        dep.setDepType("FS");
        dep.setLagDays(0);
        when(ganttService.deps(WS, USER)).thenReturn(Arrays.asList(dep));
        when(ganttService.updateDep(eq(WS), eq(USER), eq("DEP1"), any(GanttDepRequest.class))).thenReturn(dep);
        modelSays("{\"intent\":\"manage_dependency\",\"draft\":{\"taskId\":\"K2\",\"dependsOnTaskId\":\"K1\","
                + "\"dependencyAction\":\"update\",\"dependencyType\":\"SS\",\"lagDays\":3}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME,
                request("把登录页和接口的依赖改成开始-开始，滞后 3 天"));
        assertEquals("manage_dependency", chat.getIntent(), missingText(chat));
        assertEquals("DEP1", chat.getDraft().getDependencyId());
        assertEquals("FS", chat.getDraft().getDependencyCurrentType());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<GanttDepRequest> save = ArgumentCaptor.forClass(GanttDepRequest.class);
        verify(ganttService).updateDep(eq(WS), eq(USER), eq("DEP1"), save.capture());
        assertEquals("K1", save.getValue().getFromTaskId());
        assertEquals("K2", save.getValue().getToTaskId());
        assertEquals("SS", save.getValue().getDepType());
        assertEquals(Integer.valueOf(3), save.getValue().getLagDays());
    }

    @Test
    void manageDependencyDeleteRemovesExistingEdge() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Task from = task("K1", WS, "done");
        Task to = task("K2", WS, "backlog");
        when(taskQuery.forDeepLink(USER, "K1")).thenReturn(from);
        when(taskQuery.forDeepLink(USER, "K2")).thenReturn(to);
        TaskDependency dep = new TaskDependency();
        dep.setId("DEP1");
        dep.setFromTaskId("K1");
        dep.setToTaskId("K2");
        dep.setDepType("FS");
        when(ganttService.deps(WS, USER)).thenReturn(Arrays.asList(dep));
        modelSays("{\"intent\":\"manage_dependency\",\"draft\":{\"taskId\":\"K2\",\"dependsOnTaskId\":\"K1\","
                + "\"dependencyAction\":\"delete\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("删掉登录页等接口的依赖"));
        assertEquals("DEP1", chat.getDraft().getDependencyId());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(ganttService).deleteDep(WS, USER, "DEP1");
    }

    private static MilestoneView milestone(String id, String reqId, String name, String status, Long revision) {
        MilestoneView m = new MilestoneView();
        m.setId(id);
        m.setReqId(reqId);
        m.setName(name);
        m.setStatus(status);
        m.setRevision(revision);
        return m;
    }

    private static Category category(String id, String parentId, String name, Integer sortOrder) {
        Category c = new Category();
        c.setId(id);
        c.setWorkspaceId(WS);
        c.setProjectId("P1");
        c.setParentId(parentId);
        c.setName(name);
        c.setSortOrder(sortOrder);
        return c;
    }

    private static VersionTestSubmissionView submission(String id, String no, int round,
                                                        int recipientCount, int receivedCount,
                                                        boolean currentUserReceived) {
        VersionTestSubmissionView v = new VersionTestSubmissionView();
        v.setId(id);
        v.setVersionId("V1");
        v.setSubmissionNo(no);
        v.setRoundNo(round);
        v.setCreatedByName("王五");
        v.setRecipientCount(recipientCount);
        v.setReceivedCount(receivedCount);
        v.setCurrentUserReceived(currentUserReceived);
        return v;
    }

    // ==================== 批次8：项目 / 项目集 / 看板列 / 流转 ====================

    @Test
    void manageProjectCreateCarriesFieldsAndSet() {
        member(USER);
        when(opsService.projectSets(USER, WS)).thenReturn(Arrays.asList(projectSet("PS1", "增长项目集")));
        when(opsService.createProject(eq(USER), eq(WS), any(ReqSaveRequest.class)))
                .thenAnswer(invocation -> {
                    ReqSaveRequest body = invocation.getArgument(2);
                    Requirement r = requirementEntity("P9", body.getName());
                    r.setSetId(body.getSetId());
                    return r;
                });
        modelSays("{\"intent\":\"manage_project\",\"draft\":{\"projectAction\":\"create\","
                + "\"name\":\"增长实验平台\",\"description\":\"承接增长实验\",\"objective\":\"提升转化\","
                + "\"status\":\"active\",\"template\":\"standard\",\"projectSetId\":\"PS1\","
                + "\"plannedStart\":\"2027-01-05\",\"plannedEnd\":\"2027-02-01\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME,
                request("新建增长实验平台项目，1 月 5 日到 2 月 1 日，放进增长项目集"));
        assertEquals("manage_project", chat.getIntent(), missingText(chat));
        assertEquals("create", chat.getDraft().getProjectAction());
        assertEquals("PS1", chat.getDraft().getProjectSetId());
        assertEquals("增长项目集", chat.getDraft().getProjectSetName());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<ReqSaveRequest> save = ArgumentCaptor.forClass(ReqSaveRequest.class);
        verify(opsService).createProject(eq(USER), eq(WS), save.capture());
        assertEquals("增长实验平台", save.getValue().getName());
        assertEquals("承接增长实验", save.getValue().getDescription());
        assertEquals("提升转化", save.getValue().getObjective());
        assertEquals("active", save.getValue().getStatus());
        assertEquals("standard", save.getValue().getTemplate());
        assertEquals("PS1", save.getValue().getSetId());
        assertEquals(LocalDate.of(2027, 1, 5), save.getValue().getPlannedStart());
        assertEquals(LocalDate.of(2027, 2, 1), save.getValue().getPlannedEnd());
        assertEquals("project", out.getKind());
        assertEquals("#/project?id=P9", out.getHref());
    }

    @Test
    void manageProjectDeleteAsksForExactNameThenDeletes() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        RequirementDeleteResult impact = new RequirementDeleteResult();
        impact.setName("项目甲");
        impact.setUnlinked(3);
        impact.setDocs(2);
        impact.setVersions(1);
        impact.setDemands(1);
        when(requirementService.deleteImpact(WS, USER, "P1")).thenReturn(impact);
        when(opsService.project(USER, WS, "P1")).thenReturn(requirementEntity("P1", "项目甲"));
        when(opsService.deleteProject(USER, WS, "P1")).thenReturn(impact);
        modelSays("{\"intent\":\"manage_project\",\"draft\":{\"projectAction\":\"delete\","
                + "\"projectQuery\":\"项目甲\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("删除项目甲"));
        assertEquals("delete", chat.getDraft().getProjectAction());
        assertEquals("P1", chat.getDraft().getProjectId());
        assertEquals("confirmName", chat.getMissing().get(0).getField(), missingText(chat));
        assertTrue(chat.getMissing().get(0).getHint().contains("项目甲"));

        AiAssistantConfirmRequest confirm = confirmOf(chat.getRequestId());
        confirm.setProjectDeleteConfirm("项目甲");
        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirm);
        verify(opsService).deleteProject(USER, WS, "P1");
        assertEquals("project", out.getKind());
        assertEquals("#/projects", out.getHref());
        assertTrue(out.getMessage().contains("解绑 3 个工作项"));
    }

    @Test
    void manageProjectDeleteRejectsMismatchedName() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(opsService.project(USER, WS, "P1")).thenReturn(requirementEntity("P1", "项目甲"));
        modelSays("{\"intent\":\"manage_project\",\"draft\":{\"projectAction\":\"delete\","
                + "\"projectId\":\"P1\",\"confirmName\":\"项目甲\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("删除项目甲"));
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmRequest confirm = confirmOf(chat.getRequestId());
        confirm.setProjectDeleteConfirm("项目乙");
        assertThrows(AppException.class, () -> service.confirm(USER, WS, confirm));
        verify(opsService, never()).deleteProject(anyString(), anyString(), anyString());
    }

    @Test
    void manageProjectArchiveConfirmsArchivedFlag() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(opsService.project(USER, WS, "P1")).thenReturn(requirementEntity("P1", "项目甲"));
        when(opsService.archiveProject(USER, WS, "P1", true)).thenReturn(requirementEntity("P1", "项目甲"));
        modelSays("{\"intent\":\"manage_project\",\"draft\":{\"projectAction\":\"archive\","
                + "\"projectQuery\":\"项目甲\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("归档项目甲"));
        assertEquals("P1", chat.getDraft().getProjectId());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(opsService).archiveProject(USER, WS, "P1", true);
        assertTrue(out.getMessage().contains("已归档"));
    }

    @Test
    void manageProjectMoveSetAcceptsUngrouped() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(opsService.projectSets(USER, WS)).thenReturn(Arrays.asList(projectSet("PS1", "增长项目集")));
        when(opsService.project(USER, WS, "P1")).thenReturn(requirementEntity("P1", "项目甲"));
        modelSays("{\"intent\":\"manage_project\",\"draft\":{\"projectAction\":\"move_set\","
                + "\"projectQuery\":\"项目甲\",\"setName\":\"未分组\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把项目甲移出项目集"));
        assertEquals("move_set", chat.getDraft().getProjectAction());
        assertEquals("", chat.getDraft().getProjectSetId());
        assertEquals("未分组", chat.getDraft().getProjectSetName());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(opsService).moveProjectToSet(USER, WS, "P1", "");
    }

    @Test
    void manageProjectReorderMovesAfterAnchor() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(
                project("P1", "项目甲"), project("P2", "项目乙"), project("P3", "项目丙")));
        allow("P1", true, true);
        when(opsService.project(USER, WS, "P1")).thenReturn(requirementEntity("P1", "项目甲"));
        when(opsService.allProjects(USER, WS)).thenReturn(Arrays.asList(
                requirementEntity("P1", "项目甲"), requirementEntity("P2", "项目乙"),
                requirementEntity("P3", "项目丙")));
        modelSays("{\"intent\":\"manage_project\",\"draft\":{\"projectAction\":\"reorder\","
                + "\"projectQuery\":\"项目甲\",\"position\":\"after\",\"anchorQuery\":\"项目乙\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把项目甲移到项目乙后面"));
        assertEquals("P2", chat.getDraft().getProjectOrderAnchorId());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List> ids = ArgumentCaptor.forClass(List.class);
        verify(opsService).reorderProjects(eq(USER), eq(WS), ids.capture());
        assertEquals(Arrays.asList("P2", "P1", "P3"), ids.getValue());
    }

    @Test
    void manageProjectFirstReleaseCarriesDate() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        when(opsService.project(USER, WS, "P1")).thenReturn(requirementEntity("P1", "项目甲"));
        modelSays("{\"intent\":\"manage_project\",\"draft\":{\"projectAction\":\"first_release\","
                + "\"projectQuery\":\"项目甲\",\"firstReleaseDate\":\"2026-01-15\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把项目甲首版上线标记为 2026-01-15"));
        assertEquals(LocalDate.of(2026, 1, 15), chat.getDraft().getProjectFirstReleaseDate());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(opsService).markFirstRelease(USER, WS, "P1", LocalDate.of(2026, 1, 15));
    }

    @Test
    void manageProjectUpdateMergesCurrentValues() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "项目甲")));
        allow("P1", true, true);
        Requirement current = requirementEntity("P1", "项目甲");
        current.setDescription("旧描述");
        current.setObjective("旧目标");
        current.setOwnerUserId("U2");
        current.setPlannedStart(LocalDate.of(2026, 1, 1));
        LocalDateTime stamp = LocalDateTime.of(2026, 1, 1, 9, 0);
        current.setUpdatedAt(stamp);
        when(opsService.project(USER, WS, "P1")).thenReturn(current);
        when(opsService.updateProject(eq(USER), eq(WS), eq("P1"), any(ReqSaveRequest.class)))
                .thenAnswer(invocation -> current);
        modelSays("{\"intent\":\"manage_project\",\"draft\":{\"projectAction\":\"update\","
                + "\"projectQuery\":\"项目甲\",\"description\":\"新描述\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把项目甲的描述改成新描述"));
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<ReqSaveRequest> save = ArgumentCaptor.forClass(ReqSaveRequest.class);
        verify(opsService).updateProject(eq(USER), eq(WS), eq("P1"), save.capture());
        assertEquals("项目甲", save.getValue().getName());
        assertEquals("新描述", save.getValue().getDescription());
        assertEquals("旧目标", save.getValue().getObjective());
        assertEquals("U2", save.getValue().getOwnerUserId());
        assertEquals(LocalDate.of(2026, 1, 1), save.getValue().getPlannedStart());
        assertEquals(stamp, save.getValue().getUpdatedAt());
    }

    @Test
    void manageProjectSetCreateConfirmsSaveRequest() {
        member(USER);
        when(opsService.createProjectSet(eq(USER), eq(WS), any(ProjectSetSaveRequest.class)))
                .thenAnswer(invocation -> projectSet("PS9",
                        ((ProjectSetSaveRequest) invocation.getArgument(2)).getName()));
        modelSays("{\"intent\":\"manage_project_set\",\"draft\":{\"setAction\":\"create\","
                + "\"name\":\"增长项目集\",\"description\":\"承接增长实验\",\"status\":\"active\","
                + "\"color\":\"#336699\",\"plannedStart\":\"2026-03-01\",\"plannedEnd\":\"2026-06-30\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME,
                request("新建增长项目集，3 月 1 日到 6 月 30 日"));
        assertEquals("manage_project_set", chat.getIntent(), missingText(chat));
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<ProjectSetSaveRequest> save = ArgumentCaptor.forClass(ProjectSetSaveRequest.class);
        verify(opsService).createProjectSet(eq(USER), eq(WS), save.capture());
        assertEquals("增长项目集", save.getValue().getName());
        assertEquals("承接增长实验", save.getValue().getDescription());
        assertEquals("active", save.getValue().getStatus());
        assertEquals("#336699", save.getValue().getColor());
        assertEquals(LocalDate.of(2026, 3, 1), save.getValue().getPlannedStart());
        assertEquals(LocalDate.of(2026, 6, 30), save.getValue().getPlannedEnd());
        assertEquals("project_set", out.getKind());
        assertEquals("#/projects", out.getHref());
    }

    @Test
    void manageProjectSetDeleteDisbandsGrouping() {
        member(USER);
        when(opsService.projectSets(USER, WS)).thenReturn(Arrays.asList(
                projectSet("PA", "增长项目集"), projectSet("PB", "基础项目集")));
        modelSays("{\"intent\":\"manage_project_set\",\"draft\":{\"setAction\":\"delete\","
                + "\"setQuery\":\"增长项目集\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("删除增长项目集"));
        assertEquals("PA", chat.getDraft().getSetId());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(opsService).deleteProjectSet(USER, WS, "PA");
        assertTrue(out.getMessage().contains("未分组"));
    }

    @Test
    void manageProjectSetReorderMovesBeforeAnchor() {
        member(USER);
        when(opsService.projectSets(USER, WS)).thenReturn(Arrays.asList(
                projectSet("PA", "项目集甲"), projectSet("PB", "项目集乙"), projectSet("PC", "项目集丙")));
        modelSays("{\"intent\":\"manage_project_set\",\"draft\":{\"setAction\":\"reorder\","
                + "\"setQuery\":\"项目集丙\",\"position\":\"before\",\"anchorQuery\":\"项目集甲\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把项目集丙移到项目集甲前面"));
        assertEquals("PA", chat.getDraft().getSetOrderAnchorId());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List> ids = ArgumentCaptor.forClass(List.class);
        verify(opsService).reorderProjectSets(eq(USER), eq(WS), ids.capture());
        assertEquals(Arrays.asList("PC", "PA", "PB"), ids.getValue());
    }

    @Test
    void manageColumnCreateDefaultsToNormalRule() {
        member(USER);
        when(opsService.createColumn(eq(USER), eq(WS), any(ColumnRequest.class)))
                .thenAnswer(invocation -> {
                    ColumnRequest body = invocation.getArgument(2);
                    BoardColumn c = boardColumn("C9", body.getName(), body.getProcessingRule());
                    c.setColor(body.getColor());
                    return c;
                });
        modelSays("{\"intent\":\"manage_column\",\"draft\":{\"columnAction\":\"create\","
                + "\"name\":\"待验收\",\"color\":\"#112233\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("新建待验收看板列"));
        assertEquals("normal", chat.getDraft().getColumnRule());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<ColumnRequest> save = ArgumentCaptor.forClass(ColumnRequest.class);
        verify(opsService).createColumn(eq(USER), eq(WS), save.capture());
        assertEquals("待验收", save.getValue().getName());
        assertEquals("#112233", save.getValue().getColor());
        assertEquals("normal", save.getValue().getProcessingRule());
        assertEquals("column", out.getKind());
        assertEquals("#/settings", out.getHref());
    }

    @Test
    void manageColumnUpdateKeepsUnchangedFields() {
        member(USER);
        when(opsService.boardColumns(WS)).thenReturn(Arrays.asList(
                boardColumn("C1", "待办", "normal"), boardColumn("C2", "进行中", "waiting")));
        when(opsService.updateColumn(eq(USER), eq(WS), eq("C2"), any(ColumnRequest.class)))
                .thenAnswer(invocation -> boardColumn("C2", "进行中", "waiting"));
        modelSays("{\"intent\":\"manage_column\",\"draft\":{\"columnAction\":\"update\","
                + "\"columnQuery\":\"进行中\",\"color\":\"#445566\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把进行中列的颜色改成 #445566"));
        assertEquals("C2", chat.getDraft().getColumnId());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<ColumnRequest> save = ArgumentCaptor.forClass(ColumnRequest.class);
        verify(opsService).updateColumn(eq(USER), eq(WS), eq("C2"), save.capture());
        assertEquals("进行中", save.getValue().getName());
        assertEquals("#445566", save.getValue().getColor());
        assertEquals("waiting", save.getValue().getProcessingRule());
    }

    @Test
    void manageColumnOrderMovesAfterAnchor() {
        member(USER);
        when(opsService.boardColumns(WS)).thenReturn(Arrays.asList(
                boardColumn("C1", "待办", "normal"),
                boardColumn("C2", "进行中", "normal"),
                boardColumn("C3", "完成", "ended")));
        modelSays("{\"intent\":\"manage_column\",\"draft\":{\"columnAction\":\"order\","
                + "\"columnQuery\":\"完成\",\"position\":\"after\",\"anchorQuery\":\"待办\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把完成列移到待办后面"));
        assertEquals("C1", chat.getDraft().getColumnOrderAnchorId());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List> ids = ArgumentCaptor.forClass(List.class);
        verify(opsService).orderColumns(eq(USER), eq(WS), ids.capture());
        assertEquals(Arrays.asList("C1", "C3", "C2"), ids.getValue());
    }

    @Test
    void manageTransitionSaveConfirmsRule() {
        member(USER);
        when(opsService.boardColumns(WS)).thenReturn(Arrays.asList(
                boardColumn("C1", "待办", "normal"), boardColumn("C2", "进行中", "normal")));
        modelSays("{\"intent\":\"manage_transition\",\"draft\":{\"transitionAction\":\"save\","
                + "\"fromColumn\":\"待办\",\"toColumn\":\"进行中\",\"rule\":\"reason\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("设置待办到进行中必须填原因"));
        assertEquals("C1", chat.getDraft().getTransitionFromId());
        assertEquals("C2", chat.getDraft().getTransitionToId());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(opsService).saveTransition(USER, WS, "C1", "C2", "reason");
        assertEquals("transition", out.getKind());
        assertEquals("待办 → 进行中", out.getTitle());
    }

    @Test
    void manageTransitionSaveRejectsSameColumn() {
        member(USER);
        when(opsService.boardColumns(WS)).thenReturn(Arrays.asList(
                boardColumn("C1", "待办", "normal"), boardColumn("C2", "进行中", "normal")));
        modelSays("{\"intent\":\"manage_transition\",\"draft\":{\"transitionAction\":\"save\","
                + "\"fromColumn\":\"待办\",\"toColumn\":\"待办\",\"rule\":\"allow\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("设置待办到待办允许直接移动"));
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        assertThrows(AppException.class, () -> service.confirm(USER, WS, confirmOf(chat.getRequestId())));
        verify(opsService, never()).saveTransition(anyString(), anyString(), anyString(), anyString(), anyString());
    }

    @Test
    void manageTransitionUnresolvedColumnShowsOptions() {
        member(USER);
        when(opsService.boardColumns(WS)).thenReturn(Arrays.asList(
                boardColumn("C1", "待办", "normal"), boardColumn("C2", "进行中", "normal")));
        modelSays("{\"intent\":\"manage_transition\",\"draft\":{\"transitionAction\":\"save\","
                + "\"fromColumn\":\"验收中\",\"toColumn\":\"进行中\",\"rule\":\"allow\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("设置验收中到进行中允许直接移动"));

        assertEquals("fromColumn", chat.getMissing().get(0).getField(), missingText(chat));
        assertEquals(2, chat.getMissing().get(0).getOptions().size());
    }

    @Test
    void manageTransitionResetClearsRules() {
        member(USER);
        modelSays("{\"intent\":\"manage_transition\",\"draft\":{\"transitionAction\":\"reset\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("恢复默认流转规则"));
        assertEquals("reset", chat.getDraft().getTransitionAction());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(opsService).resetTransitions(USER, WS);
        assertTrue(out.getMessage().contains("默认"));
    }

    @Test
    void manageMemberRoleConfirmsSingleMember() {
        member(USER);
        when(opsService.members(USER, WS)).thenReturn(Arrays.asList(
                workspaceMember("U1", "张三", "zhangsan"), workspaceMember("U2", "李四", "lisi")));
        modelSays("{\"intent\":\"manage_member\",\"draft\":{\"memberAction\":\"role\","
                + "\"memberQuery\":\"张三\",\"role\":\"admin\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把张三设为管理员"));
        assertEquals("U1", chat.getDraft().getMemberUserId());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(opsService).updateMemberRole(USER, WS, "U1", "admin");
        assertEquals("member", out.getKind());
        assertTrue(out.getMessage().contains("管理员"));
    }

    @Test
    void manageMemberDepartmentBatchResolvesMemberIds() {
        member(USER);
        when(opsService.members(USER, WS)).thenReturn(Arrays.asList(
                workspaceMember("U1", "张三", "zhangsan"), workspaceMember("U2", "李四", "lisi")));
        modelSays("{\"intent\":\"manage_member\",\"draft\":{\"memberAction\":\"department\","
                + "\"memberQueries\":[\"张三\",\"李四\"],\"department\":\"研发\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把张三和李四的部门改成研发"));
        assertEquals(Arrays.asList("U1", "U2"), chat.getDraft().getMemberUserIds());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(opsService).batchUpdateMemberDepartment(USER, WS, Arrays.asList("U1", "U2"), "研发");
    }

    @Test
    void manageMemberDepartmentEmptyStringClears() {
        member(USER);
        when(opsService.members(USER, WS)).thenReturn(Arrays.asList(workspaceMember("U1", "张三", "zhangsan")));
        modelSays("{\"intent\":\"manage_member\",\"draft\":{\"memberAction\":\"department\","
                + "\"memberQuery\":\"张三\",\"department\":\"\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("清除张三的部门"));
        assertEquals("", chat.getDraft().getMemberDepartment());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(opsService).updateMemberDepartment(USER, WS, "U1", "");
    }

    @Test
    void manageMemberRemoveNeedsExactNameConfirmation() {
        member(USER);
        when(opsService.members(USER, WS)).thenReturn(Arrays.asList(workspaceMember("U1", "张三", "zhangsan")));
        modelSays("{\"intent\":\"manage_member\",\"draft\":{\"memberAction\":\"remove\",\"memberQuery\":\"张三\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把张三移出空间"));
        assertEquals("confirmName", chat.getMissing().get(0).getField(), missingText(chat));

        AiAssistantConfirmRequest wrong = confirmOf(chat.getRequestId());
        wrong.setMemberDeleteConfirm("李四");
        assertThrows(AppException.class, () -> service.confirm(USER, WS, wrong));
        verify(opsService, never()).removeMember(anyString(), anyString(), anyString());

        AiAssistantConfirmRequest ok = confirmOf(chat.getRequestId());
        ok.setMemberDeleteConfirm("张三");
        service.confirm(USER, WS, ok);
        verify(opsService).removeMember(USER, WS, "U1");
    }

    @Test
    void manageMemberPreviewBlocksLastOwnerDowngrade() {
        member(USER);
        Workspace ws = new Workspace();
        ws.setType("team");
        ws.setMyRole("owner");
        WorkspaceMember owner = workspaceMember("U1", "张三", "zhangsan");
        owner.setRole("owner");
        when(opsService.members(USER, WS)).thenReturn(Arrays.asList(owner));
        when(opsService.requireManager(USER, WS)).thenReturn(ws);
        when(opsService.ownerCount(WS)).thenReturn(1);
        modelSays("{\"intent\":\"manage_member\",\"draft\":{\"memberAction\":\"role\","
                + "\"memberQuery\":\"张三\",\"role\":\"member\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把张三降为成员"));
        AiAssistantPreview preview = service.preview(USER, WS, confirmOf(chat.getRequestId()));

        assertFalse(preview.isCanExecute());
        assertTrue(preview.getWarnings().get(0).contains("最后一位空间主"), preview.getWarnings().toString());
    }

    @Test
    void manageMemberUnresolvedQueryShowsCandidates() {
        member(USER);
        when(opsService.members(USER, WS)).thenReturn(Arrays.asList(
                workspaceMember("U1", "张三丰", "zhangsf"), workspaceMember("U2", "张晓", "zhangx")));
        modelSays("{\"intent\":\"manage_member\",\"draft\":{\"memberAction\":\"company\","
                + "\"memberQuery\":\"张\",\"company\":\"支付科技\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把张的公司改成支付科技"));

        assertEquals("memberUserId", chat.getMissing().get(0).getField(), missingText(chat));
        assertEquals(2, chat.getMissing().get(0).getOptions().size());
    }

    @Test
    void manageInviteCreateResolvesGrantsAndMasksEmail() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "支付")));
        allow("P1", true, true);
        when(releasePermission.canManageProject(USER, WS, "P1")).thenReturn(true);
        modelSays("{\"intent\":\"manage_invite\",\"draft\":{\"inviteAction\":\"create\","
                + "\"inviteEmail\":\"a@b.com\",\"inviteGrants\":[{\"projectQuery\":\"支付\",\"access\":\"read\"}]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("生成定向邀请 a@b.com，预分配支付项目只读"));
        assertEquals("create", chat.getDraft().getInviteAction());
        assertEquals(Arrays.asList("P1"), chat.getDraft().getInviteGrantProjectIds());
        assertEquals(Arrays.asList("read"), chat.getDraft().getInviteGrantAccesses());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        ArgumentCaptor<InviteCreateRequest> body = ArgumentCaptor.forClass(InviteCreateRequest.class);
        verify(opsService).createInvite(eq(USER), eq(WS), body.capture());
        assertEquals("a@b.com", body.getValue().getTargetEmail());
        assertEquals(1, body.getValue().getGrants().size());
        assertEquals("P1", body.getValue().getGrants().get(0).getProjectId());
        assertEquals("read", body.getValue().getGrants().get(0).getAccess());
        assertFalse(out.getMessage().contains("a@b.com"), "对话不回显完整受邀邮箱");
    }

    @Test
    void manageInviteRevokeMatchesEmailWithoutEchoingCode() {
        member(USER);
        Invite inv = new Invite();
        inv.setId("ABCD2345");
        inv.setWorkspaceId(WS);
        inv.setTargetEmail("alice@example.com");
        inv.setStatus("pending");
        when(opsService.invites(USER, WS)).thenReturn(PageResult.of(Arrays.asList(inv), 1, 0, 100));
        modelSays("{\"intent\":\"manage_invite\",\"draft\":{\"inviteAction\":\"revoke\",\"inviteQuery\":\"alice@\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("撤销发给 alice@ 的邀请"));
        assertEquals("ABCD2345", chat.getDraft().getInviteTargetId());
        assertTrue(chat.getDraft().getInviteTargetName().contains("a***@example.com"));
        assertFalse(chat.getDraft().getInviteTargetName().contains("ABCD2345"), "邀请码不回显到对话");
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(opsService).revokeInvite(USER, WS, "ABCD2345");
        assertFalse(out.getMessage().contains("ABCD2345"), "完成提示不回显邀请码");
    }

    @Test
    void manageInvitePreviewBlocksUnmanageableGrant() {
        member(USER);
        when(requirementService.list(WS, USER)).thenReturn(Arrays.asList(project("P1", "支付")));
        allow("P1", true, true);
        when(releasePermission.canManageProject(USER, WS, "P1")).thenReturn(false);
        when(opsService.requireManager(USER, WS)).thenReturn(sharedWorkspace("支付空间", "owner"));
        modelSays("{\"intent\":\"manage_invite\",\"draft\":{\"inviteAction\":\"create\","
                + "\"inviteGrants\":[{\"projectQuery\":\"支付\",\"access\":\"write\"}]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("生成邀请，预分配支付项目"));

        AiAssistantConfirmRequest req = confirmOf(chat.getRequestId());
        req.setInviteGrantProjectIds(Arrays.asList("P1"));
        req.setInviteGrantAccesses(Arrays.asList("write"));
        AiAssistantPreview preview = service.preview(USER, WS, req);
        assertFalse(preview.isCanExecute());
        assertTrue(preview.getWarnings().get(0).contains("管理权限"), preview.getWarnings().toString());
    }

    @Test
    void manageSpaceRenameConfirms() {
        member(USER);
        when(opsService.requireMember(USER, WS)).thenReturn(sharedWorkspace("支付空间", "owner"));
        when(opsService.requireOwner(USER, WS)).thenReturn(sharedWorkspace("支付空间", "owner"));
        when(opsService.renameWorkspace(USER, WS, "支付平台")).thenReturn(sharedWorkspace("支付平台", "owner"));
        modelSays("{\"intent\":\"manage_space\",\"draft\":{\"spaceAction\":\"rename\",\"spaceName\":\"支付平台\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把空间改名为支付平台"));
        assertEquals("支付空间", chat.getDraft().getSpaceCurrentName());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(opsService).renameWorkspace(USER, WS, "支付平台");
        assertTrue(out.getMessage().contains("支付平台"));
    }

    @Test
    void manageSpaceDeleteNeedsExactName() {
        member(USER);
        when(opsService.requireMember(USER, WS)).thenReturn(sharedWorkspace("支付空间", "owner"));
        when(opsService.requireOwner(USER, WS)).thenReturn(sharedWorkspace("支付空间", "owner"));
        modelSays("{\"intent\":\"manage_space\",\"draft\":{\"spaceAction\":\"delete\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("删除当前空间"));
        assertEquals("confirmName", chat.getMissing().get(0).getField(), missingText(chat));

        AiAssistantConfirmRequest wrong = confirmOf(chat.getRequestId());
        wrong.setSpaceDeleteConfirm("其他空间");
        assertThrows(AppException.class, () -> service.confirm(USER, WS, wrong));
        verify(opsService, never()).deleteWorkspace(anyString(), anyString());

        AiAssistantConfirmRequest ok = confirmOf(chat.getRequestId());
        ok.setSpaceDeleteConfirm("支付空间");
        service.confirm(USER, WS, ok);
        verify(opsService).deleteWorkspace(USER, WS);
    }

    @Test
    void manageSpacePersonalBlocked() {
        member(USER);
        Workspace personal = new Workspace();
        personal.setName("我的空间");
        personal.setType("personal");
        personal.setMyRole("owner");
        when(opsService.requireMember(USER, WS)).thenReturn(personal);
        when(opsService.requireOwner(USER, WS)).thenReturn(personal);
        modelSays("{\"intent\":\"manage_space\",\"draft\":{\"spaceAction\":\"rename\",\"spaceName\":\"新名字\"}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("把空间改名为新名字"));
        assertTrue(chat.getDraft().isSpacePersonal());

        AiAssistantPreview preview = service.preview(USER, WS, confirmOf(chat.getRequestId()));
        assertFalse(preview.isCanExecute());
        assertTrue(preview.getWarnings().get(0).contains("个人空间"), preview.getWarnings().toString());
    }

    @Test
    void managePolicyReleaseScopeResolvesAndConfirms() {
        member(USER);
        when(opsService.requireManager(USER, WS)).thenReturn(sharedWorkspace("支付空间", "owner"));
        when(opsService.releaseAccessView(WS)).thenReturn(scopeView(
                Arrays.asList("owner", "admin", "project_owner"),
                new String[][]{{"owner", "空间主"}, {"admin", "管理员"},
                        {"project_owner", "项目负责人"}, {"project_write", "项目可写成员"}}));
        modelSays("{\"intent\":\"manage_policy\",\"draft\":{\"policyAction\":\"release_access\","
                + "\"scopes\":[\"空间主\",\"管理员\"]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("发布维护权限只保留空间主和管理员"));
        assertEquals("release_access", chat.getDraft().getPolicyAction());
        assertEquals(Arrays.asList("owner", "admin"), chat.getDraft().getPolicyScopes());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        AiAssistantConfirmResponse out = service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(opsService).saveReleaseAccess(USER, WS, Arrays.asList("owner", "admin"));
        assertTrue(out.getMessage().contains("空间主、管理员"), out.getMessage());
    }

    @Test
    void managePolicyScopeUnresolvedShowsOptions() {
        member(USER);
        when(opsService.releaseAccessView(WS)).thenReturn(scopeView(
                Arrays.asList("owner", "admin"),
                new String[][]{{"owner", "空间主"}, {"admin", "管理员"},
                        {"project_owner", "项目负责人"}, {"project_write", "项目可写成员"}}));
        modelSays("{\"intent\":\"manage_policy\",\"draft\":{\"policyAction\":\"release_access\","
                + "\"scopes\":[\"超级管理员\"]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("发布维护权限改成超级管理员"));

        assertEquals("scopes", chat.getMissing().get(0).getField(), missingText(chat));
        assertEquals(4, chat.getMissing().get(0).getOptions().size());
        assertTrue(chat.getMissing().get(0).getHint().contains("超级管理员"));
    }

    @Test
    void managePolicyAccessPolicyAddsCapability() {
        member(USER);
        when(opsService.requireManager(USER, WS)).thenReturn(sharedWorkspace("支付空间", "owner"));
        when(opsService.accessPolicyView(WS)).thenReturn(capView(
                Arrays.asList("edit_workitem"), Arrays.asList("execute_case")));
        modelSays("{\"intent\":\"manage_policy\",\"draft\":{\"policyAction\":\"access_policy\","
                + "\"tier\":\"test\",\"addCapabilities\":[\"提交缺陷\"]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("可测试档位增加提交缺陷"));
        assertEquals(Arrays.asList("edit_workitem"), chat.getDraft().getPolicyWriteCaps());
        assertEquals(Arrays.asList("execute_case", "file_defect"), chat.getDraft().getPolicyTestCaps());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        @SuppressWarnings("unchecked")
        ArgumentCaptor<Map<String, List<String>>> body = ArgumentCaptor.forClass((Class) Map.class);
        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(opsService).saveAccessPolicy(eq(USER), eq(WS), body.capture());
        assertEquals(Arrays.asList("execute_case", "file_defect"), body.getValue().get("test"));
        assertEquals(Arrays.asList("edit_workitem"), body.getValue().get("write"));
    }

    @Test
    void managePolicyAccessPolicyRequiresEditWorkitem() {
        member(USER);
        when(opsService.accessPolicyView(WS)).thenReturn(capView(
                Arrays.asList("edit_workitem"), Arrays.asList("execute_case")));
        modelSays("{\"intent\":\"manage_policy\",\"draft\":{\"policyAction\":\"access_policy\","
                + "\"writeCapabilities\":[\"manage_project\"]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("可参与只保留维护项目资料"));
        assertEquals("writeCapabilities", chat.getMissing().get(0).getField(), missingText(chat));

        AiAssistantConfirmRequest req = confirmOf(chat.getRequestId());
        req.setPolicyWriteCaps(Arrays.asList("manage_project"));
        req.setPolicyTestCaps(Arrays.asList("execute_case"));
        AiAssistantPreview preview = service.preview(USER, WS, req);
        assertFalse(preview.isCanExecute());
        assertTrue(preview.getWarnings().get(0).contains("编辑工作项"), preview.getWarnings().toString());
    }

    @Test
    void managePolicyAccessPolicyMissingTierAsked() {
        member(USER);
        when(opsService.accessPolicyView(WS)).thenReturn(capView(
                Arrays.asList("edit_workitem"), Arrays.asList("execute_case")));
        modelSays("{\"intent\":\"manage_policy\",\"draft\":{\"policyAction\":\"access_policy\","
                + "\"addCapabilities\":[\"提交缺陷\"]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("增加提交缺陷能力"));

        assertEquals("tier", chat.getMissing().get(0).getField(), missingText(chat));
        assertEquals(2, chat.getMissing().get(0).getOptions().size());
    }

    @Test
    void managePolicyMemberLabelsAddsCustomValue() {
        member(USER);
        when(opsService.requireManager(USER, WS)).thenReturn(sharedWorkspace("支付空间", "owner"));
        when(opsService.customMemberLabelTitles(WS, "role")).thenReturn(new ArrayList<String>(Arrays.asList("架构师")));
        when(opsService.customMemberLabelTitles(WS, "company")).thenReturn(new ArrayList<String>(Arrays.asList("支付科技")));
        modelSays("{\"intent\":\"manage_policy\",\"draft\":{\"policyAction\":\"member_labels\","
                + "\"labelKind\":\"role\",\"labelAction\":\"add\",\"labelValues\":[\"技术总监\"]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("职能标签加上技术总监"));
        assertEquals(Arrays.asList("技术总监"), chat.getDraft().getPolicyLabelValues());
        assertEquals(Arrays.asList("架构师"), chat.getDraft().getPolicyLabelCurrentValues());
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        ArgumentCaptor<MemberLabelOptions> body = ArgumentCaptor.forClass(MemberLabelOptions.class);
        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(opsService).saveMemberLabelOptions(eq(USER), eq(WS), body.capture());
        assertEquals(Arrays.asList("架构师", "技术总监"), body.getValue().getRoleTitles());
        assertEquals(Arrays.asList("支付科技"), body.getValue().getCompanyNames());
        assertNull(body.getValue().getDepartmentNames());
    }

    @Test
    void managePolicyMemberLabelsRemoveCustomValue() {
        member(USER);
        when(opsService.requireManager(USER, WS)).thenReturn(sharedWorkspace("支付空间", "owner"));
        when(opsService.customMemberLabelTitles(WS, "role"))
                .thenReturn(new ArrayList<String>(Arrays.asList("架构师", "技术总监")));
        when(opsService.customMemberLabelTitles(WS, "company")).thenReturn(new ArrayList<String>());
        modelSays("{\"intent\":\"manage_policy\",\"draft\":{\"policyAction\":\"member_labels\","
                + "\"labelKind\":\"role\",\"labelAction\":\"remove\",\"labelValues\":[\"架构师\"]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("职能标签去掉架构师"));
        assertTrue(chat.getMissing().isEmpty(), missingText(chat));

        ArgumentCaptor<MemberLabelOptions> body = ArgumentCaptor.forClass(MemberLabelOptions.class);
        service.confirm(USER, WS, confirmOf(chat.getRequestId()));
        verify(opsService).saveMemberLabelOptions(eq(USER), eq(WS), body.capture());
        assertEquals(Arrays.asList("技术总监"), body.getValue().getRoleTitles());
    }

    @Test
    void managePolicyMemberLabelsNeedsKind() {
        member(USER);
        modelSays("{\"intent\":\"manage_policy\",\"draft\":{\"policyAction\":\"member_labels\","
                + "\"labelValues\":[\"架构师\"]}}");

        AiAssistantResponse chat = service.chat(USER, WS, WS_NAME, request("加一个架构师标签"));

        assertEquals("labelKind", chat.getMissing().get(0).getField(), missingText(chat));
        assertEquals(3, chat.getMissing().get(0).getOptions().size());
    }

    private static ReleaseAccessScopeDto scopeView(List<String> selected, String[][] options) {
        ReleaseAccessScopeDto view = new ReleaseAccessScopeDto();
        view.setSelected(new ArrayList<String>(selected));
        List<ReleaseAccessScopeDto.Option> list = new ArrayList<ReleaseAccessScopeDto.Option>();
        for (String[] pair : options) {
            list.add(new ReleaseAccessScopeDto.Option(pair[0], pair[1], null));
        }
        view.setOptions(list);
        return view;
    }

    private static AccessPolicyDto capView(List<String> write, List<String> test) {
        AccessPolicyDto view = new AccessPolicyDto();
        Map<String, List<String>> tiers = new HashMap<String, List<String>>();
        tiers.put("write", new ArrayList<String>(write));
        tiers.put("test", new ArrayList<String>(test));
        view.setTiers(tiers);
        List<AccessPolicyDto.Option> options = new ArrayList<AccessPolicyDto.Option>();
        String[][] all = {{"edit_workitem", "编辑工作项"}, {"manage_project", "维护项目资料"},
                {"manage_case", "维护测试用例"}, {"execute_case", "执行用例"},
                {"manage_test_plan", "维护测试计划"}, {"file_defect", "提交缺陷"},
                {"claim_test", "认领测试"}};
        for (String[] pair : all) {
            options.add(new AccessPolicyDto.Option(pair[0], pair[1], null));
        }
        view.setOptions(options);
        return view;
    }

    private static Requirement requirementEntity(String id, String name) {
        Requirement r = new Requirement();
        r.setId(id);
        r.setWorkspaceId(WS);
        r.setName(name);
        r.setStatus("active");
        return r;
    }

    private static ProjectSet projectSet(String id, String name) {
        ProjectSet s = new ProjectSet();
        s.setId(id);
        s.setWorkspaceId(WS);
        s.setName(name);
        s.setStatus("active");
        return s;
    }

    private static BoardColumn boardColumn(String id, String name, String rule) {
        BoardColumn c = new BoardColumn();
        c.setId(id);
        c.setWorkspaceId(WS);
        c.setName(name);
        c.setProcessingRule(rule);
        return c;
    }
}
