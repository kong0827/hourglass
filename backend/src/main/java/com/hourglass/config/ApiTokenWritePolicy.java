package com.hourglass.config;

import org.springframework.util.AntPathMatcher;

import java.util.Arrays;
import java.util.List;

/**
 * 写令牌的路径白名单：只开核心协作动作（工作项、需求、文档、测试、版本、里程碑、风险、提醒与分类）。
 *
 * <p>不按「非安全方法全放行」：删除、回收站、成员与权限、空间设置、自动化规则、发布执行与后台
 * 都在其他路径上；令牌一旦泄漏，扩大写面等于扩大破坏面。放开新的写能力时同时改这里与
 * OpenAPI 的 paths-to-match。
 */
public final class ApiTokenWritePolicy {

    /** 「方法 路径模式」；模式按 AntPathMatcher 解释，* 只匹配一段 */
    private static final List<String> RULES = Arrays.asList(
            /* 工作项：编辑、列流转、取消 / 恢复 / 重开、认领、评论、子任务、计时与依赖 */
            "POST /api/tasks",
            "PUT /api/tasks/*",
            "POST /api/tasks/*/move",
            "POST /api/tasks/*/cancel",
            "POST /api/tasks/*/uncancel",
            "POST /api/tasks/*/reopen",
            "POST /api/tasks/*/test-claim",
            "POST /api/tasks/*/claim",
            "POST /api/tasks/*/comments",
            "PUT /api/comments/*",
            "POST /api/tasks/*/subtasks",
            "PUT /api/subtasks/*",
            "POST /api/tasks/*/timer/start",
            "POST /api/tasks/*/timer/stop",
            "POST /api/tasks/*/timer/manual",
            "POST /api/gantt/deps",
            "PUT /api/gantt/deps/*",

            /* 需求：提交、编辑、流转、行内字段、评论、关注与关联文档 */
            "POST /api/demands",
            "PUT /api/demands/*",
            "POST /api/demands/*/pass",
            "POST /api/demands/*/rej",
            "POST /api/demands/*/plan",
            "POST /api/demands/*/replan",
            "POST /api/demands/*/unpass",
            "POST /api/demands/*/unplan",
            "POST /api/demands/*/cancel",
            "POST /api/demands/*/restore",
            "POST /api/demands/*/reopen",
            "POST /api/demands/*/priority",
            "POST /api/demands/*/expect-date",
            "POST /api/demands/*/wsjf",
            "POST /api/demands/*/version",
            "POST /api/demands/*/reviewer",
            "POST /api/demands/*/claim-review",
            "POST /api/demands/*/comments",
            "POST /api/demands/*/watch",
            "POST /api/demands/*/docs",

            /* 需求文档：新建、编辑、收藏 / 关注、重命名与评论 */
            "POST /api/req-docs",
            "PUT /api/req-docs/*",
            "PUT /api/req-docs/*/favorite",
            "PUT /api/req-docs/*/watch",
            "PUT /api/req-docs/*/title",
            "POST /api/req-docs/*/comments",

            /* 测试：用例编辑 / 执行 / 评审 / 转缺陷、测试计划与批量执行 */
            "POST /api/test-cases",
            "PUT /api/test-cases/*",
            "POST /api/test-cases/*/runs",
            "POST /api/test-cases/*/defect",
            "POST /api/test-cases/*/review-submit",
            "POST /api/test-cases/*/review-decision",
            "POST /api/test-cases/*/comments",
            "POST /api/test-plans",
            "PUT /api/test-plans/*",
            "PUT /api/test-plans/*/status",
            "POST /api/test-plans/*/cases",
            "POST /api/test-plans/*/cases/assign",
            "POST /api/test-plans/*/runs",
            "POST /api/test-plans/*/version-cases",

            /* 版本：新建 / 编辑 / 开始 / 关闭、关联文档与关注 */
            "POST /api/versions",
            "PUT /api/versions/*",
            "POST /api/versions/*/start",
            "POST /api/versions/*/close",
            "POST /api/versions/*/docs",
            "POST /api/versions/*/watch",

            /* 里程碑：新建 / 编辑 / 改期 / 达成 / 撤销达成 */
            "POST /api/milestones",
            "PUT /api/milestones/*",
            "POST /api/milestones/*/reschedule",
            "POST /api/milestones/*/achieve",
            "POST /api/milestones/*/revoke",

            /* 风险：新建 / 编辑 / 由工作项转入 */
            "POST /api/project-risks",
            "PUT /api/project-risks/*",
            "POST /api/project-risks/from-task/*",

            /* CI / 自动化测试结果回传：流水线以个人访问令牌推送测试结果 */
            "POST /api/ci/test-results",

            /* 提醒与项目模块 */
            "POST /api/reminders",
            "PATCH /api/reminders/*",
            "POST /api/categories",
            "PUT /api/categories/*");

    /** 被上面的通配覆盖、但不应开放的管理型动作 */
    private static final List<String> DENY = Arrays.asList(
            "PUT /api/test-cases/batch",
            "PUT /api/test-cases/order",
            "PUT /api/categories/order");

    private static final AntPathMatcher MATCHER = new AntPathMatcher();

    private ApiTokenWritePolicy() {
    }

    public static boolean allows(String method, String path) {
        if (method == null || path == null) {
            return false;
        }
        String verb = method.toUpperCase();
        if (matches(DENY, verb, path)) {
            return false;
        }
        return matches(RULES, verb, path);
    }

    private static boolean matches(List<String> rules, String verb, String path) {
        for (String rule : rules) {
            int space = rule.indexOf(' ');
            if (space < 0 || !rule.substring(0, space).equals(verb)) {
                continue;
            }
            if (MATCHER.match(rule.substring(space + 1), path)) {
                return true;
            }
        }
        return false;
    }

    /** 供错误提示与文档使用，保持与白名单同一句话 */
    public static String summary() {
        return "工作项、需求、文档、测试、版本、里程碑、风险、提醒与分类等核心协作动作";
    }
}
