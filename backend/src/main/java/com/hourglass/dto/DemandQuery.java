package com.hourglass.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;
import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/**
 * 需求池分页查询条件（看板单列滚动加载 / 列表模式共用）。
 */
@Data
public class DemandQuery {

    private String workspaceId;
    private String reqId;
    /** review/pass/plan/done/closed，null = 全部；旧 rej/canceled 输入归一为 closed */
    private String status;
    /** 多状态筛选（列表/甘特），与 status 互斥；空表示不按状态过滤 */
    private List<String> statuses = new ArrayList<String>();
    /** 派生阶段：waiting/active（已排期）、donePending/delivered（已完成） */
    private String deliveryStage;
    /** 目标版本；__none 表示未指定版本 */
    private String versionId;
    private String closeReason;
    private String closeStage;
    /** high/dueSoon/risk/confirm；confirm=待确认队列（跨过完成或交付边界但证据还差一步） */
    private String focus;
    /** 待确认原因：cases/version/evidence；仅 focus=confirm 时生效 */
    private String confirmReason;
    /** 待确认视图：snoozed 只看本人稍后的需求；空表示在当前队列中 */
    private String confirmView;
    private String q;
    /** 负责人账号ID：评审人优先，未评审时回落创建人 */
    private String owner;
    /** 提出人（提交人账号ID）列表；__none 由服务端归一为 creatorUnassigned */
    private List<String> creators = new ArrayList<String>();
    /** 只筛提出人未记录的需求（created_by 为空） */
    private boolean creatorUnassigned;
    /** 期望交付日期区间（全局搜索的日期维度） */
    private java.time.LocalDate expectFrom;
    private java.time.LocalDate expectTo;
    private List<String> pris = new ArrayList<String>();
    private List<String> kinds = new ArrayList<String>();
    /** 模块名列表（空串表示未指定模块） */
    private List<String> cats = new ArrayList<String>();
    /** 项目ID列表 */
    private List<String> reqs = new ArrayList<String>();
    /** 只看冻结中的需求（正交标记，不改变状态筛选） */
    private boolean held;
    /** 只看我关注的（按当前登录人的 demand_watch） */
    private boolean watchingOnly;
    /** default/priority/expect/wsjf/created */
    private String sort = "default";
    /** asc/desc，空 = 按 sort 的默认方向 */
    private String sortDir;
    private int offset;
    private int limit = 50;
    /** 项目可见范围：null 表示不过滤（owner/admin/viewer） */
    private String viewerId;
    /** 当前登录人：待确认队列按人记录「稍后提醒」 */
    private String userId;
    /** 轻量分页：导出等批量读取跳过 counts/facets，避免每页重复聚合 */
    private boolean lite;

    /** 搜索词里的需求编号（DM-001 / dm1 / 纯数字）；不是编号形态返回 null，走文本匹配 */
    @JsonIgnore
    public Integer getItemNo() {
        return com.hourglass.common.Nos.parseDemand(q);
    }
}
