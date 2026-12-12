package com.hourglass.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiReviewChatRequest;
import com.hourglass.dto.AiReviewChatResponse;
import com.hourglass.dto.AiReviewResponse;
import com.hourglass.dto.AiTeamDraftResponse;
import com.hourglass.dto.AiUsage;
import com.hourglass.dto.ReqProgress;
import com.hourglass.dto.ReviewResponse;
import com.hourglass.dto.ReviewTeamMemberItem;
import com.hourglass.dto.ReviewTeamMemberPage;
import com.hourglass.dto.ReviewTeamResponse;
import com.hourglass.entity.Task;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * AI 润色周报：把周回顾页已经算好的数据，写成一段能直接发出去的周报。
 *
 * <p>定这条链路时的三个决定（改之前先读）：
 * <ol>
 *   <li><b>数字不交给模型。</b>完成数、按期率、工时、逾期数量全部由 {@link ReviewService} 算好塞进提示词，
 *       并要求模型"只能引用、不得加总"。让模型自己数，它会把 3 条完成写成"完成多项"或直接数错。</li>
 *   <li><b>没有数据就不调模型。</b>这一周什么都没干的时候，调一次模型只会得到一段华丽空话，
 *       直接在前端告诉用户"这周没有记录"更省钱也更诚实。</li>
 *   <li><b>只输出纯文本 Markdown。</b>周报的终点是粘进 IM / 邮件，HTML 粘过去全是标签；
 *       也不用 JSON —— 正文本来就是给人看的，多包一层壳只会让模型多一次出错机会。</li>
 * </ol>
 */
@Service
public class AiReviewService {

    /** 喂给模型的已完成任务条数上限：再多也写不进周报，白白烧 token */
    private static final int MAX_DONE_ITEMS = 30;
    private static final int MAX_PROGRESS_ITEMS = 15;
    private static final int MAX_NOTE_CHARS = 200;
    /** 复盘对话：单轮问题长度、成员行数与每类明细条数 */
    private static final int MAX_CHAT_MESSAGE = 2000;
    private static final int MAX_CHAT_MEMBERS = 24;
    private static final int MAX_CHAT_ITEMS = 8;
    private static final int MAX_CHAT_TURNS = 8;
    private static final int MAX_CHAT_HISTORY_CHARS = 400;
    private static final DateTimeFormatter MD = DateTimeFormatter.ofPattern("MM-dd");

    private final ReviewService reviewService;
    private final ReviewTeamService reviewTeamService;
    private final AiConfigService configService;
    private final AiClient client;
    /** 模块ID→名称解析（周报事实块里展示名称，不展示裸 ID） */
    private final WorkspaceMetaCache metaCache;
    private final ObjectMapper om = new ObjectMapper();

    public AiReviewService(ReviewService reviewService, ReviewTeamService reviewTeamService,
                           AiConfigService configService, AiClient client,
                           WorkspaceMetaCache metaCache) {
        this.reviewService = reviewService;
        this.reviewTeamService = reviewTeamService;
        this.configService = configService;
        this.client = client;
        this.metaCache = metaCache;
    }

    public AiReviewResponse polish(String userId, String workspaceId, Integer weekOffset, String reqId, String note) {
        AiConfig cfg = configService.resolve(userId, workspaceId);
        int off = weekOffset == null ? 0 : Math.max(-52, Math.min(0, weekOffset));
        /* 与周回顾页同口径：只写我负责的工作项，不带出团队数据 */
        ReviewResponse d = reviewService.review(workspaceId, userId, reqId, off, true);

        List<Task> done = d.getCompleted();
        List<Task> progress = d.getProgressTasks();
        List<Task> pending = d.getPendingDone();
        int doing = d.getDoing();
        int backlog = d.getBacklog();
        if (done.isEmpty() && progress.isEmpty() && pending.isEmpty() && doing == 0 && backlog == 0) {
            String scope = d.getReqName() == null ? "这一周" : "该项目这一周";
            throw AppException.badRequest(scope + "没有任何工作记录，没有素材可写。先把卡片拖进「已完成」或用进度记录一下这周做了什么。");
        }

        AiReviewResponse.Source src = new AiReviewResponse.Source();
        src.setCompleted(done.size());
        src.setProgress(progress.size());
        src.setPendingDone(pending.size());
        src.setWithNote(note != null && !note.trim().isEmpty());

        String facts = buildFacts(d, note, workspaceId);
        src.setChars(facts.length());
        src.setTruncated(done.size() > MAX_DONE_ITEMS || progress.size() > MAX_PROGRESS_ITEMS);

        String system = "你是资深研发工程师的周报代笔，把给定的工作记录写成一份可以直接发出去的周报。\n"
                + "硬性要求：\n"
                + "1. 只能用给定事实。任务名照抄原意可以缩写，但绝不编造任务、成果、数字或人名；事实里没有的一律不写。\n"
                + "2. 所有数字必须与给定统计一致。不要自行加总、不要估算、不要写\"约\"\"左右\"。\n"
                + "3. 以第一人称「我」叙述；出现他人时用给定的人名。不要出现\"AI\"\"本工具\"\"根据数据\"这类字样，"
                + "也不要写\"在此总结\"之类的客套开场。\n"
                + "4. 只输出纯 Markdown 文本，不要 ``` 围栏，固定四个二级标题，顺序不变：\n"
                + "## 本周完成\n## 进行中\n## 风险与阻塞\n## 下周计划\n"
                + "5. 每节用「- 」列表：一条一行，不超过 45 字，动词开头并带上对象与结果"
                + "（好例：\"重构权限校验中间件，四个入口统一走鉴权\"）。某节确实没有内容就写\"- 无\"，不要删掉标题。\n"
                + "6. 「本周完成」只写已完成的；「进行中」写进度与卡点；「风险与阻塞」写逾期、未关闭的 P0、"
                + "以及进度 100% 却还没入完成列的任务；「下周计划」只能从进行中、待处理、风险里推，不要发明新方向。\n"
                + "7. 全文控制在 400 字以内，宁短勿长。";

        StringBuilder u = new StringBuilder();
        u.append("以下是系统统计出来的工作记录，只作为事实来源：\n\n");
        u.append(facts);
        u.append("\n请据此写成周报。");

        AiClient.Reply reply = client.chat(cfg, system, u.toString(), false);

        AiReviewResponse res = new AiReviewResponse();
        res.setWeekOffset(d.getWeekOffset());
        res.setLabel(d.getLabel());
        res.setWeekStart(d.getWeekStart());
        res.setWeekEnd(d.getWeekEnd());
        res.setReport(clean(reply.content));
        res.setSource(src);
        res.setUsage(AiUsage.of(reply));
        if (res.getReport().isEmpty()) {
            throw new AppException(502, "AI 返回了空内容，请重试一次");
        }
        return res;
    }

