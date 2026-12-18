package com.hourglass.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AppException;
import com.hourglass.common.CaseExcel;
import com.hourglass.common.Texts;
import com.hourglass.dto.AiApplyResult;
import com.hourglass.dto.AiImportItem;
import com.hourglass.dto.AiTableImportResponse;
import com.hourglass.dto.DemandSaveRequest;
import com.hourglass.dto.ReqDocSaveRequest;
import com.hourglass.dto.TaskSaveRequest;
import com.hourglass.entity.Category;
import com.hourglass.mapper.CategoryMapper;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 通用表格语义导入：把表头不固定、可能缺列的 xlsx / xls / csv 宽松整理成
 * 缺陷 / 需求 / 文档（以及测试用例目标识别）草稿，不调用模型、不落库。
 *
 * <p>处理策略：
 * <ol>
 *   <li>表头识别：在前 15 行里找识别命中最多、数值最少的一行；完全找不到表头时按无表头处理并提示指定列。</li>
 *   <li>意图识别：先看用户话里有没有明确目标（转成/整理成/导入…），没有就按表头特征打分推断；
 *       推断不出或分数接近时不猜，交助手多轮追问。</li>
 *   <li>列映射：每个目标有自己的别名表（同义词、中英文、常见变体），只做确定性匹配；
 *       用户追问后可回复「第2列是标题」「标题用「事项」列」覆盖映射。</li>
 *   <li>缺列容忍：无标题列但有描述/正文列时从首行提取标题；缺严重度/优先级/类型用默认值并提示；
 *       无正文列的文档用其余列拼接正文；整行无法整理才跳过并留警告。</li>
 * </ol>
 */
@Service
public class AiTableImportService {

    public static final String TARGET_CASE = "case";
    public static final String TARGET_DEFECT = "defect";
    public static final String TARGET_DEMAND = "demand";
    public static final String TARGET_DOC = "doc";

    /** 单次表格导入最多转出的草稿条数 */
    public static final int MAX_ITEMS = 2000;
    private static final int MAX_WARNINGS = 30;
    private static final int MAX_HEADER_SCAN = 15;
    private static final int MAX_COL_WIDTH = 60;
    private static final int MAX_TEXT = 20000;

    private static final ObjectMapper OM = new ObjectMapper();

    private final TaskCommandService taskCommandService;
    private final DemandService demandService;
    private final RequirementDocService requirementDocService;
    private final CategoryMapper categoryMapper;

    public AiTableImportService(TaskCommandService taskCommandService, DemandService demandService,
                                RequirementDocService requirementDocService, CategoryMapper categoryMapper) {
        this.taskCommandService = taskCommandService;
        this.demandService = demandService;
        this.requirementDocService = requirementDocService;
        this.categoryMapper = categoryMapper;
    }

    /* ==================== 别名表 ==================== */

    private static final class Alias {
        final String field;
        final String norm;
        final String raw;

        Alias(String field, String raw) {
            this.field = field;
            this.raw = raw.trim();
            this.norm = normHeader(raw);
        }
    }

    private static void add(List<Alias> list, String field, String... names) {
        for (String n : names) {
            if (n != null && !n.trim().isEmpty()) {
                list.add(new Alias(field, n));
            }
        }
    }

    private static final String[] TITLE_NAMES = {
            "标题", "名称", "题目", "主题", "事项", "摘要", "标题名称",
            "任务标题", "工作项标题", "缺陷标题", "缺陷名称", "问题标题", "问题名称",
            "用例标题", "用例名称", "需求标题", "需求名称", "文档标题", "文档名称", "资料名称",
            "title", "name", "subject", "summary"
    };
    private static final String[] PRIORITY_NAMES = {"优先级", "优先级别", "紧急程度", "priority"};
    private static final String[] MODULE_NAMES = {"模块", "所属模块", "模块名称", "分类", "所属分类", "module", "category"};

    private static final Map<String, List<Alias>> ALIASES = new HashMap<String, List<Alias>>();
    private static final Map<String, Set<String>> SUPPORTED = new HashMap<String, Set<String>>();
    private static final Map<String, String[]> WEAK_CONTENT_NAMES = new HashMap<String, String[]>();

    static {
        List<Alias> caseAliases = new ArrayList<Alias>();
        add(caseAliases, "title", TITLE_NAMES);
        add(caseAliases, "module", MODULE_NAMES);
        add(caseAliases, "module", "用例分类", "用例模块");
        add(caseAliases, "priority", PRIORITY_NAMES);
        add(caseAliases, "precondition", "前置条件", "前提条件", "前置", "precondition", "preconditions", "prerequisite");
        add(caseAliases, "testData", "测试数据", "用例数据", "测试参数", "test data", "testdata", "data");
        add(caseAliases, "steps", "测试步骤", "操作步骤", "用例步骤", "执行步骤", "步骤", "steps", "test steps", "step");
        add(caseAliases, "expected", "预期结果", "期望结果", "预期输出", "期望输出", "预期", "expected", "expected result", "expectation");
        add(caseAliases, "caseType", "用例类型", "测试类型", "类型", "case type", "casetype", "type");
        add(caseAliases, "stage", "适用阶段", "测试阶段", "阶段", "stage");
        ALIASES.put(TARGET_CASE, caseAliases);
        SUPPORTED.put(TARGET_CASE, setOf("title", "module", "priority", "precondition", "testData",
                "steps", "expected", "caseType", "stage"));

        List<Alias> defectAliases = new ArrayList<Alias>();
        add(defectAliases, "title", TITLE_NAMES);
        add(defectAliases, "description", "描述", "详情", "详细描述", "问题描述", "缺陷描述", "缺陷说明",
                "说明", "现象", "问题现象", "备注", "description", "detail", "details", "desc");
        add(defectAliases, "severity", "严重度", "严重程度", "严重级别", "严重性", "缺陷严重度",
                "缺陷等级", "缺陷级别", "severity");
        add(defectAliases, "priority", PRIORITY_NAMES);
        add(defectAliases, "environment", "环境", "发现环境", "测试环境", "复现环境", "运行环境", "environment", "env");
        add(defectAliases, "reproduceSteps", "复现步骤", "重现步骤", "复现过程", "重现过程", "复现方法", "复现路径",
                "操作步骤", "重现", "步骤", "reproduce steps", "steps to reproduce", "reproduce");
        add(defectAliases, "owner", "负责人", "处理人", "指派给", "责任人", "经办人", "开发人员", "owner", "assignee");
        add(defectAliases, "dueDate", "截止日期", "截止时间", "截止", "到期日", "计划完成日期", "要求完成时间",
                "due date", "due", "deadline");
        add(defectAliases, "module", MODULE_NAMES);
        add(defectAliases, "foundVersion", "发现版本", "版本", "版本号", "影响版本", "found version", "foundversion", "version");
        add(defectAliases, "regressionStatus", "回归状态", "回归结果", "是否回归", "regression", "regression status");
        add(defectAliases, "tags", "标签", "tags");
        ALIASES.put(TARGET_DEFECT, defectAliases);
        SUPPORTED.put(TARGET_DEFECT, setOf("title", "description", "severity", "priority", "environment",
                "reproduceSteps", "owner", "dueDate", "module"));

        List<Alias> demandAliases = new ArrayList<Alias>();
        add(demandAliases, "title", TITLE_NAMES);
        add(demandAliases, "description", "描述", "详情", "详细描述", "需求描述", "需求说明", "说明",
                "背景", "需求背景", "详细说明", "内容", "备注", "description", "detail", "details", "desc");
        add(demandAliases, "priority", PRIORITY_NAMES);
        add(demandAliases, "itemKind", "需求类型", "类型", "类别", "需求类别", "需求分类", "item kind", "kind", "type");
        add(demandAliases, "source", "来源", "需求来源", "提出人", "提出部门", "来源人", "申请人", "发起人",
                "客户", "业务方", "source");
        add(demandAliases, "expectDate", "期望日期", "期望完成日期", "期望完成时间", "期望完成", "期望交付",
                "期望交付日期", "期望上线", "期望上线时间", "要求完成时间", "目标日期", "expect date",
                "expected date", "expectdate");
        add(demandAliases, "acceptText", "验收标准", "验收条件", "验收口径", "验收说明", "完成标准", "验收",
                "acceptance criteria", "accepttext", "accept");
        add(demandAliases, "module", MODULE_NAMES);
        ALIASES.put(TARGET_DEMAND, demandAliases);
        SUPPORTED.put(TARGET_DEMAND, setOf("title", "description", "priority", "itemKind", "source",
                "expectDate", "acceptText", "module"));

        List<Alias> docAliases = new ArrayList<Alias>();
        add(docAliases, "title", TITLE_NAMES);
        add(docAliases, "content", "内容", "正文", "文档内容", "文档正文", "详细内容", "资料内容", "文章内容",
                "全文", "content", "body", "document content", "markdown", "text");
        add(docAliases, "docType", "文档类型", "文档分类", "文档类别", "资料类型", "资料分类", "文章类型",
                "类型", "分类", "doc type", "document type", "doctype", "type");
        add(docAliases, "owner", "负责人", "作者", "撰写人", "创建人", "owner", "author");
        ALIASES.put(TARGET_DOC, docAliases);
        SUPPORTED.put(TARGET_DOC, setOf("title", "content", "docType", "owner"));
        WEAK_CONTENT_NAMES.put(TARGET_DOC, new String[]{
                "描述", "详情", "详细描述", "说明", "详细说明", "备注", "description", "detail", "details"
        });
    }

