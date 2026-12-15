package com.hourglass.service;

import com.hourglass.common.AiClient;
import com.hourglass.common.AiIntents;
import com.hourglass.common.AppException;
import com.hourglass.common.Ids;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiUsage;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 语义检索 / RAG 知识库：把空间内可见的文档、需求、工作项、用例切成块，落到本地分块表，
 * 检索时用「中文字符二元组 + 英文词」的 TF-IDF 打分，再按当前用户的项目/文档可见范围过滤。
 *
 * <p>不依赖外部向量库或 Redis：索引表就是普通 MySQL 表；问答在有可用模型时带引用作答，
 * 未配置模型或模型调用失败时退回本地检索摘要，保证功能可用而不是整条链路挂掉。
 * 索引不含权限口径，权限在每次查询时按当前用户实时校验，避免越权。
 */
@Service
public class AiKnowledgeService {

    public static final String CAP_SEARCH = "knowledge.search";
    public static final String CAP_ASK = "knowledge.ask";

    private static final int CHUNK_SIZE = 700;
    private static final int CHUNK_OVERLAP = 80;
    private static final int MAX_CHUNKS_PER_OBJECT = 16;
    private static final int MAX_SOURCE_CHARS = 12000;
    private static final int MAX_CHUNKS_QUERY = 8000;
    private static final int MAX_VISIBILITY_CHECKS = 160;
    private static final int DEFAULT_LIMIT = 5;
    private static final int MAX_LIMIT = 8;
    private static final int DEFAULT_ASK_LIMIT = 5;
    private static final int MAX_QUESTION_CHARS = 500;
    private static final int MAX_CONTEXT_CHARS = 6000;
    private static final DateTimeFormatter DT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

    private static final Set<String> STOP_CJK = new HashSet<String>();
    private static final Set<String> STOP_WORDS = new HashSet<String>();

    static {
        Collections.addAll(STOP_CJK, "的", "了", "呢", "吗", "吧", "啊", "和", "与", "是", "在", "有",
                "及", "或", "等", "就", "都", "也", "还", "很", "太", "更", "最", "把", "被", "让", "给",
                "对", "从", "到", "中", "里", "上", "下", "要", "会", "能", "可", "不", "没", "无", "以",
                "于", "而", "但", "并", "则", "所", "之", "其", "这", "那", "个", "些", "我", "你", "他",
                "她", "它", "们", "请", "将", "已", "为");
        Collections.addAll(STOP_WORDS, "怎么", "如何", "什么", "哪些", "哪个", "哪里", "请问", "帮我",
                "一下", "这个", "那个", "是否", "可以", "需要", "以及", "关于", "我们", "你们", "他们",
                "现在", "目前", "一个", "没有", "多少", "为什么", "the", "and", "for", "with", "that",
                "this", "from", "are", "was", "were", "not", "but", "you", "how", "what", "which",
                "list", "show", "what", "when", "where", "does", "did", "has", "have");
    }

    private final JdbcTemplate jdbc;
    private final WorkspaceService workspaceService;
    private final ProjectAccessService projectAccess;
    private final RequirementDocService requirementDocService;
    private final AiConfigService configService;
    private final AiClient client;
    private final AiUsageService usageService;
    private final AiCapabilityGuard capabilityGuard;
    private final AiAgentGovernanceService governance;
    private final Map<String, Object> locks = new ConcurrentHashMap<String, Object>();

    public AiKnowledgeService(JdbcTemplate jdbc, WorkspaceService workspaceService,
                              ProjectAccessService projectAccess, RequirementDocService requirementDocService,
                              AiConfigService configService, AiClient client, AiUsageService usageService,
                              AiCapabilityGuard capabilityGuard, AiAgentGovernanceService governance) {
        this.jdbc = jdbc;
        this.workspaceService = workspaceService;
        this.projectAccess = projectAccess;
        this.requirementDocService = requirementDocService;
        this.configService = configService;
        this.client = client;
        this.usageService = usageService;
        this.capabilityGuard = capabilityGuard;
        this.governance = governance;
    }

    // ==================== 状态与索引 ====================

    public Map<String, Object> status(String userId, String workspaceId) {
        workspaceService.requireMember(userId, workspaceId);
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("workspaceId", workspaceId);
        out.put("status", "idle");
        out.put("sourceCount", 0);
        out.put("chunkCount", 0);
        out.put("lastBuiltAt", null);
        out.put("lastDurationMs", 0);
        out.put("lastMessage", null);
        out.put("triggeredBy", null);
        List<Map<String, Object>> rows = jdbc.queryForList(
                "select status, source_count, chunk_count, last_built_at, last_duration_ms, last_message, triggered_by "
                        + "from ai_knowledge_index_state where workspace_id = ?", workspaceId);
        if (!rows.isEmpty()) {
            Map<String, Object> r = rows.get(0);
            out.put("status", str(r.get("status"), "idle"));
            out.put("sourceCount", nzInt(r.get("source_count")));
            out.put("chunkCount", nzInt(r.get("chunk_count")));
            out.put("lastBuiltAt", dt(r.get("last_built_at")));
            out.put("lastDurationMs", nzInt(r.get("last_duration_ms")));
            out.put("lastMessage", str(r.get("last_message"), null));
            out.put("triggeredBy", str(r.get("triggered_by"), null));
        }
        Integer chunks = jdbc.queryForObject(
                "select count(*) from ai_knowledge_chunk where workspace_id = ?", Integer.class, workspaceId);
        out.put("actualChunkCount", chunks == null ? 0 : chunks);
        return out;
    }

