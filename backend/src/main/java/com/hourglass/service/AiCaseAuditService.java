package com.hourglass.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.common.Texts;
import com.hourglass.dto.AiCaseAuditResponse;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiUsage;
import com.hourglass.dto.CaseQuery;
import com.hourglass.dto.CaseTaskLink;
import com.hourglass.dto.TestCasePage;
import com.hourglass.dto.TestCaseView;
import com.hourglass.entity.Demand;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 用例完整性检查：对照关联需求与工作项，找出当前筛选用例集还没覆盖的验证点。
 *
 * <p>沿用文档 AI 的三条原则：
 * <ol>
 *   <li>分析范围由服务端按「当前筛选 + 可见范围」取数，不接受前端直接指定任意项目外用例；</li>
 *   <li>模型只拆验证点、找覆盖它的用例并写缺口说明，覆盖率与结论由服务端按规则算；</li>
 *   <li>只读：不改用例、不建用例，补充建议仅作为下一步人工操作的参考。</li>
 * </ol>
 */
@Service
public class AiCaseAuditService {

    /** 单次分析条数上限：与列表单页上限一致，避免一次请求塞进整库 */
    private static final int MAX_CASES = 100;
    /** 用例正文预算：标题/前置/步骤拼起来超过这个长度就停，宁可少分析也不撑爆上下文 */
    private static final int CASE_TEXT_BUDGET = 14000;
    private static final int MAX_STEPS_PER_CASE = 4;
    private static final int MAX_POINTS = 30;
    private static final int MAX_SUGGESTIONS = 6;
    private static final int MAX_DEMANDS = 5;

    private final AiConfigService configService;
    private final AiClient client;
    private final TestCaseService caseService;
    private final DemandService demandService;
    private final ObjectMapper om = new ObjectMapper();

    public AiCaseAuditService(AiConfigService configService, AiClient client,
                              TestCaseService caseService, DemandService demandService) {
        this.configService = configService;
        this.client = client;
        this.caseService = caseService;
        this.demandService = demandService;
    }

