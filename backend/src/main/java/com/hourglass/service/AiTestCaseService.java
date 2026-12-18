package com.hourglass.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.common.CaseExcel;
import com.hourglass.common.Texts;
import com.hourglass.dto.AiApplyResult;
import com.hourglass.dto.AiCaseApplyRequest;
import com.hourglass.dto.AiCaseDraft;
import com.hourglass.dto.AiCaseStep;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiTestCaseRequest;
import com.hourglass.dto.AiTestCaseResponse;
import com.hourglass.dto.AiUsage;
import com.hourglass.dto.TestCaseSaveRequest;
import com.hourglass.entity.Demand;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.mapper.TestCaseMapper;
import com.hourglass.mapper.TestModuleMapper;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * AI 辅助测试：从文档（需求 / 技术方案 / 测试验收）、需求池条目或对话里上传的文件生成测试用例草稿。
 *
 * <p>沿用文档 AI 的三条原则：
 * <ol>
 *   <li>模型只负责理解需求、拆分验证点并写步骤；去重、条数上限、字段长度全部由服务端收口。</li>
 *   <li>生成结果不落库，用户勾选确认后才创建正式用例。</li>
 *   <li>只用调用者自己的 AI 额度，并按人限制生成频率。</li>
 * </ol>
 */
@Service
public class AiTestCaseService {

    public static final int MAX_SOURCE_CHARS = 12000;
    /** 模型单次生成的草稿条数上限（确认后由前端分片多次提交） */
    private static final int MAX_CASES = 20;
    /** 表格确定性导入一次最多转出的草稿条数：比模型大得多，覆盖几百上千行的外部用例表 */
    private static final int TABLE_MAX_CASES = 2000;
    /** 草稿步骤上限：模型生成控制在 12 步，表格导入保留外部表最多 30 步 */
    private static final int MAX_STEPS = 12;
    private static final int MAX_DRAFT_STEPS = 30;
    private static final int MAX_WARNINGS = 30;
    private static final int MODULE_HINT_LIMIT = 80;
    /** 整篇生成较重且按次计费：单人 10 分钟内最多 10 次 */
    private static final long RATE_WINDOW_MS = 10L * 60L * 1000L;
    private static final int RATE_LIMIT = 10;
    private static final Map<String, long[]> RATE = new ConcurrentHashMap<String, long[]>();

    private final RequirementDocService docService;
    private final DemandService demandService;
    private final TestCaseService caseService;
    private final TestCaseMapper caseMapper;
    private final TestModuleMapper moduleMapper;
    private final AiConfigService configService;
    private final AiClient client;
    private final ObjectMapper om = new ObjectMapper();

    public AiTestCaseService(RequirementDocService docService, DemandService demandService,
                             TestCaseService caseService, TestCaseMapper caseMapper,
                             TestModuleMapper moduleMapper, AiConfigService configService,
                             AiClient client) {
        this.docService = docService;
        this.demandService = demandService;
        this.caseService = caseService;
        this.caseMapper = caseMapper;
        this.moduleMapper = moduleMapper;
        this.configService = configService;
        this.client = client;
    }

    public AiTestCaseResponse generate(String userId, String workspaceId, AiTestCaseRequest req) {
        AiConfig cfg = configService.resolve(userId, workspaceId);
        Source source = resolveSource(userId, workspaceId, req);
        return generateFor(userId, workspaceId, cfg, source, req.getSource(), req.getSourceId());
    }

    /**
     * 从对话里上传的文件生成用例草稿：来源正文由服务端抽取后传入，不信任前端传来的项目。
     * 项目归属（reqId）由调用方按可写项目范围解析后传入；生成结果仍不落库，统一走确认台勾选后 apply。
     */
    public AiTestCaseResponse generateFromFile(String userId, String workspaceId, String reqId, String fileName, String text) {
        AiConfig cfg = configService.resolve(userId, workspaceId);
        Source s = new Source();
        s.reqId = reqId;
        s.title = Texts.trimToNull(fileName) == null ? "上传文件" : fileName.trim();
        s.kind = "file";
        s.label = sourceLabel(s.kind);
        s.text = text == null ? "" : text;
        return generateFor(userId, workspaceId, cfg, s, "file", "");
    }