    // ==================== 团队周回顾起草 ====================

    /**
     * 团队周回顾「AI 起草」：按本周流转 / 测试 / 文档事实出「总结」与「下周关注点」两段，人工编辑后由草稿接口保存。
     *
     * <p>口径与团队周回顾页完全一致（直接复用 {@link ReviewTeamService#team} 的结果），不新造数；
     * 只要本周团队没有任何流转、测试、文档或风险，就不调模型（省一次调用，也避免华丽空话）。
     */
    public AiTeamDraftResponse teamDraft(String userId, String workspaceId, Integer weekOffset, String reqId) {
        int off = weekOffset == null ? -1 : Math.max(-52, Math.min(0, weekOffset));
        ReviewTeamResponse d = reviewTeamService.team(workspaceId, userId, reqId, off, "all");

        ReviewTeamResponse.Stats s = d.getStats() == null ? new ReviewTeamResponse.Stats() : d.getStats();
        ReviewTeamResponse.Demands dm = s.getDemands();
        ReviewTeamResponse.Work w = s.getWorkItems();
        ReviewTeamResponse.Tests t = s.getTests();
        ReviewTeamResponse.DocSummary doc = s.getDocs();
        ReviewTeamResponse.Risks r = d.getRisks() == null ? new ReviewTeamResponse.Risks() : d.getRisks();

        AiTeamDraftResponse.Source src = new AiTeamDraftResponse.Source();
        src.setCreated(dm.getCreated() + w.getCreated());
        src.setCompleted(dm.getCompleted() + w.getCompleted());
        src.setTransitions(w.getTransitionEvents());
        src.setTests(t.getRuns());
        src.setDocs(doc.getCreated() + doc.getUpdated());
        src.setRisks(r.getOverdue() + r.getBlocked() + r.getP0()
                + r.getPendingRelease() + r.getReleaseOverdue() + r.getTestPlanOverdue());
        if (src.getCreated() == 0 && src.getCompleted() == 0 && src.getTransitions() == 0
                && src.getTests() == 0 && src.getDocs() == 0 && src.getRisks() == 0) {
            String scope = d.getReqName() == null || d.getReqName().isEmpty()
                    ? "这个周期" : "项目「" + d.getReqName() + "」这个周期";
            throw AppException.badRequest(scope + "团队没有任何流转、测试或文档记录，没有素材可起草。换个周期或先在团队里记录进展。");
        }

        String facts = buildTeamFacts(d);
        src.setChars(facts.length());

        String system = "你是团队周回顾的代笔，把给定的团队周数据写成「本周总结」和「下周关注点」两段。\n"
                + "硬性要求：\n"
                + "1. 只能用给定事实，绝不编造任务、成果、数字或人名；事实里没有的一律不写。\n"
                + "2. 所有数字必须与给定统计一致，不要自行加总、不要估算、不要写\"约\"\"左右\"。\n"
                + "3. 用第三人称团队口吻（\"团队\"\"本周\"），不要出现\"我\"\"AI\"\"本工具\"\"根据数据\"这类字样，"
                + "也不要写\"在此总结\"之类的客套开场。\n"
                + "4. summary 概括本周流转、测试、文档三类工作的关键进展；nextFocus 只能从风险快照（逾期/阻塞/P0/待发布）、"
                + "进行中与下周到期或里程碑里推，不要发明新方向。\n"
                + "5. 每段 2~4 条，每条一行，以「- 」开头，不超过 50 字，动词或名词短语开头；确实没有可写内容就写\"- 无\"。\n"
                + "6. 只输出 JSON，不要解释文字：{\"summary\":\"- ...\\n- ...\",\"nextFocus\":\"- ...\\n- ...\"}。";

        StringBuilder u = new StringBuilder();
        u.append("以下是从团队周回顾统计里取出的事实，只作为事实来源：\n\n");
        u.append(facts);
        u.append("\n请据此输出 JSON。");

        AiConfig cfg = configService.resolve(userId, workspaceId);
        AiClient.Reply reply = client.chat(cfg, system, u.toString(), true);

        JsonNode root;
        String txt = stripFence(reply.content);
        if (txt.isEmpty()) {
            throw new AppException(502, "AI 没有返回可用的草稿，请重试一次");
        }
        try {
            root = om.readTree(txt);
        } catch (Exception e) {
            throw new AppException(502, "AI 返回的草稿格式不正确，请重试一次", e);
        }
        if (root == null || !root.isObject()) {
            throw new AppException(502, "AI 返回的草稿格式不正确，请重试一次");
        }
        String summary = jsonText(root, "summary");
        String nextFocus = jsonText(root, "nextFocus");
        if (summary.isEmpty() && nextFocus.isEmpty()) {
            throw new AppException(502, "AI 返回了空内容，请重试一次");
        }

        AiTeamDraftResponse res = new AiTeamDraftResponse();
        res.setWeekOffset(d.getWeekOffset());
        res.setLabel(d.getLabel());
        res.setWeekStart(d.getWeekStart());
        res.setWeekEnd(d.getWeekEnd());
        res.setReqId(d.getReqId());
        res.setReqName(d.getReqName());
        res.setSummary(summary);
        res.setNextFocus(nextFocus);
        res.setSource(src);
        res.setUsage(AiUsage.of(reply));
        return res;
    }

