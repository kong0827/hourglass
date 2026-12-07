package com.hourglass.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.common.Texts;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiPlanAuditResponse;
import com.hourglass.dto.AiUsage;
import com.hourglass.dto.CaseTaskLink;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.TestPlanCaseView;
import com.hourglass.dto.TestPlanView;
import com.hourglass.entity.Demand;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * 测试计划检查：发布前看这份计划是否具备放行条件。
 *
 * <p>硬门槛由服务端逐条统计（必测未通过、失败、阻塞、未执行、跳过），结论也由服务端算；
 * 模型只补充需求验收点覆盖与修复/复测建议，避免「能不能发布」跟着模型跑。
 */
@Service
public class AiPlanAuditService {

    /** 单次交给模型的用例条数上限；门槛统计仍按计划全量逐条算 */
    private static final int MAX_CASES = 100;
    private static final int MAX_FETCH = 2000;
    private static final int CASE_TEXT_BUDGET = 12000;
    private static final int MAX_DEMANDS = 5;
    private static final int MAX_MODEL_FINDINGS = 5;
    private static final int MAX_FINDINGS = 10;

    private final AiConfigService configService;
    private final AiClient client;
    private final TestPlanService planService;
    private final DemandService demandService;
    private final ObjectMapper om = new ObjectMapper();

    public AiPlanAuditService(AiConfigService configService, AiClient client,
                              TestPlanService planService, DemandService demandService) {
        this.configService = configService;
        this.client = client;
        this.planService = planService;
        this.demandService = demandService;
    }

    public AiPlanAuditResponse audit(String userId, String workspaceId, String planId) {
        if (Texts.trimToNull(planId) == null) {
            throw AppException.badRequest("请先打开一个测试计划，再检查发布条件");
        }
        Map<String, Object> detail = planService.detail(workspaceId, userId, planId);
        Object planObj = detail == null ? null : detail.get("plan");
        if (!(planObj instanceof TestPlanView)) {
            throw AppException.notFound("测试计划不存在或无权查看");
        }
        TestPlanView plan = (TestPlanView) planObj;
        AiConfig cfg = configService.resolve(userId, workspaceId);
        List<TestPlanCaseView> rows = fetchAllCases(workspaceId, userId, planId);
        if (rows.isEmpty()) {
            throw AppException.badRequest("计划里还没有用例：先圈选用例再检查发布条件");
        }

        AiPlanAuditResponse res = new AiPlanAuditResponse();
        res.setPlanId(plan.getId());
        res.setPlanName(plan.getName());
        res.setReqId(plan.getReqId());
        res.setPlanStatus(plan.getStatus());
        res.setVersionName(plan.getVersionName());
        res.setCaseCount(rows.size());
        res.setExecutedCount(plan.getExecutedCount());
        res.setPassedCount(plan.getPassedCount());
        res.setFailedCount(plan.getFailedCount());
        res.setBlockedCount(plan.getBlockedCount());
        res.setSkippedCount(plan.getSkippedCount());
        res.setUnexecutedCount(Math.max(0, rows.size() - plan.getExecutedCount()));

        int required = 0, requiredPassed = 0, failedWithoutBug = 0;
        List<String> requiredNotPassedTitles = new ArrayList<String>();
        List<String> failedTitles = new ArrayList<String>();
        for (TestPlanCaseView c : rows) {
            boolean isRequired = Boolean.TRUE.equals(c.getRequired());
            String result = Texts.trimToNull(c.getResult());
            if (isRequired) {
                required++;
                if ("passed".equals(result)) {
                    requiredPassed++;
                } else if (requiredNotPassedTitles.size() < 5) {
                    requiredNotPassedTitles.add(cut(c.getTitle(), 40) + "（" + resultLabel(result) + "）");
                }
            }
            if ("failed".equals(result)) {
                if (failedTitles.size() < 5) {
                    failedTitles.add(cut(c.getTitle(), 40));
                }
                if (Texts.trimToNull(c.getPlanRunBugTaskId()) == null) {
                    failedWithoutBug++;
                }
            }
        }
        res.setRequiredCount(required);
        res.setRequiredPassedCount(requiredPassed);
        res.setRequiredNotPassedCount(required - requiredPassed);
        int rateBase = plan.getExecutedCount() - plan.getSkippedCount();
        res.setPassRate(rateBase <= 0 ? null
                : (int) Math.round(plan.getPassedCount() * 100.0 / rateBase));

        addGateFindings(res, plan, requiredNotPassedTitles, failedTitles, failedWithoutBug);
        res.setVerdict(verdictOf(res));

        /* ---- 交给模型的部分：需求验收点覆盖 + 修复/复测建议 ---- */
        ModelInput in = buildModelInput(userId, workspaceId, plan, res, rows);
        res.setAnalyzedCases(in.analyzed);
        res.setTruncated(rows.size() > in.analyzed);

        AiClient.Reply reply = client.chat(cfg, in.system, in.user, true);
        res.setUsage(AiUsage.of(reply));
        JsonNode root = AiClient.extractJson(om, reply.content);
        String summary = trim(root.path("summary").asText(""), 200);
        res.setSummary(summary.isEmpty() ? fallbackSummary(res) : summary);
        res.setNextStep(trim(root.path("nextStep").asText(""), 200));
        appendModelFindings(res, root);
        return res;
    }