    /**
     * 表格确定性导入：把 xlsx / xls / csv 按表头逐行转成用例草稿（不调用模型），
     * 交给确认台勾选、批量修改后再走 {@link #applyCases} 落库。
     * 与 {@code /api/test-cases/import} 共用表头识别口径，但只产出草稿，支持上千行与合并单元格。
     */
    public AiTestCaseResponse importTable(String userId, String workspaceId, String reqId, String fileName,
                                          String ext, byte[] data) {
        String rid = caseService.assertCanManageCase(workspaceId, userId, reqId);
        String e = ext == null ? "" : ext.trim().toLowerCase(Locale.ROOT);
        if (!"xlsx".equals(e) && !"xls".equals(e) && !"csv".equals(e)) {
            throw AppException.badRequest("表格导入仅支持 xlsx / xls / csv 文件");
        }
        CaseExcel.Table table = CaseExcel.readTableWithMeta(data, e);
        List<List<String>> rows = table.getRows();
        if (rows.isEmpty()) {
            throw AppException.badRequest("文件里没有可读取的内容");
        }
        int headerIndex = TestCaseService.findHeaderRow(rows);
        boolean headerMode = headerIndex >= 0;
        if (!headerMode) {
            TestCaseService.requireTitleInHeaderLikeFirstRow(rows.get(0));
        }
        int start = headerMode ? headerIndex + 1 : 0;
        Map<String, Integer> cols = headerMode ? TestCaseService.mapHeader(rows.get(headerIndex))
                : new java.util.HashMap<String, Integer>();
        int titleCol = headerMode ? (cols.containsKey("title") ? cols.get("title") : -1) : 0;

        AiTestCaseResponse res = new AiTestCaseResponse();
        res.setReqId(rid);
        res.setSource("file");
        res.setSourceTitle(Texts.trimToNull(fileName) == null ? "上传文件" : Texts.cut(fileName.trim(), 120));
        res.setSourceChars(data == null ? 0 : data.length);
        res.setImportMode("table");
        res.setHeaderRow(headerMode ? headerIndex + 1 : null);
        if (headerMode) {
            res.setIgnoredColumns(TestCaseService.ignoredColumns(rows.get(headerIndex)));
            addUnrecognizedColumnWarnings(rows.get(headerIndex), res.getWarnings());
        } else {
            res.getWarnings().add("未找到表头行，已按旧位置格式解析（标题, 模块, 优先级, 前置条件, 步骤）");
        }

        int totalRows = 0;
        int skippedRows = 0;
        int emptyStepsRows = 0;
        for (int i = start; i < rows.size(); i++) {
            List<String> r = rows.get(i);
            if (blankRow(r)) {
                continue;
            }
            totalRows++;
            if (res.getCases().size() >= TABLE_MAX_CASES) {
                res.setTruncated(true);
                addRowWarning(res, "表格超过 " + TABLE_MAX_CASES + " 行上限，仅保留前 " + TABLE_MAX_CASES
                        + " 条，其余请拆分文件后导入");
                break;
            }
            /* 标题列纵向合并的延续行属于上一条用例：把该行的步骤/预期并入上一条，不再新建草稿 */
            if (titleCol >= 0 && table.isVerticalContinuation(i, titleCol) && !res.getCases().isEmpty()) {
                AiCaseDraft last = res.getCases().get(res.getCases().size() - 1);
                int stepCol = headerMode ? (cols.containsKey("steps") ? cols.get("steps") : -1) : 4;
                int expCol = headerMode ? (cols.containsKey("expected") ? cols.get("expected") : -1) : -1;
                boolean stepContinued = stepCol >= 0 && table.isVerticalContinuation(i, stepCol);
                if (!stepContinued) {
                    try {
                        String stepCell = stepCol >= 0 ? TestCaseService.cell(r, stepCol) : null;
                        String expectedCell = expCol >= 0 ? TestCaseService.cell(r, expCol) : null;
                        if (stepCell != null) {
                            List<TestCaseSaveRequest.StepItem> extra = expectedCell != null
                                    ? TestCaseService.pairSteps(stepCell, expectedCell)
                                    : TestCaseService.parseStepsCell(stepCell);
                            appendSteps(last, extra);
                        } else if (expectedCell != null && !last.getSteps().isEmpty()) {
                            AiCaseStep lastStep = last.getSteps().get(last.getSteps().size() - 1);
                            String prev = lastStep.getExpected();
                            String merged = prev == null || prev.isEmpty() ? expectedCell : prev + "\n" + expectedCell;
                            lastStep.setExpected(Texts.cut(merged, 500));
                        }
                    } catch (AppException ex) {
                        skippedRows++;
                        addRowWarning(res, "第 " + (i + 1) + " 行（合并行）：" + ex.getMessage());
                    }
                }
                continue;
            }
            String title = headerMode ? TestCaseService.cell(r, cols.get("title"))
                    : TestCaseService.cell(r, 0);
            if (title == null) {
                skippedRows++;
                addRowWarning(res, "第 " + (i + 1) + " 行缺少用例标题，已跳过");
                continue;
            }
            try {
                AiCaseDraft d = new AiCaseDraft();
                d.setTitle(Texts.cut(title, 100));
                d.setPrecondition(cutCell(headerMode ? cellAt(r, cols, "precondition") : null, 1000));
                d.setTestData(cutCell(headerMode ? cellAt(r, cols, "data") : null, 1000));
                String module = headerMode ? cellAt(r, cols, "module") : TestCaseService.cell(r, 1);
                d.setModule(cutCell(module, 50));
                String pri = headerMode ? cellAt(r, cols, "priority") : TestCaseService.cell(r, 2);
                d.setPriority(Texts.trimToNull(pri) == null ? null : AiReqDocService.normalizePriority(pri));
                if (headerMode) {
                    d.setCaseType(emptyToNull(normalizeCaseType(cellAt(r, cols, "caseType"))));
                    d.setStage(emptyToNull(normalizeStage(cellAt(r, cols, "stage"))));
                }
                List<TestCaseSaveRequest.StepItem> items = null;
                if (headerMode) {
                    String stepCell = cellAt(r, cols, "steps");
                    String expectedCell = cellAt(r, cols, "expected");
                    if (expectedCell != null) {
                        items = TestCaseService.pairSteps(stepCell, expectedCell);
                    } else if (stepCell != null) {
                        items = TestCaseService.parseStepsCell(stepCell);
                    }
                } else {
                    items = TestCaseService.parseStepsCell(TestCaseService.cell(r, 4));
                }
                if (items != null) {
                    appendSteps(d, items);
                }
                if (d.getSteps().isEmpty()) {
                    emptyStepsRows++;
                }
                d.setSourceRow(i + 1);
                d.setDraftIndex(res.getCases().size());
                res.getCases().add(d);
            } catch (AppException ex) {
                skippedRows++;
                addRowWarning(res, "第 " + (i + 1) + " 行：" + ex.getMessage());
            }
        }
        res.setTotalRows(totalRows);
        res.setSkippedRows(skippedRows);
        if (emptyStepsRows > 0) {
            res.getWarnings().add("有 " + emptyStepsRows + " 行没有测试步骤，确认时请补全步骤或取消勾选");
        }
        if (res.getCases().isEmpty()) {
            res.getWarnings().add("没有从表格里识别出可导入的用例，请确认表头包含「用例名称/标题」列且数据行有内容");
        }
        return res;
    }

