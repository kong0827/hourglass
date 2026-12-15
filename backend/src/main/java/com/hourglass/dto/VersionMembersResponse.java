package com.hourglass.dto;

import lombok.Data;

import java.util.List;

/** 版本人员聚合：手动名单可增删，负责人与测试收件人只读；totalCount 按人去重。 */
@Data
public class VersionMembersResponse {

    private List<VersionMemberView> manual;
    private List<VersionMemberView> owners;
    private List<VersionMemberView> testers;
    private int totalCount;
    private boolean canManage;
    /** 三组共享同一 offset/limit 同步分页；各组 total/hasMore 独立，便于前端按组追加。 */
    private int offset;
    private int limit;
    private int manualTotal;
    private int ownersTotal;
    private int testersTotal;
    private boolean manualHasMore;
    private boolean ownersHasMore;
    private boolean testersHasMore;
}