    public AiCaseAuditResponse audit(String userId, String workspaceId, CaseQuery query) {
        CaseQuery q = query == null ? new CaseQuery() : query;
        if (Texts.trimToNull(q.getReqId()) == null) {
            throw AppException.badRequest("请先选定一个项目，再检查用例完整性");
        }
        AiConfig cfg = configService.resolve(userId, workspaceId);
        q.setOffset(0);
        q.setLimit(MAX_CASES);
        TestCasePage page = caseService.page(workspaceId, userId, q);
        List<TestCaseView> cases = page.getItems();
        if (cases == null || cases.isEmpty()) {
            throw AppException.badRequest("当前筛选下没有用例，换个筛选条件再试");
        }

        List<TestCaseView> analyzed = new ArrayList<TestCaseView>();
        StringBuilder caseText = new StringBuilder();
        Map<String, Demand> demands = new LinkedHashMap<String, Demand>();
        boolean hasTaskLink = false;
        for (TestCaseView c : cases) {
            String block = caseBlock(analyzed.size() + 1, c);
            if (caseText.length() > 0 && caseText.length() + block.length() > CASE_TEXT_BUDGET) {
                break;
            }
            caseText.append(block);
            analyzed.add(c);
            if (c.getTasks() != null && !c.getTasks().isEmpty()) {
                hasTaskLink = true;
            }
            String demandId = Texts.trimToNull(c.getDemandId());
            if (demandId != null && demands.size() < MAX_DEMANDS && !demands.containsKey(demandId)) {
                try {
                    demands.put(demandId, demandService.getVisible(workspaceId, userId, demandId));
                } catch (AppException ignore) {
                    /* 需求被删或不可见时只少一份对照资料，用例本身仍可分析 */
                }
            }
        }
        if (demands.isEmpty() && !hasTaskLink) {
            throw AppException.badRequest("这批用例还没有关联需求或工作项，无法对照检查完整性：先给用例关联需求，再让 AI 检查");
        }

        String system = "你是资深测试负责人，负责审计「一组测试用例是否覆盖了对应需求」。\n"
                + "方法：\n"
                + "1. 从需求描述与验收标准里拆出可验证的验证点：一个接口、一个字段、一条业务规则、一种权限、"
                + "一个异常分支或一个边界条件都算一个点。\n"
                + "2. 对每个验证点，在给定的用例里找覆盖它的用例；依据标题、前置、步骤与预期判断，不要只看关键词像不像。\n"
                + "3. 完全覆盖 status=covered；只验证了部分分支或缺少关键断言 status=partial；找不到 status=missing。\n"
                + "4. missing 是最重要的输出，不要为了让结果好看而放过；note 写清缺口场景，并说明建议补什么"
                + "（如异常回滚、边界值、无权限、重复提交、数据一致性）。\n"
                + "5. 不要臆造需求里没有的验证点；用例执行结果只是参考，不改变「有没有覆盖」的判断。\n"
                + "6. 另外给最多 " + MAX_SUGGESTIONS + " 条建议补充的用例，标题不能与已有用例重复。\n"
                + "status 只能用 covered / partial / missing。\n"
                + "只输出 JSON，不要任何解释文字。";

        StringBuilder u = new StringBuilder();
        u.append("分析范围：当前筛选命中 ").append(page.getTotal()).append(" 条用例，本次分析 ")
                .append(analyzed.size()).append(" 条（上限 ").append(MAX_CASES).append("）。\n");
        if (!demands.isEmpty()) {
            u.append("\n需求资料：\n");
            for (Demand d : demands.values()) {
                u.append("【需求】").append(cut(d.getTitle(), 80));
                if (Texts.trimToNull(d.getPriority()) != null) {
                    u.append("（优先级 ").append(d.getPriority()).append("）");
                }
                if (Texts.trimToNull(d.getStatus()) != null) {
                    u.append("（状态 ").append(d.getStatus()).append("）");
                }
                u.append("\n");
                if (Texts.trimToNull(d.getDescription()) != null) {
                    u.append("背景与价值：").append(cut(d.getDescription(), 1200)).append("\n");
                }
                if (Texts.trimToNull(d.getAcceptText()) != null) {
                    u.append("验收标准：").append(cut(d.getAcceptText(), 1200)).append("\n");
                }
            }
        } else {
            u.append("\n需求资料：这批用例没有关联需求，请对照工作项标题与用例本身判断覆盖缺口。\n");
        }
        u.append("\n用例清单（共 ").append(analyzed.size()).append(" 条）：\n").append(caseText);
        u.append("\n请输出 JSON：{\"summary\":\"一句话结论\",\"nextStep\":\"下一步最该补什么\","
                + "\"points\":[{\"point\":\"\",\"status\":\"covered\",\"caseTitles\":[\"\"],\"note\":\"\"}],"
                + "\"suggestions\":[{\"title\":\"\",\"reason\":\"\",\"priority\":\"P2\"}]}");

        AiClient.Reply reply = client.chat(cfg, system, u.toString(), true);
        JsonNode root = AiClient.extractJson(om, reply.content);

        AiCaseAuditResponse res = new AiCaseAuditResponse();
        res.setReqId(q.getReqId());
        res.setTotalCases(page.getTotal());
        res.setAnalyzedCases(analyzed.size());
        res.setTruncated(page.getTotal() > analyzed.size());
        res.setSummary(trim(root.path("summary").asText(""), 200));
        res.setNextStep(trim(root.path("nextStep").asText(""), 200));
        res.setUsage(AiUsage.of(reply));

        JsonNode pts = root.path("points");
        if (!pts.isArray()) {
            throw new AppException(502, "AI 返回的结构里没有 points 数组，请重试");
        }
        for (JsonNode n : pts) {
            if (res.getPoints().size() >= MAX_POINTS) {
                break;
            }
            String point = trim(n.path("point").asText(""), 120);
            if (point.isEmpty()) {
                continue;
            }
            AiCaseAuditResponse.Point p = new AiCaseAuditResponse.Point();
            p.setPoint(point);
            p.setStatus(normalizeStatus(n.path("status").asText("")));
            p.setNote(trim(n.path("note").asText(""), 160));
            JsonNode titles = n.path("caseTitles");
            if (titles.isArray()) {
                for (JsonNode t : titles) {
                    String title = trim(t.asText(""), 60);
                    if (!title.isEmpty() && p.getCaseTitles().size() < 3) {
                        p.getCaseTitles().add(title);
                    }
                    if (p.getCaseTitles().size() >= 3) {
                        break;
                    }
                }
            }
            res.getPoints().add(p);
        }
        if (res.getPoints().isEmpty()) {
            throw new AppException(502, "AI 没有拆出任何验证点，可能是需求信息太少，补充验收标准后再试");
        }

        JsonNode suggestions = root.path("suggestions");
        if (suggestions.isArray()) {
            for (JsonNode n : suggestions) {
                if (res.getSuggestions().size() >= MAX_SUGGESTIONS) {
                    break;
                }
                String title = trim(n.path("title").asText(""), 60);
                if (title.isEmpty()) {
                    continue;
                }
                AiCaseAuditResponse.Suggestion s = new AiCaseAuditResponse.Suggestion();
                s.setTitle(title);
                s.setReason(trim(n.path("reason").asText(""), 120));
                s.setPriority(AiReqDocService.normalizePriority(n.path("priority").asText("")));
                res.getSuggestions().add(s);
            }
        }

        /* ---- 分数与结论由程序算，不用模型给的口径 ---- */
        int covered = 0, partial = 0, missing = 0;
        for (AiCaseAuditResponse.Point p : res.getPoints()) {
            if ("covered".equals(p.getStatus())) covered++;
            else if ("partial".equals(p.getStatus())) partial++;
            else missing++;
        }
        int total = res.getPoints().size();
        int coverage = coverageOf(covered, partial, total);
        res.setTotalPoints(total);
        res.setCoveredPoints(covered);
        res.setPartialPoints(partial);
        res.setMissingPoints(missing);
        res.setCoverage(coverage);
        res.setVerdict(verdictOf(coverage, missing, partial));
        return res;
    }