    // ==================== 周期回顾对话 ====================

    /**
     * 周期回顾 AI 对话：整体或按成员，把所选周期的统计压成事实块交给模型；
     * 追问时服务端重新取同一周期的事实，只带最近几轮文本，不把旧回答当数据来源。
     */
    public AiReviewChatResponse chat(String userId, String workspaceId, AiReviewChatRequest req) {
        AiReviewChatRequest body = req == null ? new AiReviewChatRequest() : req;
        String mid = nz(body.getMemberUserId());
        String message = nz(body.getMessage());
        if (message.length() > MAX_CHAT_MESSAGE) {
            message = message.substring(0, MAX_CHAT_MESSAGE);
        }
        boolean team = !"me".equalsIgnoreCase(nz(body.getScope()));

        AiReviewChatResponse res = new AiReviewChatResponse();
        res.setMemberUserId(mid);
        String facts;
        boolean empty;

        if (team) {
            ReviewTeamResponse d = reviewTeamService.team(workspaceId, userId, body.getReqId(),
                    body.getPeriod(), body.getWeekOffset(), body.getOffset(), body.getFrom(), body.getTo(),
                    body.getRole());
            res.setPeriod(d.getPeriod());
            res.setOffset(d.getOffset());
            res.setWeekStart(d.getWeekStart());
            res.setWeekEnd(d.getWeekEnd());
            res.setLabel(d.getLabel());
            res.setPrevLabel(d.getPrevLabel());
            res.setRangeLabel(d.getRangeLabel());
            res.setReqId(d.getReqId());
            res.setReqName(d.getReqName());
            if (mid.isEmpty()) {
                facts = teamChatFacts(d);
                empty = teamChatEmpty(d);
            } else {
                ReviewTeamMemberPage first = reviewTeamService.member(workspaceId, userId, d.getReqId(),
                        d.getPeriod(), d.getOffset(), d.getOffset(), d.getWeekStart(), d.getWeekEnd(),
                        mid, "done", 0, MAX_CHAT_ITEMS);
                facts = memberChatFacts(workspaceId, userId, d, mid, first, res);
                empty = memberChatEmpty(first);
            }
        } else {
            /* 个人口径：只看自己负责的工作项，复用个人回顾的事实块 */
            ReviewResponse d = reviewService.review(workspaceId, userId, body.getReqId(),
                    body.getPeriod(), body.getWeekOffset(), body.getOffset(), body.getFrom(), body.getTo(), true);
            res.setPeriod(d.getPeriod());
            res.setOffset(d.getOffset());
            res.setWeekStart(d.getWeekStart());
            res.setWeekEnd(d.getWeekEnd());
            res.setLabel(d.getLabel());
            res.setPrevLabel(d.getPrevLabel());
            res.setRangeLabel(d.getRangeLabel());
            res.setReqName(d.getReqName());
            facts = buildFacts(d, null, workspaceId);
            empty = personalChatEmpty(d);
        }

        res.setSuggestions(mid.isEmpty() ? overallSuggestions() : memberSuggestions());
        if (empty) {
            res.setReply(noDataReply(res, mid));
            return res;
        }

        AiConfig cfg = configService.resolve(userId, workspaceId);
        String system = "你是团队管理者的周期复盘助手。以下是系统统计好的事实，只作为数据来源。\n"
                + "硬性要求：\n"
                + "1. 只能引用事实；绝不编造任务、人名、版本、成果或数字，事实里没有的一律不写。\n"
                + "2. 所有数字与事实一致，不要自行加总、不要估算、不要写\"约\"\"左右\"。\n"
                + "3. 用中文纯 Markdown 输出，不要 ``` 围栏。默认先给 2~4 句总体结论，再按需要分节：\n"
                + "## 整体进展\n## 成员情况\n## 风险与阻塞\n## 测试与发布\n## 下一步建议\n"
                + "没有事实支撑的节直接省略，不要写\"无数据\"占位。\n"
                + "4. 用户提出调整（更短、只看某节、按人展开、换成列表、写给上级等）时，按最新要求重写整段回答，"
                + "保留关键数字，不要只回一句\"好的\"。\n"
                + "5. 不要出现\"AI\"\"根据数据\"\"以上\"这类字样，也不要写开场客套话。控制在 500 字以内。";

        StringBuilder u = new StringBuilder();
        u.append("复盘事实：\n\n").append(facts);
        String history = chatHistory(body.getHistory());
        if (!history.isEmpty()) {
            u.append("\n最近对话（只用于理解追问的指代，不是数据来源）：\n").append(history);
        }
        u.append("\n本轮要求：").append(message.isEmpty() ? "按默认结构总结" : message);

        AiClient.Reply reply = client.chat(cfg, system, u.toString(), false);
        String text = clean(reply.content);
        if (text.isEmpty()) {
            throw new AppException(502, "AI 返回了空内容，请重试一次");
        }
        res.setReply(text);
        res.setUsage(AiUsage.of(reply));
        return res;
    }