    private static Set<String> setOf(String... values) {
        return Collections.unmodifiableSet(new LinkedHashSet<String>(java.util.Arrays.asList(values)));
    }

    static String normHeader(String raw) {
        if (raw == null) {
            return "";
        }
        String s = raw.trim();
        s = s.replaceAll("[（(][^（()）]{0,10}[)）]\\s*$", "");
        s = s.replaceAll("[*＊※\\s]", "");
        s = s.replaceAll("[:：]$", "");
        return s.toLowerCase(Locale.ROOT);
    }

    /** 表头单元格与别名的最佳匹配：精确 100、前后缀 86、包含 76；同分按别名声明顺序 */
    private static int[] matchAlias(String header, Alias a) {
        String h = normHeader(header);
        if (h.isEmpty() || a.norm.isEmpty()) {
            return null;
        }
        if (h.equals(a.norm)) {
            return new int[]{100, 0};
        }
        if (h.startsWith(a.norm) || h.endsWith(a.norm)) {
            return new int[]{86, 0};
        }
        if (a.norm.length() >= 2 && h.contains(a.norm)) {
            return new int[]{76, 0};
        }
        return null;
    }

    private static final class Match {
        String field;
        int score;
        int aliasOrder;
    }

    private static Match bestField(String header, String target, boolean supportedOnly) {
        List<Alias> list = ALIASES.get(target);
        if (list == null) {
            return null;
        }
        Set<String> sup = SUPPORTED.get(target);
        Match best = null;
        for (int i = 0; i < list.size(); i++) {
            Alias a = list.get(i);
            if (supportedOnly && sup != null && !sup.contains(a.field)) {
                continue;
            }
            int[] s = matchAlias(header, a);
            if (s == null) {
                continue;
            }
            if (best == null || s[0] > best.score) {
                best = new Match();
                best.field = a.field;
                best.score = s[0];
                best.aliasOrder = i;
            }
        }
        return best;
    }

    private static String weakContentField(String header) {
        String h = normHeader(header);
        if (h.isEmpty()) {
            return null;
        }
        for (String raw : WEAK_CONTENT_NAMES.get(TARGET_DOC)) {
            String n = normHeader(raw);
            if (n.isEmpty() || n.length() < 2) {
                continue;
            }
            if (h.equals(n) || h.endsWith(n) || h.startsWith(n) || h.contains(n)) {
                return "content";
            }
        }
        return null;
    }

    /* ==================== 解析结果 ==================== */

    /** 一次表格语义分析的结果；cols / warnings / ignoredColumns 在目标确定后计算 */
    public static final class Analysis {
        final CaseExcel.Table table;
        final List<List<String>> rows;
        final boolean headerFound;
        final int headerIndex;
        final int dataStart;
        final List<String> headers;
        final String sourceText;
        String target;
        boolean targetExplicit;
        boolean targetConfident;
        String inferredTarget;
        String inferredConfidentTarget;
        Map<String, Integer> scores = new LinkedHashMap<String, Integer>();
        Map<String, Integer> cols = new LinkedHashMap<String, Integer>();
        List<String> ignoredColumns = new ArrayList<String>();
        List<String> warnings = new ArrayList<String>();
        private boolean needsTitleColumn;

        Analysis(CaseExcel.Table table, boolean headerFound, int headerIndex, int dataStart,
                 List<String> headers, String sourceText) {
            this.table = table;
            this.rows = table.getRows();
            this.headerFound = headerFound;
            this.headerIndex = headerIndex;
            this.dataStart = dataStart;
            this.headers = headers;
            this.sourceText = sourceText;
        }

        public String getTarget() {
            return target;
        }

        public boolean isTargetExplicit() {
            return targetExplicit;
        }

        public boolean isTargetConfident() {
            return targetConfident;
        }

        public String getInferredTarget() {
            return inferredTarget;
        }

        public String getInferredConfidentTarget() {
            return inferredConfidentTarget;
        }

        public Map<String, Integer> getScores() {
            return scores;
        }

        public Map<String, Integer> getCols() {
            return cols;
        }

        public List<String> getHeaders() {
            return headers;
        }

        public List<String> getWarnings() {
            return warnings;
        }

        public List<String> getIgnoredColumns() {
            return ignoredColumns;
        }

        public boolean isHeaderFound() {
            return headerFound;
        }

        public Integer getHeaderRowNumber() {
            return headerFound ? headerIndex + 1 : null;
        }

        public int getDataStart() {
            return dataStart;
        }

        public int getDataRowCount() {
            return Math.max(0, rows.size() - dataStart);
        }

        public boolean needsTitleColumn() {
            return needsTitleColumn;
        }

        public boolean needsTarget() {
            return target == null;
        }

        public String headerLabel(int col) {
            if (col < 0 || col >= headers.size()) {
                return "第" + (col + 1) + "列";
            }
            String h = Texts.trimToNull(headers.get(col));
            return h == null ? "第" + (col + 1) + "列" : h;
        }

        /** 某列第一段非空示例（用于追问列用途时帮助用户辨认） */
        public String columnSample(int col, int max) {
            for (int i = dataStart; i < rows.size(); i++) {
                List<String> r = rows.get(i);
                if (r == null || col >= r.size()) {
                    continue;
                }
                String v = Texts.trimToNull(r.get(col));
                if (v != null) {
                    v = v.replaceAll("\\s+", " ");
                    return Texts.cut(v, max);
                }
            }
            return null;
        }
    }

    /* ==================== 分析入口 ==================== */

