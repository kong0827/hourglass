package com.hourglass.service;

import com.hourglass.common.Texts;
import com.hourglass.dto.OperationWorkspaceOption;
import com.hourglass.dto.PlatformOperationItem;
import com.hourglass.mapper.PlatformOperationMapper;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 全站操作流水（平台管理员只读）：跨空间聚合业务日志与安全审计。
 * 业务日志没有保留期限制，未指定开始日期时默认只看最近 30 天，避免一次扫全表。
 */
@Service
public class PlatformOperationService {

    private static final DateTimeFormatter TS = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    private static final int DEFAULT_DAYS = 30;
    private static final int MAX_EXPORT = 10000;
    private static final int MAX_DETAIL = 500;

    private static final Map<String, String> BUSINESS_ACTION_LABELS = new HashMap<String, String>();
    private static final Map<String, String> CATEGORY_LABELS = new HashMap<String, String>();

    static {
        BUSINESS_ACTION_LABELS.put("create", "新建");
        BUSINESS_ACTION_LABELS.put("update", "修改");
        BUSINESS_ACTION_LABELS.put("move", "移动");
        BUSINESS_ACTION_LABELS.put("delete", "删除");
        BUSINESS_ACTION_LABELS.put("restore", "恢复");
        BUSINESS_ACTION_LABELS.put("undo", "撤销");
        BUSINESS_ACTION_LABELS.put("nudge", "催办");
        BUSINESS_ACTION_LABELS.put("archive", "归档");
        BUSINESS_ACTION_LABELS.put("first_release", "首次发布");
        BUSINESS_ACTION_LABELS.put("share", "分享");
        BUSINESS_ACTION_LABELS.put("release_policy_update", "发布检查策略");
        BUSINESS_ACTION_LABELS.put("priority", "优先级");
        BUSINESS_ACTION_LABELS.put("expect", "期望时间");
        BUSINESS_ACTION_LABELS.put("version", "关联版本");
        BUSINESS_ACTION_LABELS.put("status", "状态流转");
        BUSINESS_ACTION_LABELS.put("pass", "通过");
        BUSINESS_ACTION_LABELS.put("rej", "驳回");
        BUSINESS_ACTION_LABELS.put("plan", "排期");
        BUSINESS_ACTION_LABELS.put("replan", "调期");
        BUSINESS_ACTION_LABELS.put("unpass", "取消通过");
        BUSINESS_ACTION_LABELS.put("unplan", "取消排期");
        BUSINESS_ACTION_LABELS.put("cancel", "取消");
        BUSINESS_ACTION_LABELS.put("reopen", "重开");
        BUSINESS_ACTION_LABELS.put("complete", "自动完成");
        BUSINESS_ACTION_LABELS.put("auto_reopen", "自动退回已排期");
        BUSINESS_ACTION_LABELS.put("config", "配置");
        BUSINESS_ACTION_LABELS.put("version_create", "新建版本");
        BUSINESS_ACTION_LABELS.put("version_update", "修改版本");
        BUSINESS_ACTION_LABELS.put("version_start", "开始版本");
        BUSINESS_ACTION_LABELS.put("version_close", "关闭版本");
        BUSINESS_ACTION_LABELS.put("version_cancel", "取消版本");
        BUSINESS_ACTION_LABELS.put("version_scope", "范围调整");
        BUSINESS_ACTION_LABELS.put("release_plan", "发布计划");
        BUSINESS_ACTION_LABELS.put("version_test_submit", "发起提测");
        BUSINESS_ACTION_LABELS.put("version_test_receive", "接收提测");
        BUSINESS_ACTION_LABELS.put("version_member_add", "加入相关人员");
        BUSINESS_ACTION_LABELS.put("version_member_remove", "移出相关人员");
        BUSINESS_ACTION_LABELS.put("version_remind", "提醒相关人员");
        BUSINESS_ACTION_LABELS.put("release_success", "发布成功");
        BUSINESS_ACTION_LABELS.put("release_failed", "发布失败");
        BUSINESS_ACTION_LABELS.put("release_rollback", "回滚");
        BUSINESS_ACTION_LABELS.put("release", "发布");

        CATEGORY_LABELS.put("task", "工作项");
        CATEGORY_LABELS.put("demand", "需求");
        CATEGORY_LABELS.put("project", "项目");
        CATEGORY_LABELS.put("doc", "文档");
        CATEGORY_LABELS.put("branch", "分支");
        CATEGORY_LABELS.put("version", "版本");
        CATEGORY_LABELS.put("config", "配置");
        CATEGORY_LABELS.put("auth", "登录");
        CATEGORY_LABELS.put("user", "账号");
        CATEGORY_LABELS.put("workspace", "空间");
        CATEGORY_LABELS.put("member", "成员");
        CATEGORY_LABELS.put("data", "数据");
        CATEGORY_LABELS.put("invite", "邀请");
        CATEGORY_LABELS.put("mail_settings", "邮件配置");
        CATEGORY_LABELS.put("ai_shared_setting", "团队 AI");
        CATEGORY_LABELS.put("gantt_share", "甘特分享");
        CATEGORY_LABELS.put("api_token", "API 令牌");
        CATEGORY_LABELS.put("test_case", "测试用例");
        CATEGORY_LABELS.put("test_plan", "测试计划");
        CATEGORY_LABELS.put("comment", "评论");
        CATEGORY_LABELS.put("test_module", "用例目录");
        CATEGORY_LABELS.put("case_set", "用例分组");
        CATEGORY_LABELS.put("requirement_doc", "需求文档");
        CATEGORY_LABELS.put("project_version", "版本");
        CATEGORY_LABELS.put("platform", "平台");
        CATEGORY_LABELS.put("security", "安全");
    }

