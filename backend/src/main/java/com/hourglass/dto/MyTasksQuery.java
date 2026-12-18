package com.hourglass.dto;

import java.time.LocalDate;
import java.util.Collections;
import java.util.List;

/**
 * 跨空间「我的任务」查询参数。
 * 三条 SQL（列表 / 计数 / 覆盖空间）共用同一个参数对象，保证 WHERE 口径完全一致。
 */
public class MyTasksQuery {

    private String userId;
    private String displayName;
    private boolean openOnly;
    private String q;
    /** 测试负责人显示名，__none 表示待领取 */
    private List<String> testOwners = Collections.emptyList();
    private List<String> pris = Collections.emptyList();
    private List<String> cats = Collections.emptyList();
    private List<String> reqs = Collections.emptyList();
    private List<String> tags = Collections.emptyList();
    private List<String> types = Collections.emptyList();
    /** 影响版本ID列表，__none 表示待规划 */
    private List<String> versions = Collections.emptyList();
    /** 看板列（状态）ID 列表 */
    private List<String> columns = Collections.emptyList();
    /** 完成情况：null=全部，open=未完成，done=已完成 */
    private String completion;
    /** 发布态：null=全部，published / unpublished */
    private String pubState;
    private boolean blocked;
    private String due;
    private boolean focus;
    private boolean noDue;
    private LocalDate dueFrom;
    private LocalDate dueTo;
    private LocalDate startFrom;
    private LocalDate startTo;
    private LocalDate today = LocalDate.now();
    private boolean nameOnly;
    /** true=「待我测试」口径（我负责测试 + 我能写项目里无人认领的待测试） */
    private boolean testScope;
    /** 个人工作台视图：dev / test / watch / pending / created；null 表示沿用旧口径 */
    private String view;
    /** 只算测试负责人是我，不含可领取队列 */
    private boolean strictTest;
    /** view=watch：只取关注表里的工作项 */
    private boolean watchView;
    /** view=pending：开发负责人或测试负责人的并集（去重） */
    private boolean pendingView;
    /** view=waiting：已提测等待中（开发负责人是我、已进入待测试/测试中且未阻塞、且不是我自己测试） */
    private boolean waitingView;
    /** view=created：创建人是我（task.created_by_user_id） */
    private boolean createdView;
    /** created/watch 的时间窗：>0 时已结束项只保留最近 N 天完成的；0=全部 */
    private int recentDays;
    /** 待我处理 / 开发 / 测试队列：排除本人仍在稍后中的工作项；我发起的 / 我关注的不排 */
    private boolean excludeSnoozed;
    private int offset;
    private int limit = 100;

    public String getUserId() {
        return userId;
    }

    public void setUserId(String userId) {
        this.userId = userId;
    }

    public String getDisplayName() {
        return displayName;
    }

    public void setDisplayName(String displayName) {
        this.displayName = displayName;
    }

    public boolean isOpenOnly() {
        return openOnly;
    }

    public void setOpenOnly(boolean openOnly) {
        this.openOnly = openOnly;
    }

    public String getQ() {
        return q;
    }

    public void setQ(String q) {
        this.q = q;
    }

    /**
     * 搜索词里的工作项编号（WI-001 / wi1 / 纯数字）。
     * 与 ganttWhere 共用同一口径，编号在项目内唯一，因此跨空间搜索会命中各项目的同号工作项。
     */
    public Integer getItemNo() {
        return com.hourglass.common.Nos.parseWorkItem(q);
    }

    public List<String> getTestOwners() {
        return testOwners;
    }

    public void setTestOwners(List<String> testOwners) {
        this.testOwners = testOwners == null ? Collections.<String>emptyList() : testOwners;
    }

    public List<String> getPris() {
        return pris;
    }

    public void setPris(List<String> pris) {
        this.pris = pris == null ? Collections.<String>emptyList() : pris;
    }

    public List<String> getCats() {
        return cats;
    }

    public void setCats(List<String> cats) {
        this.cats = cats == null ? Collections.<String>emptyList() : cats;
    }