    /** 门槛统计要准：按计划全量逐页取，字符预算只限制交给模型的条数 */
    private List<TestPlanCaseView> fetchAllCases(String workspaceId, String userId, String planId) {
        List<TestPlanCaseView> all = new ArrayList<TestPlanCaseView>();
        int offset = 0;
        while (offset < MAX_FETCH) {
            PageResult<TestPlanCaseView> page = planService.cases(workspaceId, userId, planId, offset, MAX_CASES);
            List<TestPlanCaseView> items = page.getItems();
            if (items == null || items.isEmpty()) {
                break;
            }
            all.addAll(items);
            offset += items.size();
            if (offset >= page.getTotal()) {
                break;
            }
        }
        return all;
    }

    private void addGateFindings(AiPlanAuditResponse res, TestPlanView plan,
                                 List<String> requiredNotPassedTitles, List<String> failedTitles,
                                 int failedWithoutBug) {
        if (res.getRequiredNotPassedCount() > 0) {
            AiPlanAuditResponse.Finding f = finding("blocker",
                    "发布必测还有 " + res.getRequiredNotPassedCount() + " 条未通过",
                    "必测用例必须全部通过才能发布；未执行、失败、阻塞与跳过都算未通过。",
                    "逐条执行或复测这些必测用例，确认通过后再发布。");
            f.getCaseTitles().addAll(requiredNotPassedTitles);
            addFinding(res, f);
        }
        if (res.getFailedCount() > 0) {
            String detail = failedWithoutBug > 0
                    ? "其中 " + failedWithoutBug + " 条还没有关联缺陷，修复结果无法追溯。"
                    : "失败用例都已关联缺陷。";
            AiPlanAuditResponse.Finding f = finding("warn",
                    res.getFailedCount() + " 条用例最近执行失败",
                    detail,
                    "按缺陷优先级修复后复测；发布前确认失败项已关闭或明确豁免。");
            f.getCaseTitles().addAll(failedTitles);
            addFinding(res, f);
        }
        if (res.getBlockedCount() > 0) {
            addFinding(res, finding("warn",
                    res.getBlockedCount() + " 条用例被阻塞",
                    "阻塞通常来自环境、依赖或前置数据未就绪。",
                    "先解除阻塞原因，再安排执行；长期无法执行的用例考虑移出本轮。"));
        }
        if (res.getUnexecutedCount() > 0) {
            addFinding(res, finding("info",
                    "还有 " + res.getUnexecutedCount() + " 条用例未执行",
                    "未执行不计入通过率，但会拖慢发布判断。",
                    "按风险从高到低安排执行，至少先清掉必测项。"));
        }
        if (res.getSkippedCount() > 0) {
            addFinding(res, finding("info",
                    res.getSkippedCount() + " 条用例被跳过/不适用",
                    "跳过项不计入通过率分母，但发布前需要确认跳过理由成立。",
                    "抽查跳过原因；与本次发布相关的跳过项应补测。"));
        }
        if ("draft".equals(plan.getStatus())) {
            addFinding(res, finding("info",
                    "计划还处于草稿状态",
                    "草稿计划不进入执行统计，也不代表本轮已完成验证。",
                    "范围确认后开始执行，完成后再标记完成。"));
        }
    }

    /** 有必测未通过就是硬阻断；失败/阻塞/未执行属于发布风险；全部通过或跳过才算就绪 */
    static String verdictOf(AiPlanAuditResponse res) {
        if (res.getRequiredNotPassedCount() > 0) {
            return "blocked";
        }
        if (res.getFailedCount() > 0 || res.getBlockedCount() > 0 || res.getUnexecutedCount() > 0) {
            return "at_risk";
        }
        return "ready";
    }