    /** 团队整体事实：复用起草用的事实块，补环比与成员行，避免模型只能看到汇总数字。 */
    private String teamChatFacts(ReviewTeamResponse d) {
        StringBuilder sb = new StringBuilder(buildTeamFacts(d));
        ReviewTeamResponse.Compare c = d.getCompare();
        if (c != null) {
            sb.append("\n较").append(nz(d.getPrevLabel())).append("：完成工作项 ")
                    .append(c.getCompleted()).append("（上期 ").append(c.getPrevCompleted()).append("）")
                    .append("、完成需求 ").append(c.getDemandCompleted()).append("（上期 ").append(c.getPrevDemandCompleted()).append("）")
                    .append("、登记工时 ").append(hours(c.getMinutes())).append("（上期 ").append(hours(c.getPrevMinutes())).append("）")
                    .append("、完成按期率 ").append(c.getOnTimeRate()).append("%（上期 ").append(c.getPrevOnTimeRate()).append("%）\n");
        }
        List<ReviewTeamResponse.MemberRow> members = d.getMembers();
        if (members != null && !members.isEmpty()) {
            sb.append("\n成员（快照与本期事件）：\n");
            int shown = 0;
            for (ReviewTeamResponse.MemberRow m : members) {
                if (shown++ >= MAX_CHAT_MEMBERS) {
                    sb.append("…另有 ").append(members.size() - MAX_CHAT_MEMBERS).append(" 人未列出\n");
                    break;
                }
                sb.append("- ").append(nz(m.getName()));
                if (m.getRoleTitle() != null && !m.getRoleTitle().isEmpty()) {
                    sb.append("（").append(m.getRoleTitle()).append("）");
                }
                sb.append("：完成 ").append(m.getDone()).append("、新增 ").append(m.getCreated())
                        .append("、推进 ").append(m.getStarted()).append("、在手 ").append(m.getOpen())
                        .append("、工时 ").append(hours(m.getMinutes()))
                        .append("、逾期 ").append(m.getOverdue()).append("、阻塞 ").append(m.getBlocked());
                if (m.getLoad() > 0) {
                    sb.append("、负载 ").append(m.getLoad()).append("%");
                } else if (m.isUnlogged()) {
                    sb.append("、负载未登记");
                }
                if (m.isIdle()) {
                    sb.append("、本周期无记录");
                }
                sb.append("\n");
            }
        }
        return sb.toString();
    }