    /** 手动重建索引：仅空间 owner/admin 可触发，重建只覆盖检索分块表，不动业务数据。 */
    public Map<String, Object> reindex(String userId, String workspaceId) {
        workspaceService.requireManager(userId, workspaceId);
        BuildResult result = buildIndex(workspaceId, userId);
        Map<String, Object> out = status(userId, workspaceId);
        out.put("rebuilt", true);
        out.put("rebuiltSources", result.sources);
        out.put("rebuiltChunks", result.chunks);
        return out;
    }

    /** 保证索引存在：空间从未建过索引时懒构建一次，避免首次搜索空手而归。 */
    private void ensureIndex(String workspaceId) {
        Integer stateCount = jdbc.queryForObject(
                "select count(*) from ai_knowledge_index_state where workspace_id = ?", Integer.class, workspaceId);
        Integer chunkCount = jdbc.queryForObject(
                "select count(*) from ai_knowledge_chunk where workspace_id = ?", Integer.class, workspaceId);
        if ((stateCount == null || stateCount == 0) && (chunkCount == null || chunkCount == 0)) {
            try {
                buildIndex(workspaceId, "system");
            } catch (RuntimeException ignored) {
                /* 懒构建失败不拦住查询：检索端会按空索引返回无结果 */
            }
        }
    }

    private static final class BuildResult {
        int sources;
        int chunks;
    }

    @Transactional
    public BuildResult buildIndex(String workspaceId, String triggeredBy) {
        Object lock = locks.computeIfAbsent(workspaceId, k -> new Object());
        synchronized (lock) {
            long started = System.currentTimeMillis();
            BuildResult result = new BuildResult();
            try {
                Map<String, String> projectNames = projectNames(workspaceId);
                List<ChunkDoc> docs = new ArrayList<ChunkDoc>();
                collectDocs(workspaceId, projectNames, docs);
                collectDemands(workspaceId, projectNames, docs);
                collectTasks(workspaceId, projectNames, docs);
                collectCases(workspaceId, projectNames, docs);

                jdbc.update("delete from ai_knowledge_chunk where workspace_id = ?", workspaceId);
                Set<String> sourceKeys = new HashSet<String>();
                List<Object[]> args = new ArrayList<Object[]>();
                for (ChunkDoc d : docs) {
                    sourceKeys.add(d.objectType + ":" + d.objectId);
                    args.add(new Object[]{Ids.gen("akc"), workspaceId, d.objectType, d.objectId, d.projectId,
                            cut(d.title, 280), cut(d.href, 280), d.chunkIndex, d.content, d.content.length()});
                    if (args.size() >= 200) {
                        batchInsert(args);
                        args.clear();
                    }
                }
                if (!args.isEmpty()) {
                    batchInsert(args);
                }
                result.sources = sourceKeys.size();
                result.chunks = docs.size();
                int duration = (int) Math.max(0, System.currentTimeMillis() - started);
                String message = result.sources == 0 ? "空间里还没有可索引的文档、需求、工作项或用例"
                        : "已索引 " + result.sources + " 个对象 / " + result.chunks + " 个分块";
                saveState(workspaceId, "ready", result.sources, result.chunks, duration, message, triggeredBy);
                return result;
            } catch (RuntimeException e) {
                int duration = (int) Math.max(0, System.currentTimeMillis() - started);
                try {
                    saveState(workspaceId, "failed", 0, 0, duration, cut("索引构建失败：" + e.getMessage(), 480), triggeredBy);
                } catch (RuntimeException ignored) {
                    /* 状态写入失败不覆盖原始异常 */
                }
                throw e;
            }
        }
    }

    private void batchInsert(List<Object[]> args) {
        jdbc.batchUpdate("insert into ai_knowledge_chunk (id, workspace_id, object_type, object_id, project_id, "
                + "title, href, chunk_index, content, char_count) values (?,?,?,?,?,?,?,?,?,?)", args);
    }

    private void saveState(String workspaceId, String status, int sources, int chunks, int duration,
                           String message, String triggeredBy) {
        LocalDateTime now = LocalDateTime.now();
        int updated = jdbc.update("update ai_knowledge_index_state set status = ?, source_count = ?, chunk_count = ?, "
                        + "last_built_at = ?, last_duration_ms = ?, last_message = ?, triggered_by = ?, updated_at = ? "
                        + "where workspace_id = ?",
                status, sources, chunks, Timestamp.valueOf(now), duration, cut(message, 480), cut(triggeredBy, 60),
                Timestamp.valueOf(now), workspaceId);
        if (updated == 0) {
            jdbc.update("insert into ai_knowledge_index_state (workspace_id, status, source_count, chunk_count, "
                            + "last_built_at, last_duration_ms, last_message, triggered_by, updated_at) "
                            + "values (?,?,?,?,?,?,?,?,?)",
                    workspaceId, status, sources, chunks, Timestamp.valueOf(now), duration, cut(message, 480),
                    cut(triggeredBy, 60), Timestamp.valueOf(now));
        }
    }