    private ModelInput buildModelInput(String userId, String workspaceId, TestPlanView plan,
                                       AiPlanAuditResponse res, List<TestPlanCaseView> rows) {
        ModelInput in = new ModelInput();
        in.system = "你是资深测试负责人，负责在版本发布前审计「一个测试计划是否具备放行条件」。\n"
                + "系统已经统计并单独展示了硬门槛（必测未通过、失败、阻塞、未执行、跳过），"
                + "不要在 findings 里重复罗列这些数字。\n"
                + "请只补充以下几类判断：\n"
                + "1. 对照关联需求的描述与验收标准，检查计划内用例是否覆盖关键验证点；"
                + "缺口要写清缺什么场景，并指出最该补的用例标题。\n"
                + "2. 对失败用例判断是否构成发布风险，说明应优先修复或复测什么。\n"
                + "3. 给出发布前最该做的 1-3 件事。\n"
                + "level 只能用 blocker / warn / info；不要臆造资料里没有的事实。\n"
                + "只输出 JSON：{\"summary\":\"一句话结论\",\"nextStep\":\"下一步最该做什么\","
                + "\"findings\":[{\"level\":\"warn\",\"title\":\"\",\"detail\":\"\",\"suggestion\":\"\","
                + "\"caseTitles\":[\"\"]}]}";

        StringBuilder u = new StringBuilder();
        u.append("计划：").append(cut(plan.getName(), 60));
        if (Texts.trimToNull(plan.getVersionName()) != null) {
            u.append("（版本 ").append(plan.getVersionName()).append("）");
        }
        u.append("\n状态：").append(planStatusLabel(plan.getStatus()));
        u.append("；用例 ").append(res.getCaseCount()).append(" 条，已执行 ").append(res.getExecutedCount())
                .append("，通过 ").append(res.getPassedCount()).append("，失败 ").append(res.getFailedCount())
                .append("，阻塞 ").append(res.getBlockedCount()).append("，跳过 ").append(res.getSkippedCount())
                .append("；必测 ").append(res.getRequiredCount()).append(" 条，其中未通过 ")
                .append(res.getRequiredNotPassedCount()).append(" 条。\n");
        if (Texts.trimToNull(plan.getNote()) != null) {
            u.append("计划说明：").append(cut(plan.getNote(), 300)).append("\n");
        }

        Map<String, Demand> demands = new LinkedHashMap<String, Demand>();
        StringBuilder caseText = new StringBuilder();
        int analyzed = 0;
        for (TestPlanCaseView c : rows) {
            if (caseText.length() >= CASE_TEXT_BUDGET) {
                break;
            }
            String block = caseBlock(analyzed + 1, c);
            if (caseText.length() > 0 && caseText.length() + block.length() > CASE_TEXT_BUDGET) {
                break;
            }
            caseText.append(block);
            analyzed++;
            String demandId = Texts.trimToNull(c.getDemandId());
            if (demandId != null && demands.size() < MAX_DEMANDS && !demands.containsKey(demandId)) {
                try {
                    demands.put(demandId, demandService.getVisible(workspaceId, userId, demandId));
                } catch (AppException ignore) {
                    /* 需求被删或不可见时只少一份对照资料，计划本身仍可检查 */
                }
            }
        }
        in.analyzed = analyzed;

        if (!demands.isEmpty()) {
            u.append("\n需求资料：\n");
            for (Demand d : demands.values()) {
                u.append("【需求】").append(cut(d.getTitle(), 80)).append("\n");
                if (Texts.trimToNull(d.getDescription()) != null) {
                    u.append("背景与价值：").append(cut(d.getDescription(), 800)).append("\n");
                }
                if (Texts.trimToNull(d.getAcceptText()) != null) {
                    u.append("验收标准：").append(cut(d.getAcceptText(), 800)).append("\n");
                }
            }
        } else {
            u.append("\n需求资料：计划内用例没有关联需求，请只根据用例标题、执行结果与失败信息给建议。\n");
        }
        u.append("\n用例清单（本次分析 ").append(analyzed).append(" 条）：\n").append(caseText);
        u.append("\n请输出 JSON，findings 最多 ").append(MAX_MODEL_FINDINGS).append(" 条。");
        in.user = u.toString();
        return in;
    }