    /** 单个成员事实：四个页签各取一页，数量用总数，条目最多 8 条。 */
    private String memberChatFacts(String workspaceId, String viewerId, ReviewTeamResponse d, String mid,
                                   ReviewTeamMemberPage done, AiReviewChatResponse res) {
        ReviewTeamMemberPage open = reviewTeamService.member(workspaceId, viewerId, d.getReqId(), d.getPeriod(),
                d.getOffset(), d.getOffset(), d.getWeekStart(), d.getWeekEnd(), mid, "open", 0, MAX_CHAT_ITEMS);
        ReviewTeamMemberPage risk = reviewTeamService.member(workspaceId, viewerId, d.getReqId(), d.getPeriod(),
                d.getOffset(), d.getOffset(), d.getWeekStart(), d.getWeekEnd(), mid, "risk", 0, MAX_CHAT_ITEMS);
        ReviewTeamMemberPage hour = reviewTeamService.member(workspaceId, viewerId, d.getReqId(), d.getPeriod(),
                d.getOffset(), d.getOffset(), d.getWeekStart(), d.getWeekEnd(), mid, "hours", 0, MAX_CHAT_ITEMS);
        res.setMemberName(done.getName());
        res.setLabel(done.getLabel());
        res.setPrevLabel(done.getPrevLabel());
        res.setRangeLabel(done.getRangeLabel());
        res.setWeekStart(done.getWeekStart());
        res.setWeekEnd(done.getWeekEnd());

        StringBuilder sb = new StringBuilder();
        sb.append("复盘对象：").append(nz(done.getName()));
        if (nz(done.getRoleTitle()).length() > 0) {
            sb.append("（").append(nz(done.getRoleTitle()));
            if (nz(done.getProjects()).length() > 0) {
                sb.append(" · ").append(nz(done.getProjects()));
            }
            sb.append("）");
        }
        sb.append("\n周期：").append(nz(done.getLabel())).append("（").append(done.getWeekStart()).append(" — ")
                .append(done.getWeekEnd()).append("）\n");
        sb.append("本期完成 ").append(done.getDone()).append(" 项（上期 ").append(done.getPrevDone()).append("）")
                .append("、在手 ").append(done.getOpen()).append(" 项")
                .append("、逾期 ").append(done.getOverdue()).append(" 项")
                .append("、阻塞 ").append(done.getBlocked()).append(" 项")
                .append("、登记工时 ").append(hours(done.getMinutes()))
                .append("（上期 ").append(hours(done.getPrevMinutes())).append("）\n");
        appendMemberItems(sb, "本期完成", done);
        appendMemberItems(sb, "当前在手", open);
        appendMemberItems(sb, "风险与阻塞", risk);
        appendMemberItems(sb, "工时记录", hour);
        return sb.toString();
    }

    private void appendMemberItems(StringBuilder sb, String title, ReviewTeamMemberPage page) {
        List<ReviewTeamMemberItem> items = page.getItems();
        if (items == null || items.isEmpty()) {
            return;
        }
        sb.append("\n").append(title).append("（共 ").append(page.getTotal()).append(" 项）：\n");
        for (ReviewTeamMemberItem it : items) {
            sb.append("- ").append(nz(it.getTitle()));
            if (it.getMinutes() > 0) {
                sb.append(" · ").append(hours(it.getMinutes()));
            }
            if (nz(it.getProjectName()).length() > 0) {
                sb.append("（").append(nz(it.getProjectName())).append("）");
            }
            if (nz(it.getExtra()).length() > 0) {
                sb.append(" · ").append(nz(it.getExtra()));
            }
            if (nz(it.getAt()).length() > 0) {
                sb.append(" · ").append(nz(it.getAt()));
            }
            sb.append("\n");
        }
        if (page.getTotal() > items.size()) {
            sb.append("…另有 ").append(page.getTotal() - items.size()).append(" 项未列出\n");
        }
    }

    private boolean teamChatEmpty(ReviewTeamResponse d) {
        ReviewTeamResponse.Stats s = d.getStats();
        ReviewTeamResponse.Pool pool = d.getPool();
        ReviewTeamResponse.Risks r = d.getRisks();
        int events = s.getDemands().getCreated() + s.getDemands().getCompleted()
                + s.getWorkItems().getCreated() + s.getWorkItems().getCompleted() + s.getWorkItems().getTransitionEvents()
                + s.getTests().getRuns() + s.getTests().getNewCases() + s.getTests().getNewDefects()
                + s.getDocs().getCreated() + s.getDocs().getUpdated() + s.getDocs().getPublished()
                + (d.getReleases() == null ? 0 : d.getReleases().getReleaseCount());
        int open = pool == null ? 0 : pool.getTaskOpen();
        int risk = r == null ? 0 : r.getOverdue() + r.getBlocked();
        int minutes = d.getPace() == null ? 0 : d.getPace().getMinutes();
        return events == 0 && open == 0 && risk == 0 && minutes == 0;
    }

    private boolean memberChatEmpty(ReviewTeamMemberPage p) {
        return p == null || (p.getDone() + p.getOpen() + p.getOverdue() + p.getBlocked() + p.getMinutes()) == 0;
    }

    private boolean personalChatEmpty(ReviewResponse d) {
        int done = d.getCompleted() == null ? 0 : d.getCompleted().size();
        int prog = d.getProgressTasks() == null ? 0 : d.getProgressTasks().size();
        int pending = d.getPendingDone() == null ? 0 : d.getPendingDone().size();
        return done + prog + pending + d.getDoing() + d.getBacklog() == 0;
    }

    private String noDataReply(AiReviewChatResponse res, String mid) {
        String range = nz(res.getRangeLabel());
        if (!mid.isEmpty()) {
            return "**" + nz(res.getMemberName()) + "** 在" + nz(res.getLabel()) + "（" + range + "）"
                    + "没有完成、在手、逾期 / 阻塞或工时记录。\n\n"
                    + "可以确认一下周期与项目范围是否正确；如果确实没有记录，等成员补登进展后再来复盘。";
        }
        return nz(res.getLabel()) + "（" + range + "）没有新增、流转、完成、测试、文档或发布记录，"
                + "当前也没有在手、逾期或阻塞的工作项。\n\n"
                + "先确认周期与项目范围是否正确；如果确实没有记录，可以换个周期或等项目产生进展后再复盘。";
    }