    /**
     * 读取表格并做表头识别、目标识别、列映射与缺口盘点。
     * 文本参数是用户本轮提问 + 之前轮次确认内容的合并文本，用于识别显式目标与列覆盖。
     */
    public Analysis analyze(byte[] data, String ext, String text) {
        String e = ext == null ? "" : ext.trim().toLowerCase(Locale.ROOT);
        if (!"xlsx".equals(e) && !"xls".equals(e) && !"csv".equals(e)) {
            throw AppException.badRequest("表格导入仅支持 xlsx / xls / csv 文件");
        }
        CaseExcel.Table table = CaseExcel.readTableWithMeta(data, e);
        List<List<String>> rows = table.getRows();
        if (rows.isEmpty()) {
            throw AppException.badRequest("文件里没有可读取的内容");
        }
        /* 表头行识别：前 MAX_HEADER_SCAN 行里找识别列最多、数字最少的行 */
        int bestIdx = -1;
        int bestScore = -1;
        for (int i = 0; i < Math.min(rows.size(), MAX_HEADER_SCAN); i++) {
            List<String> r = rows.get(i);
            int recognized = 0;
            int numeric = 0;
            int nonEmpty = 0;
            for (String cell : r) {
                String h = Texts.trimToNull(cell);
                if (h == null) {
                    continue;
                }
                nonEmpty++;
                if (looksNumeric(h)) {
                    numeric++;
                }
                if (recognizedAny(h)) {
                    recognized++;
                }
            }
            if (recognized == 0) {
                continue;
            }
            if (numeric > 0 && numeric * 2 >= nonEmpty && recognized < 2) {
                continue;
            }
            int score = recognized * 10 - numeric * 4;
            if (score > bestScore) {
                bestScore = score;
                bestIdx = i;
            }
        }
        boolean headerFound = bestIdx >= 0 && bestScore >= 10;
        List<String> headers = new ArrayList<String>();
        int headerIndex;
        int dataStart;
        List<String> warnings = new ArrayList<String>();
        if (headerFound) {
            headerIndex = bestIdx;
            dataStart = bestIdx + 1;
            List<String> r = rows.get(bestIdx);
            int width = Math.min(r.size(), MAX_COL_WIDTH);
            for (int c = 0; c < width; c++) {
                String h = Texts.trimToNull(r.get(c));
                headers.add(h == null ? "第" + (c + 1) + "列" : h);
            }
        } else {
            headerIndex = -1;
            dataStart = 0;
            int width = 1;
            for (int i = 0; i < Math.min(rows.size(), 30); i++) {
                width = Math.max(width, rows.get(i).size());
            }
            width = Math.min(width, MAX_COL_WIDTH);
            for (int c = 0; c < width; c++) {
                headers.add("第" + (c + 1) + "列");
            }
            addWarning(warnings, "未识别到表头行，已按无表头表格解析；你可以直接指定列用途，例如「第1列作为标题」");
        }
        String src = text == null ? "" : text;
        Analysis a = new Analysis(table, headerFound, headerIndex, dataStart, headers, src);
        a.warnings.addAll(warnings);

        /* 目标识别：显式指令优先；否则按表头特征打分，拿不准就留给助手追问 */
        Map<String, Integer> scores = scoreTargets(headers);
        a.scores = scores;
        String best = null;
        int bestVal = 0;
        int secondVal = 0;
        for (Map.Entry<String, Integer> en : scores.entrySet()) {
            int v = en.getValue() == null ? 0 : en.getValue();
            if (v > bestVal) {
                secondVal = bestVal;
                bestVal = v;
                best = en.getKey();
            } else if (v > secondVal) {
                secondVal = v;
            }
        }
        String inferred = bestVal <= 0 ? null : best;
        boolean inferredConfident = inferred != null && bestVal >= 60 && bestVal - secondVal >= 40;
        a.inferredTarget = inferred;
        a.inferredConfidentTarget = inferredConfident ? inferred : null;
        String explicit = explicitTarget(src);
        if (explicit != null) {
            a.target = explicit;
            a.targetExplicit = true;
            a.targetConfident = true;
            if (inferredConfident && !inferred.equals(explicit)) {
                addWarning(a.warnings, "表头看起来更像「" + targetLabel(inferred) + "」，已按你指定的「"
                        + targetLabel(explicit) + "」导入；如需纠正可重新上传或说明");
            }
        } else if (inferredConfident) {
            a.target = inferred;
            a.targetConfident = true;
        } else {
            a.target = null;
            a.targetConfident = false;
        }
        if (a.target != null) {
            applyMappingAndWarnings(a, src);
        }
        return a;
    }

    private static boolean recognizedAny(String header) {
        for (String t : ALIASES.keySet()) {
            if (bestField(header, t, false) != null) {
                return true;
            }
        }
        return weakContentField(header) != null;
    }

    private static boolean looksNumeric(String s) {
        if (s == null) {
            return false;
        }
        String v = s.trim();
        if (v.isEmpty()) {
            return false;
        }
        if (v.matches("^-?\\d+(\\.\\d+)?%?$")) {
            return true;
        }
        return v.matches("^\\d{4}[-/.年]\\d{1,2}[-/.月]\\d{1,2}日?.*$");
    }

    private static Map<String, Integer> scoreTargets(List<String> headers) {
        Map<String, Integer> scores = new LinkedHashMap<String, Integer>();
        scores.put(TARGET_CASE, 0);
        scores.put(TARGET_DEFECT, 0);
        scores.put(TARGET_DEMAND, 0);
        scores.put(TARGET_DOC, 0);
        for (String h : headers) {
            String hi = Texts.trimToNull(h);
            if (hi == null) {
                continue;
            }
            for (String t : scores.keySet()) {
                Match m = bestField(hi, t, false);
                if (m != null) {
                    int w = weight(t, m.field);
                    scores.put(t, scores.get(t) + scaledWeight(w, m.score));
                } else if (TARGET_DOC.equals(t) && weakContentField(hi) != null) {
                    scores.put(t, scores.get(t) + 15);
                }
            }
        }
        return scores;
    }

    /**
     * 把字段权重按表头与别名的匹配档位缩放：精确命中最可信，包含匹配（如「需求类型」包含「类型」）打折，
     * 避免某个目标靠泛化别名 contain 命中压过真正对口的表头。
     */
    private static int scaledWeight(int base, int matchScore) {
        if (matchScore >= 100) {
            return base * 10;
        }
        if (matchScore >= 86) {
            return base * 8;
        }
        return base * 5;
    }

    /** 不同字段对目标的区分度（整数，2 = 基础字段 1 分） */
    private static int weight(String target, String field) {
        int base;
        if ("title".equals(field)) {
            base = 2;
        } else if ("priority".equals(field)) {
            base = 1;
        } else if ("module".equals(field)) {
            base = 1;
        } else if ("owner".equals(field)) {
            base = TARGET_DOC.equals(target) ? 1 : 2;
        } else if ("description".equals(field)) {
            base = 2;
        } else if ("dueDate".equals(field)) {
            base = 2;
        } else if (TARGET_CASE.equals(target)) {
            if ("precondition".equals(field)) base = 6;
            else if ("testData".equals(field)) base = 4;
            else if ("steps".equals(field)) base = 8;
            else if ("expected".equals(field)) base = 8;
            else if ("caseType".equals(field)) base = 4;
            else if ("stage".equals(field)) base = 4;
            else base = 1;
        } else if (TARGET_DEFECT.equals(target)) {
            if ("severity".equals(field)) base = 8;
            else if ("environment".equals(field)) base = 6;
            else if ("reproduceSteps".equals(field)) base = 8;
            else if ("foundVersion".equals(field)) base = 4;
            else if ("regressionStatus".equals(field)) base = 4;
            else if ("tags".equals(field)) base = 1;
            else base = 1;
        } else if (TARGET_DEMAND.equals(target)) {
            if ("itemKind".equals(field)) base = 8;
            else if ("source".equals(field)) base = 6;
            else if ("expectDate".equals(field)) base = 6;
            else if ("acceptText".equals(field)) base = 8;
            else base = 1;
        } else if (TARGET_DOC.equals(target)) {
            if ("content".equals(field)) base = 8;
            else if ("docType".equals(field)) base = 8;
            else base = 1;
        } else {
            base = 1;
        }
        return base;
    }

