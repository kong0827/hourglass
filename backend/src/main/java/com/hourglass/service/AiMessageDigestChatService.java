package com.hourglass.service;

import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.common.TaskCalc;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiMessageDigestChatRequest;
import com.hourglass.dto.AiMessageDigestChatResponse;
import com.hourglass.dto.AiUsage;
import com.hourglass.entity.TaskFacetRow;
import com.hourglass.mapper.TaskMapper;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * 通知中心页面内 AI 解读：只读总结当前用户的未读消息与到期工作项，并支持继续追问调整。
 *
 * <p>与 {@link AiStage1Service#messageDigest} 的规则摘要同源事实，但由模型组织语言：
 * 未读数、类型分布、分组标题与到期计数全部在服务端实时计算，历史对话只当追问上下文，
 * 不把旧回答当数据来源；不写库、不改已读状态。
 */
@Service
public class AiMessageDigestChatService {

    private static final DateTimeFormatter DT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");
    private static final Pattern TAG = Pattern.compile("<[^>]+>");
    private static final Pattern WS = Pattern.compile("\\s+");

    private static final int MAX_MESSAGE = 2000;
    private static final int MAX_TURNS = 8;
    private static final int MAX_HISTORY_CHARS = 400;
    private static final int MAX_ROWS = 100;
    private static final int MAX_GROUPS = 12;
    private static final int MAX_DUE_ITEMS = 8;
    private static final int MAX_TITLE_CHARS = 60;
    private static final int MAX_EXCERPT_CHARS = 70;

    private static final String NO_DATA_REPLY = "当前没有未读消息，也没有逾期或 3 天内到期的工作项。\n\n"
            + "可以切换其他工作空间，或等有新消息后再来解读。";

    private static final String SYSTEM_PROMPT = "你是沙漏通知中心的解读助手。以下是系统统计好的事实，只作为数据来源。\n"
            + "硬性要求：\n"
            + "1. 只能引用给定事实；绝不编造消息标题、人名、项目、版本或数量，事实里没有的一律不写。\n"
            + "2. 所有数字与事实一致，不要自行加总、不要估算、不要写\"约\"\"左右\"。\n"
            + "3. 用中文纯 Markdown 输出，不要 ``` 围栏。默认先用 2~4 句给出总体结论与今天最该先看的重点，"
            + "再按需要分节：## 先处理 / ## 可以稍后 / ## 到期风险 / ## 建议动作；没有事实支撑的节直接省略，"
            + "不要写\"无数据\"占位。\n"
            + "4. 用户提出调整（更简短、只看 @ 提及、按项目归纳、换顺序、只要结论等）时，按最新要求重写整段回答，"
            + "保留关键数字，不要只回一句\"好的\"。\n"
            + "5. 只读分析：不要声称已替用户标为已读、发送回复、修改或关闭任何对象；需要操作时给出建议由用户自行处理。\n"
            + "6. 不要出现\"AI\"\"根据数据\"\"以上\"这类字样，也不要写开场客套话。控制在 500 字以内。";

    /** 与前端通知中心同一套类型归类，保证给模型的分类标签与界面一致 */
    private static final String[] CATEGORY_ORDER = {
            "工作项动态", "评论与提及", "测试", "发布动态", "需求动态", "文档更新",
            "报告", "里程碑", "定时提醒", "成员与角色", "其他通知"
    };
    private static final Map<String, String> TYPE_CATEGORY = buildTypeCategories();

    private final JdbcTemplate jdbc;
    private final TaskMapper taskMapper;
    private final ProjectAccessService projectAccess;
    private final AiConfigService configService;
    private final AiClient client;

    public AiMessageDigestChatService(JdbcTemplate jdbc, TaskMapper taskMapper,
                                      ProjectAccessService projectAccess, AiConfigService configService,
                                      AiClient client) {
        this.jdbc = jdbc;
        this.taskMapper = taskMapper;
        this.projectAccess = projectAccess;
        this.configService = configService;
        this.client = client;
    }

    public AiMessageDigestChatResponse chat(String userId, String workspaceId, AiMessageDigestChatRequest req) {
        requireMember(workspaceId, userId);
        AiMessageDigestChatRequest body = req == null ? new AiMessageDigestChatRequest() : req;
        String message = nz(body.getMessage());
        if (message.length() > MAX_MESSAGE) {
            message = message.substring(0, MAX_MESSAGE);
        }

        Facts facts = collect(userId, workspaceId);
        AiMessageDigestChatResponse res = new AiMessageDigestChatResponse();
        res.setSuggestions(defaultSuggestions());
        if (facts.totalUnread == 0 && facts.over == 0 && facts.today == 0 && facts.soon == 0) {
            res.setReply(NO_DATA_REPLY);
            return res;
        }

        AiConfig cfg = configService.resolve(userId, workspaceId);
        StringBuilder u = new StringBuilder();
        u.append("以下是系统统计好的事实，只作为数据来源：\n\n").append(facts.text);
        String history = chatHistory(body.getHistory());
        if (!history.isEmpty()) {
            u.append("\n最近对话（只用于理解追问的指代，不是数据来源）：\n").append(history);
        }
        u.append("\n本轮要求：").append(message.isEmpty() ? "按默认结构总结" : message);

        AiClient.Reply reply = client.chat(cfg, SYSTEM_PROMPT, u.toString(), false);
        String text = AiReviewService.clean(reply.content);
        if (text.isEmpty()) {
            throw new AppException(502, "AI 返回了空内容，请重试一次");
        }
        res.setReply(text);
        res.setUsage(AiUsage.of(reply));
        return res;
    }

    // ==================== 事实 ====================

    private Facts collect(String userId, String workspaceId) {
        Facts f = new Facts();
        String unreadWhere = " from app_notification where user_id = ? and workspace_id = ? and read_at is null "
                + "and (snooze_until is null or snooze_until <= now())";
        f.totalUnread = count("select count(*)" + unreadWhere, userId, workspaceId);
        f.mentions = count("select count(*)" + unreadWhere
                + " and (type = 'task_mention' or (type = 'task_comment' and title like '%提到了你'))",
                userId, workspaceId);

        Map<String, Integer> categoryCounts = new HashMap<String, Integer>();
        List<Map<String, Object>> typeRows = jdbc.queryForList(
                "select type, count(*) as cnt" + unreadWhere + " group by type", userId, workspaceId);
        for (Map<String, Object> row : typeRows) {
            String cat = categoryOf(str(row.get("type")));
            Integer prev = categoryCounts.get(cat);
            categoryCounts.put(cat, (prev == null ? 0 : prev) + nzInt(toInt(row.get("cnt"))));
        }

        List<Map<String, Object>> rows = jdbc.queryForList(
                "select id, type, title, body, ref_task_id, ref_kind, ref_id, created_at" + unreadWhere
                        + " order by created_at desc, id desc limit " + MAX_ROWS,
                userId, workspaceId);
        Map<String, Group> groups = new LinkedHashMap<String, Group>();
        for (Map<String, Object> r : rows) {
            String refTask = trimToNull(str(r.get("ref_task_id")));
            String refKind = trimToNull(str(r.get("ref_kind")));
            String refId = trimToNull(str(r.get("ref_id")));
            String key;
            if (refTask != null) {
                key = "task:" + refTask;
            } else if (refKind != null && refId != null) {
                key = refKind + ":" + refId;
            } else {
                key = "type:" + nz(str(r.get("type")));
            }
            String type = nz(str(r.get("type")));
            String title = cut(htmlText(r.get("title")), MAX_TITLE_CHARS);
            String summary = cut(htmlText(r.get("body")), MAX_EXCERPT_CHARS);
            String at = timeText(r.get("created_at"));
            int score = priorityScore(type, title + " " + summary, 1);
            Group g = groups.get(key);
            if (g == null) {
                g = new Group();
                g.key = key;
                g.category = categoryOf(type);
                g.type = type;
                g.title = title;
                g.summary = summary;
                g.latest = at;
                g.score = score;
                g.unreadCount = 1;
                groups.put(key, g);
            } else {
                g.unreadCount++;
                if (score > g.score) {
                    g.score = score;
                    if (!title.isEmpty()) {
                        g.title = title;
                    }
                    if (!summary.isEmpty()) {
                        g.summary = summary;
                    }
                    if (!at.isEmpty()) {
                        g.latest = at;
                    }
                }
            }
        }
        List<Group> all = new ArrayList<Group>(groups.values());
        for (Group g : all) {
            g.score += Math.min(10, Math.max(0, g.unreadCount - 1));
        }
        Collections.sort(all, new Comparator<Group>() {
            @Override
            public int compare(Group a, Group b) {
                int c = Integer.compare(b.score, a.score);
                if (c != 0) return c;
                c = Integer.compare(b.unreadCount, a.unreadCount);
                if (c != 0) return c;
                int lc = nz(b.latest).compareTo(nz(a.latest));
                if (lc != 0) return lc;
                return nz(a.key).compareTo(nz(b.key));
            }
        });

        LocalDate today = LocalDate.now();
        List<TaskFacetRow> facets = taskMapper.selectBoardFacets(workspaceId,
                projectAccess.viewerScope(workspaceId, userId));
        if (facets == null) {
            facets = Collections.emptyList();
        }
        List<DuePick> picks = new ArrayList<DuePick>();
        for (TaskFacetRow row : facets) {
            if (row == null) {
                continue;
            }
            String kind = TaskCalc.dueKind(row.getBoardColumn(), row.getProcessingRule(), row.getDueDate(), today);
            if ("over".equals(kind)) {
                f.over++;
                picks.add(new DuePick(row, "over", ChronoUnit.DAYS.between(row.getDueDate(), today)));
            } else if ("today".equals(kind)) {
                f.today++;
                picks.add(new DuePick(row, "today", 0));
            } else if ("soon".equals(kind)) {
                f.soon++;
                picks.add(new DuePick(row, "soon", ChronoUnit.DAYS.between(today, row.getDueDate())));
            }
        }
        Collections.sort(picks, new Comparator<DuePick>() {
            @Override
            public int compare(DuePick a, DuePick b) {
                int c = Integer.compare(a.kindRank(), b.kindRank());
                if (c != 0) return c;
                c = Integer.compare(priorityRank(a.row.getPriority()), priorityRank(b.row.getPriority()));
                if (c != 0) return c;
                if (a.row.getDueDate() != null && b.row.getDueDate() != null) {
                    c = a.row.getDueDate().compareTo(b.row.getDueDate());
                    if (c != 0) return c;
                }
                return nz(a.row.getId()).compareTo(nz(b.row.getId()));
            }
        });
        List<DuePick> topPicks = picks.size() > MAX_DUE_ITEMS ? picks.subList(0, MAX_DUE_ITEMS) : picks;
        Map<String, String[]> titles = fetchDueTitles(workspaceId, topPicks);

        StringBuilder sb = new StringBuilder();
        sb.append("当前时间：").append(LocalDateTime.now().format(DT)).append("\n");
        sb.append("未读消息总数：").append(f.totalUnread).append(" 条");
        if (f.totalUnread > 0) {
            List<String> parts = new ArrayList<String>();
            if (f.mentions > 0) {
                parts.add("其中 @ 提及我的 " + f.mentions + " 条");
            }
            List<String> typeParts = new ArrayList<String>();
            for (String cat : CATEGORY_ORDER) {
                Integer c = categoryCounts.get(cat);
                if (c != null && c > 0) {
                    typeParts.add(cat + " " + c + " 条");
                }
            }
            if (!typeParts.isEmpty()) {
                parts.add("按类型：" + join(typeParts, "、"));
            }
            if (!parts.isEmpty()) {
                sb.append("（").append(join(parts, "；")).append("）");
            }
        }
        sb.append("\n");

        if (!all.isEmpty()) {
            sb.append("未读消息分组（同对象已合并，按重要程度与时间排序，最多列 ").append(MAX_GROUPS).append(" 组）：\n");
            int shown = Math.min(MAX_GROUPS, all.size());
            for (int i = 0; i < shown; i++) {
                Group g = all.get(i);
                sb.append("- [").append(g.category).append("] ").append(nz(g.title))
                        .append("（").append(g.unreadCount).append(" 条未读");
                if (!nz(g.latest).isEmpty()) {
                    sb.append("，最近 ").append(g.latest);
                }
                sb.append("）");
                if (!nz(g.summary).isEmpty()) {
                    sb.append("：").append(g.summary);
                }
                sb.append("\n");
            }
            if (all.size() > shown) {
                sb.append("…另有 ").append(all.size() - shown).append(" 组未列出\n");
            }
        } else if (f.totalUnread > 0) {
            sb.append("未读消息明细暂未取到。\n");
        }

        sb.append("到期工作项统计（与看板同一口径）：逾期 ").append(f.over)
                .append(" 项、今天到期 ").append(f.today)
                .append(" 项、3 天内到期 ").append(f.soon).append(" 项\n");
        if (!topPicks.isEmpty()) {
            sb.append("逾期 / 即将到期工作项（最多列 ").append(MAX_DUE_ITEMS).append(" 条）：\n");
            for (DuePick p : topPicks) {
                String id = nz(p.row.getId());
                String[] t = titles.get(id);
                String title = t == null || nz(t[0]).isEmpty() ? "工作项 " + id : nz(t[0]);
                String project = t == null ? "" : nz(t[1]);
                sb.append("- ").append(title);
                List<String> meta = new ArrayList<String>();
                if (!project.isEmpty()) {
                    meta.add(project);
                }
                if ("over".equals(p.kind)) {
                    meta.add("逾期 " + Math.max(1, p.days) + " 天");
                } else if ("today".equals(p.kind)) {
                    meta.add("今天到期");
                } else {
                    meta.add(Math.max(1, p.days) + " 天后到期");
                }
                sb.append("（").append(join(meta, "，")).append("）\n");
            }
            if (picks.size() > topPicks.size()) {
                sb.append("…另有 ").append(picks.size() - topPicks.size()).append(" 项未列出\n");
            }
        }
        f.text = sb.toString();
        return f;
    }

    private Map<String, String[]> fetchDueTitles(String workspaceId, List<DuePick> picks) {
        Map<String, String[]> out = new HashMap<String, String[]>();
        if (picks == null || picks.isEmpty()) {
            return out;
        }
        StringBuilder ph = new StringBuilder();
        List<Object> args = new ArrayList<Object>();
        args.add(workspaceId);
        for (DuePick p : picks) {
            String id = nz(p.row.getId());
            if (id.isEmpty()) {
                continue;
            }
            if (ph.length() > 0) {
                ph.append(",");
            }
            ph.append("?");
            args.add(id);
        }
        if (ph.length() == 0) {
            return out;
        }
        List<Map<String, Object>> rows = jdbc.queryForList(
                "select t.id, t.title, r.name as project_name from task t "
                        + "left join requirement r on r.id = t.req_id "
                        + "where t.workspace_id = ? and t.id in (" + ph + ")",
                args.toArray());
        for (Map<String, Object> r : rows) {
            out.put(nz(str(r.get("id"))), new String[]{
                    nz(str(r.get("title"))), nz(str(r.get("project_name")))
            });
        }
        return out;
    }

    // ==================== 对话辅助 ====================

    /** 最近几轮压成纯文本：只保留 user / assistant，单条截断，旧回答只用于理解追问指代 */
    private static String chatHistory(List<AiMessageDigestChatRequest.Turn> turns) {
        if (turns == null || turns.isEmpty()) {
            return "";
        }
        int start = Math.max(0, turns.size() - MAX_TURNS);
        StringBuilder sb = new StringBuilder();
        for (int i = start; i < turns.size(); i++) {
            AiMessageDigestChatRequest.Turn t = turns.get(i);
            if (t == null) {
                continue;
            }
            String role = "assistant".equalsIgnoreCase(nz(t.getRole())) ? "助手" : "用户";
            String text = nz(t.getContent());
            if (text.isEmpty()) {
                continue;
            }
            if (text.length() > MAX_HISTORY_CHARS) {
                text = text.substring(0, MAX_HISTORY_CHARS) + "…";
            }
            sb.append(role).append("：").append(text).append("\n");
        }
        return sb.toString();
    }

    private static List<String> defaultSuggestions() {
        List<String> out = new ArrayList<String>();
        out.add("再简短些");
        out.add("只看 @ 提及和待处理");
        out.add("按项目归纳");
        out.add("先看什么，给个顺序");
        out.add("哪些可以晚点看");
        return out;
    }

    private void requireMember(String workspaceId, String userId) {
        if (workspaceId == null || userId == null) {
            throw AppException.badRequest("缺少空间或用户");
        }
        Integer n = count("select count(*) from workspace_member where workspace_id = ? and user_id = ?",
                workspaceId, userId);
        if (nzInt(n) == 0) {
            throw AppException.badRequest("你不在该空间，无法查看");
        }
    }

    private int count(String sql, Object... args) {
        try {
            Integer n = jdbc.queryForObject(sql, Integer.class, args);
            return nzInt(n);
        } catch (Exception e) {
            return 0;
        }
    }

    private static int priorityScore(String type, String text, int count) {
        String t = type == null ? "" : type.toLowerCase(Locale.ROOT);
        int score = 10;
        if (t.contains("mention")) {
            score += 45;
        } else if (t.contains("comment")) {
            score += 30;
        }
        if (t.contains("test_submission")) {
            score += 32;
        }
        if (t.contains("case_review")) {
            score += 24;
        }
        if (t.contains("assigned")) {
            score += 20;
        }
        if (t.contains("overdue") || t.contains("due") || t.contains("remind")) {
            score += 18;
        }
        if (t.contains("watch")) {
            score += 6;
        }
        String s = text == null ? "" : text;
        if (s.contains("提到了你") || s.contains("@")) {
            score += 10;
        }
        if (count > 1) {
            score += Math.min(10, count);
        }
        return score;
    }

    private static int priorityRank(String priority) {
        if ("P0".equals(priority)) return 0;
        if ("P1".equals(priority)) return 1;
        if ("P2".equals(priority)) return 2;
        if ("P3".equals(priority)) return 3;
        return 4;
    }

    private static String categoryOf(String type) {
        String key = type == null ? "" : type.trim().toLowerCase(Locale.ROOT);
        String cat = TYPE_CATEGORY.get(key);
        return cat == null ? "其他通知" : cat;
    }

    private static Map<String, String> buildTypeCategories() {
        Map<String, String> m = new HashMap<String, String>();
        addCategory(m, "工作项动态", "task_remind", "task_due", "task_assigned", "task_watch",
                "task_updated", "manager_nudge");
        addCategory(m, "评论与提及", "task_comment", "task_mention");
        addCategory(m, "测试", "test_plan_assigned", "test_plan_ready", "version_test_submission", "case_review");
        addCategory(m, "发布动态", "version_released", "version_scope", "version_remind", "version_overdue",
                "version_deleted", "branch_status", "release_prep", "release_watch");
        addCategory(m, "需求动态", "demand_status", "demand_watch");
        addCategory(m, "文档更新", "doc_changed");
        addCategory(m, "报告", "weekly_report", "version_report", "watch_digest", "daily_digest");
        addCategory(m, "里程碑", "milestone_confirm", "milestone_due", "milestone_overdue");
        addCategory(m, "定时提醒", "scheduled_reminder");
        addCategory(m, "成员与角色", "project_access", "member_role", "member_removed");
        return m;
    }

    private static void addCategory(Map<String, String> m, String category, String... types) {
        for (String type : types) {
            m.put(type, category);
        }
    }

    private static String htmlText(Object v) {
        if (v == null) return "";
        String s = TAG.matcher(String.valueOf(v)).replaceAll(" ");
        return WS.matcher(s).replaceAll(" ").trim();
    }

    private static String cut(String s, int max) {
        if (s == null) return "";
        String t = s.trim();
        return t.length() > max ? t.substring(0, max) + "…" : t;
    }

    private static String timeText(Object v) {
        if (v == null) return "";
        if (v instanceof java.sql.Timestamp) {
            return ((java.sql.Timestamp) v).toLocalDateTime().format(DT);
        }
        if (v instanceof LocalDateTime) {
            return ((LocalDateTime) v).format(DT);
        }
        if (v instanceof java.util.Date) {
            return new java.sql.Timestamp(((java.util.Date) v).getTime()).toLocalDateTime().format(DT);
        }
        String s = String.valueOf(v);
        return s.length() >= 16 ? s.substring(0, 16) : s;
    }

    private static String join(List<String> items, String sep) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < items.size(); i++) {
            if (i > 0) sb.append(sep);
            sb.append(items.get(i));
        }
        return sb.toString();
    }

    private static String str(Object v) {
        return v == null ? null : String.valueOf(v);
    }

    private static String nz(String s) {
        return s == null ? "" : s.trim();
    }

    private static String trimToNull(String s) {
        String t = s == null ? null : s.trim();
        return t == null || t.isEmpty() ? null : t;
    }

    private static Integer toInt(Object v) {
        if (v == null) return 0;
        if (v instanceof Number) return ((Number) v).intValue();
        try {
            return Integer.valueOf(String.valueOf(v).trim());
        } catch (Exception e) {
            return 0;
        }
    }

    private static int nzInt(Integer v) {
        return v == null ? 0 : v;
    }

    private static final class Facts {
        int totalUnread;
        int mentions;
        int over;
        int today;
        int soon;
        String text;
    }

    private static final class Group {
        String key;
        String category;
        String type;
        String title;
        String summary;
        String latest;
        int unreadCount;
        int score;
    }

    private static final class DuePick {
        final TaskFacetRow row;
        final String kind;
        final long days;

        DuePick(TaskFacetRow row, String kind, long days) {
            this.row = row;
            this.kind = kind;
            this.days = days;
        }

        int kindRank() {
            if ("over".equals(kind)) return 0;
            if ("today".equals(kind)) return 1;
            return 2;
        }
    }
}
