package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 链路体检：需求 → 工作项 → 用例 → 测试计划 → 发布证据 的缺口汇总。
 *
 * <p>口径固定为「只读汇总」：不修改任何需求、工作项、用例或发布状态。
 * 每一类缺口都给出 <b>总数</b> 与首屏行，明细按 cat 分页再取，避免一次拖动整库。
 */
@Data
public class ChainHealthResponse {

    /** project / version */
    private String scope;
    private String reqId;
    private String reqName;
    private String versionId;
    private String versionName;
    private String versionStatus;
    private String checkedAt;

    /** 缺口总数（四类之和） */
    private int totalGaps;
    /** 覆盖链完整度 0-100：按「需求 + 工作项 + 用例 + 已发布版本」逐段计算 */
    private int completeness;

    private Totals totals = new Totals();
    /** 四类缺口的完整计数（首屏行可能被截断） */
    private Map<String, Integer> counts = new LinkedHashMap<String, Integer>();
    /** 首屏之后是否还有更多行；键与 counts 一致 */
    private Map<String, Boolean> hasMore = new LinkedHashMap<String, Boolean>();

    private List<HealthDemandRow> noTask = new ArrayList<HealthDemandRow>();
    private List<HealthTaskRow> noCase = new ArrayList<HealthTaskRow>();
    private List<HealthCaseRow> noPlan = new ArrayList<HealthCaseRow>();
    private List<HealthVersionRow> noEvidence = new ArrayList<HealthVersionRow>();

    /** 口径说明（例如版本范围、数据缺失提示），与前端提示条一一对应 */
    private List<String> notes = new ArrayList<String>();

    @Data
    public static class Totals {
        private int demands;
        private int tasks;
        private int cases;
        private int plans;
        private int releasedVersions;
    }
}
