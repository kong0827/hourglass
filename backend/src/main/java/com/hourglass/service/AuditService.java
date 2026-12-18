package com.hourglass.service;

import com.hourglass.common.CurrentUser;
import com.hourglass.common.LoginUser;
import com.hourglass.common.Texts;
import com.hourglass.dto.EntityTimelineItem;
import com.hourglass.entity.AuditLog;
import com.hourglass.mapper.AuditLogMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import javax.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 系统审计（管理员可见）：登录、权限变更、导出/导入、删除/清空等安全事件。
 * 与 task_log 分开存储，避免任务操作噪音淹没安全事件；写入失败不阻断业务。
 */
@Service
public class AuditService {

    private static final Logger log = LoggerFactory.getLogger(AuditService.class);
    private static final DateTimeFormatter TS = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    private static final int MAX_DETAIL = 500;
    private static final int MAX_EXPORT = 10000;
    private static final Pattern URL_PATTERN = Pattern.compile("https?://[^\\s<>\"']+");
    private static final Pattern EMAIL_PATTERN = Pattern.compile("[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}");

    private final AuditLogMapper mapper;

    @Value("${app.audit.retain-days:90}")
    private int retainDaysDefault = 90;
    /** 平台设置里的保留天数优先；脱离 Spring 的单测未注入时退回字段默认值 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private PlatformSettings platformSettings;

    private int retainDays() {
        return platformSettings == null
                ? retainDaysDefault
                : platformSettings.getInt(PlatformSettingKey.AUDIT_RETAIN_DAYS);
    }

    public AuditService(AuditLogMapper mapper) {
        this.mapper = mapper;
    }

    public void record(String workspaceId, String actorId, String actorName, String action,
                       String targetType, String targetId, String targetName,
                       boolean success, String detail, String ip) {
        String safeDetail = sanitize(detail);
        String safeTargetName = sanitize(targetName);
        String safeActorName = sanitize(actorName);
        try {
            AuditLog a = new AuditLog();
            a.setWorkspaceId(Texts.trimToNull(workspaceId));
            a.setActorId(Texts.trimToNull(actorId));
            a.setActorName(Texts.cut(Texts.trimToNull(actorName), 64));
            a.setAction(action);
            a.setTargetType(Texts.trimToNull(targetType));
            a.setTargetId(Texts.cut(Texts.trimToNull(targetId), 64));
            a.setTargetName(Texts.cut(Texts.trimToNull(targetName), 128));
            a.setResult(success ? "success" : "fail");
            a.setDetail(Texts.cut(Texts.trimToNull(detail), MAX_DETAIL));
            a.setIp(Texts.cut(Texts.trimToNull(ip), 64));
            mapper.insert(a);
            log.info("审计留痕：action={} target={}/{} name={} actor={}/{} result={} ws={} detail={}",
                    action, targetType, targetId, safeTargetName, actorId, safeActorName,
                    success ? "success" : "fail", Texts.trimToNull(workspaceId), Texts.cut(safeDetail, 300));
        } catch (Exception e) {
            log.warn("审计日志写入失败（action={} target={}）：{}", action, targetId, safeDetail, e);
        }
    }

    /** 应用日志脱敏：URL 只留 scheme://host[:port]，邮箱保留首字母+域名 */
    private static String sanitize(String value) {
        String v = Texts.trimToNull(value);
        if (v == null) {
            return null;
        }
        Matcher url = URL_PATTERN.matcher(v);
        StringBuffer sb = new StringBuffer();
        while (url.find()) {
            url.appendReplacement(sb, Matcher.quoteReplacement(safeHost(url.group())));
        }
        url.appendTail(sb);
        Matcher email = EMAIL_PATTERN.matcher(sb.toString());
        StringBuffer out = new StringBuffer();
        while (email.find()) {
            String raw = email.group();
            int at = raw.indexOf('@');
            String masked = at <= 0 ? "***" : raw.charAt(0) + "***" + raw.substring(at);
            email.appendReplacement(out, Matcher.quoteReplacement(masked));
        }
        email.appendTail(out);
        return out.toString();
    }

    private static String safeHost(String url) {
        try {
            java.net.URI u = java.net.URI.create(url);
            if (u.getScheme() == null || u.getHost() == null) {
                return "<url>";
            }
            return u.getScheme() + "://" + u.getHost() + (u.getPort() > 0 ? ":" + u.getPort() : "");
        } catch (RuntimeException ignored) {
            return "<url>";
        }
    }

    /** 当前登录人 + 当前请求的便捷入口 */
    public void recordCurrent(String workspaceId, String action, String targetType, String targetId,
                              String targetName, boolean success, String detail, HttpServletRequest request) {
        String actorId = null;
        String actorName = null;
        try {
            LoginUser u = CurrentUser.get();
            actorId = u.getId();
            actorName = u.getDisplayName();
        } catch (Exception ignored) {
            // 无请求上下文时留空，审计本身不抛错
        }
        record(workspaceId, actorId, actorName, action, targetType, targetId, targetName,
                success, detail, clientIp(request));
    }