    /** 从用户文本里识别显式目标：动作指令优先，其次唯一关键字；多个目标且无动作时返回 null */
    static String explicitTarget(String text) {
        String s = text == null ? "" : text.replaceAll("\\s+", "");
        if (s.isEmpty()) {
            return null;
        }
        Pattern action = Pattern.compile(
                "(?:导入|转成|转为|转换成|转换|变成|变为|变更成|整理成|整理为|整理|生成|创建|新建|做成|写成|录成|录为|录入|落库|归入|归到|放到|写入|存为|存成|建|提|报|登记|记|转)"
                        + "(?:到|为|成|进|入)?[^，。；,.;\\n]{0,12}?"
                        + "(测试用例|用例|缺陷|bug|问题单|故障单|故障|需求文档|需求池|知识库|文档库|需求|文档|资料)",
                Pattern.CASE_INSENSITIVE);
        Matcher m = action.matcher(s);
        String last = null;
        while (m.find()) {
            String k = targetOfKeyword(m.group(1));
            if (k != null) {
                last = k;
            }
        }
        if (last != null) {
            return last;
        }
        Set<String> hit = new LinkedHashSet<String>();
        boolean docWord = s.contains("需求文档");
        if (s.contains("测试用例") || s.contains("用例")) {
            hit.add(TARGET_CASE);
        }
        if (s.toLowerCase(Locale.ROOT).contains("bug") || s.contains("缺陷") || s.contains("问题单")
                || s.contains("故障")) {
            hit.add(TARGET_DEFECT);
        }
        if (s.contains("需求池") || (s.contains("需求") && !docWord)) {
            hit.add(TARGET_DEMAND);
        }
        if (docWord || s.contains("文档") || s.contains("知识库") || s.contains("资料")) {
            hit.add(TARGET_DOC);
        }
        return hit.size() == 1 ? hit.iterator().next() : null;
    }

    private static String targetOfKeyword(String kw) {
        if (kw == null) {
            return null;
        }
        if ("测试用例".equals(kw) || "用例".equals(kw)) {
            return TARGET_CASE;
        }
        if ("缺陷".equals(kw) || "bug".equalsIgnoreCase(kw) || "问题单".equals(kw)
                || "故障单".equals(kw) || "故障".equals(kw)) {
            return TARGET_DEFECT;
        }
        if ("需求".equals(kw) || "需求池".equals(kw)) {
            return TARGET_DEMAND;
        }
        if ("需求文档".equals(kw) || "文档".equals(kw) || "知识库".equals(kw) || "文档库".equals(kw)
                || "资料".equals(kw)) {
            return TARGET_DOC;
        }
        return null;
    }

    public static String targetLabel(String target) {
        if (TARGET_CASE.equals(target)) {
            return "测试用例";
        }
        if (TARGET_DEFECT.equals(target)) {
            return "缺陷";
        }
        if (TARGET_DEMAND.equals(target)) {
            return "需求";
        }
        if (TARGET_DOC.equals(target)) {
            return "文档";
        }
        return "记录";
    }

    /* ==================== 列映射与提示 ==================== */

    private static void applyMappingAndWarnings(Analysis a, String text) {
        Map<String, Integer> cols = mapColumns(a.headers, a.target);
        List<String> overrideWarnings = new ArrayList<String>();
        Map<String, Integer> overrides = parseOverrides(text, a.headers, a.target, overrideWarnings);
        for (Map.Entry<String, Integer> en : overrides.entrySet()) {
            if (en.getValue() != null) {
                cols.put(en.getKey(), en.getValue());
            }
        }
        a.cols = sortByColumn(cols);
        for (String w : overrideWarnings) {
            addWarning(a.warnings, w);
        }
        computeIgnored(a);
        if (!a.ignoredColumns.isEmpty()) {
            StringBuilder sb = new StringBuilder("以下列未映射，不会导入：");
            int shown = 0;
            for (String c : a.ignoredColumns) {
                if (shown >= 12) {
                    sb.append(" 等");
                    break;
                }
                if (shown > 0) {
                    sb.append("、");
                }
                sb.append(c);
                shown++;
            }
            sb.append("。如需指定用途可回复如「第2列作为标题」或「标题用第3列」");
            addWarning(a.warnings, sb.toString());
        }
        if (!a.cols.containsKey("title")) {
            boolean fallback = TARGET_DOC.equals(a.target)
                    ? a.cols.containsKey("content") : a.cols.containsKey("description");
            if (fallback) {
                addWarning(a.warnings, TARGET_DOC.equals(a.target)
                        ? "未识别到标题列，将从每行正文首行提取标题"
                        : "未识别到标题列，将从每行描述首行提取标题");
            }
            a.needsTitleColumn = !fallback;
        } else {
            a.needsTitleColumn = false;
        }
        if (TARGET_DEFECT.equals(a.target)) {
            if (!a.cols.containsKey("severity")) {
                addWarning(a.warnings, "未识别到严重度列，导入时默认按「一般」（major）填写");
            }
            if (!a.cols.containsKey("priority")) {
                addWarning(a.warnings, "未识别到优先级列，导入时默认按 P2 填写");
            }
        } else if (TARGET_DEMAND.equals(a.target)) {
            if (!a.cols.containsKey("priority")) {
                addWarning(a.warnings, "未识别到优先级列，导入时默认按 P2 填写");
            }
            if (!a.cols.containsKey("itemKind")) {
                addWarning(a.warnings, "未识别到需求类型列，导入时默认按「新功能」填写");
            }
        } else if (TARGET_DOC.equals(a.target)) {
            if (!a.cols.containsKey("content")) {
                addWarning(a.warnings, "未识别到正文列，将用其它未映射列拼接文档正文");
            }
        }
    }

    private static Map<String, Integer> sortByColumn(Map<String, Integer> cols) {
        List<Map.Entry<String, Integer>> list = new ArrayList<Map.Entry<String, Integer>>(cols.entrySet());
        Collections.sort(list, new Comparator<Map.Entry<String, Integer>>() {
            @Override
            public int compare(Map.Entry<String, Integer> a, Map.Entry<String, Integer> b) {
                return a.getValue() == null ? 0 : a.getValue().compareTo(b.getValue() == null ? 0 : b.getValue());
            }
        });
        Map<String, Integer> out = new LinkedHashMap<String, Integer>();
        for (Map.Entry<String, Integer> en : list) {
            out.put(en.getKey(), en.getValue());
        }
        return out;
    }

    private static Map<String, Integer> mapColumns(List<String> headers, String target) {
        Map<String, Integer> out = new HashMap<String, Integer>();
        Set<String> usedCols = new HashSet<String>();
        Set<String> sup = SUPPORTED.get(target);
        /* 每列先找最佳字段，再按字段选分数最高的列（同分保留靠前的列） */
        List<String> fields = new ArrayList<String>();
        List<Integer> fieldScores = new ArrayList<Integer>();
        List<Integer> fieldCols = new ArrayList<Integer>();
        int width = Math.min(headers.size(), MAX_COL_WIDTH);
        for (int c = 0; c < width; c++) {
            String h = Texts.trimToNull(headers.get(c));
            if (h == null) {
                continue;
            }
            Match m = bestField(h, target, true);
            String field = m == null ? null : m.field;
            if (field == null && TARGET_DOC.equals(target)) {
                field = weakContentField(h);
            }
            if (field == null || sup == null || !sup.contains(field)) {
                continue;
            }
            int score = m == null ? 70 : m.score;
            int idx = fields.indexOf(field);
            if (idx < 0) {
                fields.add(field);
                fieldScores.add(score);
                fieldCols.add(c);
            } else if (score > fieldScores.get(idx)) {
                fieldScores.set(idx, score);
                fieldCols.set(idx, c);
            }
            usedCols.add(String.valueOf(c));
        }
        for (int i = 0; i < fields.size(); i++) {
            out.put(fields.get(i), fieldCols.get(i));
        }
        return out;
    }

