package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

/**
 * 看板/已完成列表查询条件
 */
@Data
public class BoardQuery {

    private String q;
    private List<String> owners = new ArrayList<String>();
    /** 提出人（建单账号）用户 ID，__none 表示历史无创建日志（未记录） */
    private List<String> creators = new ArrayList<String>();
    /** 测试负责人显示名快照，__none 表示待领取 */
    private List<String> testOwners = new ArrayList<String>();
    private List<String> pris = new ArrayList<String>();
    private List<String> cats = new ArrayList<String>();
    /** 需求ID列表，__none 表示未归类 */
    private List<String> reqs = new ArrayList<String>();
    /** 标签名列表（命中任意一个即匹配） */
    private List<String> tags = new ArrayList<String>();
    /** 工作项类型列表（story/task/bug/epic） */
    private List<String> types = new ArrayList<String>();
    /** 影响版本ID列表，__none 表示待规划 */
    private List<String> versions = new ArrayList<String>();
    /** 看板列（状态）ID 列表 */
    private List<String> columns = new ArrayList<String>();
    /** 完成情况：null=全部，open=未完成，done=已完成 */
    private String completion;
    /** 发布态：null=全部，published=已发布（成功生产发布记录或人工历史标记），unpublished=未发布 */
    private String pubState;
    /**
     * 已完成列专用发布态：null=不限，published / unpublished。
     *
     * <p>只作用于已完成列（预览、计数与下钻），未完成列仍按 {@link #pubState} 走；
     * 两者同时存在时，已完成列以本字段为准。
     */
    private String donePubState;
    /** over/today/soon */
    private String due;
    /** 今日聚焦：逾期 + 今天到期 + 进行中的 P0 */
    private boolean focus;
    /** 仅看被阻塞的任务（N-4） */
    private boolean blocked;
    /** 仅看没有截止日期的任务（O-25 日历「本月未排期」） */
    private boolean noDue;
    /** 仅看未关联需求的工作项（关联治理清单的行内入口） */
    private boolean unlinked;
    /** 截止日期区间（含端点），null 表示不限 */
    private LocalDate dueFrom;
    private LocalDate dueTo;
    /** 开始日期区间（含端点），null 表示不限 */
    private LocalDate startFrom;
    private LocalDate startTo;
    /** week/all */
    private String doneScope = "week";
    private int doneLimit = 20;
    private int doneOffset = 0;
    /** 未完成列首屏每列条数（其余通过 /api/tasks/column 滚动加载） */
    private int openLimit = 60;

    public static BoardQuery from(String q, String owners, String pris, String cats, String reqs, String tags,
                                  String due, Boolean focus, String doneScope, Integer doneLimit, Integer doneOffset) {
        return from(q, owners, pris, cats, reqs, tags, null, null, due, focus, null, null, doneScope, doneLimit,
                doneOffset, null, null, null, null);
    }

    public static BoardQuery from(String q, String owners, String pris, String cats, String reqs, String tags,
                                  String types, String versions, String due, Boolean focus, Boolean blocked, Boolean noDue,
                                  String doneScope, Integer doneLimit, Integer doneOffset) {
        return from(q, owners, pris, cats, reqs, tags, types, versions, due, focus, blocked, noDue,
                doneScope, doneLimit, doneOffset, null, null, null, null);
    }

    public static BoardQuery from(String q, String owners, String pris, String cats, String reqs, String tags,
                                  String types, String versions, String due, Boolean focus, Boolean blocked, Boolean noDue,
                                  String doneScope, Integer doneLimit, Integer doneOffset, Integer openLimit,
                                  String columns, String completion, String pubState) {
        BoardQuery query = new BoardQuery();
        query.q = trimToNull(q);
        query.owners = splitCsv(owners);
        query.pris = splitCsv(pris);
        query.cats = splitCsv(cats);
        query.reqs = splitCsv(reqs);
        query.tags = splitCsv(tags);
        query.types = splitCsv(types);
        query.versions = splitCsv(versions);
        query.columns = splitCsv(columns);
        String done = trimToNull(completion);
        query.completion = "open".equals(done) || "done".equals(done) ? done : null;
        String pub = trimToNull(pubState);
        query.pubState = "published".equals(pub) || "unpublished".equals(pub) ? pub : null;
        query.due = trimToNull(due);
        query.focus = Boolean.TRUE.equals(focus);
        query.blocked = Boolean.TRUE.equals(blocked);
        query.noDue = Boolean.TRUE.equals(noDue);
        query.doneScope = "all".equals(doneScope) ? "all" : "week";
        if (doneLimit != null) {
            query.doneLimit = Math.max(1, Math.min(100, doneLimit));
        }
        if (doneOffset != null) {
            query.doneOffset = Math.max(0, doneOffset);
        }
        if (openLimit != null) {
            query.openLimit = Math.max(1, Math.min(100, openLimit));
        }
        return query;
    }

    /**
     * 搜索词里的工作项编号（WI-001 / wi1 / 纯数字）。
     * 从 q 现算而不另存字段：全局搜索直接 setQ，不走 from()，两处口径才不会分叉。
     */
    public Integer getItemNo() {
        return com.hourglass.common.Nos.parseWorkItem(q);
    }

    /** 起止填反时按同一维度对调，避免用户得到空结果却看不出原因 */
    public void normalizeDateRanges() {
        if (dueFrom != null && dueTo != null && dueFrom.isAfter(dueTo)) {
            LocalDate tmp = dueFrom;
            dueFrom = dueTo;
            dueTo = tmp;
        }
        if (startFrom != null && startTo != null && startFrom.isAfter(startTo)) {
            LocalDate tmp = startFrom;
            startFrom = startTo;
            startTo = tmp;
        }
    }

    private static List<String> splitCsv(String value) {
        List<String> list = new ArrayList<String>();
        if (value == null || value.trim().isEmpty()) {
            return list;
        }
        for (String part : value.split(",")) {
            String item = part.trim();
            if (!item.isEmpty()) {
                list.add(item);
            }
        }
        return list;
    }

    private static String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }
}