    private Map<String, String> projectNames(String workspaceId) {
        Map<String, String> names = new HashMap<String, String>();
        try {
            List<Map<String, Object>> rows = jdbc.queryForList(
                    "select id, name from requirement where workspace_id = ?", workspaceId);
            for (Map<String, Object> r : rows) {
                names.put(str(r.get("id"), ""), str(r.get("name"), ""));
            }
        } catch (RuntimeException ignored) {
            /* 项目名只用于展示与摘要，取不到不阻断索引 */
        }
        return names;
    }

    // ==================== 索引采集 ====================

    private void collectDocs(String workspaceId, Map<String, String> projects, List<ChunkDoc> out) {
        List<Map<String, Object>> rows;
        try {
            rows = jdbc.queryForList("select id, req_id, title, content, sheet_content from requirement_doc "
                    + "where workspace_id = ? and deleted_at is null order by updated_at desc limit 4000", workspaceId);
        } catch (RuntimeException e) {
            rows = jdbc.queryForList("select id, req_id, title, content from requirement_doc "
                    + "where workspace_id = ? and deleted_at is null order by updated_at desc limit 4000", workspaceId);
        }
        for (Map<String, Object> r : rows) {
            String id = str(r.get("id"), null);
            if (id == null) {
                continue;
            }
            String title = str(r.get("title"), "未命名文档");
            String text = blankToNull(plainText(str(r.get("content"), null)));
            if (text == null) {
                text = blankToNull(plainText(str(r.get("sheet_content"), null)));
            }
            if (text == null) {
                text = title;
            }
            out.addAll(chunkObject("doc", id, str(r.get("req_id"), null), title,
                    "#/requirements?doc=" + id, text));
        }
    }