    public void recordLogin(LoginUser user, String username, boolean success, String detail,
                            HttpServletRequest request) {
        record(null, user == null ? null : user.getId(),
                user == null ? username : user.getDisplayName(),
                success ? "login" : "login_fail", "auth", username, username,
                success, detail, clientIp(request));
    }

    public void recordLogout(LoginUser user, HttpServletRequest request) {
        record(null, user.getId(), user.getDisplayName(), "logout", "auth",
                user.getUsername(), user.getUsername(), true, "退出登录", clientIp(request));
    }

    public Map<String, Object> page(String workspaceId, String q, String action, String result,
                                    String actorId, String from, String to,
                                    Integer page, Integer size) {
        int p = page == null || page < 1 ? 1 : page;
        int s = size == null ? 50 : Math.max(10, Math.min(100, size));
        LocalDateTime fromTs = startOfDay(parseDate(from));
        LocalDateTime toTs = endOfDayExclusive(parseDate(to));
        String kw = Texts.cut(Texts.trimToNull(q), 80);

        int total = mapper.count(workspaceId, kw, Texts.trimToNull(action), Texts.trimToNull(result),
                Texts.trimToNull(actorId), fromTs, toTs);
        int maxPage = Math.max(1, (total + s - 1) / s);
        if (p > maxPage) {
            p = maxPage;
        }
        List<AuditLog> items = total == 0 ? java.util.Collections.<AuditLog>emptyList()
                : mapper.selectPage(workspaceId, kw, Texts.trimToNull(action), Texts.trimToNull(result),
                Texts.trimToNull(actorId), fromTs, toTs, (p - 1) * s, s);

        Map<String, Object> data = new LinkedHashMap<String, Object>();
        data.put("items", items);
        data.put("total", total);
        data.put("page", p);
        data.put("size", s);
        data.put("hasMore", (long) p * s < total);
        data.put("retentionDays", retainDays());
        data.put("oldestAt", mapper.selectOldest(workspaceId));
        return data;
    }

    /** 单实体变更记录：只返回该实体自身的审计行，调用方必须先做项目可见性校验 */
    public List<EntityTimelineItem> timeline(String workspaceId, String targetType, String targetId, int limit) {
        int size = Math.max(1, Math.min(200, limit));
        return toTimelineItems(mapper.selectByTarget(workspaceId, targetType, targetId, size));
    }

    /** 实体变更记录分页（最近在前）：默认每页 20，最大 100。 */
    public com.hourglass.dto.PageResult<EntityTimelineItem> timelinePage(
            String workspaceId, String targetType, String targetId, Integer offset, Integer limit) {
        int off = com.hourglass.common.Paging.offset(offset);
        int lim = com.hourglass.common.Paging.limit(limit);
        int total = mapper.countByTarget(workspaceId, targetType, targetId);
        List<AuditLog> rows = total <= off ? new ArrayList<AuditLog>()
                : mapper.selectByTargetPage(workspaceId, targetType, targetId, off, lim);
        return com.hourglass.dto.PageResult.of(toTimelineItems(rows), total, off, lim);
    }

    private List<EntityTimelineItem> toTimelineItems(List<AuditLog> rows) {
        List<EntityTimelineItem> out = new ArrayList<EntityTimelineItem>();
        for (AuditLog a : rows) {
            EntityTimelineItem item = new EntityTimelineItem();
            item.setId(a.getId());
            item.setAction(a.getAction());
            item.setActionLabel(actionLabel(a.getAction()));
            item.setActorName(a.getActorName());
            item.setDetail(a.getDetail());
            item.setResult(a.getResult());
            item.setCreatedAt(a.getCreatedAt());
            out.add(item);
        }
        return out;
    }

    public byte[] exportCsv(String workspaceId, String q, String action, String result,
                            String actorId, String from, String to) {
        LocalDateTime fromTs = startOfDay(parseDate(from));
        LocalDateTime toTs = endOfDayExclusive(parseDate(to));
        List<AuditLog> list = mapper.selectForExport(workspaceId, Texts.cut(Texts.trimToNull(q), 80),
                Texts.trimToNull(action), Texts.trimToNull(result), Texts.trimToNull(actorId),
                fromTs, toTs, MAX_EXPORT);
        StringBuilder sb = new StringBuilder("\uFEFF");
        sb.append("时间,操作人,动作,对象类型,对象,结果,IP,详情\r\n");
        for (AuditLog a : list) {
            sb.append(csv(a.getCreatedAt() == null ? "" : a.getCreatedAt().format(TS))).append(',')
                    .append(csv(a.getActorName())).append(',')
                    .append(csv(actionLabel(a.getAction()))).append(',')
                    .append(csv(a.getTargetType())).append(',')
                    .append(csv(a.getTargetName() == null ? a.getTargetId() : a.getTargetName())).append(',')
                    .append(csv("fail".equals(a.getResult()) ? "失败" : "成功")).append(',')
                    .append(csv(a.getIp())).append(',')
                    .append(csv(a.getDetail())).append("\r\n");
        }
        return sb.toString().getBytes(StandardCharsets.UTF_8);
    }