    /** 把最近几轮压成纯文本：只保留 user / assistant，单条截断，避免旧回答被当成新事实。 */
    private String chatHistory(List<AiReviewChatRequest.Turn> turns) {
        if (turns == null || turns.isEmpty()) {
            return "";
        }
        int start = Math.max(0, turns.size() - MAX_CHAT_TURNS);
        StringBuilder sb = new StringBuilder();
        for (int i = start; i < turns.size(); i++) {
            AiReviewChatRequest.Turn t = turns.get(i);
            if (t == null) {
                continue;
            }
            String role = "assistant".equalsIgnoreCase(nz(t.getRole())) ? "助手" : "用户";
            String text = nz(t.getContent());
            if (text.isEmpty()) {
                continue;
            }
            if (text.length() > MAX_CHAT_HISTORY_CHARS) {
                text = text.substring(0, MAX_CHAT_HISTORY_CHARS) + "…";
            }
            sb.append(role).append("：").append(text).append("\n");
        }
        return sb.toString();
    }

    private static List<String> overallSuggestions() {
        List<String> out = new java.util.ArrayList<String>();
        out.add("再简短些");
        out.add("按人展开");
        out.add("只看风险与阻塞");
        out.add("测试和发布推进怎么样");
        out.add("给下周的建议");
        return out;
    }

    private static List<String> memberSuggestions() {
        List<String> out = new java.util.ArrayList<String>();
        out.add("再简短些");
        out.add("重点说风险和阻塞");
        out.add("列出在手任务");
        out.add("给下一步建议");
        return out;
    }

    /** 把团队周回顾统计压成事实块：只列数字与清单，标签用团队页现成的口径 */
    String buildTeamFacts(ReviewTeamResponse d) {        StringBuilder sb = new StringBuilder();
        String range = fmt(d.getWeekStart()) + " — " + fmt(d.getWeekEnd());
        sb.append("周期：").append(nz(d.getLabel())).append("（").append(range).append("）\n");
        if (d.getReqName() != null && !d.getReqName().isEmpty()) {
            sb.append("范围：项目「").append(d.getReqName()).append("」\n");
        } else {
            sb.append("范围：全部项目\n");
        }

        ReviewTeamResponse.Stats s = d.getStats() == null ? new ReviewTeamResponse.Stats() : d.getStats();
        ReviewTeamResponse.Demands dm = s.getDemands();
        ReviewTeamResponse.Work w = s.getWorkItems();
        ReviewTeamResponse.Tests t = s.getTests();
        ReviewTeamResponse.DocSummary doc = s.getDocs();

        sb.append("\n需求：新增 ").append(dm.getCreated()).append(" 个、完成 ").append(dm.getCompleted())
                .append(" 个、成功生产发布覆盖 ").append(dm.getReleased()).append(" 个");
        if (dm.getClosed() > 0) {
            sb.append("、评审不通过或以重复关闭 ").append(dm.getClosed()).append(" 个");
        }
        if (dm.getCancelled() > 0) {
            sb.append("、取消 ").append(dm.getCancelled()).append(" 个");
        }
        sb.append("\n");

        sb.append("工作项：新增 ").append(w.getCreated()).append(" 个（故事 ").append(w.getStory())
                .append("、任务 ").append(w.getTask()).append("、缺陷 ").append(w.getBug()).append("）");
        sb.append("；完成 ").append(w.getCompleted()).append(" 个");
        sb.append("；流转 ").append(w.getTransitionEvents()).append(" 次（涉及 ").append(w.getTransitionItems())
                .append(" 项）：进入处理中 ").append(w.getEnteredDoing())
                .append("、提测 ").append(w.getTestRequested())
                .append("、进入测试中 ").append(w.getEnteredTesting());
        sb.append("\n");

        sb.append("测试：新增用例 ").append(t.getNewCases()).append(" 条、执行 ").append(t.getRuns())
                .append(" 次、通过率 ").append(t.getPassRate()).append("%、失败 ").append(t.getFailed())
                .append(" 次；新登记缺陷 ").append(t.getNewDefects()).append(" 个、修复 ").append(t.getFixed())
                .append(" 个、待回归 ").append(t.getPendingRetest()).append(" 个");
        sb.append("\n");

        sb.append("文档：新增 ").append(doc.getCreated()).append(" 篇、更新 ").append(doc.getUpdated())
                .append(" 篇、发布 ").append(doc.getPublished()).append(" 篇、草稿积压 ").append(doc.getDraftBacklog()).append(" 篇");
        sb.append("\n");

        ReviewTeamResponse.Pace p = d.getPace() == null ? new ReviewTeamResponse.Pace() : d.getPace();
        if (p.getDueTotal() > 0) {
            sb.append("截止在本周期：共 ").append(p.getDueTotal()).append(" 项、按期 ").append(p.getDueOnTime())
                    .append(" 项、延期 ").append(p.getDueLate()).append(" 项、按期率 ").append(p.getDueRate()).append("%\n");
        }
        if (p.getTestPlanTotal() > 0) {
            sb.append("测试计划：完成 ").append(p.getTestPlanDone()).append(" / ").append(p.getTestPlanTotal()).append("\n");
        }

        ReviewTeamResponse.Risks r = d.getRisks() == null ? new ReviewTeamResponse.Risks() : d.getRisks();
        sb.append("风险快照：逾期 ").append(r.getOverdue()).append(" 项、阻塞 ").append(r.getBlocked())
                .append(" 项、P0 ").append(r.getP0()).append(" 项、待发布 ").append(r.getPendingRelease())
                .append(" 项、发布逾期 ").append(r.getReleaseOverdue())
                .append(" 项、测试计划逾期 ").append(r.getTestPlanOverdue());
        if (r.getIdle() > 0) {
            sb.append("、本周期无活动成员 ").append(r.getIdle()).append(" 人");
        }
        sb.append("\n");

        if (r.getNextItems() != null && !r.getNextItems().isEmpty()) {
            sb.append("下周（").append(nz(r.getNextRange())).append("）到期或里程碑（最多 5 条）：\n");
            for (ReviewTeamResponse.DetailItem it : r.getNextItems()) {
                sb.append("- ").append(nz(it.getTitle()));
                if (it.getMeta() != null && !it.getMeta().isEmpty()) {
                    sb.append("（").append(it.getMeta()).append("）");
                }
                if (it.getAt() != null && !it.getAt().isEmpty()) {
                    sb.append(" · ").append(it.getAt());
                }
                sb.append("\n");
            }
        }

        if (d.getProjects() != null && d.getProjects().size() > 1) {
            sb.append("项目进展：\n");
            int shown = 0;
            for (ReviewTeamResponse.ProjectRow pr : d.getProjects()) {
                if (shown++ >= 8) break;
                sb.append("- ").append(nz(pr.getName()))
                        .append("：需求完成 ").append(pr.getDemandCompleted()).append(" / ").append(pr.getDemandCreated())
                        .append("、工作项完成 ").append(pr.getTaskDone()).append(" / ").append(pr.getTaskCreated())
                        .append("\n");
            }
        }
        return sb.toString();
    }

