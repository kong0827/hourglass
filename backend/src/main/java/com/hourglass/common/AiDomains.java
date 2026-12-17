package com.hourglass.common;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 团队 AI 能力域：草稿 / 成文 / 归因 / 治理。
 *
 * <p>能力域是「团队 AI 面板」里开关与授权档位的分组单位，不是新的菜单。
 * 一个能力 id 最多属于一个域；助手（assistant.chat）是复合能力，不参与域开关。
 * 域与能力的对应关系集中放在这里，注册表建规格时按 id 自动归类，新增能力只需补一行。
 */
public final class AiDomains {

    public static final String DRAFT = "draft";
    public static final String COMPOSE = "compose";
    public static final String ATTRIBUTION = "attribution";
    public static final String GOVERNANCE = "governance";

    /** 只建议：照常出草稿，但不允许把草稿直接写入。 */
    public static final String TIER_SUGGEST = "suggest";
    /** 确认执行：允许在人工勾选确认后写入（默认）。 */
    public static final String TIER_CONFIRM = "confirm";

    private static final Map<String, String> NAMES;
    private static final Map<String, String> DESCRIPTIONS;
    private static final Map<String, String> CAPABILITY_DOMAIN;

    static {
        Map<String, String> names = new LinkedHashMap<String, String>();
        names.put(DRAFT, "草稿");
        names.put(COMPOSE, "成文");
        names.put(ATTRIBUTION, "归因");
        names.put(GOVERNANCE, "治理");
        NAMES = Collections.unmodifiableMap(names);

        Map<String, String> desc = new LinkedHashMap<String, String>();
        desc.put(DRAFT, "字段草稿、一句话填单、选区改写、描述续写等只回填表单、不自动保存的能力");
        desc.put(COMPOSE, "生成需求文档、摘要、用例、拆分工作项、周回顾与投入/组合总结等成篇或成批产出");
        desc.put(ATTRIBUTION, "检查文档完成度、用例完整性、测试计划发布条件、提问文档、总结评论、缺陷改派建议等读数据给判断的能力");
        desc.put(GOVERNANCE, "关联治理归因建议等可批量写入的治理动作");
        DESCRIPTIONS = Collections.unmodifiableMap(desc);

        Map<String, String> map = new LinkedHashMap<String, String>();
        put(map, DRAFT, "field.acceptance", "field.task_done", "field.form_draft",
                "demand.intent", "demand.from_task", "demand.from_case", "task.intent", "doc.intent", "version.intent", "case.intent",
                "version.desc", "case.steps", "describe.continue", "reqdoc.selection", "release.fix", "draft.adjust");
        put(map, COMPOSE, "demand.prd", "reqdoc.summary", "reqdoc.testcases", "reqdoc.split",
                "reqdoc.selection_tasks", "demand.split", "reqdoc.toc", "reqdoc.compose",
                "reqdoc.refresh", "reqdoc.format", "reqdoc.comment_conclusion", "release.summary", "release.notice",
                "report.weekly", "report.team_draft",
                "report.investment", "report.portfolio", "project.digest", "report.review_chat",
                "message.digest_chat");
        put(map, ATTRIBUTION, "reqdoc.audit", "reqdoc.ask", "reqdoc.comment_summary", "case.audit",
                "plan.audit", "demand.comment_summary", "task.comment_summary",
                "access.explain", "bug.triage", "doc.search", "defect.assign",
                "knowledge.search", "knowledge.ask");
        put(map, GOVERNANCE, "governance.attribute");
        CAPABILITY_DOMAIN = Collections.unmodifiableMap(map);
    }

    private AiDomains() {
    }

    private static void put(Map<String, String> map, String domain, String... capabilityIds) {
        for (String id : capabilityIds) {
            String previous = map.put(id, domain);
            if (previous != null) {
                throw new IllegalStateException("AI 能力只能归入一个域：" + id + " → " + previous + "/" + domain);
            }
        }
    }

    /** 固定顺序的域 id 列表，面板与校验都按这个顺序。 */
    public static List<String> ids() {
        return new ArrayList<String>(NAMES.keySet());
    }

    public static String name(String domain) {
        String n = NAMES.get(domain);
        return n == null ? domain : n;
    }

    public static String description(String domain) {
        return DESCRIPTIONS.get(domain);
    }

    public static boolean isValid(String domain) {
        return NAMES.containsKey(domain);
    }

    public static boolean isValidTier(String tier) {
        return TIER_SUGGEST.equals(tier) || TIER_CONFIRM.equals(tier);
    }

    /** 能力 id → 域；助手等复合能力返回 null（不参与域开关）。 */
    public static String domainOf(String capabilityId) {
        return CAPABILITY_DOMAIN.get(capabilityId);
    }

    public static List<String> capabilitiesOf(String domain) {
        List<String> out = new ArrayList<String>();
        for (Map.Entry<String, String> e : CAPABILITY_DOMAIN.entrySet()) {
            if (e.getValue().equals(domain)) {
                out.add(e.getKey());
            }
        }
        return out;
    }

    /** 已登记的能力 id 集合，供注册表完整性测试与设置面板对账。 */
    public static List<String> mappedCapabilityIds() {
        return new ArrayList<String>(CAPABILITY_DOMAIN.keySet());
    }
}