    public void purgeExpired() {
        int days = retainDays();
        LocalDateTime cutoff = LocalDateTime.now().minusDays(Math.max(1, days));
        try {
            int n = mapper.deleteBefore(cutoff);
            if (n > 0) {
                log.info("审计日志清理完成：删除 {} 条（保留 {} 天）", n, days);
            }
        } catch (Exception e) {
            log.warn("审计日志清理失败", e);
        }
    }

    /** 每天 03:40 清理超过保留期的审计日志 */
    @Scheduled(cron = "${app.audit.purge-cron:0 40 3 * * *}")
    public void scheduledPurge() {
        purgeExpired();
    }

    public static String clientIp(HttpServletRequest request) {
        if (request == null) {
            return null;
        }
        String ip = request.getHeader("X-Forwarded-For");
        if (ip != null && !ip.trim().isEmpty()) {
            int comma = ip.indexOf(',');
            return (comma > 0 ? ip.substring(0, comma) : ip).trim();
        }
        ip = request.getHeader("X-Real-IP");
        if (ip != null && !ip.trim().isEmpty()) {
            return ip.trim();
        }
        return request.getRemoteAddr();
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

    private static LocalDateTime startOfDay(LocalDate date) {
        return date == null ? null : date.atStartOfDay();
    }

    private static LocalDateTime endOfDayExclusive(LocalDate date) {
        return date == null ? null : date.plusDays(1).atStartOfDay();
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

    public static String actionLabel(String action) {
        if (action == null) {
            return "";
        }
        switch (action) {
            case "login": return "登录成功";
            case "login_fail": return "登录失败";
            case "logout": return "退出登录";
            case "export": return "数据导出";
            case "import": return "备份恢复";
            case "clear": return "清空数据";
            case "role_change": return "权限变更";
            case "member_add": return "添加成员";
            case "member_remove": return "移除成员";
            case "member_company": return "标注成员公司";
            case "project_role": return "标注项目角色";
            case "invite_create": return "生成邀请链接";
            case "invite_revoke": return "撤销邀请链接";
            case "password_change": return "修改密码";
            case "profile_update": return "修改个人资料";
            case "work_hours_update": return "修改计时设置";
            case "mail_settings_update": return "修改邮件服务器";
            case "ai_config_update": return "修改 AI 配置";
            case "ai_shared_config_update": return "修改团队 AI 配置";
            case "platform_setting_update": return "修改平台运行参数";
            case "ai_assistant_exec": return "AI 助手执行";
            case "gantt_share_create": return "生成甘特分享";
            case "gantt_share_revoke": return "撤销甘特分享";
            case "test_case_create": return "新建测试用例";
            case "test_case_update": return "编辑测试用例";
            case "test_case_batch_update": return "批量设置用例";
            case "test_case_delete": return "删除测试用例";
            case "test_case_import": return "导入测试用例";
            case "test_case_defect": return "用例转出缺陷";
            case "test_case_move_module": return "用例移动目录";
            case "test_case_move_undo": return "撤销用例移动";
            case "test_module_create": return "新建用例目录";
            case "test_module_update": return "编辑用例目录";
            case "test_module_delete": return "删除用例目录";
            case "case_set_create": return "新建用例分组";
            case "case_set_update": return "编辑用例分组";
            case "case_set_delete": return "删除用例分组";
            case "case_set_members_add": return "分组加入用例";
            case "case_set_members_remove": return "分组移出用例";
            case "test_plan_create": return "新建测试计划";
            case "test_plan_update": return "编辑测试计划";
            case "test_plan_cases_add": return "计划加入用例";
            case "test_plan_cases_remove": return "计划移出用例";
            case "test_plan_required": return "计划必测标记";
            case "test_plan_run": return "计划批量执行";
            case "test_plan_delete": return "删除测试计划";
            case "test_plan_status": return "测试计划状态变更";
            case "comment_edit": return "编辑评论";
            case "comment_delete": return "删除评论";
            case "workspace_delete": return "删除空间";
            case "project_delete": return "删除项目";
            case "project_release_policy": return "修改发布检查策略";
            case "task_purge": return "彻底删除任务";
            case "demand_delete": return "删除需求";
            case "requirement_doc_delete": return "删除需求文档";
            case "branch_delete": return "删除分支";
            case "version_delete": return "删除版本";
            case "user_create": return "创建账号";
            case "user_update": return "修改账号";
            case "user_delete": return "删除账号";
            case "user_disable": return "禁用账号";
            case "user_enable": return "启用账号";
            case "password_reset": return "重置密码";
            case "lead_create": return "登记线索";
            case "lead_convert": return "线索转需求";
            case "lead_merge": return "合并线索";
            case "lead_reject": return "线索不采纳";
            case "lead_registration_approve": return "通过注册申请";
            case "lead_registration_reject": return "拒绝注册申请";
            default: return action;
        }
    }
}
