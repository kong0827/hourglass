package com.hourglass.service;

import org.springframework.context.ApplicationEvent;

public class AiAgentBusinessEvent extends ApplicationEvent {
    private final String workspaceId;
    private final String type;
    private final String projectId;

    public AiAgentBusinessEvent(String workspaceId, String type) {
        this(workspaceId, type, null);
    }

    public AiAgentBusinessEvent(String workspaceId, String type, String projectId) {
        super(workspaceId);
        this.workspaceId = workspaceId;
        this.type = type;
        this.projectId = projectId;
    }

    public String getWorkspaceId() {
        return workspaceId;
    }

    public String getType() {
        return type;
    }

    public String getProjectId() {
        return projectId;
    }
}
