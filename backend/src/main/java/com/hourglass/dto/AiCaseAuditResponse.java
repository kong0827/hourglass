package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/**
 * 用例完整性检查。
 *
 * <p>分工与文档完成度一致：模型只负责"从需求里拆验证点、在用例里找覆盖它的用例"，
 * 覆盖率与结论由服务端按规则算，避免模型直接打分给出没法解释的数字。
 * 分析范围是「当前筛选」：前端把列表筛选条件原样带上来，服务端按可见范围取前 100 条。
 */
@Data
public class AiCaseAuditResponse {

    private String reqId;
    /** 当前筛选命中的用例总数（服务端） */
    private int totalCases;
    /** 本次实际交给模型的用例条数（受条数与字符预算限制） */
    private int analyzedCases;
    /** 命中数大于实际分析数（翻页或字符预算截断） */
    private boolean truncated;

    /** 0-100，按验证点状态加权（covered=1 / partial=0.5 / missing=0） */
    private int coverage;
    /** complete / gaps / thin，由覆盖率与缺口数推导，不由模型决定 */
    private String verdict;
    private String summary;
    private String nextStep;

    private int totalPoints;
    private int coveredPoints;
    private int partialPoints;
    private int missingPoints;

    private List<Point> points = new ArrayList<Point>();
    /** 建议补充的用例（只给建议，不会自动创建） */
    private List<Suggestion> suggestions = new ArrayList<Suggestion>();
    private AiUsage usage;

    @Data
    public static class Point {
        /** 验证点：一句话，能回答"有没有用例验证它" */
        private String point;
        /** covered / partial / missing */
        private String status;
        /** 覆盖或部分覆盖它的用例标题，最多 3 条 */
        private List<String> caseTitles = new ArrayList<String>();
        /** 模型的判断依据；缺口时写清该补什么场景 */
        private String note;
    }

    @Data
    public static class Suggestion {
        private String title;
        private String reason;
        /** P0/P1/P2/P3 */
        private String priority;
    }
}