    /** 覆盖率：部分覆盖按半分计，与界面上的「已覆盖 / 部分 / 缺口」口径一致 */
    static int coverageOf(int covered, int partial, int total) {
        if (total <= 0) {
            return 0;
        }
        double score = covered + partial * 0.5;
        return (int) Math.round(score / total * 100);
    }

    /** 有缺口就永远不算完整；部分覆盖也不给「覆盖完整」，避免把"看着差不多"说成没问题 */
    static String verdictOf(int coverage, int missing, int partial) {
        if (missing == 0 && partial == 0) {
            return "complete";
        }
        return coverage >= 60 ? "gaps" : "thin";
    }

    static String normalizeStatus(String raw) {
        String s = raw == null ? "" : raw.trim().toLowerCase(java.util.Locale.ROOT);
        if ("covered".equals(s) || "partial".equals(s) || "missing".equals(s)) {
            return s;
        }
        return "missing";
    }

    private static String caseBlock(int index, TestCaseView c) {
        StringBuilder sb = new StringBuilder();
        sb.append(index).append(". ");
        if (c.getCaseNo() != null) {
            sb.append("TC-").append(c.getCaseNo()).append(" ");
        }
        sb.append(cut(c.getTitle(), 60));
        sb.append(" ｜ 优先级 ").append(nz(c.getPriority()));
        if (Texts.trimToNull(c.getModule()) != null) {
            sb.append(" ｜ 分类 ").append(cut(c.getModule(), 20));
        }
        sb.append(" ｜ 最近执行 ").append(statusLabel(c.getLatestStatus()));
        if (Texts.trimToNull(c.getDemandTitle()) != null) {
            sb.append(" ｜ 需求：").append(cut(c.getDemandTitle(), 30));
        }
        if (c.getTasks() != null && !c.getTasks().isEmpty()) {
            sb.append(" ｜ 工作项：");
            int n = 0;
            for (CaseTaskLink t : c.getTasks()) {
                if (n++ > 0) {
                    sb.append("、");
                }
                sb.append(cut(t.getTaskTitle(), 24));
                if (n >= 3) {
                    break;
                }
            }
        }
        if (Texts.trimToNull(c.getPrecondition()) != null) {
            sb.append(" ｜ 前置：").append(cut(c.getPrecondition(), 60));
        }
        if (c.getSteps() != null && !c.getSteps().isEmpty()) {
            sb.append("\n   步骤：");
            int n = 0;
            for (Map<String, String> step : c.getSteps()) {
                if (n++ > 0) {
                    sb.append("；");
                }
                sb.append(n).append(") ").append(cut(step.get("action"), 50));
                String expected = Texts.trimToNull(step.get("expected"));
                if (expected != null) {
                    sb.append(" → ").append(cut(expected, 50));
                }
                if (n >= MAX_STEPS_PER_CASE) {
                    sb.append(" …");
                    break;
                }
            }
        }
        sb.append("\n");
        return sb.toString();
    }

    private static String statusLabel(String status) {
        if ("passed".equals(status)) return "通过";
        if ("failed".equals(status)) return "失败";
        if ("blocked".equals(status)) return "阻塞";
        if ("skipped".equals(status)) return "跳过";
        return "未执行";
    }

    private static String nz(String s) {
        return Texts.trimToNull(s) == null ? "未设置" : s.trim();
    }

    private static String trim(String s, int max) {
        String t = s == null ? "" : s.replaceAll("\\s+", " ").trim();
        return t.length() > max ? t.substring(0, max) : t;
    }

    private static String cut(String s, int max) {
        return trim(s, max);
    }
}
