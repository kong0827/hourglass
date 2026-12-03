package com.hourglass.service;

/** 版本范围发生变化：提交后按相关人名单投递提醒，回滚时通知不发出。 */
public class VersionScopeChangedEvent {

    private final String workspaceId;
    private final String versionId;
    private final String actorId;
    private final int added;
    private final int removed;

    public VersionScopeChangedEvent(String workspaceId, String versionId, String actorId, int added, int removed) {
        this.workspaceId = workspaceId;
        this.versionId = versionId;
        this.actorId = actorId;
        this.added = added;
        this.removed = removed;
    }

    public String getWorkspaceId() { return workspaceId; }
    public String getVersionId() { return versionId; }
    public String getActorId() { return actorId; }
    public int getAdded() { return added; }
    public int getRemoved() { return removed; }
}
