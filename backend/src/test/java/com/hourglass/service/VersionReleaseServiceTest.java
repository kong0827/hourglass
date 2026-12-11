package com.hourglass.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AppException;
import com.hourglass.dto.*;
import com.hourglass.entity.*;
import com.hourglass.mapper.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.SimpleTransactionStatus;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.time.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class VersionReleaseServiceTest {
    private final ReleaseMapper mapper = mock(ReleaseMapper.class);
    private final ProjectVersionMapper versions = mock(ProjectVersionMapper.class);
    private final UserMapper users = mock(UserMapper.class);
    private final VersionTaskMapper versionTasks = mock(VersionTaskMapper.class);
    private final WorkspaceMemberMapper members = mock(WorkspaceMemberMapper.class);
    private final ReleasePermissionService permissions = mock(ReleasePermissionService.class);
    private final DeliveryScopeLock locks = mock(DeliveryScopeLock.class);
    private final NotificationEventService notifications = mock(NotificationEventService.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final PlatformTransactionManager tx = mock(PlatformTransactionManager.class);
    private final ObjectMapper json = new ObjectMapper().findAndRegisterModules();
    private final RequirementMapper reqMapper = mock(RequirementMapper.class);
    private final NumberSeqService numberSeq = mock(NumberSeqService.class);
    private final TestPlanCaseMapper planCases = mock(TestPlanCaseMapper.class);
    private final TestCaseTaskMapper caseTasks = mock(TestCaseTaskMapper.class);
    private final TestCaseMapper cases = mock(TestCaseMapper.class);
    private final TestPlanMapper testPlans = mock(TestPlanMapper.class);
    private final AuditService audits = mock(AuditService.class);
    private final WorkActivityService workActivities = mock(WorkActivityService.class);
    private final TaskLogMapper taskLogs = mock(TaskLogMapper.class);
    private final DemandCompletionService demandCompletion = mock(DemandCompletionService.class);
    private final DemandMapper demands = mock(DemandMapper.class);
    private final ReleasePrepService releasePrep = mock(ReleasePrepService.class);
    private final AutomationSettingsService automation = mock(AutomationSettingsService.class);
    private final ReportService reports = mock(ReportService.class);
    private final DemandService demandService = mock(DemandService.class);
    private final VersionReleaseService service = new VersionReleaseService(mapper, versions, reqMapper,
            demands, users, versionTasks, members, locks, permissions, access,
            mock(TaskPublicationService.class), notifications, json, tx, numberSeq,
            planCases, caseTasks, cases, testPlans, audits, workActivities, taskLogs,
            mock(CaseSetService.class), demandCompletion, releasePrep, automation, reports, demandService);
    private final Map<String, VersionReleasePlan> plans = new HashMap<String, VersionReleasePlan>();
    private final Map<String, VersionRelease> records = new HashMap<String, VersionRelease>();
    private final Map<String, List<VersionReleaseItem>> items = new HashMap<String, List<VersionReleaseItem>>();
    private final Map<String, ProjectVersion> versionObjects = new HashMap<String, ProjectVersion>();
    private final Map<String, List<Task>> versionScopes = new HashMap<String, List<Task>>();
    private final Map<String, List<PlanVersionRow>> planVersionRows = new HashMap<String, List<PlanVersionRow>>();
    private final List<Task> scope = new ArrayList<Task>();
    private final List<TaskVersionBinding> bindings = new ArrayList<TaskVersionBinding>();
    private final List<AiAgentBusinessEvent> events = new ArrayList<AiAgentBusinessEvent>();
    private ProjectVersion version;
    private static final OffsetDateTime TIME = OffsetDateTime.now(ZoneOffset.UTC).minusDays(2).withNano(0);
    private static final String DIGEST = String.join("", Collections.nCopies(64, "a"));

    @BeforeEach void setup() {
        TransactionSynchronizationManager.initSynchronization();
        TransactionSynchronizationManager.setActualTransactionActive(true);
        service.setEventPublisher(e -> events.add((AiAgentBusinessEvent) e));
        when(automation.enabled(anyString(), anyString())).thenReturn(true);
        version = new ProjectVersion(); version.setId("V"); version.setWorkspaceId("W"); version.setReqId("P");
        version.setName("1.0"); version.setRevision(0L); version.setStatus("active");
        versionObjects.put("V", version);
        when(versions.selectById(anyString())).thenAnswer(i -> versionObjects.get(i.getArgument(0)));
        when(versions.selectByIdForUpdate(eq("W"), anyString())).thenAnswer(i -> versionObjects.get(i.getArgument(1)));
        when(members.selectDeliveryAccessForUpdate(eq("W"), anyString(), isNull())).thenReturn(Collections.singletonMap("role", "admin"));
        Requirement project = new Requirement(); project.setId("P"); project.setWorkspaceId("W"); project.setName("Project");
        when(mapper.selectProjectForUpdate("W", "P")).thenReturn(project);
        when(reqMapper.selectById("P")).thenReturn(project);
        AppUser actor = new AppUser(); actor.setDisplayName("Recorder"); when(users.selectById("U")).thenReturn(actor);
        AppUser executor = new AppUser(); executor.setDisplayName("Executor"); when(users.selectById("E")).thenReturn(executor);
        scope.add(task("T1")); scope.add(task("T2"));
        versionScopes.put("V", scope);
        when(mapper.selectScope(eq("W"), anyString())).thenAnswer(i ->
                versionScopes.getOrDefault(i.getArgument(1), Collections.<Task>emptyList()));
        when(mapper.selectScopeForVersions(eq("W"), anyList())).thenAnswer(i -> {
            List<String> ids = i.getArgument(1);
            Map<String, Task> union = new LinkedHashMap<String, Task>();
            for (String id : ids) for (Task task : versionScopes.getOrDefault(id, Collections.<Task>emptyList())) union.put(task.getId(), task);
            return new ArrayList<Task>(union.values());
        });
        bindings.add(binding("T1", "V", "1.0")); bindings.add(binding("T2", "V", "1.0"));
        when(mapper.selectTaskVersionRowsForUpdate(eq("W"), anyList())).thenAnswer(i -> {
            List<String> ids = i.getArgument(1);
            return bindings.stream().filter(row -> ids.contains(row.getTaskId())).collect(java.util.stream.Collectors.toList());
        });
        when(mapper.selectTaskForUpdate(eq("W"), anyString())).thenAnswer(i -> scope.stream().filter(t -> t.getId().equals(i.getArgument(1))).findFirst().orElse(null));
        when(mapper.selectPlanForUpdate(eq("W"), anyString())).thenAnswer(i -> plans.get(i.getArgument(1)));
        when(mapper.selectPlan(eq("W"), anyString())).thenAnswer(i -> plans.get(i.getArgument(1)));
        when(mapper.selectPlans(eq("W"), anyString())).thenAnswer(i -> new ArrayList<VersionReleasePlan>(plans.values()));
        when(mapper.selectPlannedTaskIds(eq("W"), anyString())).thenAnswer(i -> new ArrayList<String>(plans.get(i.getArgument(1)).getPlannedTaskIds()));
        when(mapper.selectPlannedTaskIdsForUpdate(eq("W"), anyString())).thenAnswer(i -> new ArrayList<String>(plans.get(i.getArgument(1)).getPlannedTaskIds()));
        when(mapper.insertPlan(any())).thenAnswer(i -> { VersionReleasePlan p = i.getArgument(0); plans.put(p.getId(), p); return 1; });
        when(mapper.updatePlan(any())).thenAnswer(i -> { VersionReleasePlan p = i.getArgument(0); p.setRevision(p.getRevision() + 1); plans.put(p.getId(), p); return 1; });
        when(mapper.insertPlanTask(anyString(), anyString(), anyString())).thenReturn(1);
        when(mapper.insertPlanVersion(anyString(), anyString(), anyString(), anyString())).thenAnswer(i -> {
            PlanVersionRow row = new PlanVersionRow(); row.setVersionId(i.getArgument(2)); row.setReqId(i.getArgument(3));
            planVersionRows.computeIfAbsent(i.getArgument(1), k -> new ArrayList<PlanVersionRow>()).add(row);
            return 1;
        });
        when(mapper.deletePlanVersions(anyString(), anyString())).thenAnswer(i -> planVersionRows.remove(i.getArgument(1)) == null ? 0 : 1);
        when(mapper.selectPlanVersions(eq("W"), anyString())).thenAnswer(i ->
                new ArrayList<PlanVersionRow>(planVersionRows.getOrDefault(i.getArgument(1), Collections.<PlanVersionRow>emptyList())));
        when(mapper.countPlanVersions(eq("W"), anyString())).thenAnswer(i ->
                planVersionRows.getOrDefault(i.getArgument(1), Collections.<PlanVersionRow>emptyList()).size());
        when(versions.isVersionEffectivelyReleased(eq("W"), anyString())).thenAnswer(i -> {
            String vid = i.getArgument(1);
            return records.values().stream().anyMatch(r -> vid.equals(r.getVersionId())
                    && "success".equals(r.getResult()) && "production".equals(r.getEnvironment())
                    && ("deploy".equals(r.getOperation()) || "redeploy".equals(r.getOperation()))
                    && records.values().stream().noneMatch(rb -> "rollback".equals(rb.getOperation())
                            && "success".equals(rb.getResult()) && r.getId().equals(rb.getRelatedReleaseId())));
        });
        when(versions.markReleased(eq("W"), anyString(), any())).thenReturn(1);
        when(versions.unmarkReleased(eq("W"), anyString())).thenReturn(1);
        when(mapper.completePlan(eq("W"), anyString(), anyLong())).thenAnswer(i -> { VersionReleasePlan p = plans.get(i.getArgument(1)); p.setStatus("completed"); p.setRevision(p.getRevision() + 1); return 1; });
        when(mapper.reopenPlan(eq("W"), anyString(), anyLong())).thenAnswer(i -> {
            VersionReleasePlan p = plans.get(i.getArgument(1));
            if (p == null) return 0;
            p.setStatus("ready"); p.setRevision(p.getRevision() + 1); return 1;
        });
        when(mapper.deletePlanRow(eq("W"), anyString())).thenAnswer(i -> plans.remove(i.getArgument(1)) == null ? 0 : 1);
        when(mapper.selectByKeyForUpdate(eq("W"), anyString(), anyString())).thenAnswer(i -> records.get(i.getArgument(2)));
        when(mapper.insertRecord(any())).thenAnswer(i -> { VersionRelease r = i.getArgument(0); records.put(r.getIdempotencyKey(), r); return 1; });
        when(mapper.insertItem(any())).thenAnswer(i -> { VersionReleaseItem item = i.getArgument(0); items.computeIfAbsent(item.getReleaseId(), k -> new ArrayList<VersionReleaseItem>()).add(item); return 1; });
        when(mapper.selectItemsForUpdate(eq("W"), anyString())).thenAnswer(i -> new ArrayList<VersionReleaseItem>(items.getOrDefault(i.getArgument(1), Collections.emptyList())));
        when(mapper.selectRecordForUpdate(eq("W"), anyString())).thenAnswer(i -> records.values().stream().filter(r -> r.getId().equals(i.getArgument(1))).findFirst().orElse(null));
        when(mapper.selectRecordsForUpdate(eq("W"), anyString())).thenAnswer(i -> records.values().stream()
                .filter(r -> i.getArgument(1).equals(r.getVersionId())).collect(java.util.stream.Collectors.toList()));
        when(mapper.insertLog(anyString(), anyString(), anyString(), anyString(), any(), anyString())).thenReturn(1);
        when(tx.getTransaction(any())).thenReturn(new SimpleTransactionStatus());
    }
    @AfterEach void teardown() { TransactionSynchronizationManager.clear(); }

    @Test void successWritesReleaseNodeIntoEachPublishedTaskTimelineAndReplayDoesNotDuplicate() {
        ReleaseConfirmRequest r = request(plan("production"), "release-node");
        VersionRelease saved = confirm(r);
        org.mockito.ArgumentCaptor<TaskLog> captor = org.mockito.ArgumentCaptor.forClass(TaskLog.class);
        verify(taskLogs, times(2)).insert(captor.capture());
        List<TaskLog> logs = captor.getAllValues();
        assertEquals(Arrays.asList("T1", "T2"), logs.stream().map(TaskLog::getTaskId).collect(java.util.stream.Collectors.toList()));
        for (TaskLog entry : logs) {
            assertEquals("W", entry.getWorkspaceId());
            assertEquals("U", entry.getActorId());
            assertEquals("release", entry.getAction());
            assertTrue(entry.getDetail().contains("随版本「1.0」发布到生产"), entry.getDetail());
            assertTrue(entry.getDetail().contains("执行人 Executor"), entry.getDetail());
            assertTrue(entry.getChangeData().contains(saved.getId()), entry.getChangeData());
            assertTrue(entry.getChangeData().contains("\"versionName\":\"1.0\""), entry.getChangeData());
        }
        assertSame(saved, service.confirm("U", "W", "V", r));
        verify(taskLogs, times(2)).insert(any(TaskLog.class));
    }
    @Test void failedReleaseRecordWritesNoTaskTimelineNode() {
        ReleaseConfirmRequest r = request(plan("production"), "release-node-failed");
        r.setResult("failed"); r.setFailureReason("build failed");
        confirm(r);
        verifyNoInteractions(taskLogs);
        verifyNoInteractions(demandCompletion);
    }
    @Test void successfulProductionReleaseRefreshesAffectedDemandsOnce() {
        scope.get(0).setDemandId("D1"); scope.get(1).setDemandId("D1");
        confirm(request(plan("production"), "demand-refresh"));
        verify(demandCompletion).refreshCompletion(eq("W"),
                org.mockito.ArgumentMatchers.<Collection<String>>argThat(
                        ids -> new ArrayList<String>(ids).equals(Arrays.asList("D1"))));
    }
    @Test void successPublishesVersionPublishedEventForProject() {
        confirm(request(plan("production"), "publish-event"));
        assertTrue(events.stream().anyMatch(e -> "version.published".equals(e.getType())
                && "P".equals(e.getProjectId()) && "W".equals(e.getWorkspaceId())));
    }
    @Test void failedRecordDoesNotPublishVersionPublishedEvent() {
        ReleaseConfirmRequest r = request(plan("production"), "failed-no-event");
        r.setResult("failed"); r.setFailureReason("build failed");
        confirm(r);
        assertTrue(events.isEmpty());
    }
    @Test void nonProductionSuccessDoesNotTouchDemandCompletion() {
        scope.get(0).setDemandId("D1");
        confirm(request(plan("test"), "test-refresh"));
        verifyNoInteractions(demandCompletion);
    }
    @Test void rollbackRefreshesCurrentAndSnapshotDemands() {
        scope.get(0).setDemandId("D1"); scope.get(1).setDemandId("D1");
        VersionRelease first = confirm(request(plan("production"), "before-rollback"));
        scope.get(0).setDemandId("D2");
        ReleaseConfirmRequest r = request(null, "rollback-refresh"); r.setOperation("rollback"); r.setRelatedReleaseId(first.getId());
        r.setActualTaskIds(Collections.singletonList("T1")); r.setDeviationReason("Rollback delivered work");
        confirm(r);
        verify(demandCompletion, times(2)).refreshCompletion(eq("W"), anyCollection());
        verify(demandCompletion).refreshCompletion(eq("W"),
                org.mockito.ArgumentMatchers.<Collection<String>>argThat(
                        ids -> new ArrayList<String>(ids).equals(Arrays.asList("D2", "D1"))));
    }
    @Test void legacyCrossProjectDemandIsSnapshottedWithoutBlockingOrForcingDeviation() {
        /* sql/106 口径 7：任务与需求的跨项目关联只读保留，快照仍要留下需求编号与标题，
           且不能因为需求目标版本属于原项目就要求每次发布填写偏离原因 */
        scope.get(0).setDemandId("D9");
        Demand legacy = new Demand();
        legacy.setId("D9"); legacy.setWorkspaceId("W"); legacy.setReqId("OTHER");
        legacy.setDemandNo(9); legacy.setTitle("跨项目需求"); legacy.setVersionName("1.0-legacy");
        when(demands.selectByIds("W", Arrays.asList("D9"))).thenReturn(Collections.singletonList(legacy));

        VersionRelease saved = confirm(request(plan("production"), "legacy-demand"));

        VersionReleaseItem item = saved.getItems().stream()
                .filter(i -> "T1".equals(i.getTaskId())).findFirst().orElseThrow(AssertionError::new);
        assertEquals(Integer.valueOf(9), item.getDemandNo());
        assertEquals("跨项目需求", item.getDemandTitle());
        assertNull(item.getTargetVersionId(), "历史版本已清 version_id，只保留名称快照");
        assertEquals("1.0-legacy", item.getTargetVersionName());
        assertNull(saved.getDeviationReason(), "存量跨项目关联不应产生警告");
    }
    @Test void releaseNotificationRuleOffStillRecordsReleaseButSkipsOwners() {
        when(automation.enabled("W", AutomationSettingsService.RELEASE_NOTIFY)).thenReturn(false);
        VersionRelease saved = confirm(request(plan("production"), "rule-off"));
        assertNotNull(saved);

        TransactionSynchronizationManager.getSynchronizations().forEach(s -> s.afterCommit());

        verifyNoInteractions(notifications);
        verify(reports).scheduleVersionReport(eq("W"), eq("V"), eq("1.0"), eq("Project"), eq("P"), any());
    }
    @Test void subsetIsExplicitAndOmittedPlanTaskGetsImmutableSnapshot() {
        ReleaseConfirmRequest r = request(plan("production"), "one"); r.setActualTaskIds(Collections.singletonList("T1")); r.setDeviationReason("Only first batch deployed");
        VersionRelease saved = confirm(r);
        assertEquals(1, saved.getPublishedCount()); assertEquals(1, saved.getExcludedCount()); assertEquals(2, saved.getItems().size());
        assertEquals("published", saved.getItems().get(0).getDisposition()); assertEquals("not_selected", saved.getItems().get(1).getDisposition());
        assertEquals("Only first batch deployed", saved.getItems().get(1).getReason());
        scope.get(0).setTitle("renamed"); assertEquals("T1", saved.getItems().get(0).getTitle());
        assertNull(scope.get(0).getPublishedAt()); assertEquals("done", scope.get(0).getBoardColumn());
        assertEquals("E", saved.getExecutorUserId()); assertEquals("Executor", saved.getExecutorName()); assertEquals("U", saved.getReleasedBy());
        assertEquals(TIME.toLocalDateTime(), saved.getOccurredAt()); assertTrue(saved.getRecordedAt().isAfter(saved.getOccurredAt()));
        verifyNoInteractions(notifications); assertEquals(1, TransactionSynchronizationManager.getSynchronizations().size());
        TransactionSynchronizationManager.getSynchronizations().forEach(s -> s.afterCommit());
        verify(notifications).notifyLinkedAsAnyActor(anyString(), anyString(), eq("W"), anyString(), eq("version_released"),
                anyString(), anyString(), eq("version"), eq("V"), eq("P"), eq(Collections.singletonList("P")));
        verify(versions, never()).update(any());
        verify(versions, never()).touchRevision(anyString(), anyString());
    }
    @ParameterizedTest @ValueSource(strings = {"", "Only first batch deployed"})
    void previewIncludesOmittedTaskDetailAndExplicitReason(String reason) {
        ReleaseConfirmRequest r = request(plan("production"), "omitted-detail");
        r.setActualTaskIds(Collections.singletonList("T1")); r.setDeviationReason(reason);
        ReleasePreviewResponse p = service.preview("U", "W", "V", r);
        assertEquals(1, p.getCandidates().size()); assertEquals(1, p.getExcluded().size());
        ReleasePreviewResponse.ExcludedTask excluded = p.getExcluded().get(0);
        assertSame(scope.get(1), excluded.getTask()); assertEquals("T2", excluded.getTask().getId());
        assertEquals(reason.isEmpty() ? "本次实际范围未选择" : reason, excluded.getReason());
        assertEquals(Collections.singletonList("V"), excluded.getTask().getVersionIds());
        assertEquals(Collections.singletonList("1.0"), excluded.getTask().getVersionNames());
    }
    @Test void previewLoadsTwoAlignedVersionsInOneLockedBatchWithoutReplacingTasks() {
        ReleaseConfirmRequest r = request(plan("test"), "two-versions");
        bindings.add(0, binding("T1", "V2", "2.0"));
        scope.get(0).setVersionIds(Collections.singletonList("stale"));
        scope.get(0).setVersionNames(Collections.singletonList("stale name"));
        clearInvocations(mapper);
        ReleasePreviewResponse p = service.preview("U", "W", "V", r);
        assertEquals(2, p.getCandidates().size()); assertSame(scope.get(0), p.getCandidates().get(0));
        assertEquals(Arrays.asList("V", "V2"), p.getCandidates().get(0).getVersionIds());
        assertEquals(Arrays.asList("1.0", "2.0"), p.getCandidates().get(0).getVersionNames());
        verify(mapper).selectTaskVersionRowsForUpdate("W", Arrays.asList("T1", "T2"));
        verify(mapper, never()).selectTaskForUpdate(anyString(), anyString());
        r.setScopeToken(p.getScopeToken()); r.setPlanRevision(p.getPlanRevision());
        assertEquals(2, service.confirm("U", "W", "V", r).getPublishedCount());
    }
    @ParameterizedTest @ValueSource(strings = {"selected", "omitted", "scope"})
    void versionMembershipAndNamesOfAllTokenTasksInvalidateConfirmation(String context) {
        ReleaseConfirmRequest r = request(plan("test"), "version-context");
        scope.add(task("T3")); bindings.add(binding("T3", "V", "1.0"));
        r.setActualTaskIds(Collections.singletonList("T1")); r.setDeviationReason("Subset delivery");
        preview(r);
        String id = "selected".equals(context) ? "T1" : "omitted".equals(context) ? "T2" : "T3";
        bindings.stream().filter(row -> id.equals(row.getTaskId())).findFirst().get().setVersionName("renamed");
        bindings.add(binding(id, "V2", "2.0"));
        code(409, () -> service.confirm("U", "W", "V", r));
        verify(mapper, never()).insertRecord(any());
    }
    @Test void scopedVersionHydrationBatchesAt500AndKeepsUnboundTasks() {
        ReleaseConfirmRequest r = request(plan("test"), "batched-versions");
        for (int i = 3; i <= 501; i++) scope.add(task(String.format("X%04d", i)));
        Task unbound = scope.get(2); unbound.setVersionIds(Collections.singletonList("stale"));
        unbound.setVersionNames(Collections.singletonList("stale name"));
        clearInvocations(mapper);
        ReleasePreviewResponse p = service.preview("U", "W", "V", r);
        assertEquals(2, p.getCandidates().size()); assertEquals(501, scope.size());
        assertSame(unbound, scope.get(2)); assertTrue(unbound.getVersionIds().isEmpty()); assertTrue(unbound.getVersionNames().isEmpty());
        org.mockito.ArgumentCaptor<List<String>> batches = org.mockito.ArgumentCaptor.forClass(List.class);
        verify(mapper, times(2)).selectTaskVersionRowsForUpdate(eq("W"), batches.capture());
        assertEquals(500, batches.getAllValues().get(0).size()); assertEquals(1, batches.getAllValues().get(1).size());
        List<String> ids = new ArrayList<String>(batches.getAllValues().get(0)); ids.addAll(batches.getAllValues().get(1));
        assertEquals(new ArrayList<String>(new TreeSet<String>(ids)), ids);
    }
    @Test void failureThenRealRetrySamePlanCompletesOnlyOnSuccess() {
        VersionReleasePlan plan = plan("production"); ReleaseConfirmRequest failed = request(plan, "failure"); failed.setResult("failed"); failed.setFailureReason("build failed");
        VersionRelease first = confirm(failed); assertEquals("candidate", first.getItems().get(0).getDisposition()); assertEquals("ready", plan.getStatus());
        assertTrue(TransactionSynchronizationManager.getSynchronizations().isEmpty());
        ReleaseConfirmRequest retry = request(plan, "retry"); retry.setRelatedReleaseId(first.getId()); retry.setDeviationReason("New external attempt after repair");
        VersionRelease second = confirm(retry); assertNotEquals(first.getId(), second.getId()); assertEquals("completed", plan.getStatus());
    }
    @Test void twoPlansTwoSuccessesAndReleasedVersionDoesNotBlockEvents() {
        /* 两个计划都在版本发布前建好：已发布版本不能再新建计划，但已有计划的事件照常登记 */
        VersionReleasePlan first = plan("test");
        VersionReleasePlan second = plan("production");
        confirm(request(first, "test"));
        version.setStatus("released");
        confirm(request(second, "prod"));
        assertNotEquals(first.getId(), second.getId()); assertEquals(2, records.size()); assertEquals(1, TransactionSynchronizationManager.getSynchronizations().size());
    }
    @Test void sameKeyReplayBeforeCompletedPlanReadAndNoDuplicateNotification() {
        ReleaseConfirmRequest r = request(plan("production"), "key"); VersionRelease saved = confirm(r);
        clearInvocations(mapper); assertSame(saved, service.confirm("U", "W", "V", r));
        verify(mapper, never()).selectPlanForUpdate(anyString(), anyString()); verify(mapper, never()).insertRecord(any());
        assertEquals(1, TransactionSynchronizationManager.getSynchronizations().size()); r.setNotes("changed"); code(409, () -> service.confirm("U", "W", "V", r));
    }
    @Test void completedPlanCannotBeReusedOrEdited() {
        VersionReleasePlan plan = plan("production"); confirm(request(plan, "first")); code(409, () -> service.preview("U", "W", "V", request(plan, "new")));
        ReleasePlanRequest update = planRequest("production"); update.setId(plan.getId()); update.setRevision(plan.getRevision()); code(409, () -> service.savePlan("U", "W", "V", update));
    }
    @Test void incompleteFactualSuccessNeedsReasonButIsNotExcluded() {
        VersionReleasePlan plan = plan("production"); scope.get(0).setBoardColumn("doing"); ReleaseConfirmRequest r = request(plan, "incomplete");
        ReleasePreviewResponse p = service.preview("U", "W", "V", r); assertEquals(2, p.getCandidates().size()); assertTrue(p.getExcluded().isEmpty()); assertTrue(p.isRequiresDeviationReason());
        r.setScopeToken(p.getScopeToken()); r.setPlanRevision(p.getPlanRevision()); code(422, () -> service.confirm("U", "W", "V", r));
        r.setDeviationReason("Manager records anomalous real deployment");
        VersionRelease recorded = confirm(r);
        assertEquals(2, recorded.getPublishedCount());
        assertEquals("doing", recorded.getItems().get(0).getBoardColumn());
        assertEquals("doing", scope.get(0).getBoardColumn());
    }
    @ParameterizedTest @ValueSource(strings = {"task", "artifact", "time", "target", "executor", "plan"})
    void allConfirmationContextIsHashed(String change) {
        ReleaseConfirmRequest r = request(plan("production"), "context"); preview(r);
        if (change.equals("task")) scope.get(0).setTitle("changed"); if (change.equals("artifact")) r.setArtifactRef("build2");
        if (change.equals("time")) r.setOccurredAt(TIME.minusHours(1)); if (change.equals("target")) r.setTargetKeys(Collections.singletonList("other"));
        if (change.equals("executor")) r.setExecutorUserId("U"); if (change.equals("plan")) plans.get(r.getPlanId()).setRevision(1L);
        code(409, () -> service.confirm("U", "W", "V", r)); verify(mapper, never()).insertRecord(any());
    }
    @Test void duplicateMissingForeignAndEmptyActualTasksReject() {
        ReleaseConfirmRequest r = request(plan("production"), "invalid"); r.setActualTaskIds(Arrays.asList("T1", "T1")); code(400, () -> service.preview("U", "W", "V", r));
        r.setActualTaskIds(Collections.singletonList("missing")); code(400, () -> service.preview("U", "W", "V", r)); r.setActualTaskIds(Collections.emptyList()); preview(r); code(422, () -> service.confirm("U", "W", "V", r));
        r.setActualTaskIds(Collections.singletonList("T1")); scope.get(0).setReqId("foreign"); code(409, () -> service.preview("U", "W", "V", r));
    }
    @Test void emergencyAndRollbackUseSavedIdentityWithTargetSubset() {
        VersionRelease first = confirm(request(plan("production"), "first")); ReleaseConfirmRequest r = request(null, "rollback"); r.setOperation("rollback"); r.setRelatedReleaseId(first.getId());
        r.setTargetKeys(Collections.singletonList("a")); r.setActualTaskIds(Collections.singletonList("T1")); r.setDeviationReason("Rollback first target");
        scope.clear(); VersionRelease saved = confirm(r); assertEquals("rolled_back", saved.getItems().get(0).getDisposition()); assertEquals("T1", saved.getItems().get(0).getTitle()); assertEquals(0, saved.getPublishedCount());
        r.setTargetKeys(Collections.singletonList("outside")); code(400, () -> service.preview("U", "W", "V", r));
    }
    @Test void redeployRequiresMatchingSuccessfulVersionEnvironmentArtifactAndTargets() {
        VersionRelease original = confirm(request(plan("production"), "original")); ReleaseConfirmRequest r = request(null, "redeploy"); r.setOperation("redeploy"); r.setRelatedReleaseId(original.getId()); r.setDeviationReason("Reinstall same artifact");
        assertEquals("redeploy", confirm(r).getOperation()); r.setArtifactDigest(String.join("", Collections.nCopies(64, "b"))); code(400, () -> service.preview("U", "W", "V", r));
    }
    @Test void artifactDigestIsOptionalButRejectsIncompleteValue() {
        ReleaseConfirmRequest r = request(plan("test"), "optional-digest");
        r.setArtifactDigest(null);
        assertNull(confirm(r).getArtifactDigest());
        ReleaseConfirmRequest shortDigest = request(null, "short-digest");
        shortDigest.setArtifactDigest("864967b402570fa42e0192315b1e99bd3cb007b4");
        code(400, () -> service.preview("U", "W", "V", shortDigest));
    }
    @Test void deployWithoutArtifactOrTargetsIsRecordedAsFact() {
        ReleaseConfirmRequest r = request(null, "no-artifact");
        r.setArtifactRef(null); r.setArtifactDigest(null); r.setTargetKeys(Collections.emptyList()); r.setCoverage("unknown");
        ReleasePreviewResponse p = service.preview("U", "W", "V", r);
        assertTrue(p.isCanPublish()); assertFalse(p.isRequiresDeviationReason());
        r.setScopeToken(p.getScopeToken()); r.setPlanRevision(p.getPlanRevision());
        VersionRelease saved = service.confirm("U", "W", "V", r);
        assertNull(saved.getArtifactRef()); assertTrue(saved.getTargetKeys().isEmpty());
    }
    @Test void changedArtifactAfterSuccessfulProductionIsNoticeNotBlocked() {
        VersionRelease first = confirm(request(plan("production"), "artifact-first"));
        ReleaseConfirmRequest r = request(null, "artifact-second");
        r.setArtifactRef("build2");
        ReleasePreviewResponse p = service.preview("U", "W", "V", r);
        assertFalse(p.isRequiresDeviationReason());
        assertTrue(p.isCanPublish());
        assertTrue(p.getNotices().stream().anyMatch(n -> n.contains("制品")), p.getNotices().toString());
        r.setScopeToken(p.getScopeToken()); r.setPlanRevision(p.getPlanRevision());
        VersionRelease second = service.confirm("U", "W", "V", r);
        assertEquals("build2", second.getArtifactRef());
        assertNotEquals(first.getArtifactRef(), second.getArtifactRef());
    }
    @Test void redeployWithoutArtifactInheritsReferencedEventArtifact() {
        VersionRelease original = confirm(request(plan("production"), "inherit-original"));
        ReleaseConfirmRequest r = request(null, "inherit-redeploy");
        r.setOperation("redeploy"); r.setRelatedReleaseId(original.getId());
        r.setArtifactRef(null); r.setArtifactDigest(null); r.setDeviationReason("Reinstall same artifact");
        VersionRelease again = confirm(r);
        assertEquals(original.getArtifactRef(), again.getArtifactRef());
        assertEquals(original.getArtifactDigest(), again.getArtifactDigest());
    }
    @Test void rollbackStillRequiresExplicitTargets() {
        VersionRelease first = confirm(request(plan("production"), "rollback-targets"));
        ReleaseConfirmRequest r = request(null, "rollback-no-target");
        r.setOperation("rollback"); r.setRelatedReleaseId(first.getId());
        r.setTargetKeys(Collections.emptyList()); r.setDeviationReason("Rollback without target");
        code(400, () -> service.preview("U", "W", "V", r));
    }
    @Test void testRecordsDoNotNotifyAndReplayLookupIsReadOnly() {
        VersionRelease record = confirm(request(plan("test"), "test")); assertTrue(TransactionSynchronizationManager.getSynchronizations().isEmpty());
        when(mapper.selectByKey("W", "V", "test")).thenReturn(record); when(mapper.selectItems("W", record.getId())).thenReturn(record.getItems());
        assertEquals(Collections.singletonList(record), service.records("U", "W", "V", "test")); verifyNoInteractions(notifications);
    }
    @Test void developerExecutorIsAcceptedWithoutProjectManagementPermission() {
        ReleaseConfirmRequest r = request(plan("production"), "developer-executor");
        when(members.selectDeliveryAccessForUpdate("W", "E", null)).thenReturn(Collections.singletonMap("role", "developer"));
        doThrow(new AppException(403, "executor is not a manager")).when(permissions).assertManageReleaseForUpdate("E", "W", "P");
        clearInvocations(permissions);
        assertEquals("E", confirm(r).getExecutorUserId());
        verify(permissions, times(2)).assertManageReleaseForUpdate("U", "W", "P");
        verify(permissions, never()).assertManageReleaseForUpdate("E", "W", "P");
    }
    @ParameterizedTest @ValueSource(strings = {"departed", "roleless"})
    void executorCurrentMembershipIsRequiredInPreviewAndRecheckedOnConfirm(String state) {
        ReleaseConfirmRequest r = request(plan("production"), "executor-membership"); preview(r);
        when(members.selectDeliveryAccessForUpdate("W", "E", null)).thenReturn(
                "departed".equals(state) ? null : Collections.singletonMap("role", null));
        code(400, () -> service.confirm("U", "W", "V", r));
        code(400, () -> service.preview("U", "W", "V", r));
        verify(mapper, never()).insertRecord(any());
    }
    @ParameterizedTest @ValueSource(strings = {"missing", "disabled"})
    void executorIdentityMustExistAndBeEnabled(String state) {
        ReleaseConfirmRequest r = request(plan("test"), "executor-identity");
        if ("missing".equals(state)) when(users.selectById("E")).thenReturn(null);
        else users.selectById("E").setDisabled(true);
        code(400, () -> service.preview("U", "W", "V", r));
        verify(mapper, never()).insertRecord(any());
    }
    @Test void preciseTimeAndEmergencyReasonRequired() {
        ReleaseConfirmRequest r = request(null, "bad"); r.setDeviationReason(null); code(400, () -> service.preview("U", "W", "V", r));
        r.setDeviationReason("emergency"); r.setOccurredAt(null); code(400, () -> service.preview("U", "W", "V", r)); r.setOccurredAt(OffsetDateTime.now().plusDays(1)); code(400, () -> service.preview("U", "W", "V", r));
    }
    @Test void snapshotInsertFailureDoesNotScheduleAfterCommit() {
        ReleaseConfirmRequest r = request(plan("production"), "fault"); preview(r); doReturn(0).when(mapper).insertItem(any()); code(409, () -> service.confirm("U", "W", "V", r)); assertTrue(TransactionSynchronizationManager.getSynchronizations().isEmpty());
    }
    @Test void twoIndependentProductionPlansCanEachHaveSuccess() {
        VersionReleasePlan first = plan("production");
        VersionRelease one = confirm(request(first, "production-one"));
        VersionReleasePlan second = plan("production");
        VersionRelease two = confirm(request(second, "production-two"));
        assertNotEquals(one.getId(), two.getId());
        assertNotEquals(one.getPlanId(), two.getPlanId());
        assertEquals(2, records.size());
    }

    @Test void actualVersionMustBelongToPlanVersions() {
        VersionReleasePlan planned = plan("production");
        ProjectVersion other = new ProjectVersion();
        other.setId("V2"); other.setWorkspaceId("W"); other.setReqId("P"); other.setName("2.0"); other.setRevision(0L);
        when(versions.selectById("V2")).thenReturn(other);
        when(versions.selectByIdForUpdate("W", "V2")).thenReturn(other);
        when(mapper.selectScope("W", "V2")).thenReturn(Collections.emptyList());
        ReleaseConfirmRequest r = request(planned, "outside-plan");
        code(400, () -> service.preview("U", "W", "V2", r));
    }

    @Test void canceledPlanCanOnlyRecordAnomalousSuccessWithReason() {
        VersionReleasePlan canceled = plan("production"); canceled.setStatus("canceled");
        ReleaseConfirmRequest r = request(canceled, "canceled"); preview(r);
        code(422, () -> service.confirm("U", "W", "V", r));
        r.setDeviationReason("Deployment happened despite cancellation");
        assertEquals("success", confirm(r).getResult());
        /* 取消是人的决定：发布事实照常记录，但计划不能因此变成已完成 */
        assertEquals("canceled", canceled.getStatus());
        verify(mapper, never()).completePlan(anyString(), anyString(), anyLong());
        verify(releasePrep).notifyCanceledPlanReleased("U", "W", canceled);
    }

    @Test void duplicateProductionDeployOfSameArtifactAndTargetsIsRejected() {
        VersionReleasePlan plan = multiVersionPlan();
        VersionRelease first = confirmVersion(plan, "V", "dup-first", "production", "T1");
        when(mapper.selectReleaseNo("W", first.getId())).thenReturn(7);
        clearInvocations(mapper);

        ReleaseConfirmRequest duplicate = request(plan, "dup-second");
        AppException error = assertThrows(AppException.class, () -> service.preview("U", "W", "V", duplicate));
        assertEquals(409, error.getCode());
        assertTrue(error.getMessage().contains("REL-007"), error.getMessage());
        verify(mapper, never()).insertRecord(any());

        /* 目标范围不同才是新的发布事实 */
        duplicate.setTargetKeys(Collections.singletonList("a"));
        preview(duplicate);
    }

    @Test void readyPlanUpdateRequiresExplicitIdentityRevisionAndReason() {
        VersionReleasePlan saved = plan("production");
        ReleasePlanRequest update = planRequest("production"); update.setId(saved.getId()); update.setRevision(saved.getRevision());
        code(400, () -> service.savePlan("U", "W", "V", update));
        update.setReason("Change scheduled batch"); update.setPlannedTaskIds(Collections.singletonList("T1"));
        VersionReleasePlan changed = service.savePlan("U", "W", "V", update);
        assertEquals(saved.getId(), changed.getId()); assertEquals(1L, changed.getRevision());
        assertEquals(Collections.singletonList("T1"), changed.getPlannedTaskIds());
        code(409, () -> service.savePlan("U", "W", "V", update));
    }

    @Test void reschedulingReadyPlanResetsMilestoneHistory() {
        VersionReleasePlan saved = plan("production");
        ReleasePlanRequest same = planRequest("production");
        same.setId(saved.getId()); same.setRevision(saved.getRevision());
        same.setReason("Keep date"); same.setPlannedTaskIds(Arrays.asList("T1", "T2"));
        same.setPlannedAt(saved.getPlannedAt());
        VersionReleasePlan kept = service.savePlan("U", "W", "V", same);
        verify(releasePrep, never()).resetMilestones(anyString(), anyString());

        ReleasePlanRequest moved = planRequest("production");
        moved.setId(kept.getId()); moved.setRevision(kept.getRevision());
        moved.setReason("Move date"); moved.setPlannedTaskIds(Arrays.asList("T1", "T2"));
        moved.setPlannedAt(kept.getPlannedAt().plusDays(2));
        service.savePlan("U", "W", "V", moved);
        verify(releasePrep).resetMilestones("W", kept.getId());
    }

    @Test void preciseOffsetsNormalizeToUtcAndTaskLimitIsEnforced() {
        ReleaseConfirmRequest r = request(null, "offset");
        r.setOccurredAt(TIME.withOffsetSameInstant(ZoneOffset.ofHours(8)).plusNanos(123456789));
        VersionRelease saved = confirm(r);
        assertEquals(TIME.toLocalDateTime().plusNanos(123456000), saved.getOccurredAt());
        assertEquals(ZoneOffset.UTC, r.getOccurredAt().getOffset());
        r.setActualTaskIds(java.util.stream.IntStream.range(0, 501).mapToObj(i -> "T" + i).collect(java.util.stream.Collectors.toList()));
        code(400, () -> service.preview("U", "W", "V", r));
    }

    @Test void completionDayIsComparedWithActualDayInServerZone() {
        /* 本地凌晨完成、UTC 还停在前一天：两个日期必须先换算到同一时区，否则误报完成日晚于实际时间 */
        LocalDateTime completedLocal = LocalDate.now().minusDays(2).atTime(0, 30);
        for (Task t : scope) t.setCompletedAt(completedLocal);
        ReleaseConfirmRequest r = request(null, "zone-day");
        r.setOccurredAt(completedLocal.atZone(ZoneId.systemDefault()).toOffsetDateTime().withOffsetSameInstant(ZoneOffset.UTC));
        assertTrue(service.preview("U", "W", "V", r).getWarnings().stream().noneMatch(w -> w.contains("完成日晚于实际时间")));
    }

    @Test void completionDayAfterActualDayStillWarns() {
        ReleaseConfirmRequest r = request(null, "late-day");
        LocalDate actualLocalDay = TIME.atZoneSameInstant(ZoneId.systemDefault()).toLocalDate();
        for (Task t : scope) t.setCompletedAt(actualLocalDay.plusDays(1).atTime(10, 0));
        assertTrue(service.preview("U", "W", "V", r).getWarnings().stream().anyMatch(w -> w.contains("完成日晚于实际时间")));
    }

    @Test void replayDoesNotRequireExecutorToRemainAvailableAndLocksMembersInStableOrder() {
        ReleaseConfirmRequest r = request(plan("production"), "replay-executor");
        VersionRelease saved = confirm(r);
        when(members.selectDeliveryAccessForUpdate("W", "E", null)).thenReturn(null);
        when(users.selectById("E")).thenReturn(null);
        clearInvocations(members, permissions);
        assertSame(saved, service.confirm("U", "W", "V", r));
        org.mockito.InOrder order = inOrder(members);
        order.verify(members).selectDeliveryAccessForUpdate("W", "E", null);
        order.verify(members).selectDeliveryAccessForUpdate("W", "U", null);
        verify(permissions, never()).assertManageReleaseForUpdate("E", "W", "P");
    }

    @Test void auditInsertFailureDoesNotScheduleAfterCommit() {
        ReleaseConfirmRequest r = request(plan("production"), "audit-fault"); preview(r);
        when(mapper.insertLog(anyString(), anyString(), anyString(), anyString(), any(), anyString())).thenReturn(0);
        code(409, () -> service.confirm("U", "W", "V", r));
        assertTrue(TransactionSynchronizationManager.getSynchronizations().isEmpty());
    }

    @Test void mapperUsesCurrentUncachedVersionBatchAndOrdersRecordsByOccurrence() throws Exception {
        org.apache.ibatis.session.Configuration configuration = new org.apache.ibatis.session.Configuration();
        configuration.getTypeAliasRegistry().registerAliases("com.hourglass.entity");
        try (java.io.InputStream xml = getClass().getClassLoader().getResourceAsStream("mapper/ReleaseMapper.xml")) {
            assertNotNull(xml);
            new org.apache.ibatis.builder.xml.XMLMapperBuilder(xml, configuration, "mapper/ReleaseMapper.xml", configuration.getSqlFragments()).parse();
        }
        String namespace = "com.hourglass.mapper.ReleaseMapper.";
        Map<String, Object> params = new HashMap<String, Object>(); params.put("workspaceId", "W");
        params.put("versionId", "V"); params.put("taskIds", Arrays.asList("T1", "T2"));
        org.apache.ibatis.mapping.MappedStatement batch = configuration.getMappedStatement(namespace + "selectTaskVersionRowsForUpdate");
        assertFalse(batch.isUseCache()); assertTrue(batch.isFlushCacheRequired());
        String bindingSql = batch.getBoundSql(params).getSql().replaceAll("\\s+", " ").trim();
        assertTrue(bindingSql.contains("pv.workspace_id = vt.workspace_id")); assertTrue(bindingSql.contains("pv.req_id = t.req_id"));
        assertTrue(bindingSql.endsWith("ORDER BY vt.task_id, vt.version_id FOR UPDATE"));
        String scopeSql = configuration.getMappedStatement(namespace + "selectScope").getBoundSql(params).getSql();
        assertFalse(scopeSql.contains("blocked, vt.version_id")); assertFalse(scopeSql.contains("AS version_name"));
        String recordsSql = configuration.getMappedStatement(namespace + "selectRecords").getBoundSql(params).getSql().replaceAll("\\s+", " ").trim();
        assertTrue(recordsSql.endsWith("ORDER BY occurred_at DESC, recorded_at DESC, id DESC"));
    }

    @Test void releaseRecordsRequireEveryCoveredProjectVisible() {
        /* 发布记录含覆盖项目的工作项/需求快照：只可见部分项目时不能读 */
        VersionProjectMapper coverage = mock(VersionProjectMapper.class);
        when(coverage.selectProjectIds("W", "V")).thenReturn(Arrays.asList("P", "P2"));
        org.springframework.test.util.ReflectionTestUtils.setField(service, "versionProjects", coverage);
        doThrow(new AppException(404, "项目不存在或你没有访问权限：P2"))
                .when(access).assertView("W", "U", "P2");

        AppException ex = assertThrows(AppException.class, () -> service.records("U", "W", "V"));

        assertEquals(404, ex.getCode());
        verifyNoInteractions(mapper);
    }

    @Test void scheduleDefaultsToOpenPlansAndKeepsProjectVisibilityScope() {
        when(access.viewerScope("W", "U")).thenReturn("U");
        when(mapper.selectPlanSchedule("W", LocalDate.parse("2026-11-01"), LocalDate.parse("2026-12-31"), "P",
                "production", Arrays.asList("draft", "ready"), "U", 500))
                .thenReturn(Collections.<ReleasePlanRow>emptyList());
        assertTrue(service.planSchedule("U", "W", "2026-11-01", "2026-12-31", "P", "production", "open").isEmpty());
        verify(access).assertView("W", "U", "P");
    }

    @Test void scheduleAcceptsAllStatusesAndRejectsInvalidFilters() {
        when(access.viewerScope("W", "U")).thenReturn(null);
        when(mapper.selectPlanSchedule("W", null, null, null, null, null, null, 500))
                .thenReturn(Collections.<ReleasePlanRow>emptyList());
        assertTrue(service.planSchedule("U", "W", null, null, null, null, "all").isEmpty());
        code(400, () -> service.planSchedule("U", "W", "2026-13-01", null, null, null, null));
        code(400, () -> service.planSchedule("U", "W", "2026-12-31", "2026-11-01", null, null, null));
        code(400, () -> service.planSchedule("U", "W", null, null, null, "prod", null));
        code(400, () -> service.planSchedule("U", "W", null, null, null, null, "done"));
    }

    @Test void multiVersionPlanSavesUnionScopeAcrossProjectsAndKeepsAnchor() {
        ProjectVersion second = new ProjectVersion(); second.setId("V2"); second.setWorkspaceId("W"); second.setReqId("P2");
        second.setName("2.0"); second.setStatus("active"); versionObjects.put("V2", second);
        Requirement other = new Requirement(); other.setId("P2"); other.setWorkspaceId("W"); other.setName("Other");
        when(reqMapper.selectById("P2")).thenReturn(other);
        Task t3 = task("T3"); t3.setReqId("P2");
        versionScopes.put("V2", Collections.singletonList(t3));
        bindings.add(binding("T3", "V2", "2.0"));
        ReleasePlanRequest request = planRequest("production");
        request.setVersionIds(Arrays.asList("V2", "V"));
        request.setPlannedTaskIds(Arrays.asList("T1", "T3"));

        VersionReleasePlan saved = service.savePlan("U", "W", "V", request);

        assertEquals(Arrays.asList("V", "V2"), saved.getVersionIds());
        assertEquals(2, saved.getVersionCount());
        assertEquals(0, saved.getReleasedVersionCount());
        assertEquals(Arrays.asList("T1", "T3"), saved.getPlannedTaskIds());
        verify(mapper).insertPlanVersion("W", saved.getId(), "V", "P");
        verify(mapper).insertPlanVersion("W", saved.getId(), "V2", "P2");
        verify(locks).lockProjects("W", "P", "P2");
        verify(permissions).assertManageRelease("U", "W", "P2");
    }

    @Test void releasedVersionCannotJoinNewPlanButExistingPlanKeepsItEditable() {
        ProjectVersion second = new ProjectVersion(); second.setId("V2"); second.setWorkspaceId("W"); second.setReqId("P2");
        second.setName("2.0"); second.setStatus("released"); versionObjects.put("V2", second);
        Requirement other = new Requirement(); other.setId("P2"); other.setWorkspaceId("W"); other.setName("Other");
        when(reqMapper.selectById("P2")).thenReturn(other);
        Task t3 = task("T3"); t3.setReqId("P2");
        versionScopes.put("V2", Collections.singletonList(t3));
        bindings.add(binding("T3", "V2", "2.0"));
        ReleasePlanRequest request = planRequest("production");
        request.setVersionIds(Arrays.asList("V", "V2"));
        request.setPlannedTaskIds(Arrays.asList("T1", "T3"));

        /* 已发布版本不能新加入计划 */
        code(400, () -> service.savePlan("U", "W", "V", request));

        /* 计划保存后才发布的版本保留成员身份：编辑其他字段不被历史数据卡住 */
        second.setStatus("active");
        VersionReleasePlan saved = service.savePlan("U", "W", "V", request);
        second.setStatus("released");
        ReleasePlanRequest keep = planRequest("production");
        keep.setId(saved.getId()); keep.setRevision(saved.getRevision()); keep.setReason("Keep released member");
        keep.setVersionIds(Arrays.asList("V", "V2")); keep.setPlannedTaskIds(Arrays.asList("T1", "T3"));
        VersionReleasePlan kept = service.savePlan("U", "W", "V", keep);
        assertEquals(Arrays.asList("V", "V2"), kept.getVersionIds());

        /* 移出后不能再加入 */
        ReleasePlanRequest remove = planRequest("production");
        remove.setId(kept.getId()); remove.setRevision(kept.getRevision()); remove.setReason("Remove released member");
        remove.setVersionIds(Collections.singletonList("V")); remove.setPlannedTaskIds(Arrays.asList("T1", "T2"));
        VersionReleasePlan removed = service.savePlan("U", "W", "V", remove);
        assertEquals(Collections.singletonList("V"), removed.getVersionIds());
        ReleasePlanRequest readd = planRequest("production");
        readd.setId(removed.getId()); readd.setRevision(removed.getRevision()); readd.setReason("Re-add released member");
        readd.setVersionIds(Arrays.asList("V", "V2")); readd.setPlannedTaskIds(Arrays.asList("T1", "T3"));
        code(400, () -> service.savePlan("U", "W", "V", readd));
    }

    @Test void planScheduleReadinessTakesWorstVerdictAcrossCoveredVersions() {
        VersionReleasePlan saved = multiVersionPlan();
        ReleasePlanRow row = new ReleasePlanRow();
        row.setId(saved.getId()); row.setStatus("ready"); row.setVersionId("V"); row.setReqId("P");
        when(access.viewerScope("W", "U")).thenReturn(null);
        when(mapper.selectPlanSchedule("W", null, null, null, null, null, null, 500))
                .thenReturn(new ArrayList<ReleasePlanRow>(Collections.singletonList(row)));
        ReleaseCheckCase failed = new ReleaseCheckCase();
        failed.setCaseId("C1"); failed.setRequired(true); failed.setResult("failed");
        when(planCases.selectEvidenceCasesByVersion("W", "V")).thenReturn(Collections.singletonList(failed));
        when(testPlans.countByVersion("W", "V")).thenReturn(1);
        when(testPlans.countActiveByVersion("W", "V")).thenReturn(1);

        List<ReleasePlanRow> rows = service.planSchedule("U", "W", null, null, null, null, "all");

        assertEquals("block", rows.get(0).getCheckVerdict());
        assertEquals(Integer.valueOf(1), rows.get(0).getCheckBlockers());
        assertTrue(rows.get(0).getCheckReminders() >= 1);
    }

    @Test void planCompletesOnlyWhenEveryVersionHasProductionSuccess() {
        VersionReleasePlan plan = multiVersionPlan();
        confirmVersion(plan, "V", "v-production", "production", "T1");
        assertEquals("ready", plan.getStatus());
        confirmVersion(plan, "V2", "v2-test", "test", "T3");
        assertEquals("ready", plan.getStatus());
        confirmVersion(plan, "V2", "v2-production", "production", "T3");
        assertEquals("completed", plan.getStatus());
    }

    @Test void legacyPlanWithoutVersionRowsKeepsSingleVersionCompletion() {
        VersionReleasePlan plan = plan("production");
        planVersionRows.remove(plan.getId());
        confirm(request(plan, "legacy"));
        assertEquals("completed", plan.getStatus());
    }

    @Test void readyPlanMustBeCanceledBeforeDeletionAndCancelReleasesAutoDemand() {
        VersionReleasePlan saved = plan("production");
        code(422, () -> service.deletePlan("U", "W", "V", saved.getId(), "cleanup"));
        assertTrue(plans.containsKey(saved.getId()));

        ReleasePlanRequest cancel = planRequest("production");
        cancel.setId(saved.getId()); cancel.setRevision(saved.getRevision()); cancel.setStatus("canceled");
        code(400, () -> service.savePlan("U", "W", "V", cancel));
        cancel.setReason("窗口不再执行");
        VersionReleasePlan canceled = service.savePlan("U", "W", "V", cancel);
        assertEquals("canceled", canceled.getStatus());
        TransactionSynchronizationManager.getSynchronizations().forEach(TransactionSynchronization::afterCommit);
        verify(mapper).deleteAutoDemands("W", saved.getId());

        service.deletePlan("U", "W", "V", saved.getId(), "cleanup");
        assertFalse(plans.containsKey(saved.getId()));
    }

    @Test void completedOrRecordedPlanCannotBeDeleted() {
        VersionReleasePlan saved = plan("production");
        saved.setStatus("completed");
        code(422, () -> service.deletePlan("U", "W", "V", saved.getId(), "cleanup"));

        saved.setStatus("canceled");
        when(mapper.countRecordsByPlan("W", saved.getId())).thenReturn(1);
        code(422, () -> service.deletePlan("U", "W", "V", saved.getId(), "cleanup"));
    }

    @Test void completedPlanReopensOnlyWithReason() {
        VersionReleasePlan saved = plan("production");
        saved.setStatus("completed");
        code(400, () -> service.reopenPlan("U", "W", "V", saved.getId(), null));
        VersionReleasePlan reopened = service.reopenPlan("U", "W", "V", saved.getId(), "回滚后补发剩余项目");
        assertEquals("ready", reopened.getStatus());
        verify(mapper).reopenPlan("W", saved.getId(), 0L);
    }

    @Test void completeFromFactsSettlesReadyPlanOnceVersionFactsHold() {
        VersionReleasePlan saved = plan("production");
        clearInvocations(mapper);
        when(versions.isVersionEffectivelyReleased("W", "V")).thenReturn(true);
        LocalDateTime releasedAt = LocalDateTime.of(2026, 12, 10, 0, 0);
        when(versions.selectEffectiveReleasedAt("W", "V")).thenReturn(releasedAt);

        VersionReleasePlan completed = service.completeFromFacts("U", "W", "V", saved.getId(), "按事实收口");

        assertEquals("completed", completed.getStatus());
        verify(mapper).completePlan("W", saved.getId(), 0L);
        verify(mapper).deleteAutoDemands("W", saved.getId());
        verify(versions).markReleased("W", "V", releasedAt);
        org.mockito.ArgumentCaptor<String> actions = org.mockito.ArgumentCaptor.forClass(String.class);
        verify(mapper, times(2)).insertLog(eq("W"), eq("V"), actions.capture(), eq("U"), any(), any());
        assertEquals(Arrays.asList("release", "plan_complete"), actions.getAllValues());
    }

    @Test void completeFromFactsRejectsPlanWhileAnyVersionStillUndelivered() {
        VersionReleasePlan saved = plan("production");
        when(versions.isVersionEffectivelyReleased("W", "V")).thenReturn(false);

        AppException e = assertThrows(AppException.class,
                () -> service.completeFromFacts("U", "W", "V", saved.getId(), null));

        assertEquals(422, e.getCode());
        assertTrue(e.getMessage().contains("未完成全部需交付项目"));
        verify(mapper, never()).completePlan(anyString(), anyString(), anyLong());
        verify(versions, never()).markReleased(anyString(), anyString(), any());
    }

    @Test void zeroTaskCoverageProjectDoesNotBlockPreviewOrCompletion() {
        /* 计划覆盖了没有工作项的项目：旧规则把它当成「未交付」，计划永远停在就绪 */
        VersionReleasePlan saved = plan("production");
        injectCoverage(
                coverageView("P", "Project", 2, 2, 0),
                coverageView("P2", "Other", 0, 0, 0));
        when(versions.isVersionEffectivelyReleased("W", "V")).thenReturn(true);

        ReleasePreviewResponse preview = service.preview("U", "W", "V", request(saved, "zero-task"));

        assertFalse(preview.isPartialRelease());
        assertFalse(preview.isRequiresDeviationReason());
        assertEquals(Collections.singletonList("P"), preview.getReleaseProjectIds());
        assertTrue(preview.getNotices().stream()
                .anyMatch(n -> n.contains("Other") && n.contains("不参与发布收口")));

        VersionReleasePlan completed = service.completeFromFacts("U", "W", "V", saved.getId(), null);
        assertEquals("completed", completed.getStatus());
    }

    @Test void missingDeliverableCoverageProjectRequiresReasonAndNamesProject() {
        VersionReleasePlan saved = plan("production");
        injectCoverage(
                coverageView("P", "Project", 2, 2, 0),
                coverageView("P2", "Other", 1, 1, 0));
        ReleaseConfirmRequest r = request(saved, "coverage-gap");

        ReleasePreviewResponse preview = service.preview("U", "W", "V", r);
        assertTrue(preview.isPartialRelease());
        assertTrue(preview.isRequiresDeviationReason());
        assertTrue(preview.getWarnings().stream().anyMatch(w ->
                w.contains("未覆盖全部需交付项目") && w.contains("Other") && w.contains("本次未包含发布")));

        r.setPlanRevision(preview.getPlanRevision());
        r.setScopeToken(preview.getScopeToken());
        AppException e = assertThrows(AppException.class, () -> service.confirm("U", "W", "V", r));
        assertEquals(422, e.getCode());
        assertTrue(e.getMessage().contains("Other") && e.getMessage().contains("本次未包含发布"));
    }

    @Test void releaseFactsSqlOnlySettlesCoverageProjectsThatHaveWorkItems() throws Exception {
        String effective = mapperSql("ProjectVersionMapper.xml",
                "com.hourglass.mapper.ProjectVersionMapper.isVersionEffectivelyReleased");
        /* 两个交付判定投影 + 一个发布事实判定，三处都必须限定「该项目有有效工作项」 */
        assertEquals(3, effective.split("INNER JOIN task t", -1).length - 1);
        assertTrue(effective.contains("t.req_id = cov.project_id"));
        assertTrue(effective.contains("NOT EXISTS ( SELECT 1 FROM version_release vr"));

        String releasedAt = mapperSql("ProjectVersionMapper.xml",
                "com.hourglass.mapper.ProjectVersionMapper.selectEffectiveReleasedAt");
        assertTrue(releasedAt.contains("CAST(MAX(vr.published_on) AS DATETIME)"));
        assertTrue(releasedAt.contains("cov.project_id = t.req_id"));

        String views = mapperSql("VersionProjectMapper.xml",
                "com.hourglass.mapper.VersionProjectMapper.selectCoverageViews");
        /* 零工作项覆盖项目直接视为已交付，版本状态不再长期显示「部分发布」 */
        assertTrue(views.contains("OR NOT EXISTS"));
        assertTrue(views.contains("AS released"));
    }

    private String mapperSql(String resource, String statement) throws Exception {
        org.apache.ibatis.session.Configuration configuration = new org.apache.ibatis.session.Configuration();
        configuration.getTypeAliasRegistry().registerAliases("com.hourglass.entity");
        try (java.io.InputStream xml = getClass().getClassLoader().getResourceAsStream("mapper/" + resource)) {
            assertNotNull(xml, resource);
            new org.apache.ibatis.builder.xml.XMLMapperBuilder(xml, configuration, "mapper/" + resource,
                    configuration.getSqlFragments()).parse();
        }
        Map<String, Object> params = new HashMap<String, Object>();
        params.put("workspaceId", "W");
        params.put("versionId", "V");
        params.put("versionIds", Collections.singletonList("V"));
        return configuration.getMappedStatement(statement).getBoundSql(params).getSql()
                .replaceAll("\\s+", " ").trim();
    }

    private void injectCoverage(com.hourglass.dto.VersionCoverageView... views) {
        VersionProjectMapper coverage = mock(VersionProjectMapper.class);
        List<String> projectIds = new ArrayList<String>();
        for (com.hourglass.dto.VersionCoverageView view : views) projectIds.add(view.getProjectId());
        when(coverage.selectProjectIds("W", "V")).thenReturn(projectIds);
        when(coverage.selectCoverageViews(eq("W"), anyList())).thenReturn(Arrays.asList(views));
        org.springframework.test.util.ReflectionTestUtils.setField(service, "versionProjects", coverage);
    }

    private static com.hourglass.dto.VersionCoverageView coverageView(String projectId, String name,
                                                                     int tasks, int done, int blocked) {
        com.hourglass.dto.VersionCoverageView view = new com.hourglass.dto.VersionCoverageView();
        view.setVersionId("V");
        view.setProjectId(projectId);
        view.setProjectName(name);
        view.setTaskCount(tasks);
        view.setDoneCount(done);
        view.setBlockedCount(blocked);
        view.setReleased(false);
        return view;
    }

    @Test void planTaskOptionsReturnsUnionOfSelectedVersions() {
        ProjectVersion second = new ProjectVersion(); second.setId("V2"); second.setWorkspaceId("W"); second.setReqId("P2");
        second.setName("2.0"); versionObjects.put("V2", second);
        Requirement other = new Requirement(); other.setId("P2"); other.setWorkspaceId("W"); other.setName("Other");
        when(reqMapper.selectById("P2")).thenReturn(other);
        Task t3 = task("T3"); t3.setReqId("P2");
        versionScopes.put("V2", Collections.singletonList(t3));

        List<Task> tasks = service.planTaskOptions("U", "W", Arrays.asList("V", "V2"));

        assertEquals(Arrays.asList("T1", "T2", "T3"), tasks.stream().map(Task::getId).collect(java.util.stream.Collectors.toList()));
        assertEquals("Project", tasks.get(0).getReqName());
        assertEquals("Other", tasks.get(2).getReqName());
        verify(versionTasks).enrichTasks(eq("W"), eq(tasks));
    }

    @Test void readyPlanAutoSchedulesPassDemandIntoBoundVersion() {
        scope.get(0).setDemandId("D1");
        Demand demand = new Demand();
        demand.setId("D1"); demand.setWorkspaceId("W"); demand.setReqId("P");
        demand.setStatus("pass"); demand.setRevision(3L); demand.setPriority("P1");
        when(demands.selectByIds(eq("W"), anyList())).thenReturn(Collections.singletonList(demand));
        when(versionTasks.selectVersionRowsByTaskIds(eq("W"), anyList()))
                .thenReturn(Collections.singletonList(binding("T1", "V", "1.0")));

        VersionReleasePlan saved = service.savePlan("U", "W", "V", planRequest("production"));
        TransactionSynchronizationManager.getSynchronizations().forEach(TransactionSynchronization::afterCommit);

        org.mockito.ArgumentCaptor<DemandActionRequest> captor =
                org.mockito.ArgumentCaptor.forClass(DemandActionRequest.class);
        verify(demandService).plan(eq("U"), eq("W"), eq("D1"), captor.capture());
        assertEquals("V", captor.getValue().getVersionId());
        assertEquals(Long.valueOf(3L), captor.getValue().getRevision());
        assertTrue(captor.getValue().getNote().contains(saved.getId()), "自动排期要留下计划来源");
    }

    @Test void draftPlanDoesNotAutoScheduleDemands() {
        scope.get(0).setDemandId("D1");
        Demand demand = new Demand();
        demand.setId("D1"); demand.setWorkspaceId("W"); demand.setReqId("P");
        demand.setStatus("pass"); demand.setRevision(3L);
        when(demands.selectByIds(eq("W"), anyList())).thenReturn(Collections.singletonList(demand));
        ReleasePlanRequest request = planRequest("production");
        request.setStatus("draft"); request.setPlannedAt(null);

        VersionReleasePlan saved = service.savePlan("U", "W", "V", request);
        assertTrue(TransactionSynchronizationManager.getSynchronizations().isEmpty(), "草稿不代表承诺，不登记自动排期");
        service.autoSchedulePlannedDemands("U", "W", saved);
        verifyNoInteractions(demandService);
    }

    @Test void autoScheduleSkipsDemandAlreadyPlannedOrNotPassed() {
        scope.get(0).setDemandId("D1"); scope.get(1).setDemandId("D2");
        Demand planned = new Demand();
        planned.setId("D1"); planned.setWorkspaceId("W"); planned.setReqId("P");
        planned.setStatus("plan"); planned.setRevision(4L);
        Demand reviewing = new Demand();
        reviewing.setId("D2"); reviewing.setWorkspaceId("W"); reviewing.setReqId("P");
        reviewing.setStatus("review"); reviewing.setRevision(1L);
        when(demands.selectByIds(eq("W"), anyList())).thenReturn(Arrays.asList(planned, reviewing));
        when(versionTasks.selectVersionRowsByTaskIds(eq("W"), anyList()))
                .thenReturn(Arrays.asList(binding("T1", "V", "1.0"), binding("T2", "V", "1.0")));

        VersionReleasePlan saved = service.savePlan("U", "W", "V", planRequest("production"));
        service.autoSchedulePlannedDemands("U", "W", saved);

        verifyNoInteractions(demandService);
    }

    private VersionReleasePlan multiVersionPlan() {
        ProjectVersion second = new ProjectVersion(); second.setId("V2"); second.setWorkspaceId("W"); second.setReqId("P2");
        second.setName("2.0"); second.setStatus("active"); versionObjects.put("V2", second);
        Requirement other = new Requirement(); other.setId("P2"); other.setWorkspaceId("W"); other.setName("Other");
        when(reqMapper.selectById("P2")).thenReturn(other);
        when(mapper.selectProjectForUpdate("W", "P2")).thenReturn(other);
        Task t3 = task("T3"); t3.setReqId("P2");
        versionScopes.put("V2", Collections.singletonList(t3));
        bindings.add(binding("T3", "V2", "2.0"));
        ReleasePlanRequest request = planRequest("production");
        request.setVersionIds(Arrays.asList("V", "V2"));
        request.setPlannedTaskIds(Arrays.asList("T1", "T3"));
        return service.savePlan("U", "W", "V", request);
    }

    @Test void releaseAndWorkItemNumbersAreAllocatedPerProjectAndFrozenInSnapshot() {
        when(mapper.selectNextReleaseNo("W", "P")).thenAnswer(i -> records.size() + 1);
        scope.get(0).setItemNo(3);

        VersionRelease first = confirm(request(plan("production"), "first"));
        assertEquals(Integer.valueOf(1), first.getReleaseNo());
        assertEquals(Integer.valueOf(3), first.getItems().get(0).getTaskItemNo());

        VersionRelease second = confirm(request(null, "second"));
        assertEquals(Integer.valueOf(2), second.getReleaseNo());

        /* 回滚复制原事件快照：编号跟着历史证据走，不重新取号 */
        ReleaseConfirmRequest rollback = request(null, "rollback");
        rollback.setOperation("rollback");
        rollback.setRelatedReleaseId(first.getId());
        rollback.setActualTaskIds(Collections.singletonList("T1"));
        VersionRelease rolled = confirm(rollback);
        assertEquals(Integer.valueOf(3), rolled.getReleaseNo());
        assertEquals(Integer.valueOf(3), rolled.getItems().get(0).getTaskItemNo());
    }

    @Test void releasePlanNumbersAreAllocatedPerWorkspace() {
        when(numberSeq.nextPlan("W")).thenReturn(4, 5);

        VersionReleasePlan first = plan("production");
        VersionReleasePlan second = plan("production");

        assertEquals(Integer.valueOf(4), first.getPlanNo());
        assertEquals(Integer.valueOf(5), second.getPlanNo());
        verify(numberSeq, times(2)).nextPlan("W");
    }

    @Test void planNumberConflictRetriesOnlyForThePlanNumberKey() {
        when(numberSeq.nextPlan("W")).thenReturn(1, 2);
        /* 用 do* 形式重设桩，否则重设时的空参调用会触发 setup 里的落库 Answer */
        doThrow(new org.springframework.dao.DuplicateKeyException("Duplicate entry '1' for key 'uk_plan_no'"))
                .doAnswer(i -> { VersionReleasePlan p = i.getArgument(0); plans.put(p.getId(), p); return 1; })
                .when(mapper).insertPlan(any());

        VersionReleasePlan saved = plan("production");

        assertEquals(Integer.valueOf(2), saved.getPlanNo());
        verify(numberSeq, times(2)).nextPlan("W");
    }

    @Test void planInsertKeyConflictOtherThanNumberIsNotRetried() {
        when(numberSeq.nextPlan("W")).thenReturn(1);
        doThrow(new org.springframework.dao.DuplicateKeyException("Duplicate entry 'RP1' for key 'PRIMARY'"))
                .when(mapper).insertPlan(any());

        org.springframework.dao.DuplicateKeyException e = assertThrows(org.springframework.dao.DuplicateKeyException.class,
                () -> plan("production"));

        assertTrue(e.getMessage().contains("PRIMARY"));
        verify(numberSeq, times(1)).nextPlan("W");
    }

    @Test void planNumberConflictGivesUpAfterThreeAttempts() {
        when(numberSeq.nextPlan("W")).thenReturn(1);
        doThrow(new org.springframework.dao.DuplicateKeyException("Duplicate entry '1' for key 'uk_plan_no'"))
                .when(mapper).insertPlan(any());

        code(400, () -> plan("production"));

        verify(numberSeq, times(3)).nextPlan("W");
    }

    private VersionRelease confirmVersion(VersionReleasePlan plan, String versionId, String key, String environment, String taskId) {
        ReleaseConfirmRequest r = request(plan, key);
        r.setEnvironment(environment);
        r.setActualTaskIds(Collections.singletonList(taskId));
        if (!environment.equals(plan.getEnvironment())) r.setDeviationReason("Environment differs from plan");
        ReleasePreviewResponse p = service.preview("U", "W", versionId, r);
        r.setPlanRevision(p.getPlanRevision());
        r.setScopeToken(p.getScopeToken());
        return service.confirm("U", "W", versionId, r);
    }

    @Test void releaseCheckBlocksFailedRequiredCaseUnderStandardPolicy() {
        VersionReleasePlan p = plan("production");
        when(testPlans.countByVersion("W", "V")).thenReturn(1);
        when(testPlans.countActiveByVersion("W", "V")).thenReturn(1);
        when(planCases.selectEvidenceCasesByVersion("W", "V")).thenReturn(Arrays.asList(
                requiredCase("C1", "passed", true), requiredCase("C2", "failed", true), requiredCase("C3", null, false)));
        ReleaseCheckResponse c = service.releaseCheck("U", "W", "V", p.getId());
        assertEquals("standard", c.getPolicy());
        assertEquals("block", c.getVerdict());
        assertEquals(3, c.getCaseTotal()); assertEquals(1, c.getRequiredFailed()); assertEquals(1, c.getRequiredPassed());
        assertTrue(c.getBlockers().stream().anyMatch(x -> x.contains("发布必测用例失败")));
        assertFalse(service.preview("U", "W", "V", request(p, "check-block")).isCanPublish());
    }

    @Test void loosePolicyDowngradesRequiredFailureToReminder() {
        VersionReleasePlan p = plan("production");
        Requirement project = reqMapper.selectById("P"); project.setReleaseCheckPolicy("loose");
        when(testPlans.countByVersion("W", "V")).thenReturn(1);
        when(testPlans.countActiveByVersion("W", "V")).thenReturn(1);
        when(planCases.selectEvidenceCasesByVersion("W", "V")).thenReturn(Collections.singletonList(requiredCase("C1", "failed", true)));
        ReleaseCheckResponse c = service.releaseCheck("U", "W", "V", p.getId());
        assertEquals("warn", c.getVerdict()); assertTrue(c.getBlockers().isEmpty());
        assertTrue(c.getReminders().stream().anyMatch(x -> x.contains("发布必测用例失败")));
        /* 宽松策略不阻断，但不等于静默：证据仍会冻结并显示提醒 */
        VersionRelease record = confirm(request(p, "loose-record"));
        assertEquals("warn", frozenEvidence(record).get("verdict"));
    }

    @Test void confirmRequiresRiskReasonWhenCheckBlockedAndFreezesEvidence() {
        VersionReleasePlan p = plan("production");
        Requirement project = reqMapper.selectById("P"); project.setReleaseCheckPolicy("strict");
        when(testPlans.countByVersion("W", "V")).thenReturn(1);
        when(testPlans.countActiveByVersion("W", "V")).thenReturn(1);
        when(planCases.selectEvidenceCasesByVersion("W", "V")).thenReturn(Collections.singletonList(requiredCase("C1", null, true)));
        ReleaseConfirmRequest r = request(p, "evidence-block");
        ReleasePreviewResponse pv = service.preview("U", "W", "V", r);
        assertNotNull(pv.getTestCheck()); assertFalse(pv.isCanPublish());
        r.setPlanRevision(pv.getPlanRevision()); r.setScopeToken(pv.getScopeToken());
        code(422, () -> service.confirm("U", "W", "V", r));
        r.setDeviationReason("风险放行：未执行项已人工核对");
        preview(r);
        VersionRelease record = service.confirm("U", "W", "V", r);
        Map<String, Object> ev = frozenEvidence(record);
        assertEquals("block", ev.get("verdict"));
        assertEquals("strict", ev.get("policy"));
        assertEquals(1, ((Number) ev.get("requiredUntested")).intValue());
        assertEquals(1, ((List<?>) ev.get("requiredCases")).size());
    }

    @Test void releaseCheckWithoutPlanStillEvaluatesVersionRequiredCases() {
        /* 紧急发布没有发布计划时，也要核对本版本测试计划里的必测用例，不能只冻结覆盖事实 */
        when(testPlans.countByVersion("W", "V")).thenReturn(1);
        when(testPlans.countActiveByVersion("W", "V")).thenReturn(1);
        when(planCases.selectEvidenceCasesByVersion("W", "V")).thenReturn(Arrays.asList(
                requiredCase("C1", "passed", true), requiredCase("C2", "failed", true)));
        ReleaseCheckResponse c = service.releaseCheck("U", "W", "V", null);
        assertNull(c.getPlanId());
        assertEquals("block", c.getVerdict());
        assertEquals(2, c.getCaseTotal());
        assertEquals(1, c.getRequiredFailed());
        assertTrue(c.getReminders().stream().anyMatch(x -> x.contains("未关联发布计划")));
        /* 冻结证据标明证据范围与未关联计划，历史回读不会把 requiredTotal=0 误读成「没有必测」 */
        VersionRelease record = confirm(request(null, "emergency-check"));
        Map<String, Object> ev = frozenEvidence(record);
        assertEquals("version", ev.get("evidenceScope"));
        assertEquals(Boolean.FALSE, ev.get("planLinked"));
        assertEquals(1, ((Number) ev.get("requiredFailed")).intValue());
        assertEquals("block", ev.get("verdict"));
    }

    @Test void draftPlansDoNotContributeEvidence() {
        when(testPlans.countByVersion("W", "V")).thenReturn(1);
        when(testPlans.countActiveByVersion("W", "V")).thenReturn(0);
        ReleaseCheckResponse c = service.releaseCheck("U", "W", "V", null);
        assertEquals("warn", c.getVerdict());
        assertEquals(0, c.getCaseTotal());
        assertTrue(c.getReminders().stream().anyMatch(x -> x.contains("还是草稿")));
    }

    @Test void rejectedAndCanceledDemandsLeaveCoverageDenominator() {
        when(testPlans.countByVersion("W", "V")).thenReturn(1);
        when(testPlans.countActiveByVersion("W", "V")).thenReturn(1);
        when(planCases.selectEvidenceCasesByVersion("W", "V")).thenReturn(Collections.<ReleaseCheckCase>emptyList());
        when(mapper.selectDemandIdsByVersion("W", "P", "V")).thenReturn(Arrays.asList("D1", "D2", "D3", "D4", "D5"));
        com.hourglass.dto.CaseCoverageRow plan = coverage("D1", "plan", 1);
        com.hourglass.dto.CaseCoverageRow rejected = coverage("D2", "rej", 0);
        com.hourglass.dto.CaseCoverageRow canceled = coverage("D3", "canceled", 0);
        com.hourglass.dto.CaseCoverageRow passed = coverage("D4", "pass", 0);
        /* 当前版本的拒绝 / 取消写入 status=closed + close_reason，不能只看历史 rej / canceled */
        com.hourglass.dto.CaseCoverageRow closed = coverage("D5", "closed", 0);
        when(cases.selectCoverageByDemand("W", "P")).thenReturn(Arrays.asList(plan, rejected, canceled, passed, closed));
        ReleaseCheckResponse c = service.releaseCheck("U", "W", "V", null);
        assertEquals(2, c.getDemandsTotal());
        assertEquals(1, c.getDemandsCovered());
        assertTrue(c.getReminders().stream().noneMatch(x -> x.contains("0/5")));
    }

    private static com.hourglass.dto.CaseCoverageRow coverage(String demandId, String status, int caseTotal) {
        com.hourglass.dto.CaseCoverageRow row = new com.hourglass.dto.CaseCoverageRow();
        row.setDemandId(demandId); row.setDemandStatus(status); row.setCaseTotal(caseTotal);
        return row;
    }

    @Test void evidenceMergesWorstResultAcrossPlansAndKeepsRequiredUnion() {
        /* 同一用例出现在多个计划时按最差结果计数，必测标记取并集 */
        when(testPlans.countByVersion("W", "V")).thenReturn(2);
        when(testPlans.countActiveByVersion("W", "V")).thenReturn(2);
        when(planCases.selectEvidenceCasesByVersion("W", "V")).thenReturn(Arrays.asList(
                requiredCase("C1", "passed", false), requiredCase("C1", "failed", true),
                requiredCase("C2", "blocked", false), requiredCase("C2", "passed", true)));
        ReleaseCheckResponse c = service.releaseCheck("U", "W", "V", null);
        assertEquals(2, c.getCaseTotal());
        assertEquals(1, c.getCaseFailed());
        assertEquals(1, c.getCaseBlocked());
        assertEquals(2, c.getRequiredFailed());
        assertEquals(0, c.getRequiredPassed());
        assertEquals("block", c.getVerdict());
    }

    @Test void coverageScopeIsVersionTasksIntersectedWithPlanTasks() {
        /* 覆盖分母只算计划任务 ∩ 版本范围，计划外的版本工作项不拉低比例 */
        when(testPlans.countByVersion("W", "V")).thenReturn(1);
        when(testPlans.countActiveByVersion("W", "V")).thenReturn(1);
        when(planCases.selectEvidenceCasesByVersion("W", "V")).thenReturn(
                Collections.singletonList(requiredCase("C1", "passed", true)));
        when(mapper.selectScopeTaskIds("W", "V")).thenReturn(Arrays.asList("T1", "T2"));
        when(mapper.selectDemandIdsByVersion("W", "P", "V")).thenReturn(Arrays.asList("D1", "D2"));
        com.hourglass.dto.TaskCoverageRow coveredTask = new com.hourglass.dto.TaskCoverageRow();
        coveredTask.setTaskId("T1"); coveredTask.setDemandId("D1"); coveredTask.setCaseTotal(2);
        when(caseTasks.selectCoverageByTasks(eq("W"), anyList())).thenReturn(Collections.singletonList(coveredTask));
        when(cases.selectCoverageByDemand("W", "P")).thenReturn(Arrays.asList(
                coverage("D1", "plan", 2), coverage("D2", "plan", 0)));
        VersionReleasePlan p = plan("production");
        p.setPlannedTaskIds(Collections.singletonList("T1"));
        ReleaseCheckResponse c = service.releaseCheck("U", "W", "V", p.getId());
        assertEquals(1, c.getWorkItemsTotal());
        assertEquals(1, c.getWorkItemsCovered());
        assertEquals(2, c.getDemandsTotal());
        assertEquals(1, c.getDemandsCovered());
        verify(caseTasks).selectCoverageByTasks(eq("W"), eq(Collections.singletonList("T1")));
    }

    @Test void planWithNoVersionTaskExplainsZeroWorkItemScope() {
        /* 计划里的工作项都不属于本版本时，不再静默显示 0/0，而是说明按需求级核对 */
        when(testPlans.countByVersion("W", "V")).thenReturn(1);
        when(testPlans.countActiveByVersion("W", "V")).thenReturn(1);
        when(mapper.selectScopeTaskIds("W", "V")).thenReturn(Arrays.asList("T1", "T2"));
        VersionReleasePlan p = plan("production");
        p.setPlannedTaskIds(Collections.singletonList("T9"));
        ReleaseCheckResponse c = service.releaseCheck("U", "W", "V", p.getId());
        assertEquals(0, c.getWorkItemsTotal());
        assertTrue(c.getReminders().stream().anyMatch(x -> x.contains("都不在本版本范围内")));
        verify(caseTasks, never()).selectCoverageByTasks(any(), anyList());
    }

    @Test void standardPolicyBlocksOpenCriticalDefectAndFreezesEvidence() {
        VersionReleasePlan p = plan("production");
        when(testPlans.countByVersion("W", "V")).thenReturn(1);
        when(testPlans.countActiveByVersion("W", "V")).thenReturn(1);
        when(planCases.selectEvidenceCasesByVersion("W", "V")).thenReturn(
                Collections.singletonList(requiredCase("C1", "passed", true)));
        when(mapper.selectOpenDefectsByVersion("W", "V")).thenReturn(Arrays.asList(
                defect("B1", "critical", "doing"), defect("B2", "minor", "backlog")));
        ReleaseCheckResponse c = service.releaseCheck("U", "W", "V", p.getId());
        assertEquals("block", c.getVerdict());
        assertEquals(2, c.getDefectOpen());
        assertEquals(1, c.getDefectBlocking());
        assertEquals(1, c.getBlockingDefects().size());
        assertEquals("B1", c.getBlockingDefects().get(0).getId());
        assertTrue(c.getBlockers().stream().anyMatch(x -> x.contains("阻断/严重缺陷未关闭")));
        assertTrue(c.getReminders().stream().anyMatch(x -> x.contains("一般/轻微缺陷")));
        /* 发布记录沿用同一口径：有阻断时必须说明原因，证据冻结缺陷计数与清单 */
        ReleaseConfirmRequest r = request(p, "defect-block");
        ReleasePreviewResponse pv = service.preview("U", "W", "V", r);
        assertFalse(pv.isCanPublish());
        r.setPlanRevision(pv.getPlanRevision()); r.setScopeToken(pv.getScopeToken());
        code(422, () -> service.confirm("U", "W", "V", r));
        r.setDeviationReason("已知问题，评估后放行");
        preview(r);
        Map<String, Object> ev = frozenEvidence(service.confirm("U", "W", "V", r));
        assertEquals(2, ((Number) ev.get("defectOpen")).intValue());
        assertEquals(1, ((Number) ev.get("defectBlocking")).intValue());
        assertEquals(1, ((List<?>) ev.get("blockingDefects")).size());
    }

    @Test void loosePolicyDowngradesSevereDefectToReminder() {
        Requirement project = reqMapper.selectById("P"); project.setReleaseCheckPolicy("loose");
        when(testPlans.countByVersion("W", "V")).thenReturn(1);
        when(testPlans.countActiveByVersion("W", "V")).thenReturn(1);
        when(planCases.selectEvidenceCasesByVersion("W", "V")).thenReturn(
                Collections.singletonList(requiredCase("C1", "passed", true)));
        when(mapper.selectOpenDefectsByVersion("W", "V")).thenReturn(
                Collections.singletonList(defect("B1", "blocker", "doing")));
        ReleaseCheckResponse c = service.releaseCheck("U", "W", "V", null);
        assertEquals("warn", c.getVerdict());
        assertTrue(c.getBlockers().isEmpty());
        assertEquals(1, c.getDefectBlocking());
        assertTrue(c.getReminders().stream().anyMatch(x -> x.contains("阻断/严重缺陷未关闭")));
        VersionRelease record = confirm(request(null, "loose-defect"));
        Map<String, Object> ev = frozenEvidence(record);
        assertEquals("warn", ev.get("verdict"));
        assertEquals(1, ((Number) ev.get("defectBlocking")).intValue());
    }

    @Test void strictPolicyTreatsEveryOpenDefectAsBlocker() {
        Requirement project = reqMapper.selectById("P"); project.setReleaseCheckPolicy("strict");
        when(testPlans.countByVersion("W", "V")).thenReturn(1);
        when(testPlans.countActiveByVersion("W", "V")).thenReturn(1);
        when(planCases.selectEvidenceCasesByVersion("W", "V")).thenReturn(
                Collections.singletonList(requiredCase("C1", "passed", true)));
        when(mapper.selectOpenDefectsByVersion("W", "V")).thenReturn(
                Collections.singletonList(defect("B1", "minor", "backlog")));
        ReleaseCheckResponse c = service.releaseCheck("U", "W", "V", null);
        assertEquals("block", c.getVerdict());
        assertEquals(0, c.getDefectBlocking());
        assertEquals(1, c.getBlockingDefects().size());
        assertTrue(c.getBlockingDefects().get(0).getBlocks());
        assertTrue(c.getBlockers().stream().anyMatch(x -> x.contains("严格策略：仍有 1 个缺陷未关闭")));
        assertTrue(c.getReminders().stream().noneMatch(x -> x.contains("一般/轻微缺陷")));
    }

    private static Task defect(String id, String severity, String column) {
        Task t = new Task();
        t.setId(id); t.setItemNo(id.charAt(1) - '0'); t.setTitle("Defect " + id);
        t.setItemType("bug"); t.setSeverity(severity); t.setBoardColumn(column);
        t.setOwner("Tester"); t.setOwnerUserId("U2"); t.setReqId("P");
        return t;
    }

    @Test void releasePolicyChangeIsAuditedAndVisibleInProjectActivity() {
        when(reqMapper.updateReleasePolicy("W", "P", "strict")).thenReturn(1);
        service.saveReleasePolicy("U", "W", "P", "strict");
        verify(audits).recordCurrent(eq("W"), eq("project_release_policy"), eq("project"), eq("P"),
                eq("Project"), eq(true), eq("发布检查策略：标准 → 严格"), isNull());
        verify(workActivities).recordCurrent("W", WorkActivityService.PROJECT, "P", "release_policy_update",
                "发布检查策略：标准 → 严格");
        /* 值没变时不重复留痕 */
        Requirement project = reqMapper.selectById("P"); project.setReleaseCheckPolicy("strict");
        service.saveReleasePolicy("U", "W", "P", "strict");
        verify(audits, times(1)).recordCurrent(any(), any(), any(), any(), any(), anyBoolean(), any(), any());
        verify(workActivities, times(1)).recordCurrent(any(), any(), any(), any(), any());
    }

    @Test void releasePolicyIsValidatedAndSavedPerProject() {
        when(reqMapper.updateReleasePolicy("W", "P", "strict")).thenReturn(1);
        assertEquals("strict", service.saveReleasePolicy("U", "W", "P", "strict"));
        code(400, () -> service.saveReleasePolicy("U", "W", "P", "paranoid"));
        Requirement project = reqMapper.selectById("P"); project.setReleaseCheckPolicy("loose");
        assertEquals("loose", service.releasePolicy("U", "W", "P"));
    }

    private static ReleaseCheckCase requiredCase(String id, String result, boolean required) {
        ReleaseCheckCase c = new ReleaseCheckCase();
        c.setCaseId(id); c.setCaseNo(id.charAt(1) - '0'); c.setTitle("Case " + id);
        c.setDemandId("D1"); c.setDemandTitle("Demand"); c.setResult(result); c.setRequired(required);
        return c;
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> frozenEvidence(VersionRelease record) {
        try {
            Map<String, Object> plan = json.readValue(record.getPlanSnapshot(), Map.class);
            return (Map<String, Object>) plan.get("testEvidence");
        } catch (Exception ex) { throw new AssertionError("plan snapshot must be readable JSON", ex); }
    }

    private VersionRelease confirm(ReleaseConfirmRequest r) { preview(r); return service.confirm("U", "W", "V", r); }
    private void preview(ReleaseConfirmRequest r) { ReleasePreviewResponse p = service.preview("U", "W", "V", r); r.setPlanRevision(p.getPlanRevision()); r.setScopeToken(p.getScopeToken()); }
    private VersionReleasePlan plan(String env) { return service.savePlan("U", "W", "V", planRequest(env)); }
    private ReleasePlanRequest planRequest(String env) {
        ReleasePlanRequest r = new ReleasePlanRequest(); r.setStatus("ready"); r.setOwnerUserId("U"); r.setPlannedAt(LocalDateTime.now().plusDays(1));
        r.setPlannedTaskIds(Arrays.asList("T1", "T2")); r.setEnvironment(env); r.setTargetKeys(Arrays.asList("a", "b")); r.setCoverage("full"); return r;
    }
    private ReleaseConfirmRequest request(VersionReleasePlan p, String key) {
        ReleaseConfirmRequest r = new ReleaseConfirmRequest(); r.setPlanId(p == null ? null : p.getId()); r.setOccurredAt(TIME); r.setEnvironment(p == null ? "production" : p.getEnvironment());
        r.setTargetKeys(Arrays.asList("a", "b")); r.setCoverage("full"); r.setArtifactRef("build1"); r.setArtifactDigest(DIGEST); r.setOperation("deploy");
        r.setActualTaskIds(Arrays.asList("T1", "T2")); r.setExecutorUserId("E"); r.setResult("success"); r.setIdempotencyKey(key); if (p == null) r.setDeviationReason("Emergency actual event"); return r;
    }
    private TaskVersionBinding binding(String taskId, String versionId, String versionName) {
        TaskVersionBinding row = new TaskVersionBinding(); row.setTaskId(taskId); row.setVersionId(versionId); row.setVersionName(versionName); return row;
    }
    private Task task(String id) {
        Task t = new Task(); t.setId(id); t.setTitle(id); t.setItemType("task"); t.setWorkspaceId("W"); t.setReqId("P"); t.setOwnerUserId("O"); t.setBoardColumn("done"); t.setCompletedAt(TIME.toLocalDateTime()); return t;
    }
    private void code(int expected, org.junit.jupiter.api.function.Executable action) { assertEquals(expected, assertThrows(AppException.class, action).getCode()); }
}