    private static void computeIgnored(Analysis a) {
        if (!a.headerFound) {
            return;
        }
        Set<Integer> used = new HashSet<Integer>(a.cols.values());
        LinkedHashSet<String> ignored = new LinkedHashSet<String>();
        for (int c = 0; c < a.headers.size(); c++) {
            if (used.contains(c)) {
                continue;
            }
            String h = Texts.trimToNull(a.headers.get(c));
            if (h == null || h.matches("^第\\d+列$") || isIdLike(h)) {
                continue;
            }
            ignored.add(h);
        }
        a.ignoredColumns = new ArrayList<String>(ignored);
    }

    private static boolean isIdLike(String header) {
        String h = normHeader(header);
        if (h.isEmpty()) {
            return true;
        }
        if (h.matches("^(序号|编号|行号|序号列|编号列|id|no|#|index|编号/序号)$")) {
            return true;
        }
        return h.matches(".*(编号|序号|id|no|#)$");
    }

    /* ==================== 用户列覆盖解析 ==================== */

    private static Map<String, List<String>> overrideNames(String target) {
        Map<String, List<String>> m = new LinkedHashMap<String, List<String>>();
        List<Alias> list = ALIASES.get(target);
        Set<String> sup = SUPPORTED.get(target);
        if (list == null || sup == null) {
            return m;
        }
        for (Alias a : list) {
            if (!sup.contains(a.field)) {
                continue;
            }
            List<String> names = m.get(a.field);
            if (names == null) {
                names = new ArrayList<String>();
                m.put(a.field, names);
            }
            if (!names.contains(a.raw)) {
                names.add(a.raw);
            }
        }
        return m;
    }

