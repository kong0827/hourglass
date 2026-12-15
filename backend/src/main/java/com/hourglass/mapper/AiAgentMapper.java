package com.hourglass.mapper;

import com.hourglass.entity.AiAgentGrant;
import com.hourglass.entity.AiAgentPolicy;
import com.hourglass.entity.AiAgentPreference;
import com.hourglass.entity.AiAgentRun;
import com.hourglass.entity.AiAgentStep;
import com.hourglass.entity.AiAgentTrigger;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.time.LocalDateTime;
import java.util.List;

@Mapper
public interface AiAgentMapper {
    int insertRun(AiAgentRun run);

    AiAgentRun selectRun(String id);

    AiAgentRun selectRunForUpdate(String id);

    int updateRun(AiAgentRun run);

    int finishRun(@Param("id") String id, @Param("owner") String owner,
                  @Param("status") String status, @Param("lastError") String lastError,
                  @Param("now") LocalDateTime now);

    int failRun(@Param("id") String id, @Param("lastError") String lastError,
                @Param("now") LocalDateTime now);

    int resetCancellation(String id);

    int claimRun(@Param("id") String id, @Param("owner") String owner,
                 @Param("now") LocalDateTime now, @Param("until") LocalDateTime until);

    int renewRun(@Param("id") String id, @Param("owner") String owner,
                 @Param("now") LocalDateTime now, @Param("until") LocalDateTime until);

    int releaseRun(@Param("id") String id, @Param("owner") String owner);

    int requestCancel(String id);

    List<AiAgentRun> selectResumable(@Param("now") LocalDateTime now, @Param("limit") int limit);

    List<AiAgentRun> selectRecentRuns(@Param("workspaceId") String workspaceId, @Param("userId") String userId,
                                      @Param("limit") int limit);

    int countRecentRuns(@Param("workspaceId") String workspaceId, @Param("userId") String userId);

    List<AiAgentRun> selectRecentRunsPage(@Param("workspaceId") String workspaceId, @Param("userId") String userId,
                                          @Param("offset") int offset, @Param("limit") int limit);

    int deleteOldRuns(@Param("cutoff") LocalDateTime cutoff, @Param("limit") int limit);

    int insertStep(AiAgentStep step);

    List<AiAgentStep> selectSteps(@Param("runId") String runId, @Param("version") int version);

    AiAgentStep selectStepForUpdate(@Param("runId") String runId, @Param("version") int version,
                                    @Param("stepNo") int stepNo);

    int updateStep(@Param("step") AiAgentStep step, @Param("owner") String owner);

    AiAgentPolicy selectPolicy(String workspaceId);

    int upsertPolicy(AiAgentPolicy policy);

    int ensurePolicy(@Param("workspaceId") String workspaceId, @Param("now") LocalDateTime now);

    int reserveCall(@Param("workspaceId") String workspaceId, @Param("day") java.time.LocalDate day,
                    @Param("now") LocalDateTime now, @Param("tokens") long tokens);

    int settleCall(@Param("workspaceId") String workspaceId, @Param("day") java.time.LocalDate day,
                   @Param("reservedTokens") long reservedTokens, @Param("keepCalls") int keepCalls,
                   @Param("keepTokens") long keepTokens, @Param("now") LocalDateTime now);

    int deferRun(@Param("id") String id, @Param("now") LocalDateTime now);

    List<AiAgentGrant> selectGrants(@Param("workspaceId") String workspaceId, @Param("userId") String userId);

    int upsertGrant(AiAgentGrant grant);

    int deleteGrant(@Param("workspaceId") String workspaceId, @Param("userId") String userId,
                    @Param("action") String action, @Param("projectId") String projectId);

    List<AiAgentTrigger> selectTriggers(@Param("workspaceId") String workspaceId, @Param("ownerUserId") String ownerUserId);

    int countTriggers(@Param("workspaceId") String workspaceId, @Param("ownerUserId") String ownerUserId);

    List<AiAgentTrigger> selectTriggersPage(@Param("workspaceId") String workspaceId,
                                            @Param("ownerUserId") String ownerUserId,
                                            @Param("offset") int offset, @Param("limit") int limit);

    AiAgentTrigger selectTrigger(String id);

    int upsertTrigger(AiAgentTrigger trigger);

    int deleteTrigger(String id);

    List<AiAgentTrigger> selectDueScheduleTriggers(@Param("now") LocalDateTime now, @Param("limit") int limit);

    int claimScheduleTrigger(@Param("id") String id, @Param("owner") String owner,
                             @Param("version") int version, @Param("now") LocalDateTime now,
                             @Param("until") LocalDateTime until);

    List<AiAgentTrigger> selectEventTriggers(@Param("workspaceId") String workspaceId, @Param("eventType") String eventType,
                                             @Param("projectId") String projectId);

    int claimEventTrigger(@Param("id") String id, @Param("workspaceId") String workspaceId,
                          @Param("eventType") String eventType, @Param("projectId") String projectId,
                          @Param("version") int version, @Param("owner") String owner,
                          @Param("now") LocalDateTime now, @Param("until") LocalDateTime until);

    int touchTrigger(@Param("id") String id, @Param("owner") String owner,
                     @Param("lastRunAt") LocalDateTime lastRunAt,
                     @Param("nextRunAt") LocalDateTime nextRunAt, @Param("result") String result);

    List<AiAgentPreference> selectPreferences(@Param("workspaceId") String workspaceId, @Param("userId") String userId);

    int upsertPreference(AiAgentPreference preference);

    int deletePreference(@Param("workspaceId") String workspaceId, @Param("userId") String userId,
                         @Param("prefKey") String prefKey);
}