    private static void appendSteps(AiCaseDraft d, List<TestCaseSaveRequest.StepItem> items) {
        if (items == null) {
            return;
        }
        for (TestCaseSaveRequest.StepItem item : items) {
            if (d.getSteps().size() >= MAX_DRAFT_STEPS) {
                return;
            }
            String action = Texts.trimToNull(item.getAction());
            if (action == null) {
                continue;
            }
            AiCaseStep step = new AiCaseStep();
            step.setAction(Texts.cut(action, 200));
            String expected = Texts.trimToNull(item.getExpected());
            step.setExpected(expected == null ? null : Texts.cut(expected, 500));
            d.getSteps().add(step);
        }
    }

    private static String cellAt(List<String> row, Map<String, Integer> cols, String key) {
        if (!cols.containsKey(key)) {
            return null;
        }
        return TestCaseService.cell(row, cols.get(key));
    }

    private static String cutCell(String value, int max) {
        String s = Texts.trimToNull(value);
        return s == null ? null : Texts.cut(s, max);
    }

    private static String emptyToNull(String s) {
        return s == null || s.isEmpty() ? null : s;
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

    private static void addUnrecognizedColumnWarnings(List<String> header, List<String> warnings) {
        if (header == null || header.isEmpty()) {
            return;
        }
        List<String> ignored = TestCaseService.ignoredColumns(header);
        List<String> unknown = new ArrayList<String>();
        for (String h : header) {
            if (h == null) {
                continue;
            }
            String s = h.trim();
            if (s.isEmpty() || TestCaseService.headerKind(s) != null || ignored.contains(s)) {
                continue;
            }
            if (unknown.size() < 10 && !unknown.contains(s)) {
                unknown.add(s);
            }
        }
        if (!unknown.isEmpty()) {
            StringBuilder sb = new StringBuilder("以下列无法识别，已忽略：");
            for (int i = 0; i < unknown.size(); i++) {
                if (i > 0) {
                    sb.append("、");
                }
                sb.append(unknown.get(i));
            }
            warnings.add(sb.toString());
        }
    }

    private static void addRowWarning(AiTestCaseResponse res, String message) {
        if (res.getWarnings().size() < MAX_WARNINGS) {
            res.getWarnings().add(message);
        }
    }

    private AiTestCaseResponse generateFor(String userId, String workspaceId, AiConfig cfg, Source source,
                                           String sourceKey, String sourceId) {
        if (source.text.trim().isEmpty()) {
            throw AppException.badRequest("来源内容还是空的，先补充内容再生成");
        }

        int firstLimit = Math.min(source.text.length(), MAX_SOURCE_CHARS);
        boolean truncated = source.text.length() > MAX_SOURCE_CHARS;
        String body = source.text.substring(0, firstLimit);

        Set<String> existingTitles = new HashSet<String>();
        for (String title : caseMapper.selectTitlesByReq(workspaceId, source.reqId)) {
            if (title != null) {
                existingTitles.add(title.trim().toLowerCase(Locale.ROOT));
            }
        }
        List<String> modules = allModules(workspaceId, source.reqId);
        String system = systemPrompt(source, modules);

        /* 校验与来源解析都可能失败；只有真正要调模型了才占限流额度 */
        rateLimit(userId);
        String prompt = buildUserPrompt(source, body, truncated, firstLimit, modules, existingTitles, false);
        AiClient.Reply reply = client.chat(cfg, system, prompt, true);
        JsonNode root = null;
        boolean needRetry = false;
        if ("length".equals(reply.finishReason)) {
            /* 输出达到 max_tokens：正文大概率是半截 JSON，直接缩小来源重试一次 */
            needRetry = true;
        } else {
            try {
                root = AiClient.extractJson(om, reply.content);
            } catch (AppException e) {
                needRetry = true;
            }
        }
        boolean retriedAfterTruncation = false;
        if (needRetry) {
            int retryLimit = Math.max(600, firstLimit / 2);
            if (retryLimit >= firstLimit) {
                retryLimit = Math.max(200, firstLimit - 1);
            }
            String retryBody = source.text.substring(0, Math.min(source.text.length(), retryLimit));
            String retryPrompt = buildUserPrompt(source, retryBody, true, retryLimit, modules, existingTitles, true);
            reply = client.chat(cfg, system, retryPrompt, true);
            boolean stillLength = "length".equals(reply.finishReason);
            try {
                root = AiClient.extractJson(om, reply.content);
            } catch (AppException e) {
                if (stillLength) {
                    throw new AppException(502, "AI 输出超出了模型单次 token 上限，已自动缩短来源篇幅重试仍未完整返回；"
                            + "请拆分来源内容或联系管理员调大 AI_MAX_TOKENS 后再试", e);
                }
                throw e;
            }
            if (stillLength) {
                throw new AppException(502, "AI 输出仍超出模型单次 token 上限（已缩短来源重试）；"
                        + "请拆分来源内容或联系管理员调大 AI_MAX_TOKENS 后再试");
            }
            retriedAfterTruncation = true;
        }

        AiTestCaseResponse res = new AiTestCaseResponse();
        res.setReqId(source.reqId);
        res.setSource(sourceKey);
        res.setSourceId(sourceId);
        res.setSourceTitle(source.title);
        res.setSourceChars(source.text.length());
        res.setTruncated(truncated);
        res.setImportMode("ai");
        res.setUsage(AiUsage.of(reply));
        if (retriedAfterTruncation) {
            res.getWarnings().add("上轮输出超出模型 token 上限，已自动缩小来源篇幅重试并成功");
        }

        JsonNode arr = root.path("cases");
        if (!arr.isArray()) {
            throw new AppException(502, "AI 返回的结构里没有 cases 数组，请重试");
        }
        Set<String> generated = new HashSet<String>();
        for (JsonNode n : arr) {
            if (res.getCases().size() >= MAX_CASES) {
                break;
            }
            AiCaseDraft draft = parseDraft(n);
            if (draft == null) {
                continue;
            }
            String key = draft.getTitle().toLowerCase(Locale.ROOT);
            if (existingTitles.contains(key) || !generated.add(key)) {
                continue;
            }
            draft.setDraftIndex(res.getCases().size());
            res.getCases().add(draft);
        }
        if (res.getCases().isEmpty()) {
            throw new AppException(502, "AI 没有生成可用的用例，可能是来源信息太少，补充细节后再试");
        }
        return res;
    }

    private String systemPrompt(Source source, List<String> modules) {
        String moduleRule = modules.isEmpty()
                ? "6. 项目还没有测试分类，请给一个不超过 10 字的新分类名。\n"
                : "6. module 必须从给定分类名里原样挑一个（一字不改地复制）；只有确实都不合适时才给一个不超过 10 字的新分类名。\n";

        return "你是资深测试工程师，负责把一份中文" + source.label + "转成可执行的测试用例。\n"
                + sourceGuideline(source.kind)
                + "硬性要求：\n"
                + "1. 只覆盖来源里明确写了的行为，绝不臆造来源没提到的功能。来源没写清的边界不要当成确定结论。\n"
                + "2. 每条用例只验证一个行为；标题写清「场景 + 对象 + 预期」，不超过 60 字，同一项目内不要重复。\n"
                + "3. 步骤 2~8 条，action 写具体操作（带关键输入/数据），expected 写可观察的结果；两者一一对应。\n"
                + "4. 来源里有约束、异常分支、权限或边界条件时，补相应的负向/边界用例；没有就不编。\n"
                + "5. priority：P0 阻塞主流程，P1 核心功能，P2 常规，P3 边缘场景。\n"
                + moduleRule
                + "7. precondition 写执行前必须满足的条件；不需要就留空字符串。\n"
                + "8. testData 写执行要用到的账号/数据/配置，不需要就留空字符串；"
                + "caseType 从 functional/api/perf/security/compat/usability 里选一个，"
                + "stage 从 smoke/regress/accept/system 里选一个。\n"
                + "9. reason 用一句话指出这条用例对应来源里的哪条要求，便于人工核对。\n"
                + "10. 用例条数按需求覆盖点自行决定，不设固定条数：简单需求 1~2 条即可，复杂需求按验证点展开，最多不超过 "
                + MAX_CASES + " 条；宁少勿滥，已有用例已经覆盖的行为不要重复生成。\n"
                + "只输出 JSON，不要任何解释文字。";
    }

    private static String buildUserPrompt(Source source, String body, boolean truncated, int keptChars,
                                          List<String> modules, Set<String> existingTitles, boolean retryNote) {
        StringBuilder u = new StringBuilder();
        u.append("来源类型：").append(source.label).append("\n");
        u.append("来源标题：").append(source.title).append("\n");
        if (retryNote) {
            u.append("（上轮输出被截断，本次已进一步缩短来源内容）\n");
        }
        if (truncated) {
            u.append("（内容过长，以下只保留了前 ").append(keptChars).append(" 字）\n");
        }
        u.append("\n来源内容：\n---\n").append(body).append("\n---\n");
        if (!modules.isEmpty()) {
            u.append("\n项目里已有的测试分类（module 请从这里原样挑一个）：");
            int shown = Math.min(modules.size(), MODULE_HINT_LIMIT);
            for (int i = 0; i < shown; i++) {
                if (i > 0) {
                    u.append("、");
                }
                u.append(modules.get(i));
            }
            if (modules.size() > shown) {
                u.append("（共 ").append(modules.size()).append(" 个，以上为前 ").append(shown).append(" 个）");
            }
            u.append("\n");
        }
        if (!existingTitles.isEmpty()) {
            u.append("\n项目里已有的用例标题（不要重复生成）：\n");
            int n = 0;
            for (String title : existingTitles) {
                u.append("- ").append(title).append("\n");
                if (++n >= 20) {
                    break;
                }
            }
        }
        u.append("\n请输出 JSON：{\"cases\":[{\"title\":\"\",\"precondition\":\"\",\"testData\":\"\",\"module\":\"\","
                + "\"priority\":\"P2\",\"caseType\":\"functional\",\"stage\":\"regress\",\"reason\":\"\","
                + "\"steps\":[{\"action\":\"\",\"expected\":\"\"}]}]}");
        return u.toString();
    }

    /** 勾选的草稿逐条创建：单条失败不影响其余，同名用例跳过 */
    public AiApplyResult applyCases(String userId, String workspaceId, AiCaseApplyRequest req) {
        if (req.getCases() == null || req.getCases().isEmpty()) {
            throw AppException.badRequest("没有选中的用例");
        }
        String reqId = Texts.trimToNull(req.getReqId());
        if (reqId == null) {
            throw AppException.badRequest("请选择所属项目");
        }
        Set<String> titles = new HashSet<String>();
        for (String title : caseMapper.selectTitlesByReq(workspaceId, reqId)) {
            if (title != null) {
                titles.add(title.trim().toLowerCase(Locale.ROOT));
            }
        }

        AiApplyResult out = new AiApplyResult();
        for (AiCaseDraft d : req.getCases()) {
            String title = trim(d.getTitle(), 100);
            if (title.isEmpty()) {
                out.getFailed().add(new AiApplyResult.Item("（未命名）", "用例标题为空"));
                continue;
            }
            if (!titles.add(title.toLowerCase(Locale.ROOT))) {
                out.setSkipped(out.getSkipped() + 1);
                continue;
            }
            try {
                caseService.create(userId, workspaceId, toSaveRequest(reqId, req.getDemandId(), d, title));
                out.setCreated(out.getCreated() + 1);
            } catch (Exception e) {
                out.getFailed().add(new AiApplyResult.Item(title, e.getMessage()));
            }
        }
        return out;
    }

    private TestCaseSaveRequest toSaveRequest(String reqId, String demandId, AiCaseDraft d, String title) {
        TestCaseSaveRequest save = new TestCaseSaveRequest();
        save.setReqId(reqId);
        save.setDemandId(Texts.trimToNull(demandId));
        save.setTitle(title);
        save.setPrecondition(trim(d.getPrecondition(), 1000));
        save.setTestData(trim(d.getTestData(), 1000));
        save.setModule(trim(d.getModule(), 50));
        save.setPriority(Texts.trimToNull(d.getPriority()) == null ? null
                : AiReqDocService.normalizePriority(d.getPriority()));
        save.setCaseType(normalizeCaseType(d.getCaseType()));
        save.setStage(normalizeStage(d.getStage()));
        List<TestCaseSaveRequest.StepItem> steps = new ArrayList<TestCaseSaveRequest.StepItem>();
        if (d.getSteps() != null) {
            for (AiCaseStep s : d.getSteps()) {
                String action = trim(s.getAction(), 200);
                if (action.isEmpty()) {
                    continue;
                }
                TestCaseSaveRequest.StepItem item = new TestCaseSaveRequest.StepItem();
                item.setAction(action);
                item.setExpected(trim(s.getExpected(), 500));
                steps.add(item);
                if (steps.size() >= MAX_DRAFT_STEPS) {
                    break;
                }
            }
        }
        save.setSteps(steps);
        return save;
    }

    static String normalizeCaseType(String value) {
        String s = trim(value, 16).toLowerCase(Locale.ROOT);
        return Arrays.asList("functional", "api", "perf", "security", "compat", "usability").contains(s) ? s : "";
    }

    static String normalizeStage(String value) {
        String s = trim(value, 16).toLowerCase(Locale.ROOT);
        return Arrays.asList("smoke", "regress", "accept", "system").contains(s) ? s : "";
    }

    static AiCaseDraft parseDraft(JsonNode n) {
        String title = trim(n.path("title").asText(""), 100);
        if (title.isEmpty()) {
            return null;
        }
        AiCaseDraft d = new AiCaseDraft();
        d.setTitle(title);
        d.setPrecondition(trim(n.path("precondition").asText(""), 1000));
        d.setTestData(trim(n.path("testData").asText(""), 1000));
        d.setModule(trim(n.path("module").asText(""), 50));
        d.setPriority(AiReqDocService.normalizePriority(n.path("priority").asText("")));
        d.setCaseType(normalizeCaseType(n.path("caseType").asText("")));
        d.setStage(normalizeStage(n.path("stage").asText("")));
        d.setReason(trim(n.path("reason").asText(""), 200));
        JsonNode steps = n.path("steps");
        if (steps.isArray()) {
            for (JsonNode s : steps) {
                String action = trim(s.path("action").asText(""), 200);
                if (action.isEmpty()) {
                    continue;
                }
                AiCaseStep step = new AiCaseStep();
                step.setAction(action);
                step.setExpected(trim(s.path("expected").asText(""), 500));
                d.getSteps().add(step);
                if (d.getSteps().size() >= MAX_STEPS) {
                    break;
                }
            }
        }
        /* 没有步骤的“用例”没法执行，直接丢弃，避免用户以为已经写全 */
        return d.getSteps().isEmpty() ? null : d;
    }

    /** 设计文档（技术方案）与需求文档的覆盖重点不同，提示词按 docType 分开写。 */
    static String sourceKindOf(String docType) {
        if ("demand".equals(docType)) {
            return "demand";
        }
        if ("technical".equals(docType)) {
            return "technical";
        }
        if ("acceptance".equals(docType)) {
            return "acceptance";
        }
        if ("requirement".equals(docType)) {
            return "requirement";
        }
        return "other";
    }

    static String sourceLabel(String kind) {
        if ("technical".equals(kind)) {
            return "技术方案";
        }
        if ("acceptance".equals(kind)) {
            return "测试验收文档";
        }
        if ("requirement".equals(kind)) {
            return "需求文档";
        }
        if ("demand".equals(kind)) {
            return "需求池需求";
        }
        if ("file".equals(kind)) {
            return "上传文件";
        }
        return "文档";
    }

    static String sourceGuideline(String kind) {
        if ("technical".equals(kind)) {
            return "这份材料是技术方案/设计文档：优先覆盖接口契约、数据一致性、异常与重试、权限校验、兼容性和性能容量边界；"
                    + "只验证方案承诺的可观察行为，不把内部实现细节当成业务验收。\n";
        }
        if ("requirement".equals(kind)) {
            return "这份材料是需求文档：重点覆盖业务流程、角色权限、验收标准和异常分支。\n";
        }
        if ("acceptance".equals(kind)) {
            return "这份材料是测试验收文档：沿用其中已有的验收点，补全可执行步骤与预期，不重复已有用例。\n";
        }
        if ("demand".equals(kind)) {
            return "这是需求池里的一条需求：以背景、价值和验收标准为准，材料没写的细节不要臆造。\n";
        }
        if ("file".equals(kind)) {
            return "这份材料是用户上传的表格/文档文件（多个工作表或文件以标题与换行分隔，表格按行展开、单元格之间用制表符分隔）："
                    + "先结合表头或上下文理解每一列/每一行的含义，把每一行或每条独立记录当作一个待验证的功能点或场景；"
                    + "表格里没有的列与信息不要臆造，相同场景的相邻行可以合并成一条用例并写清数据边界。\n";
        }
        return "以材料的实际内容为准，优先覆盖用户可观察的行为。\n";
    }

    private Source resolveSource(String userId, String workspaceId, AiTestCaseRequest req) {
        if ("doc".equals(req.getSource())) {
            RequirementDoc doc = docService.getVisible(workspaceId, userId, req.getSourceId());
            Source s = new Source();
            s.reqId = doc.getReqId();
            s.title = doc.getTitle();
            s.kind = sourceKindOf(doc.getDocType());
            s.label = sourceLabel(s.kind);
            s.text = AiReqDocService.docText(doc);
            return s;
        }
        Demand d = demandService.getVisible(workspaceId, userId, req.getSourceId());
        Source s = new Source();
        s.reqId = d.getReqId();
        s.title = d.getTitle();
        s.kind = "demand";
        s.label = sourceLabel(s.kind);
        StringBuilder sb = new StringBuilder();
        if (d.getItemKind() != null) {
            sb.append("需求类型：").append(d.getItemKind()).append("\n");
        }
        if (d.getPriority() != null) {
            sb.append("优先级：").append(d.getPriority()).append("\n");
        }
        if (d.getDescription() != null && !d.getDescription().trim().isEmpty()) {
            sb.append("\n背景与价值：\n").append(d.getDescription().trim()).append("\n");
        }
        if (d.getAcceptText() != null && !d.getAcceptText().trim().isEmpty()) {
            sb.append("\n验收标准：\n").append(d.getAcceptText().trim()).append("\n");
        }
        s.text = sb.toString();
        return s;
    }

    /** 用例文本里的分类与分类目录名合并去重：只给目录名会让模型看不到老用例实际在用的分类 */
    private List<String> allModules(String workspaceId, String reqId) {
        List<String> merged = new ArrayList<String>(caseMapper.selectModules(workspaceId, reqId));
        for (String name : moduleMapper.selectNames(workspaceId, reqId)) {
            if (name != null && !merged.contains(name)) {
                merged.add(name);
            }
        }
        Collections.sort(merged);
        return merged;
    }

    private static void rateLimit(String userId) {
        long now = System.currentTimeMillis();
        synchronized (RATE) {
            long[] slot = RATE.get(userId);
            if (slot == null || now - slot[0] >= RATE_WINDOW_MS) {
                RATE.put(userId, new long[]{now, 1L});
                return;
            }
            if (slot[1] >= RATE_LIMIT) {
                throw new AppException(429, "生成太频繁了，请稍后再试");
            }
            slot[1]++;
        }
    }

    static String trim(String s, int max) {
        if (s == null) {
            return "";
        }
        String t = s.replaceAll("\\s+", " ").trim();
        return t.length() > max ? t.substring(0, max) : t;
    }

    private static final class Source {
        String reqId;
        String title;
        String text;
        String kind;
        String label;
    }
}