    private final PlatformOperationMapper mapper;

    public PlatformOperationService(PlatformOperationMapper mapper) {
        this.mapper = mapper;
    }

    public Map<String, Object> page(String workspaceId, String q, String source, String category,
                                    String actorId, String from, String to,
                                    Integer page, Integer size) {
        int p = page == null || page < 1 ? 1 : page;
        int s = size == null ? 50 : Math.max(10, Math.min(100, size));
        LocalDateTime fromTs = resolveFrom(from);
        LocalDateTime toTs = resolveTo(to);
        String kw = Texts.cut(Texts.trimToNull(q), 80);

        int total = mapper.count(normalizeSource(source), Texts.cut(Texts.trimToNull(category), 32),
                Texts.trimToNull(workspaceId), Texts.cut(Texts.trimToNull(actorId), 32),
                fromTs, toTs, kw);
        int maxPage = Math.max(1, (total + s - 1) / s);
        if (p > maxPage) {
            p = maxPage;
        }
        List<PlatformOperationItem> items = total == 0 ? Collections.<PlatformOperationItem>emptyList()
                : mapper.selectPage(normalizeSource(source), Texts.cut(Texts.trimToNull(category), 32),
                Texts.trimToNull(workspaceId), Texts.cut(Texts.trimToNull(actorId), 32),
                fromTs, toTs, kw, (p - 1) * s, s);
        for (PlatformOperationItem item : items) {
            decorate(item);
        }

        Map<String, Object> data = new LinkedHashMap<String, Object>();
        data.put("items", items);
        data.put("total", total);
        data.put("page", p);
        data.put("size", s);
        data.put("hasMore", (long) p * s < total);
        data.put("defaultDays", DEFAULT_DAYS);
        return data;
    }

    public List<OperationWorkspaceOption> workspaces() {
        return mapper.selectWorkspaces();
    }