    public List<String> getReqs() {
        return reqs;
    }

    public void setReqs(List<String> reqs) {
        this.reqs = reqs == null ? Collections.<String>emptyList() : reqs;
    }

    public List<String> getTags() {
        return tags;
    }

    public void setTags(List<String> tags) {
        this.tags = tags == null ? Collections.<String>emptyList() : tags;
    }

    public List<String> getTypes() {
        return types;
    }

    public void setTypes(List<String> types) {
        this.types = types == null ? Collections.<String>emptyList() : types;
    }

    public List<String> getVersions() {
        return versions;
    }

    public void setVersions(List<String> versions) {
        this.versions = versions == null ? Collections.<String>emptyList() : versions;
    }

    public List<String> getColumns() {
        return columns;
    }

    public void setColumns(List<String> columns) {
        this.columns = columns == null ? Collections.<String>emptyList() : columns;
    }

    public String getCompletion() {
        return completion;
    }

    public void setCompletion(String completion) {
        this.completion = completion;
    }

    public String getPubState() {
        return pubState;
    }

    public void setPubState(String pubState) {
        this.pubState = pubState;
    }

    public boolean isBlocked() {
        return blocked;
    }

    public void setBlocked(boolean blocked) {
        this.blocked = blocked;
    }

    public String getDue() {
        return due;
    }

    public void setDue(String due) {
        this.due = due;
    }

    public boolean isFocus() {
        return focus;
    }

    public void setFocus(boolean focus) {
        this.focus = focus;
    }

    public boolean isNoDue() {
        return noDue;
    }

    public void setNoDue(boolean noDue) {
        this.noDue = noDue;
    }

    public LocalDate getDueFrom() {
        return dueFrom;
    }

    public void setDueFrom(LocalDate dueFrom) {
        this.dueFrom = dueFrom;
    }

    public LocalDate getDueTo() {
        return dueTo;
    }

    public void setDueTo(LocalDate dueTo) {
        this.dueTo = dueTo;
    }

    public LocalDate getStartFrom() {
        return startFrom;
    }

    public void setStartFrom(LocalDate startFrom) {
        this.startFrom = startFrom;
    }

    public LocalDate getStartTo() {
        return startTo;
    }

    public void setStartTo(LocalDate startTo) {
        this.startTo = startTo;
    }

    public LocalDate getToday() {
        return today;
    }

    public void setToday(LocalDate today) {
        this.today = today;
    }

    public boolean isNameOnly() {
        return nameOnly;
    }

    public void setNameOnly(boolean nameOnly) {
        this.nameOnly = nameOnly;
    }

    public boolean isTestScope() {
        return testScope;
    }

    public void setTestScope(boolean testScope) {
        this.testScope = testScope;
    }

    public String getView() {
        return view;
    }

    public void setView(String view) {
        this.view = view;
        this.watchView = "watch".equals(view);
        this.pendingView = "pending".equals(view);
        this.waitingView = "waiting".equals(view);
        this.createdView = "created".equals(view);
    }

    public boolean isStrictTest() {
        return strictTest;
    }

    public void setStrictTest(boolean strictTest) {
        this.strictTest = strictTest;
    }

    public boolean isWatchView() {
        return watchView;
    }

    public boolean isPendingView() {
        return pendingView;
    }

    public boolean isWaitingView() {
        return waitingView;
    }

    public boolean isCreatedView() {
        return createdView;
    }

    public int getRecentDays() {
        return recentDays;
    }

    public void setRecentDays(int recentDays) {
        this.recentDays = Math.max(0, recentDays);
    }

    public boolean isExcludeSnoozed() {
        return excludeSnoozed;
    }

    public void setExcludeSnoozed(boolean excludeSnoozed) {
        this.excludeSnoozed = excludeSnoozed;
    }

    public int getOffset() {
        return offset;
    }

    public void setOffset(int offset) {
        this.offset = offset;
    }

    public int getLimit() {
        return limit;
    }

    public void setLimit(int limit) {
        this.limit = limit;
    }
}