    private void collectDemands(String workspaceId, Map<String, String> projects, List<ChunkDoc> out) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "select id, demand_no, req_id, title, description, accept_text, status, priority "
                        + "from demand where workspace_id = ? and deleted_at is null order by updated_at desc limit 3000",
                workspaceId);
        for (Map<String, Object> r : rows) {
            String id = str(r.get("id"), null);
            if (id == null) {
                continue;
            }
            String title = str(r.get("title"), "未命名需求");
            String no = str(r.get("demand_no"), null);
            StringBuilder text = new StringBuilder();
            if (no != null) {
                text.append("需求编号：").append(no).append('\n');
            }
            appendSection(text, "需求描述", plainText(str(r.get("description"), null)));
            appendSection(text, "验收标准", plainText(str(r.get("accept_text"), null)));
            if (text.length() == 0) {
                text.append(title);
            }
            out.addAll(chunkObject("demand", id, str(r.get("req_id"), null), title,
                    "#/demands?demand=" + id, text.toString()));
        }
    }

    private void collectTasks(String workspaceId, Map<String, String> projects, List<ChunkDoc> out) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "select id, item_no, item_type, req_id, title, description, reproduce_steps, note, blocked_reason, "
                        + "severity, priority, board_column from task where workspace_id = ? and deleted_at is null "
                        + "order by updated_at desc limit 4000", workspaceId);
        for (Map<String, Object> r : rows) {
            String id = str(r.get("id"), null);
            if (id == null) {
                continue;
            }
            String title = str(r.get("title"), "未命名工作项");
            StringBuilder text = new StringBuilder();
            String no = str(r.get("item_no"), null);
            if (no != null) {
                text.append("工作项编号：").append(no).append('\n');
            }
            appendSection(text, "描述", plainText(str(r.get("description"), null)));
            appendSection(text, "复现步骤", plainText(str(r.get("reproduce_steps"), null)));
            appendSection(text, "备注", plainText(str(r.get("note"), null)));
            appendSection(text, "阻塞原因", plainText(str(r.get("blocked_reason"), null)));
            if (text.length() == 0) {
                text.append(title);
            }
            out.addAll(chunkObject("task", id, str(r.get("req_id"), null), title,
                    "#/board?task=" + id, text.toString()));
        }
    }

    private void collectCases(String workspaceId, Map<String, String> projects, List<ChunkDoc> out) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "select id, case_no, req_id, title, precondition, test_data, steps, module "
                        + "from test_case where workspace_id = ? order by updated_at desc limit 4000", workspaceId);
        for (Map<String, Object> r : rows) {
            String id = str(r.get("id"), null);
            if (id == null) {
                continue;
            }
            String title = str(r.get("title"), "未命名用例");
            StringBuilder text = new StringBuilder();
            Object caseNo = r.get("case_no");
            if (caseNo != null) {
                text.append("用例编号：").append(caseNo).append('\n');
            }
            String module = str(r.get("module"), null);
            if (module != null) {
                text.append("模块：").append(module).append('\n');
            }
            appendSection(text, "前置条件", plainText(str(r.get("precondition"), null)));
            appendSection(text, "测试数据", plainText(str(r.get("test_data"), null)));
            appendSection(text, "步骤", plainText(str(r.get("steps"), null)));
            if (text.length() == 0) {
                text.append(title);
            }
            out.addAll(chunkObject("case", id, str(r.get("req_id"), null), title,
                    "#/testcases?case=" + id, text.toString()));
        }
    }

    private static void appendSection(StringBuilder sb, String label, String body) {
        if (body == null || body.trim().isEmpty()) {
            return;
        }
        sb.append(label).append("：").append(body.trim()).append('\n');
    }

    static final class ChunkDoc {
        String objectType;
        String objectId;
        String projectId;
        String title;
        String href;
        int chunkIndex;
        String content;

        ChunkDoc(String objectType, String objectId, String projectId, String title, String href,
                 int chunkIndex, String content) {
            this.objectType = objectType;
            this.objectId = objectId;
            this.projectId = projectId;
            this.title = title;
            this.href = href;
            this.chunkIndex = chunkIndex;
            this.content = content;
        }
    }

    /** 把对象正文截断、切块，标题补进每块开头的上下文行，避免块内缺少对象名。 */
    static List<ChunkDoc> chunkObject(String objectType, String objectId, String projectId, String title,
                                      String href, String text) {
        List<ChunkDoc> out = new ArrayList<ChunkDoc>();
        if (text == null) {
            return out;
        }
        String normalized = normalizeWhitespace(text);
        if (normalized.length() > MAX_SOURCE_CHARS) {
            normalized = normalized.substring(0, MAX_SOURCE_CHARS);
        }
        List<String> pieces = chunkText(normalized, CHUNK_SIZE, CHUNK_OVERLAP);
        int max = Math.min(pieces.size(), MAX_CHUNKS_PER_OBJECT);
        for (int i = 0; i < max; i++) {
            String body = pieces.get(i);
            String content = i == 0 && body.contains(title) ? body : title + "\n" + body;
            out.add(new ChunkDoc(objectType, objectId, projectId, title, href, i, content));
        }
        return out;
    }

    /** 按固定窗口切块，尽量在标点 / 换行处断开；保留少量重叠让跨块的句子仍可被命中。 */
    static List<String> chunkText(String text, int size, int overlap) {
        List<String> out = new ArrayList<String>();
        if (text == null) {
            return out;
        }
        String s = text.trim();
        if (s.isEmpty()) {
            return out;
        }
        int step = Math.max(1, size - overlap);
        int pos = 0;
        while (pos < s.length()) {
            int end = Math.min(s.length(), pos + size);
            if (end < s.length()) {
                int cut = findBreak(s, pos, end);
                if (cut > pos + size / 2) {
                    end = cut;
                }
            }
            String piece = s.substring(pos, end).trim();
            if (!piece.isEmpty()) {
                out.add(piece);
            }
            if (end >= s.length()) {
                break;
            }
            pos = Math.max(pos + 1, end - overlap);
        }
        return out;
    }

    private static int findBreak(String s, int from, int end) {
        int floor = from + (end - from) / 2;
        for (int i = end - 1; i >= floor; i--) {
            char c = s.charAt(i);
            if (c == '\n' || c == '。' || c == '！' || c == '？' || c == '；' || c == ';' || c == '.' || c == ' ') {
                return i + 1;
            }
        }
        return end;
    }

    static String normalizeWhitespace(String s) {
        if (s == null) {
            return "";
        }
        return s.replace('\r', '\n').replaceAll("[ \\t\\x0B\\f]+", " ")
                .replaceAll("\\n{3,}", "\n\n").trim();
    }

    /** HTML 富文本转纯文本：保留段落换行与列表项，去掉脚本样式和标签。 */
    public static String plainText(String raw) {
        if (raw == null) {
            return "";
        }
        if (raw.indexOf('<') < 0) {
            return decodeEntities(raw);
        }
        String s = raw.replaceAll("(?is)<(script|style)[^>]*>.*?</\\1>", " ");
        s = s.replaceAll("(?i)<br\\s*/?>", "\n");
        s = s.replaceAll("(?i)</(p|div|li|tr|h[1-6]|blockquote|section)>", "\n");
        s = s.replaceAll("(?i)<(td|th)[^>]*>", " ");
        s = s.replaceAll("(?i)<li[^>]*>", "- ");
        s = s.replaceAll("(?i)</?(span|strong|b|em|i|u|a|code|font|mark|sub|sup|small|big|label|del|s|ins)\\b[^>]*>", "");
        s = s.replaceAll("<[^>]+>", " ");
        return decodeEntities(s);
    }

    private static String decodeEntities(String s) {
        return s.replace("&nbsp;", " ").replace("&lt;", "<").replace("&gt;", ">")
                .replace("&quot;", "\"").replace("&#39;", "'").replace("&apos;", "'")
                .replace("&mdash;", "—").replace("&ndash;", "–").replace("&hellip;", "…")
                .replace("&amp;", "&");
    }

    // ==================== 分词与打分 ====================

    /** 查询分词：中文连续片段取二元组（单字查询保留单字），英文/数字取词；过滤常见停用词。 */
    static Map<String, Double> queryTerms(String query) {
        Map<String, Double> terms = new LinkedHashMap<String, Double>();
        if (query == null) {
            return terms;
        }
        String q = query.toLowerCase(Locale.ROOT);
        StringBuilder cjk = new StringBuilder();
        StringBuilder ascii = new StringBuilder();
        for (int i = 0; i < q.length(); i++) {
            char c = q.charAt(i);
            if (isCjk(c)) {
                flushAscii(ascii, terms);
                cjk.append(c);
            } else if (Character.isLetterOrDigit(c) && c < 128) {
                flushCjk(cjk, terms);
                ascii.append(c);
            } else {
                flushAscii(ascii, terms);
                flushCjk(cjk, terms);
            }
        }
        flushAscii(ascii, terms);
        flushCjk(cjk, terms);
        return terms;
    }

    private static void flushAscii(StringBuilder buf, Map<String, Double> terms) {
        if (buf.length() == 0) {
            return;
        }
        String t = buf.toString();
        buf.setLength(0);
        if (t.length() >= 2 && !STOP_WORDS.contains(t)) {
            terms.put(t, 1.0);
        }
    }

    private static void flushCjk(StringBuilder buf, Map<String, Double> terms) {
        if (buf.length() == 0) {
            return;
        }
        String t = buf.toString();
        buf.setLength(0);
        if (t.length() == 1) {
            if (!STOP_CJK.contains(t)) {
                terms.put(t, 0.15);
            }
            return;
        }
        for (int i = 0; i < t.length(); i++) {
            String ch = String.valueOf(t.charAt(i));
            if (!STOP_CJK.contains(ch) && !terms.containsKey(ch)) {
                terms.put(ch, 0.15);
            }
            if (i + 1 < t.length()) {
                String bigram = t.substring(i, i + 2);
                if (!STOP_WORDS.contains(bigram) && !(STOP_CJK.contains(bigram.substring(0, 1))
                        && STOP_CJK.contains(bigram.substring(1, 2)))) {
                    terms.put(bigram, 1.0);
                }
            }
        }
    }

    /** 文档词频：中文按单字 + 二元组计数，英文/数字按词计数；用于 TF-IDF 与长度归一。 */
    static Map<String, Integer> docTermFreq(String text) {
        Map<String, Integer> tf = new HashMap<String, Integer>();
        int[] tokenCount = new int[]{0};
        if (text == null) {
            tf.put("__len__", 0);
            return tf;
        }
        String s = text.toLowerCase(Locale.ROOT);
        StringBuilder buf = new StringBuilder();
        int mode = 0;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            int m = isCjk(c) ? 1 : (Character.isLetterOrDigit(c) && c < 128 ? 2 : 0);
            if (m != mode) {
                flushDoc(buf, mode, tf, tokenCount);
                mode = m;
            }
            if (m != 0) {
                buf.append(c);
            }
        }
        flushDoc(buf, mode, tf, tokenCount);
        tf.put("__len__", tokenCount[0]);
        return tf;
    }

    private static void flushDoc(StringBuilder buf, int mode, Map<String, Integer> tf, int[] tokenCount) {
        if (buf.length() == 0) {
            return;
        }
        String t = buf.toString();
        buf.setLength(0);
        if (mode == 2) {
            if (t.length() >= 2) {
                addTf(tf, t);
                tokenCount[0] += t.length();
            } else {
                tokenCount[0] += 1;
            }
        } else if (mode == 1) {
            for (int i = 0; i < t.length(); i++) {
                addTf(tf, String.valueOf(t.charAt(i)));
                if (i + 1 < t.length()) {
                    addTf(tf, t.substring(i, i + 2));
                }
            }
            tokenCount[0] += t.length();
        }
    }

    private static void addTf(Map<String, Integer> tf, String term) {
        Integer n = tf.get(term);
        tf.put(term, n == null ? 1 : n + 1);
    }

    private static boolean isCjk(char c) {
        return c >= '\u4e00' && c <= '\u9fff';
    }

    /** 单个候选块：与对象解耦，便于单测直接构造。 */
    public static final class Candidate {
        public String objectType;
        public String objectId;
        public String projectId;
        public String title;
        public String href;
        public int chunkIndex;
        public String content;
        /** 标题相关提示：仅用于展示时附带 */
        public double score;
    }

    /**
     * 本地混合打分排序：TF-IDF 余弦（按块长归一）+ 标题命中加权 + 精确短语加权。
     * 纯函数，不查库；返回得分大于 0 的候选，按分数降序、同分按块序号升序。
     */
    public static List<Candidate> rank(List<Candidate> docs, String query, int limit) {
        List<Candidate> out = new ArrayList<Candidate>();
        if (docs == null || docs.isEmpty()) {
            return out;
        }
        Map<String, Double> qTerms = queryTerms(query);
        if (qTerms.isEmpty()) {
            return out;
        }
        int n = docs.size();
        Map<String, Integer> df = new HashMap<String, Integer>();
        List<Map<String, Integer>> tfs = new ArrayList<Map<String, Integer>>(n);
        List<Set<String>> titleTokens = new ArrayList<Set<String>>(n);
        for (int i = 0; i < n; i++) {
            Candidate d = docs.get(i);
            Map<String, Integer> tf = docTermFreq(d.content);
            tfs.add(tf);
            Set<String> titleSet = new HashSet<String>();
            for (String t : queryTerms(d.title == null ? "" : d.title).keySet()) {
                titleSet.add(t);
            }
            titleTokens.add(titleSet);
            for (String term : qTerms.keySet()) {
                Integer count = tf.get(term);
                if (count != null && count > 0) {
                    Integer prev = df.get(term);
                    df.put(term, prev == null ? 1 : prev + 1);
                }
            }
        }
        String needle = query == null ? "" : query.toLowerCase(Locale.ROOT).trim();
        double maxScore = 0.0;
        List<Candidate> positives = new ArrayList<Candidate>();
        for (int i = 0; i < n; i++) {
            Candidate d = docs.get(i);
            Map<String, Integer> tf = tfs.get(i);
            Set<String> tt = titleTokens.get(i);
            int docLen = tf.containsKey("__len__") ? tf.get("__len__") : 1;
            if (docLen < 1) {
                docLen = 1;
            }
            double dot = 0.0;
            double qNorm = 0.0;
            for (Map.Entry<String, Double> e : qTerms.entrySet()) {
                String term = e.getKey();
                double qw = e.getValue();
                Integer docDf = df.get(term);
                double idf = 1.0 + Math.log((n + 1.0) / ((docDf == null ? 0 : docDf) + 1.0));
                double w = qw * idf;
                qNorm += w * w;
                Integer count = tf.get(term);
                if (count != null && count > 0) {
                    double tfPart = 1.0 + Math.log(Math.min(count, 5));
                    dot += w * tfPart;
                    if (tt.contains(term)) {
                        dot += w * 1.4;
                    }
                }
            }
            if (dot <= 0.0) {
                continue;
            }
            double score = dot / Math.sqrt(Math.max(1.0, docLen / 50.0));
            String contentLower = d.content == null ? "" : d.content.toLowerCase(Locale.ROOT);
            String titleLower = d.title == null ? "" : d.title.toLowerCase(Locale.ROOT);
            if (needle.length() >= 2) {
                if (titleLower.contains(needle)) {
                    score += 3.0;
                } else if (contentLower.contains(needle)) {
                    score += 1.5;
                }
            }
            d.score = score;
            if (score > maxScore) {
                maxScore = score;
            }
            positives.add(d);
        }
        Collections.sort(positives, new Comparator<Candidate>() {
            @Override
            public int compare(Candidate a, Candidate b) {
                int c = Double.compare(b.score, a.score);
                if (c != 0) {
                    return c;
                }
                c = a.objectType.compareTo(b.objectType);
                if (c != 0) {
                    return c;
                }
                return Integer.compare(a.chunkIndex, b.chunkIndex);
            }
        });
        int max = limit <= 0 ? DEFAULT_LIMIT : limit;
        for (int i = 0; i < positives.size(); i++) {
            if (i >= max) {
                break;
            }
            out.add(positives.get(i));
        }
        return out;
    }

    // ==================== 检索 ====================

    public Map<String, Object> search(String userId, String workspaceId, String query, int limit) {
        workspaceService.requireMember(userId, workspaceId);
        String q = requireQuery(query);
        capabilityGuard.check(workspaceId, CAP_SEARCH);
        long started = System.currentTimeMillis();
        try {
            List<Map<String, Object>> hits = retrieve(workspaceId, userId, q, normalizeLimit(limit, DEFAULT_LIMIT));
            Map<String, Object> out = new LinkedHashMap<String, Object>();
            out.put("question", q);
            out.put("total", hits.size());
            out.put("hits", hits);
            out.put("citations", hits);
            out.put("mode", "local");
            usageService.record(workspaceId, AiIntents.KNOWLEDGE_SEARCH, null, true,
                    System.currentTimeMillis() - started);
            return out;
        } catch (RuntimeException e) {
            usageService.record(workspaceId, AiIntents.KNOWLEDGE_SEARCH, null, false,
                    System.currentTimeMillis() - started);
            throw e;
        }
    }

    /** 问答：检索 + 带引用作答；未配模型或模型失败时退回本地检索摘要。 */
    public Map<String, Object> ask(String userId, String workspaceId, String query, int limit) {
        workspaceService.requireMember(userId, workspaceId);
        String q = requireQuery(query);
        capabilityGuard.check(workspaceId, CAP_ASK);
        governance.assertRunnable(workspaceId);
        long started = System.currentTimeMillis();
        int lim = normalizeLimit(limit, DEFAULT_ASK_LIMIT);
        List<Map<String, Object>> hits = retrieve(workspaceId, userId, q, lim);
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("question", q);
        out.put("citations", hits);
        out.put("total", hits.size());
        out.put("sourceLabel", "本地检索");
        out.put("model", null);
        out.put("usage", null);
        out.put("degraded", Boolean.FALSE);
        out.put("degradedReason", null);
        if (hits.isEmpty()) {
            out.put("answer", "没有在可见的文档、需求、工作项或用例里找到与「" + q + "」相关的内容。可以换个关键词或说法再试。");
            out.put("mode", "empty");
            usageService.record(workspaceId, AiIntents.KNOWLEDGE_ASK, null, true,
                    System.currentTimeMillis() - started);
            return out;
        }
        AiConfig cfg = null;
        try {
            cfg = configService.resolve(userId, workspaceId);
        } catch (AppException ignored) {
            cfg = null;
        }
        if (cfg == null || !cfg.usable()) {
            out.put("answer", extractiveAnswer(hits));
            out.put("mode", "extractive");
            out.put("grounded", Boolean.TRUE);
            usageService.record(workspaceId, AiIntents.KNOWLEDGE_ASK, null, true,
                    System.currentTimeMillis() - started);
            return out;
        }
        governance.assertBudget(workspaceId);
        String system = "你是研发知识库检索助手。只允许依据给定资料回答用户问题。\n"
                + "硬性要求：\n"
                + "1. 只能使用【资料】里出现的名称、数字和结论；资料没写的一律不写，绝不编造或补充常识。\n"
                + "2. 关键结论后用 [1] [2] 这样的编号标注引用，编号必须来自资料清单。\n"
                + "3. 资料不足以回答时，直接说明还缺什么信息，不要硬答。\n"
                + "4. 用简洁的中文 Markdown，不超过 300 字，不要客套开场和结尾，不要 ``` 围栏。";
        String userPrompt = buildContext(hits) + "\n【问题】\n" + q + "\n\n请依据资料回答。";
        AiAgentGovernanceService.Reservation reservation = governance.reserveCall(workspaceId,
                Math.max(200, userPrompt.length() + system.length()));
        AiClient.Reply reply = null;
        try {
            reply = client.chat(cfg, system, userPrompt, false);
        } catch (RuntimeException e) {
            long elapsed = System.currentTimeMillis() - started;
            governance.completeCall(reservation, AiIntents.KNOWLEDGE_ASK, null, false, elapsed);
            out.put("answer", extractiveAnswer(hits));
            out.put("mode", "extractive");
            out.put("grounded", Boolean.TRUE);
            out.put("degraded", Boolean.TRUE);
            out.put("degradedReason", "模型调用失败，已用本地检索结果直接作答");
            return out;
        }
        String answer = AiReviewService.clean(reply.content);
        AiUsage usage = AiUsage.of(reply);
        governance.completeCall(reservation, AiIntents.KNOWLEDGE_ASK, usage, !answer.isEmpty(),
                System.currentTimeMillis() - started);
        if (answer.isEmpty()) {
            out.put("answer", extractiveAnswer(hits));
            out.put("mode", "extractive");
            out.put("grounded", Boolean.TRUE);
            out.put("degraded", Boolean.TRUE);
            out.put("degradedReason", "模型返回了空内容，已用本地检索结果直接作答");
            return out;
        }
        out.put("answer", answer);
        out.put("mode", "rag");
        out.put("grounded", Boolean.TRUE);
        out.put("sourceLabel", reply.sourceLabel);
        out.put("model", reply.model);
        out.put("usage", usage);
        return out;
    }

    /** 检索并按当前用户权限过滤；排序后逐个对象校验可见性，直到凑满 limit。 */
    public List<Map<String, Object>> retrieve(String workspaceId, String userId, String query, int limit) {
        ensureIndex(workspaceId);
        List<Map<String, Object>> rows = jdbc.queryForList(
                "select object_type, object_id, project_id, title, href, chunk_index, content "
                        + "from ai_knowledge_chunk where workspace_id = ? limit " + MAX_CHUNKS_QUERY, workspaceId);
        List<Candidate> docs = new ArrayList<Candidate>(rows.size());
        for (Map<String, Object> r : rows) {
            Candidate c = new Candidate();
            c.objectType = str(r.get("object_type"), "");
            c.objectId = str(r.get("object_id"), "");
            c.projectId = str(r.get("project_id"), null);
            c.title = str(r.get("title"), "");
            c.href = str(r.get("href"), null);
            c.chunkIndex = nzInt(r.get("chunk_index"));
            c.content = str(r.get("content"), "");
            if (!c.objectId.isEmpty()) {
                docs.add(c);
            }
        }
        List<Candidate> ranked = rank(docs, query, Math.max(limit * 4, 24));
        List<Map<String, Object>> out = new ArrayList<Map<String, Object>>();
        Map<String, Boolean> visibleCache = new HashMap<String, Boolean>();
        int checks = 0;
        for (Candidate c : ranked) {
            if (out.size() >= limit || checks >= MAX_VISIBILITY_CHECKS) {
                break;
            }
            String cacheKey = c.objectType + ":" + c.objectId;
            Boolean visible = visibleCache.get(cacheKey);
            if (visible == null) {
                checks++;
                visible = canSeeObject(workspaceId, userId, c.objectType, c.objectId, c.projectId);
                visibleCache.put(cacheKey, visible);
            }
            if (!visible) {
                continue;
            }
            Map<String, Object> hit = new LinkedHashMap<String, Object>();
            hit.put("index", out.size() + 1);
            hit.put("objectType", c.objectType);
            hit.put("type", c.objectType);
            hit.put("objectId", c.objectId);
            hit.put("id", c.objectId);
            hit.put("projectId", c.projectId);
            hit.put("title", c.title);
            hit.put("snippet", snippet(c.content, query, 180));
            hit.put("score", Math.round(c.score * 1000.0) / 1000.0);
            hit.put("href", c.href);
            hit.put("chunkIndex", c.chunkIndex);
            out.add(hit);
        }
        return out;
    }

    private boolean canSeeObject(String workspaceId, String userId, String type, String objectId, String projectId) {
        if ("doc".equals(type)) {
            try {
                requirementDocService.getVisible(workspaceId, userId, objectId);
                return true;
            } catch (RuntimeException e) {
                return false;
            }
        }
        if (!projectAccess.canView(workspaceId, userId, projectId)) {
            return false;
        }
        try {
            Integer n;
            if ("task".equals(type)) {
                n = jdbc.queryForObject("select count(*) from task where id = ? and workspace_id = ? and deleted_at is null",
                        Integer.class, objectId, workspaceId);
            } else if ("demand".equals(type)) {
                n = jdbc.queryForObject("select count(*) from demand where id = ? and workspace_id = ? and deleted_at is null",
                        Integer.class, objectId, workspaceId);
            } else if ("case".equals(type)) {
                n = jdbc.queryForObject("select count(*) from test_case where id = ? and workspace_id = ?",
                        Integer.class, objectId, workspaceId);
            } else {
                return false;
            }
            return n != null && n > 0;
        } catch (RuntimeException e) {
            return false;
        }
    }

    private static String buildContext(List<Map<String, Object>> hits) {
        StringBuilder sb = new StringBuilder("【资料】\n");
        for (Map<String, Object> h : hits) {
            String piece = "[" + h.get("index") + "] 类型：" + typeName(str(h.get("objectType"), ""))
                    + " | 标题：" + str(h.get("title"), "") + "\n内容：" + cut(str(h.get("snippet"), ""), 600) + "\n\n";
            if (sb.length() + piece.length() > MAX_CONTEXT_CHARS && sb.length() > 10) {
                break;
            }
            sb.append(piece);
        }
        return sb.toString();
    }

    private static String extractiveAnswer(List<Map<String, Object>> hits) {
        StringBuilder sb = new StringBuilder("根据可见资料，找到以下相关内容：\n");
        for (Map<String, Object> h : hits) {
            String snip = str(h.get("snippet"), "");
            sb.append(h.get("index")).append(". 【").append(typeName(str(h.get("objectType"), "")))
                    .append("】《").append(str(h.get("title"), "")).append("》")
                    .append(snip.isEmpty() ? "" : "：" + cut(snip, 120)).append('\n');
        }
        return sb.toString().trim();
    }

    static String snippet(String content, String query, int size) {
        if (content == null) {
            return "";
        }
        String lower = content.toLowerCase(Locale.ROOT);
        String q = query == null ? "" : query.toLowerCase(Locale.ROOT).trim();
        int hit = -1;
        if (q.length() >= 2) {
            hit = lower.indexOf(q);
        }
        if (hit < 0) {
            int best = Integer.MAX_VALUE;
            for (String term : queryTerms(query).keySet()) {
                if (term.length() < 2) {
                    continue;
                }
                int idx = lower.indexOf(term);
                if (idx >= 0 && idx < best) {
                    best = idx;
                    hit = idx;
                }
            }
        }
        if (hit < 0) {
            hit = 0;
        }
        int start = Math.max(0, hit - Math.min(60, Math.max(10, size / 3)));
        int end = Math.min(content.length(), start + size);
        if (end < hit + 20 && end < content.length()) {
            end = Math.min(content.length(), hit + 20);
            start = Math.max(0, end - size);
        }
        String piece = content.substring(start, end).replace('\n', ' ').trim();
        return (start > 0 ? "…" : "") + piece + (end < content.length() ? "…" : "");
    }

    private static String typeName(String type) {
        if ("doc".equals(type)) return "文档";
        if ("demand".equals(type)) return "需求";
        if ("task".equals(type)) return "工作项";
        if ("case".equals(type)) return "用例";
        return type;
    }

    private static String requireQuery(String query) {
        String q = query == null ? null : query.trim();
        if (q == null || q.isEmpty()) {
            throw AppException.badRequest("请输入要检索的问题或关键词");
        }
        if (q.length() > MAX_QUESTION_CHARS) {
            q = q.substring(0, MAX_QUESTION_CHARS);
        }
        return q;
    }

    private static int normalizeLimit(int limit, int def) {
        if (limit <= 0) {
            return def;
        }
        return Math.min(limit, MAX_LIMIT);
    }

    private static String blankToNull(String s) {
        return s == null || s.trim().isEmpty() ? null : s;
    }

    private static String cut(String s, int max) {
        if (s == null) {
            return null;
        }
        return s.length() <= max ? s : s.substring(0, max);
    }

    private static String str(Object o, String def) {
        if (o == null) {
            return def;
        }
        String s = String.valueOf(o);
        return s;
    }

    private static int nzInt(Object o) {
        if (o instanceof Number) {
            return ((Number) o).intValue();
        }
        try {
            return o == null ? 0 : Integer.parseInt(String.valueOf(o));
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    private static String dt(Object o) {
        if (o == null) {
            return null;
        }
        if (o instanceof Timestamp) {
            return ((Timestamp) o).toLocalDateTime().format(DT);
        }
        if (o instanceof LocalDateTime) {
            return ((LocalDateTime) o).format(DT);
        }
        return String.valueOf(o);
    }
}