    // ==================== 事实拼装 ====================

    /**
     * 把回顾数据压成"人能读、模型不费劲"的事实块。
     * 刻意不用 JSON：模型读到 JSON 容易开始"补字段"，读到清单更老实。
     */
    String buildFacts(ReviewResponse d, String note, String workspaceId) {
        StringBuilder sb = new StringBuilder();
        Map<String, String> catNames = new HashMap<String, String>();
        for (com.hourglass.entity.Category c : metaCache.categories(workspaceId)) {
            catNames.put(c.getId(), c.getName());
        }
        String range = fmt(d.getWeekStart()) + " — " + fmt(d.getWeekEnd());
        sb.append("周期：").append(nz(d.getLabel())).append("（").append(range).append("）\n");
        if (d.getReqName() != null && !d.getReqName().isEmpty()) {
            sb.append("范围：项目「").append(d.getReqName()).append("」\n");
        }

        ReviewResponse.Stats s = d.getStats() == null ? new ReviewResponse.Stats() : d.getStats();
        sb.append("统计：完成 ").append(s.getDone()).append(" 项");
        if (s.getWithDue() > 0) {
            sb.append("；按期率 ").append(s.getOnTimeRate()).append("%（有截止日期 ").append(s.getWithDue())
                    .append(" 项、延期 ").append(s.getLate()).append(" 项）");
        } else {
            sb.append("；完成项都没有设截止日期，不计按期率");
        }
        sb.append("；当前进行中 ").append(d.getDoing()).append(" 项、待处理 ").append(d.getBacklog()).append(" 项");
        if (d.getCounts() != null) {
            sb.append("；逾期 ").append(d.getCounts().getOver()).append(" 项")
                    .append("、今日到期 ").append(d.getCounts().getToday()).append(" 项");
        }
        sb.append("；P0 未关闭 ").append(d.getOpenP0()).append(" 项\n");

        ReviewResponse.WorkMinutes w = d.getWorkMinutes();
        if (w != null && (w.getMineWeek() > 0 || w.getMine() > 0)) {
            sb.append("工时：我的本周期 ").append(hours(w.getMineWeek()))
                    .append("；我的累计 ").append(hours(w.getMine())).append("\n");
        }

        List<Task> done = d.getCompleted();
        if (!done.isEmpty()) {
            sb.append("\n已完成（共 ").append(done.size()).append(" 项）：\n");
            for (int i = 0; i < done.size() && i < MAX_DONE_ITEMS; i++) {
                Task t = done.get(i);
                sb.append(i + 1).append(". ").append(t.getTitle())
                        .append("（").append(moduleName(catNames, t.getCategoryId())).append(" · ").append(nz(t.getOwner()));
                if (t.getCompletedAt() != null) {
                    sb.append(" · ").append(fmt(t.getCompletedAt().toLocalDate().toString()));
                }
                /* 延期只在"有截止日期且真的晚了"时写出，模型看到才会放进风险那节 */
                if (t.getCompletedAt() != null && t.getDueDate() != null
                        && t.getCompletedAt().toLocalDate().isAfter(t.getDueDate())) {
                    sb.append(" · 延期完成");
                }
                sb.append("）\n");
            }
            if (done.size() > MAX_DONE_ITEMS) {
                sb.append("…另有 ").append(done.size() - MAX_DONE_ITEMS).append(" 项未列出\n");
            }
        }

        List<Task> progress = d.getProgressTasks();
        if (!progress.isEmpty()) {
            sb.append("\n进行中（共 ").append(progress.size()).append(" 项）：\n");
            for (int i = 0; i < progress.size() && i < MAX_PROGRESS_ITEMS; i++) {
                Task t = progress.get(i);
                sb.append(i + 1).append(". ").append(t.getTitle())
                        .append("（进度 ").append(t.getProgress() == null ? 0 : t.getProgress()).append("%");
                if (t.getOwner() != null && !t.getOwner().isEmpty()) {
                    sb.append(" · ").append(t.getOwner());
                }
                if (t.getDueDate() != null) {
                    sb.append(" · 截止 ").append(t.getDueDate().toString());
                }
                sb.append("）\n");
            }
        }

        List<Task> pending = d.getPendingDone();
        if (!pending.isEmpty()) {
            sb.append("\n进度 100% 但还没移入已完成列（共 ").append(pending.size()).append(" 项）：\n");
            for (Task t : pending) {
                sb.append("- ").append(t.getTitle()).append("\n");
            }
        }

        List<ReqProgress> reqs = d.getReqDist();
        if (!reqs.isEmpty()) {
            sb.append("\n项目进展：\n");
            for (ReqProgress r : reqs) {
                sb.append("- ").append(nz(r.getName())).append(" ").append(r.getProgressPct())
                        .append("%（").append(r.getDoneCount()).append("/").append(r.getTaskCount()).append(" 项）\n");
            }
        }

        List<ReviewResponse.MemberStat> members = d.getMembers();
        if (members.size() > 1) {
            sb.append("\n成员完成：\n");
            for (ReviewResponse.MemberStat m : members) {
                sb.append("- ").append(nz(m.getName())).append(" ").append(m.getCount()).append(" 项\n");
            }
        }

        if (note != null && !note.trim().isEmpty()) {
            String n = note.trim();
            if (n.length() > MAX_NOTE_CHARS) {
                n = n.substring(0, MAX_NOTE_CHARS);
            }
            sb.append("\n当事人补充（任务里没记录，但确实做了，可以写进周报）：\n").append(n).append("\n");
        }
        return sb.toString();
    }