    private void appendModelFindings(AiPlanAuditResponse res, JsonNode root) {
        JsonNode arr = root.path("findings");
        if (!arr.isArray()) {
            return;
        }
        int added = 0;
        for (JsonNode n : arr) {
            if (added >= MAX_MODEL_FINDINGS || res.getFindings().size() >= MAX_FINDINGS) {
                break;
            }
            String title = trim(n.path("title").asText(""), 80);
            if (title.isEmpty() || hasFinding(res, title)) {
                continue;
            }
            AiPlanAuditResponse.Finding f = finding(
                    normalizeLevel(n.path("level").asText("")),
                    title,
                    trim(n.path("detail").asText(""), 240),
                    trim(n.path("suggestion").asText(""), 160));
            JsonNode titles = n.path("caseTitles");
            if (titles.isArray()) {
                for (JsonNode t : titles) {
                    String caseTitle = trim(t.asText(""), 60);
                    if (!caseTitle.isEmpty() && f.getCaseTitles().size() < 3) {
                        f.getCaseTitles().add(caseTitle);
                    }
                }
            }
            if (addFinding(res, f)) {
                added++;
            }
        }
    }

    private static boolean hasFinding(AiPlanAuditResponse res, String title) {
        for (AiPlanAuditResponse.Finding f : res.getFindings()) {
            if (title.equals(f.getTitle())) {
                return true;
            }
        }
        return false;
    }

    private static boolean addFinding(AiPlanAuditResponse res, AiPlanAuditResponse.Finding f) {
        if (res.getFindings().size() >= MAX_FINDINGS || hasFinding(res, f.getTitle())) {
            return false;
        }
        res.getFindings().add(f);
        return true;
    }

    private static AiPlanAuditResponse.Finding finding(String level, String title, String detail, String suggestion) {
        AiPlanAuditResponse.Finding f = new AiPlanAuditResponse.Finding();
        f.setLevel(normalizeLevel(level));
        f.setTitle(title);
        f.setDetail(detail);
        f.setSuggestion(suggestion);
        return f;
    }

    static String normalizeLevel(String raw) {
        String s = raw == null ? "" : raw.trim().toLowerCase(Locale.ROOT);
        if ("blocker".equals(s) || "warn".equals(s) || "info".equals(s)) {
            return s;
        }
        return "info";
    }

    private static String fallbackSummary(AiPlanAuditResponse res) {
        if ("ready".equals(res.getVerdict())) {
            return "必测全部通过，失败的用例已处理，可以进入发布流程。";
        }
        if ("blocked".equals(res.getVerdict())) {
            return "发布必测还有 " + res.getRequiredNotPassedCount() + " 条未通过，暂不具备发布条件。";
        }
        return "必测已通过，但仍有 " + res.getFailedCount() + " 条失败、"
                + res.getBlockedCount() + " 条阻塞、" + res.getUnexecutedCount() + " 条未执行，发布前需要处理。";
    }

    private static String caseBlock(int index, TestPlanCaseView c) {
        StringBuilder sb = new StringBuilder();
        sb.append(index).append(". ");
        if (Boolean.TRUE.equals(c.getRequired())) {
            sb.append("[必测] ");
        }
        sb.append(cut(c.getTitle(), 60));
        sb.append(" ｜ 优先级 ").append(nz(c.getPriority()));
        sb.append(" ｜ 计划内结果 ").append(resultLabel(c.getResult()));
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
        if (Texts.trimToNull(c.getPlanRunBugTaskId()) != null) {
            sb.append(" ｜ 已关联缺陷：").append(cut(c.getPlanRunBugTaskTitle(), 30));
        } else if ("failed".equals(Texts.trimToNull(c.getResult()))) {
            sb.append(" ｜ 还未关联缺陷");
        }
        sb.append("\n");
        return sb.toString();
    }

    private static String resultLabel(String result) {
        if ("passed".equals(result)) return "通过";
        if ("failed".equals(result)) return "失败";
        if ("blocked".equals(result)) return "阻塞";
        if ("skipped".equals(result)) return "跳过";
        return "未执行";
    }

    private static String planStatusLabel(String status) {
        if ("draft".equals(status)) return "草稿";
        if ("running".equals(status)) return "进行中";
        if ("done".equals(status)) return "已完成";
        return status == null ? "" : status;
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

    private static class ModelInput {
        private String system;
        private String user;
        private int analyzed;
    }
}