    private static String alternation(List<String> values) {
        List<String> copy = new ArrayList<String>();
        for (String v : values) {
            if (v != null && !v.trim().isEmpty() && !copy.contains(v.trim())) {
                copy.add(v.trim());
            }
        }
        Collections.sort(copy, new Comparator<String>() {
            @Override
            public int compare(String a, String b) {
                return b.length() - a.length();
            }
        });
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < copy.size(); i++) {
            if (i > 0) {
                sb.append("|");
            }
            sb.append(Pattern.quote(copy.get(i)));
        }
        return sb.toString();
    }

    private static String headerAlternation(List<String> headers) {
        List<String> copy = new ArrayList<String>();
        for (String h : headers) {
            String t = Texts.trimToNull(h);
            if (t != null && !copy.contains(t)) {
                copy.add(t);
            }
        }
        Collections.sort(copy, new Comparator<String>() {
            @Override
            public int compare(String a, String b) {
                return b.length() - a.length();
            }
        });
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < copy.size(); i++) {
            if (i > 0) {
                sb.append("|");
            }
            sb.append(Pattern.quote(copy.get(i)));
        }
        return sb.toString();
    }

    /**
     * 从对话文本中解析列映射覆盖，支持：
     * 「第2列作为标题 / 第2列是标题 / 标题用第2列 / 标题取第2列 / 标题=事项 / 「事项」列作为标题 / 事项作为标题」。
     * 同一字段出现多次时以文本中更靠后的为准（后面的回答覆盖前面的）。
     */
    static Map<String, Integer> parseOverrides(String text, List<String> headers, String target,
                                               List<String> warnings) {
        Map<String, Integer> out = new LinkedHashMap<String, Integer>();
        String s = text == null ? "" : text;
        if (s.trim().isEmpty() || headers == null || headers.isEmpty()) {
            return out;
        }
        int headerCount = headers.size();
        String hdrAlt = headerAlternation(headers);
        Map<String, int[]> best = new HashMap<String, int[]>();
        for (Map.Entry<String, List<String>> en : overrideNames(target).entrySet()) {
            String field = en.getKey();
            String namesAlt = alternation(en.getValue());
            if (namesAlt.isEmpty()) {
                continue;
            }
            int flags = Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE;
            Pattern[] colFirst = {
                    Pattern.compile("(?:用|取|选|把)?\\s*(?:第\\s*)?(\\d+)\\s*列\\s*(?:作为|当作|当|是|为|=|:|：)\\s*(?:"
                            + namesAlt + ")", flags),
                    Pattern.compile("(?:" + namesAlt + ")\\s*列?\\s*(?:用|取|选|采用|使用|作为|是|为|=|:|：)\\s*(?:第\\s*)?(\\d+)\\s*列", flags)
            };
            for (Pattern p : colFirst) {
                Matcher m = p.matcher(s);
                while (m.find()) {
                    int col;
                    try {
                        col = Integer.parseInt(m.group(1).trim()) - 1;
                    } catch (NumberFormatException ex) {
                        continue;
                    }
                    if (col < 0 || col >= headerCount) {
                        addWarning(warnings, "指定的第 " + (col + 1) + " 列不存在（当前表头共 " + headerCount + " 列），已忽略");
                        continue;
                    }
                    keepLater(best, field, m.end(), col);
                }
            }
            if (!hdrAlt.isEmpty()) {
                Pattern[] headerBased = {
                        Pattern.compile("(?:" + namesAlt + ")\\s*列?\\s*(?:用|取|选|采用|使用|作为|是|为|=|:|：)\\s*[「『“\\\"']?("
                                + hdrAlt + ")[」』”\\\"']?\\s*列?", flags),
                        Pattern.compile("[「『“\\\"']?(" + hdrAlt + ")[」』”\\\"']?\\s*列?\\s*(?:作为|当作|当|是|为|=|:|：)\\s*(?:"
                                + namesAlt + ")", flags)
                };
                for (Pattern p : headerBased) {
                    Matcher m = p.matcher(s);
                    while (m.find()) {
                        String hn = m.group(1);
                        int col = indexOfHeader(headers, hn);
                        if (col < 0) {
                            continue;
                        }
                        keepLater(best, field, m.end(), col);
                    }
                }
            }
        }
        for (Map.Entry<String, int[]> en : best.entrySet()) {
            out.put(en.getKey(), en.getValue()[1]);
        }
        return out;
    }

    private static void keepLater(Map<String, int[]> best, String field, int end, int col) {
        int[] cur = best.get(field);
        if (cur == null || end >= cur[0]) {
            best.put(field, new int[]{end, col});
        }
    }

    private static int indexOfHeader(List<String> headers, String name) {
        if (name == null) {
            return -1;
        }
        String target = normHeader(name);
        for (int i = 0; i < headers.size(); i++) {
            String h = headers.get(i);
            if (h != null && (h.trim().equals(name.trim()) || normHeader(h).equals(target))) {
                return i;
            }
        }
        return -1;
    }

    /* ==================== 生成草稿 ==================== */

    /**
     * 根据分析结果把行转成草稿条目。调用前应确保目标已确定且标题列可用（或可回退），
     * 否则由助手先追问。返回结果里的 reqId 由调用方补齐。
     */
    public AiTableImportResponse buildDrafts(Analysis a, String reqId, String fileName, String ext) {
        if (a == null || a.target == null) {
            throw AppException.badRequest("还没有确定要导入成什么，请先说明目标");
        }
        if (TARGET_CASE.equals(a.target)) {
            throw AppException.badRequest("测试用例请走用例导入通道");
        }
        AiTableImportResponse res = new AiTableImportResponse();
        res.setReqId(Texts.trimToNull(reqId));
        res.setTarget(a.target);
        res.setFileName(Texts.trimToNull(fileName) == null ? "上传文件" : Texts.cut(fileName.trim(), 120));
        res.setHeaderRow(a.getHeaderRowNumber());
        res.setHeaders(new ArrayList<String>(a.headers));
        res.setWarnings(new ArrayList<String>(a.warnings));
        res.setIgnoredColumns(new ArrayList<String>(a.ignoredColumns));
        for (Map.Entry<String, Integer> en : a.cols.entrySet()) {
            res.getMapping().put(en.getKey(), a.headerLabel(en.getValue()));
        }

        int dataStart = a.dataStart;
        int totalRows = 0;
        int skippedRows = 0;
        int derivedTitles = 0;
        int defaultSeverity = 0;
        int defaultPriority = 0;
        int badDates = 0;
        int composedDocs = 0;
        int titleDerivedFromFile = 0;
        boolean truncated = false;
        int titleMax = titleMax(a.target);
        List<String> warnings = res.getWarnings();
        for (int i = dataStart; i < a.rows.size(); i++) {
            List<String> r = a.rows.get(i);
            if (blankRow(r)) {
                continue;
            }
            int rowNo = i + 1;
            totalRows++;
            if (res.getItems().size() >= MAX_ITEMS) {
                truncated = true;
                addWarning(warnings, "表格超过 " + MAX_ITEMS + " 行上限，仅保留前 " + MAX_ITEMS
                        + " 条，其余请拆分文件后分批导入");
                break;
            }
            try {
                String title = cellAt(r, a.cols, "title");
                String description = cellAt(r, a.cols, "description");
                String content = cellAt(r, a.cols, "content");
                if (!TARGET_DOC.equals(a.target) && title == null) {
                    title = firstLineTitle(description, titleMax);
                    if (title != null) {
                        derivedTitles++;
                    }
                } else if (TARGET_DOC.equals(a.target) && title == null) {
                    title = firstLineTitle(content != null ? content : description, titleMax);
                    if (title != null) {
                        derivedTitles++;
                    }
                }
                if (TARGET_DOC.equals(a.target) && Texts.trimToNull(content) == null) {
                    String fallback = Texts.trimToNull(description);
                    if (fallback == null) {
                        fallback = composeDocContent(a, r);
                    }
                    if (fallback != null) {
                        content = fallback;
                        composedDocs++;
                    }
                }
                if (Texts.trimToNull(title) == null) {
                    if (TARGET_DOC.equals(a.target)) {
                        String base = baseName(res.getFileName());
                        if (base != null) {
                            title = Texts.cut(totalRows > 1 ? base + "（第" + totalRows + "条）" : base, titleMax);
                            titleDerivedFromFile++;
                        }
                    }
                }
                if (Texts.trimToNull(title) == null) {
                    skippedRows++;
                    if (skippedRows <= 5) {
                        addWarning(warnings, "第 " + rowNo + " 行缺少标题且没有可提取标题的描述/正文，已跳过");
                    }
                    continue;
                }
                AiImportItem item = new AiImportItem();
                item.setTitle(Texts.cut(title.trim(), titleMax));
                item.setSourceRow(rowNo);
                item.setDraftIndex(res.getItems().size());
                item.setModule(cut(Texts.trimToNull(cellAt(r, a.cols, "module")), 50));
                if (TARGET_DEFECT.equals(a.target)) {
                    item.setDescription(cutLong(description, MAX_TEXT, warnings, "缺陷描述超过 2 万字，已截断"));
                    String sevRaw = cellAt(r, a.cols, "severity");
                    String sev = normalizeSeverity(sevRaw);
                    if (sev == null) {
                        sev = "major";
                        if (a.cols.containsKey("severity") && Texts.trimToNull(sevRaw) != null) {
                            defaultSeverity++;
                        }
                    }
                    item.setSeverity(sev);
                    String priRaw = cellAt(r, a.cols, "priority");
                    String pri = normalizePriority(priRaw);
                    if (pri == null) {
                        pri = "P2";
                        if (Texts.trimToNull(priRaw) != null) {
                            defaultPriority++;
                        }
                    }
                    item.setPriority(pri);
                    item.setEnvironment(cut(Texts.trimToNull(cellAt(r, a.cols, "environment")), 120));
                    item.setReproduceSteps(cut(Texts.trimToNull(cellAt(r, a.cols, "reproduceSteps")), 2000));
                    item.setOwner(cut(Texts.trimToNull(cellAt(r, a.cols, "owner")), 32));
                    String dueRaw = cellAt(r, a.cols, "dueDate");
                    if (Texts.trimToNull(dueRaw) != null) {
                        String d = formatDate(dueRaw);
                        if (d == null) {
                            badDates++;
                        } else {
                            item.setDueDate(d);
                        }
                    }
                } else if (TARGET_DEMAND.equals(a.target)) {
                    item.setDescription(cutLong(description != null ? description : content, MAX_TEXT, warnings,
                            "需求描述超过 2 万字，已截断"));
                    String priRaw = cellAt(r, a.cols, "priority");
                    String pri = normalizePriority(priRaw);
                    if (pri == null) {
                        pri = "P2";
                        if (Texts.trimToNull(priRaw) != null) {
                            defaultPriority++;
                        }
                    }
                    item.setPriority(pri);
                    item.setItemKind(itemKindOf(cellAt(r, a.cols, "itemKind")));
                    item.setSource(cut(Texts.trimToNull(cellAt(r, a.cols, "source")), 40));
                    item.setAcceptText(cut(Texts.trimToNull(cellAt(r, a.cols, "acceptText")), 2000));
                    String expRaw = cellAt(r, a.cols, "expectDate");
                    if (Texts.trimToNull(expRaw) != null) {
                        String d = formatDate(expRaw);
                        if (d == null) {
                            badDates++;
                        } else {
                            item.setExpectDate(d);
                        }
                    }
                } else if (TARGET_DOC.equals(a.target)) {
                    item.setContent(cutLong(content == null ? "" : content, MAX_TEXT, warnings,
                            "文档正文超过 2 万字，已截断"));
                    item.setDocType(docTypeOf(cellAt(r, a.cols, "docType")));
                    item.setOwner(cut(Texts.trimToNull(cellAt(r, a.cols, "owner")), 32));
                }
                res.getItems().add(item);
            } catch (AppException ex) {
                skippedRows++;
                if (skippedRows <= 5) {
                    addWarning(warnings, "第 " + rowNo + " 行：" + ex.getMessage());
                }
            }
        }
        res.setTotalRows(totalRows);
        res.setSkippedRows(skippedRows);
        res.setTruncated(truncated);
        if (skippedRows > 0) {
            addWarning(warnings, "共跳过 " + skippedRows + " 行（缺少标题或无法整理）");
        }
        if (derivedTitles > 0) {
            addWarning(warnings, "有 " + derivedTitles + " 行未填标题，已自动从首行描述/正文提取");
        }
        if (titleDerivedFromFile > 0) {
            addWarning(warnings, "有 " + titleDerivedFromFile + " 行标题为空，已按文件名生成，请确认是否需要修改");
        }
        if (composedDocs > 0) {
            addWarning(warnings, "有 " + composedDocs + " 行没有正文列，已用其它列拼接成正文");
        }
        if (defaultSeverity > 0) {
            addWarning(warnings, "有 " + defaultSeverity + " 行严重度无法识别，已按「一般」（major）处理");
        }
        if (defaultPriority > 0) {
            addWarning(warnings, "有 " + defaultPriority + " 行优先级无法识别，已按 P2 处理");
        }
        if (badDates > 0) {
            addWarning(warnings, "有 " + badDates + " 行日期格式无法识别，已留空，请在确认台补全");
        }
        if (res.getItems().isEmpty()) {
            addWarning(warnings, "没有从表格里识别出可导入的条目，请确认数据行有内容"
                    + (a.cols.isEmpty() ? "，并指定标题列（如「第1列作为标题」）" : ""));
        }
        return res;
    }

    private static String composeDocContent(Analysis a, List<String> row) {
        Set<Integer> used = new HashSet<Integer>(a.cols.values());
        StringBuilder sb = new StringBuilder();
        for (int c = 0; c < a.headers.size(); c++) {
            if (used.contains(c)) {
                continue;
            }
            String header = Texts.trimToNull(a.headers.get(c));
            if (header == null || header.matches("^第\\d+列$") || isIdLike(header)) {
                continue;
            }
            String val = c < row.size() ? Texts.trimToNull(row.get(c)) : null;
            if (val == null) {
                continue;
            }
            if (sb.length() > 0) {
                sb.append("\n\n");
            }
            sb.append("**").append(header).append("**：").append(val);
        }
        String s = Texts.trimToNull(sb.toString());
        return s == null ? null : Texts.cut(s, MAX_TEXT);
    }

    private static int titleMax(String target) {
        if (TARGET_DEFECT.equals(target)) {
            return 60;
        }
        if (TARGET_DEMAND.equals(target)) {
            return 80;
        }
        return 100;
    }

    private static String baseName(String fileName) {
        String n = Texts.trimToNull(fileName);
        if (n == null) {
            return null;
        }
        int slash = Math.max(n.lastIndexOf('/'), n.lastIndexOf('\\'));
        if (slash >= 0 && slash < n.length() - 1) {
            n = n.substring(slash + 1);
        }
        int dot = n.lastIndexOf('.');
        if (dot > 0) {
            n = n.substring(0, dot);
        }
        n = n.trim();
        return n.isEmpty() ? null : Texts.cut(n, 80);
    }

    private static String firstLineTitle(String raw, int max) {
        if (raw == null) {
            return null;
        }
        String[] lines = raw.split("\\r?\\n");
        for (String line : lines) {
            String s = line.trim();
            s = s.replaceFirst("^#{1,6}\\s*", "");
            s = s.replaceFirst("^(?:[-*+•]|\\d+[.、)）]|[（(]\\d+[)）])\\s*", "");
            s = s.replaceFirst("^\\*\\*(.*)\\*\\*$", "$1");
            s = s.trim();
            if (!s.isEmpty()) {
                return Texts.cut(s, max);
            }
        }
        return null;
    }

    private static String cellAt(List<String> row, Map<String, Integer> cols, String field) {
        if (cols == null || !cols.containsKey(field) || row == null) {
            return null;
        }
        int col = cols.get(field);
        if (col < 0 || col >= row.size()) {
            return null;
        }
        String v = Texts.trimToNull(row.get(col));
        if (v == null) {
            return null;
        }
        return v.replace("\r\n", "\n").replace('\r', '\n');
    }

    private static String cut(String value, int max) {
        String s = Texts.trimToNull(value);
        return s == null ? null : Texts.cut(s, max);
    }

    private static String cutLong(String value, int max, List<String> warnings, String message) {
        String s = Texts.trimToNull(value);
        if (s == null) {
            return null;
        }
        if (s.length() > max) {
            addWarning(warnings, message);
            return Texts.cut(s, max);
        }
        return s;
    }

    private static boolean blankRow(List<String> row) {
        if (row == null) {
            return true;
        }
        for (String c : row) {
            if (c != null && !c.trim().isEmpty()) {
                return false;
            }
        }
        return true;
    }

    private static void addWarning(List<String> warnings, String message) {
        if (warnings == null || message == null) {
            return;
        }
        if (warnings.contains(message) || warnings.size() >= MAX_WARNINGS) {
            return;
        }
        warnings.add(message);
    }

    /* ==================== 落库 ==================== */

    /**
     * 把确认台选中的条目逐条创建。不做外层事务：单条失败不影响其余，
     * 权限、编号、通知与审计全部沿用各自领域服务。
     */
    public AiApplyResult apply(String userId, String workspaceId, String reqId, String target,
                               List<AiImportItem> items) {
        String rid = Texts.trimToNull(reqId);
        if (rid == null) {
            throw AppException.badRequest("请选择所属项目");
        }
        if (!TARGET_DEFECT.equals(target) && !TARGET_DEMAND.equals(target) && !TARGET_DOC.equals(target)) {
            throw AppException.badRequest("导入目标不合法");
        }
        if (items == null || items.isEmpty()) {
            throw AppException.badRequest("没有选中的条目");
        }
        Map<String, String> catByName = null;
        if ((TARGET_DEFECT.equals(target) || TARGET_DEMAND.equals(target)) && categoryMapper != null) {
            catByName = new HashMap<String, String>();
            List<Category> cats = categoryMapper.selectByProject(workspaceId, rid);
            if (cats != null) {
                for (Category c : cats) {
                    if (c != null && c.getId() != null && c.getName() != null) {
                        String key = c.getName().trim().toLowerCase(Locale.ROOT);
                        if (!catByName.containsKey(key)) {
                            catByName.put(key, c.getId());
                        }
                    }
                }
            }
        }
        AiApplyResult out = new AiApplyResult();
        for (AiImportItem it : items) {
            if (it == null) {
                continue;
            }
            String title = Texts.trimToNull(it.getTitle());
            if (title == null) {
                out.getFailed().add(new AiApplyResult.Item("（未命名）", "标题为空"));
                continue;
            }
            try {
                if (TARGET_DEFECT.equals(target)) {
                    createDefect(userId, workspaceId, rid, it, title, catByName);
                } else if (TARGET_DEMAND.equals(target)) {
                    createDemand(userId, workspaceId, rid, it, title, catByName);
                } else {
                    createDoc(userId, workspaceId, rid, it, title);
                }
                out.setCreated(out.getCreated() + 1);
            } catch (Exception e) {
                String msg = Texts.trimToNull(e.getMessage()) == null ? "创建失败" : e.getMessage();
                out.getFailed().add(new AiApplyResult.Item(Texts.cut(title, 80), msg));
            }
        }
        return out;
    }

    private void createDefect(String userId, String workspaceId, String reqId, AiImportItem it,
                              String rawTitle, Map<String, String> catByName) {
        TaskSaveRequest save = new TaskSaveRequest();
        save.setReqId(reqId);
        save.setTitle(Texts.cut(rawTitle, 60));
        String desc = Texts.trimToNull(it.getDescription());
        String categoryId = matchCategory(catByName, it.getModule());
        if (categoryId == null && Texts.trimToNull(it.getModule()) != null) {
            desc = withModuleNote(desc, it.getModule(), 5000);
        } else {
            desc = Texts.cut(desc, 5000);
        }
        save.setDescription(desc);
        save.setPriority(normalizePriority(it.getPriority()) == null ? "P2" : normalizePriority(it.getPriority()));
        save.setItemType("bug");
        save.setSeverity(normalizeSeverity(it.getSeverity()) == null ? "major" : normalizeSeverity(it.getSeverity()));
        save.setEnvironment(cut(it.getEnvironment(), 120));
        save.setReproduceSteps(cut(it.getReproduceSteps(), 2000));
        save.setOwner(cut(it.getOwner(), 32));
        String due = formatDate(it.getDueDate());
        if (due != null) {
            save.setDueDate(LocalDate.parse(due));
        }
        save.setCategoryId(categoryId);
        save.setBoardColumn("backlog");
        save.setProgress(0);
        taskCommandService.create(userId, workspaceId, save);
    }

    private void createDemand(String userId, String workspaceId, String reqId, AiImportItem it,
                              String rawTitle, Map<String, String> catByName) {
        DemandSaveRequest save = new DemandSaveRequest();
        save.setReqId(reqId);
        save.setTitle(Texts.cut(rawTitle, 80));
        String desc = Texts.trimToNull(it.getDescription());
        String categoryId = matchCategory(catByName, it.getModule());
        if (categoryId == null && Texts.trimToNull(it.getModule()) != null) {
            desc = withModuleNote(desc, it.getModule(), 20000);
        } else {
            desc = Texts.cut(desc, 20000);
        }
        save.setDescription(desc);
        save.setPriority(normalizePriority(it.getPriority()) == null ? "P2" : normalizePriority(it.getPriority()));
        save.setItemKind(itemKindOf(it.getItemKind()));
        save.setSource(cut(it.getSource(), 40));
        save.setAcceptText(cut(it.getAcceptText(), 2000));
        String exp = formatDate(it.getExpectDate());
        if (exp != null) {
            save.setExpectDate(LocalDate.parse(exp));
        }
        save.setCategoryId(categoryId);
        demandService.create(userId, workspaceId, save);
    }

    private void createDoc(String userId, String workspaceId, String reqId, AiImportItem it, String rawTitle) {
        ReqDocSaveRequest save = new ReqDocSaveRequest();
        save.setReqId(reqId);
        save.setTitle(Texts.cut(rawTitle, 100));
        String content = Texts.trimToNull(it.getContent());
        if (content == null) {
            content = Texts.trimToNull(it.getDescription());
        }
        save.setContent(content == null ? "" : Texts.cut(content, 100000));
        save.setDocType(docTypeOf(it.getDocType()));
        save.setFormat("markdown");
        save.setStatus("draft");
        save.setVisibility("team");
        save.setSourceKind("import_file");
        save.setOwner(cut(it.getOwner(), 32));
        requirementDocService.create(userId, workspaceId, save);
    }

    private static String matchCategory(Map<String, String> catByName, String module) {
        String m = Texts.trimToNull(module);
        if (m == null || catByName == null) {
            return null;
        }
        return catByName.get(m.toLowerCase(Locale.ROOT));
    }

    /** 未匹配到项目分类时把模块名附在描述末尾；先给附注留位置，避免长描述把模块名截掉 */
    private static String withModuleNote(String desc, String module, int max) {
        String m = Texts.trimToNull(module);
        if (m == null) {
            return Texts.cut(desc, max);
        }
        String note = "所属模块：" + m;
        if (desc == null) {
            return Texts.cut(note, max);
        }
        int room = max - note.length() - 2;
        String head = room > 0 ? Texts.cut(desc, room) : null;
        if (head == null) {
            return Texts.cut(note, max);
        }
        return Texts.cut(head + "\n\n" + note, max);
    }

    /* ==================== 归一化 ==================== */

    static String normalizePriority(String raw) {
        String cn = raw == null ? "" : raw.trim();
        String v = cn.toUpperCase(Locale.ROOT);
        if ("P0".equals(v) || "紧急".equals(cn) || "特急".equals(cn) || "最高".equals(cn) || "URGENT".equals(v)) {
            return "P0";
        }
        if ("P1".equals(v) || "高".equals(cn) || "高优".equals(cn) || "HIGH".equals(v) || "H".equals(v)) {
            return "P1";
        }
        if ("P2".equals(v) || "中".equals(cn) || "普通".equals(cn) || "常规".equals(cn)
                || "MEDIUM".equals(v) || "NORMAL".equals(v) || "M".equals(v)) {
            return "P2";
        }
        if ("P3".equals(v) || "低".equals(cn) || "低优".equals(cn) || "LOW".equals(v) || "L".equals(v)) {
            return "P3";
        }
        return null;
    }

    static String normalizeSeverity(String raw) {
        String cn = raw == null ? "" : raw.trim();
        String v = cn.toLowerCase(Locale.ROOT);
        if ("blocker".equals(v) || "critical".equals(v) || "major".equals(v) || "minor".equals(v)) {
            return v;
        }
        if ("致命".equals(cn) || "阻断".equals(cn) || "崩溃".equals(cn) || "P0".equalsIgnoreCase(cn)) {
            return "blocker";
        }
        if ("严重".equals(cn) || "高".equals(cn) || "紧急".equals(cn) || "P1".equalsIgnoreCase(cn)) {
            return "critical";
        }
        if ("一般".equals(cn) || "中".equals(cn) || "普通".equals(cn) || "P2".equalsIgnoreCase(cn)) {
            return "major";
        }
        if ("轻微".equals(cn) || "低".equals(cn) || "提示".equals(cn) || "P3".equalsIgnoreCase(cn)) {
            return "minor";
        }
        return null;
    }

    /** 需求类型：内置四项归一，其余按自定义候选保留（截 16 字，与 DemandSaveRequest 一致） */
    static String itemKindOf(String raw) {
        String cn = raw == null ? "" : raw.trim();
        if (cn.isEmpty()) {
            return "新功能";
        }
        String lower = cn.toLowerCase(Locale.ROOT);
        if ("新功能".equals(cn) || "功能".equals(cn) || "新特性".equals(cn)
                || "requirement".equals(lower) || "feature".equals(lower) || "story".equals(lower)) {
            return "新功能";
        }
        if ("体验优化".equals(cn) || "优化".equals(cn) || "体验".equals(cn)
                || "optimization".equals(lower) || "ui".equals(lower)) {
            return "体验优化";
        }
        if ("缺陷".equals(cn) || "问题".equals(cn) || "bug".equals(lower) || "defect".equals(lower)) {
            return "缺陷";
        }
        if ("其他".equals(cn) || "other".equals(lower) || "其它".equals(cn)) {
            return "其他";
        }
        return Texts.cut(cn, 16);
    }

    static String docTypeOf(String raw) {
        String cn = raw == null ? "" : raw.trim();
        if (cn.isEmpty()) {
            return "other";
        }
        String lower = cn.toLowerCase(Locale.ROOT);
        if ("requirement".equals(lower) || "需求".equals(cn) || "需求文档".equals(cn)
                || "需求说明".equals(cn) || "prd".equals(lower)) {
            return "requirement";
        }
        if ("technical".equals(lower) || "技术".equals(cn) || "技术方案".equals(cn)
                || "设计".equals(cn) || "设计文档".equals(cn) || "架构".equals(cn)) {
            return "technical";
        }
        if ("acceptance".equals(lower) || "验收".equals(cn) || "测试验收".equals(cn)
                || "测试文档".equals(cn) || "测试".equals(cn)) {
            return "acceptance";
        }
        if ("other".equals(lower) || "其他".equals(cn) || "其它".equals(cn)) {
            return "other";
        }
        return Texts.cut(cn, 16);
    }

    private static final DateTimeFormatter[] DATE_FORMATS = {
            DateTimeFormatter.ISO_LOCAL_DATE,
            DateTimeFormatter.ofPattern("yyyy/M/d"),
            DateTimeFormatter.ofPattern("yyyy.M.d"),
            DateTimeFormatter.ofPattern("yyyy年M月d日"),
            DateTimeFormatter.ofPattern("yyyyMMdd"),
            DateTimeFormatter.ofPattern("M/d/yyyy"),
            DateTimeFormatter.ofPattern("M/d/yy")
    };

    private static final DateTimeFormatter YMD_FLEX = DateTimeFormatter.ofPattern("yyyy-M-d");

    /** 宽松日期解析，统一输出 yyyy-MM-dd；无法识别返回 null */
    static String formatDate(String raw) {
        String s = Texts.trimToNull(raw);
        if (s == null) {
            return null;
        }
        String[] parts = s.split("\\s+");
        String first = parts[0];
        String normalized = first.replace('年', '-').replace('月', '-').replace("日", "")
                .replace('/', '-').replace('.', '-');
        try {
            return LocalDate.parse(normalized).toString();
        } catch (DateTimeParseException ignored) {
            // try flexible
        }
        try {
            return LocalDate.parse(normalized, YMD_FLEX).toString();
        } catch (DateTimeParseException ignored) {
            // try original formats
        }
        for (DateTimeFormatter f : DATE_FORMATS) {
            try {
                return LocalDate.parse(first, f).toString();
            } catch (DateTimeParseException ignored) {
                // try next
            }
        }
        return null;
    }
}