    // ==================== 工具 ====================

    /** 去掉 ``` 围栏（模型偶尔无视"只输出 JSON"仍会包一层） */
    static String stripFence(String content) {
        String text = content == null ? "" : content.trim();
        if (text.startsWith("```")) {
            int nl = text.indexOf('\n');
            if (nl >= 0) {
                text = text.substring(nl + 1);
            }
            int fence = text.lastIndexOf("```");
            if (fence >= 0) {
                text = text.substring(0, fence);
            }
            text = text.trim();
        }
        return text;
    }

    private static String jsonText(JsonNode root, String key) {
        JsonNode node = root.get(key);
        return node == null || node.isNull() ? "" : node.asText("").trim();
    }

    /**
     * 输出清洗：去掉 ``` 围栏、去掉开场的"好的，以下是周报"、压掉多余空行。
     * 这些是模型最常见的三种越界，前端做不划算（复制按钮也要干净文本）。
     */
    static String clean(String content) {
        if (content == null) {
            return "";
        }
        String s = content.trim();
        if (s.startsWith("```")) {
            int nl = s.indexOf('\n');
            if (nl > 0) {
                s = s.substring(nl + 1);
            }
            int end = s.lastIndexOf("```");
            if (end >= 0) {
                s = s.substring(0, end);
            }
        }
        s = s.replace("\r\n", "\n").trim();
        /* 去掉"好的/以下是…"这类开场，只删第一行且不是标题时 */
        String[] lines = s.split("\n", 2);
        if (lines.length == 2 && !lines[0].trim().startsWith("#")) {
            String first = lines[0].trim();
            if (first.length() <= 40 && (first.startsWith("好的") || first.startsWith("以下是")
                    || first.startsWith("这是") || first.endsWith("：") || first.endsWith(":"))) {
                s = lines[1].trim();
            }
        }
        return s.replaceAll("\n{3,}", "\n\n").trim();
    }

    private static String fmt(String iso) {
        if (iso == null || iso.isEmpty()) {
            return "";
        }
        try {
            return LocalDate.parse(iso).format(MD);
        } catch (Exception e) {
            return iso;
        }
    }

    /** 分钟 → "3.5 小时"（模型用量词比数字更不容易写错） */
    private static String hours(int minutes) {
        if (minutes <= 0) {
            return "0 小时";
        }
        return String.format(java.util.Locale.ROOT, "%.1f 小时", minutes / 60.0);
    }

    private static String nz(String s) {
        return s == null ? "" : s.trim();
    }

    /** 模块ID→名称；未指定或已删模块不硬造名字，留空即可 */
    private static String moduleName(Map<String, String> catNames, String categoryId) {
        if (categoryId == null || categoryId.isEmpty()) {
            return "";
        }
        String name = catNames.get(categoryId);
        return name == null ? "" : name.trim();
    }
}
