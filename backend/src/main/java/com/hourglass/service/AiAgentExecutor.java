package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.AiAssistantPlanConfirmRequest;
import com.hourglass.entity.AiAgentRun;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.util.List;

@Service
public class AiAgentExecutor {

    private final AiAgentPlanStore store;
    private final AiAssistantService assistant;
    private final AiAgentGovernanceService governance;

    public AiAgentExecutor(AiAgentPlanStore store, AiAssistantService assistant, AiAgentGovernanceService governance) {
        this.store = store;
        this.assistant = assistant;
        this.governance = governance;
    }

    @Scheduled(fixedDelayString = "${app.assistant.executor-poll-ms:3000}")
    public void resume() {
        for (AiAgentRun run : store.resumable(10)) {
            try {
                governance.assertRunnable(run.getWorkspaceId());
                AiAssistantPlanConfirmRequest req = new AiAssistantPlanConfirmRequest();
                req.setRequestId(run.getId());
                req.setBackground(true);
                req.setSkip(store.readSkip(run));
                req.setSteps(store.readEdits(run));
                assistant.confirmPlan(run.getUserId(), run.getWorkspaceId(), req, null);
            } catch (AppException e) {
                if (e.getCode() == 423) {
                    store.defer(run.getId());
                } else if (e.getCode() != 409 && e.getCode() != 404) {
                    store.fail(run.getId(), "后台执行失败：" + e.getMessage());
                }
            } catch (RuntimeException e) {
                store.fail(run.getId(), "后台执行失败，请稍后重试");
            }
        }
    }
}