    public byte[] exportCsv(String workspaceId, String q, String source, String category,
                            String actorId, String from, String to) {
        List<PlatformOperationItem> list = mapper.selectPage(normalizeSource(source),
                Texts.cut(Texts.trimToNull(category), 32), Texts.trimToNull(workspaceId),
                Texts.cut(Texts.trimToNull(actorId), 32), resolveFrom(from), resolveTo(to),
                Texts.cut(Texts.trimToNull(q), 80), 0, MAX_EXPORT);
        StringBuilder sb = new StringBuilder("\uFEFF");
        sb.append("时间,空间,来源,类型,操作人,动作,对象,结果,详情\r\n");
        for (PlatformOperationItem item : list) {
            decorate(item);
            sb.append(csv(item.getAt() == null ? "" : item.getAt().format(TS))).append(',')
                    .append(csv(item.getWorkspaceName())).append(',')
                    .append(csv("security".equals(item.getSource()) ? "安全事件" : "业务操作")).append(',')
                    .append(csv(item.getCategoryLabel())).append(',')
                    .append(csv(item.getActorName())).append(',')
                    .append(csv(item.getActionLabel())).append(',')
                    .append(csv(entityText(item))).append(',')
                    .append(csv(resultText(item.getResult()))).append(',')
                    .append(csv(item.getDetail())).append("\r\n");
        }
        return sb.toString().getBytes(StandardCharsets.UTF_8);
    }

    private void decorate(PlatformOperationItem item) {
        if (item == null) {
            return;
        }
        String action = item.getAction();
        if ("security".equals(item.getSource())) {
            item.setActionLabel(AuditService.actionLabel(action));
        } else {
            String label = BUSINESS_ACTION_LABELS.get(action);
            item.setActionLabel(label == null ? action : label);
        }
        String category = item.getCategory();
        String categoryLabel = CATEGORY_LABELS.get(category);
        item.setCategoryLabel(categoryLabel == null ? category : categoryLabel);
        item.setDetail(Texts.cut(Texts.trimToNull(item.getDetail()), MAX_DETAIL));
    }

    private static String entityText(PlatformOperationItem item) {
        if (item.getEntityTitle() != null && !item.getEntityTitle().trim().isEmpty()) {
            return item.getEntityNo() == null || item.getEntityNo().trim().isEmpty()
                    ? item.getEntityTitle()
                    : item.getEntityTitle() + "（" + item.getEntityNo() + "）";
        }
        return item.getEntityId();
    }

    private static String resultText(String result) {
        if (result == null) {
            return "";
        }
        return "fail".equals(result) ? "失败" : "成功";
    }

    private static String normalizeSource(String source) {
        String value = Texts.trimToNull(source);
        if ("business".equals(value) || "security".equals(value)) {
            return value;
        }
        return null;
    }

    private static LocalDateTime resolveFrom(String value) {
        LocalDate date = parseDate(value);
        return (date == null ? LocalDate.now().minusDays(DEFAULT_DAYS) : date).atStartOfDay();
    }

    private static LocalDateTime resolveTo(String value) {
        LocalDate date = parseDate(value);
        return date == null ? null : date.plusDays(1).atStartOfDay();
    }

    private static LocalDate parseDate(String value) {
        String v = Texts.trimToNull(value);
        if (v == null) {
            return null;
        }
        try {
            return LocalDate.parse(v.length() > 10 ? v.substring(0, 10) : v);
        } catch (Exception e) {
            return null;
        }
    }

    private static String csv(String value) {
        if (value == null) {
            return "";
        }
        /* 防公式注入：与 BackupExportService 同口径，= + - @ 及前导制表/回车先加单引号转成文本 */
        if (!value.isEmpty()) {
            char first = value.charAt(0);
            if (first == '=' || first == '+' || first == '-' || first == '@'
                    || first == '\t' || first == '\r') {
                value = "'" + value;
            }
        }
        String v = value.replace("\"", "\"\"");
        if (v.indexOf(',') >= 0 || v.indexOf('"') >= 0 || v.indexOf('\n') >= 0 || v.indexOf('\r') >= 0) {
            return "\"" + v + "\"";
        }
        return v;
    }
}
