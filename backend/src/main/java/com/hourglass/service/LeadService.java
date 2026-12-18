package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Ids;
import com.hourglass.common.Nos;
import com.hourglass.common.Paging;
import com.hourglass.common.Texts;
import com.hourglass.dto.DemandSaveRequest;
import com.hourglass.dto.LeadConvertRequest;
import com.hourglass.dto.LeadCreateRequest;
import com.hourglass.dto.LeadMergeRequest;
import com.hourglass.dto.LeadRef;
import com.hourglass.dto.LeadRejectRequest;
import com.hourglass.dto.LeadSimilarView;
import com.hourglass.dto.LeadSummary;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.PublicLeadRequest;
import com.hourglass.dto.SimilarSourceRow;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.Demand;
import com.hourglass.entity.DemandLead;
import com.hourglass.entity.DemandLeadLog;
import com.hourglass.mapper.DemandLeadLogMapper;
import com.hourglass.mapper.DemandLeadMapper;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.UserMapper;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 业务线索池：需求池前的轻量收件层。
 *
 * <p>状态只有四个：triage 待梳理 → converted 已转需求 / merged 已合并 / rejected 不采纳。
 * 线索标题与已有需求/其它待梳理线索做字面查重（与需求查重同一套中文二元组口径），只做提示不阻断；
 * 转需求直接复用 {@link DemandService#create}，因此编号、评审流程、可见范围与需求池完全一致。</p>
 */
@Service
public class LeadService {

    public static final String STATUS_TRIAGE = "triage";
    public static final String STATUS_CONVERTED = "converted";
    public static final String STATUS_MERGED = "merged";
    public static final String STATUS_REJECTED = "rejected";

    static final String ACTION_CREATE = "create";
    static final String ACTION_CONVERT = "convert";
    static final String ACTION_MERGE = "merge";
    static final String ACTION_REJECT = "reject";

    /** 与 DemandQualityService 同一查重阈值：共享二元组 ≥3、dice ≥0.34、最多 3 条 */
    private static final int MIN_SHARED = 3;
    private static final double MIN_SCORE = 0.34;
    private static final int MAX_SIMILAR = 3;
    private static final int SIMILAR_DEMAND_SCAN = 300;
    private static final int SIMILAR_LEAD_SCAN = 200;

    private final DemandLeadMapper leadMapper;
    private final DemandLeadLogMapper logMapper;
    private final DemandMapper demandMapper;
    private final DemandService demandService;
    private final ProjectAccessService projectAccess;
    private final NumberSeqService numberSeq;
    private final NotificationEventService notifications;
    private final MailDeliveryService mailDelivery;
    private final UserMapper userMapper;

    public LeadService(DemandLeadMapper leadMapper, DemandLeadLogMapper logMapper, DemandMapper demandMapper,
                       DemandService demandService, ProjectAccessService projectAccess, NumberSeqService numberSeq,
                       NotificationEventService notifications, MailDeliveryService mailDelivery,
                       UserMapper userMapper) {
        this.leadMapper = leadMapper;
        this.logMapper = logMapper;
        this.demandMapper = demandMapper;
        this.demandService = demandService;
        this.projectAccess = projectAccess;
        this.numberSeq = numberSeq;
        this.notifications = notifications;
        this.mailDelivery = mailDelivery;
        this.userMapper = userMapper;
    }

    /* ==================== 查询 ==================== */

    public PageResult<DemandLead> list(String workspaceId, String userId, String status, String q,
                                       String sourceType, boolean mine, String demandId,
                                       Integer offset, Integer limit) {
        int off = Paging.offset(offset);
        int lim = Paging.limit(limit);
        String st = normalizeStatus(status);
        String keyword = Texts.trimToNull(q);
        Integer leadNo = null;
        if (keyword != null) {
            keyword = Texts.cut(keyword, 80);
            Integer parsed = Nos.parseLead(keyword);
            if (parsed != null) {
                leadNo = parsed;
                keyword = null;
            }
        }
        String source = Texts.trimToNull(sourceType);
        if (source != null) {
            source = Texts.cut(source, 32);
        }
        String mineUserId = mine ? userId : null;
        String demand = Texts.trimToNull(demandId);
        int total = leadMapper.countPage(workspaceId, st, keyword, leadNo, source, mineUserId, demand);
        if (total == 0 || off >= total) {
            return PageResult.of(new ArrayList<DemandLead>(), total, off, lim);
        }
        List<DemandLead> items = leadMapper.selectPage(workspaceId, st, keyword, leadNo, source,
                mineUserId, demand, off, lim);
        enrichList(workspaceId, userId, items);
        return PageResult.of(items, total, off, lim);
    }

    public LeadSummary summary(String workspaceId, String userId) {
        LeadSummary s = new LeadSummary();
        s.setTriage(leadMapper.countByStatus(workspaceId, STATUS_TRIAGE));
        s.setConverted(leadMapper.countByStatus(workspaceId, STATUS_CONVERTED));
        s.setMerged(leadMapper.countByStatus(workspaceId, STATUS_MERGED));
        s.setRejected(leadMapper.countByStatus(workspaceId, STATUS_REJECTED));
        s.setAll(leadMapper.countByStatus(workspaceId, null));
        s.setMine(leadMapper.countMine(workspaceId, userId));
        s.setToday(leadMapper.countToday(workspaceId));
        return s;
    }

    public DemandLead detail(String workspaceId, String userId, String leadId) {
        DemandLead lead = requireLead(workspaceId, leadId);
        fill(workspaceId, userId, lead, true, null, null);
        return lead;
    }

    public PageResult<DemandLeadLog> logs(String workspaceId, String userId, String leadId,
                                          Integer offset, Integer limit) {
        requireLead(workspaceId, leadId);
        int off = Paging.offset(offset);
        int lim = Paging.limit(limit);
        int total = logMapper.countByLead(workspaceId, leadId);
        List<DemandLeadLog> items = total <= off ? new ArrayList<DemandLeadLog>()
                : logMapper.selectPage(workspaceId, leadId, off, lim);
        for (DemandLeadLog item : items) {
            item.setActionLabel(actionLabel(item.getAction()));
        }
        return PageResult.of(items, total, off, lim);
    }

    /* ==================== 登记 ==================== */

    @Transactional
    public DemandLead create(String userId, String workspaceId, LeadCreateRequest req) {
        AppUser u = userMapper.selectById(userId);
        DemandLead lead = new DemandLead();
        lead.setId(Ids.gen("L"));
        lead.setWorkspaceId(workspaceId);
        lead.setTitle(Texts.cut(req.getTitle().trim(), 120));
        lead.setDescription(cutOrNull(req.getDescription(), 4000));
        lead.setScene(cutOrNull(req.getScene(), 200));
        lead.setSourceType(defaultIfBlank(req.getSourceType(), "内部", 32));
        lead.setSourceName(cutOrEmpty(req.getSourceName(), 64));
        lead.setCustomer(cutOrNull(req.getCustomer(), 120));
        lead.setSubmitterUserId(userId);
        String name = Texts.trimToNull(req.getSubmitterName());
        if (name == null) {
            name = displayNameOf(u);
        }
        if (name == null) {
            name = "同事";
        }
        lead.setSubmitterName(Texts.cut(name, 64));
        String email = Texts.trimToNull(req.getSubmitterEmail());
        if (email == null && u != null) {
            email = Texts.trimToNull(u.getEmail());
        }
        lead.setSubmitterEmail(email == null ? null : Texts.cut(email, 254));
        lead.setSubmitterRole(cutOrNull(req.getSubmitterRole(), 64));
        lead.setStatus(STATUS_TRIAGE);
        lead.setCreatedBy(userId);
        insertWithNo(lead);
        addLog(workspaceId, lead.getId(), ACTION_CREATE, userId, lead.getSubmitterName(),
                lead.getSubmitterName() + " 提交了线索");
        return detail(workspaceId, userId, lead.getId());
    }

    /** 公开线索收集页：访客匿名提交，submitterUserId / createdBy 为空，后续按邮箱回填。 */
    @Transactional
    public DemandLead createFromIntake(String workspaceId, PublicLeadRequest req, String normalizedEmail) {
        DemandLead lead = new DemandLead();
        lead.setId(Ids.gen("L"));
        lead.setWorkspaceId(workspaceId);
        lead.setTitle(Texts.cut(req.getTitle().trim(), 120));
        lead.setDescription(cutOrNull(req.getDescription(), 4000));
        lead.setScene(cutOrNull(req.getScene(), 200));
        lead.setSourceType(defaultIfBlank(req.getSourceType(), "公开提交", 32));
        lead.setSourceName(cutOrEmpty(req.getSourceName(), 64));
        lead.setCustomer(cutOrNull(req.getCustomer(), 120));
        lead.setSubmitterUserId(null);
        String name = Texts.trimToNull(req.getSubmitterName());
        lead.setSubmitterName(Texts.cut(name == null ? "访客" : name, 64));
        lead.setSubmitterEmail(normalizedEmail);
        lead.setSubmitterRole(cutOrNull(req.getSubmitterRole(), 64));
        lead.setStatus(STATUS_TRIAGE);
        lead.setCreatedBy(null);
        insertWithNo(lead);
        addLog(workspaceId, lead.getId(), ACTION_CREATE, null, lead.getSubmitterName(),
                lead.getSubmitterName() + " 通过线索收集页提交了线索");
        return lead;
    }

    /* ==================== 处理 ==================== */

    /**
     * 转为新需求（reqId 非空）或关联已有需求（demandId 非空）。
     * 新建走 DemandService.create：需要所属项目写权限，编号与评审流程同需求池；回告提交人为默认行为。
     */
    @Transactional
    public DemandLead convert(String userId, String workspaceId, String leadId, LeadConvertRequest req) {
        DemandLead lead = leadMapper.selectByIdForUpdate(workspaceId, leadId);
        if (lead == null) {
            throw AppException.notFound("线索不存在");
        }
        requireTriage(lead);
        String demandId = req == null ? null : Texts.trimToNull(req.getDemandId());
        boolean existing = demandId != null;
        Demand demand;
        if (existing) {
            demand = demandService.getVisible(workspaceId, userId, demandId);
            if (isClosedDemand(demand)) {
                throw AppException.badRequest("已关闭的需求不能关联线索，请选择待评审或进行中的需求");
            }
        } else {
            DemandSaveRequest dr = new DemandSaveRequest();
            String reqId = req == null ? null : Texts.trimToNull(req.getReqId());
            if (reqId == null) {
                throw AppException.badRequest("请选择所属项目");
            }
            dr.setReqId(reqId);
            String title = req == null ? null : Texts.trimToNull(req.getTitle());
            if (title == null) {
                title = Texts.trimToNull(lead.getTitle());
            }
            dr.setTitle(Texts.cut(title == null ? "未命名需求" : title, 80));
            String desc = req == null ? null : Texts.trimToNull(req.getDescription());
            if (desc == null) {
                desc = buildDemandDescription(lead);
            }
            dr.setDescription(desc);
            dr.setSource(buildDemandSource(lead));
            if (req != null) {
                dr.setItemKind(Texts.trimToNull(req.getItemKind()));
                dr.setCategoryId(Texts.trimToNull(req.getCategoryId()));
                dr.setPriority(Texts.trimToNull(req.getPriority()));
                dr.setAcceptText(Texts.trimToNull(req.getAcceptText()));
            }
            demand = demandService.create(userId, workspaceId, dr);
        }
        if (leadMapper.updateConverted(workspaceId, leadId, demand.getId()) != 1) {
            throw AppException.conflict("该线索已处理，请刷新后重试");
        }
        String actorName = actorName(userId);
        boolean notify = req == null || req.getNotify() == null || req.getNotify();
        String code = Nos.demand(demand.getDemandNo());
        String detail = existing
                ? actorName + " 将线索关联到已有需求 " + code + (notify ? "，已回告提交人" : "")
                : actorName + " 转为需求 " + code + "（待评审）" + (notify ? "，已回告提交人" : "");
        addLog(workspaceId, leadId, ACTION_CONVERT, userId, actorName, detail);
        notifySubmitter(lead, userId,
                existing ? "你提交的线索已关联到需求 " + code : "你提交的线索已转为需求 " + code,
                "线索「" + lead.getTitle() + "」已" + (existing ? "关联到需求 " : "转为需求 ") + code
                        + "「" + demand.getTitle() + "」，当前状态：" + demandStatusLabel(demand.getStatus(), demand.getCloseReason()) + "。",
                notify);
        return detail(workspaceId, userId, leadId);
    }

    /** 批量合并重复线索：sourceIds 全部合到 targetId（均须为待梳理；任何一条不满足则整体回滚）。 */
    @Transactional
    public Map<String, Object> merge(String userId, String workspaceId, LeadMergeRequest req) {
        String targetId = req == null ? null : Texts.trimToNull(req.getTargetId());
        if (targetId == null) {
            throw AppException.badRequest("请选择合并到的目标线索");
        }
        LinkedHashSet<String> ids = new LinkedHashSet<String>();
        if (req.getSourceIds() != null) {
            for (String raw : req.getSourceIds()) {
                String id = Texts.trimToNull(raw);
                if (id != null && !id.equals(targetId)) {
                    ids.add(id);
                }
            }
        }
        if (ids.isEmpty()) {
            throw AppException.badRequest("请至少选择一条待合并的线索");
        }
        DemandLead target = leadMapper.selectByIdForUpdate(workspaceId, targetId);
        if (target == null) {
            throw AppException.notFound("目标线索不存在");
        }
        requireTriage(target);
        String targetCode = Nos.lead(target.getLeadNo());
        String actorName = actorName(userId);
        boolean notify = req.getNotify() == null || req.getNotify();
        int merged = 0;
        for (String sourceId : ids) {
            DemandLead source = leadMapper.selectByIdForUpdate(workspaceId, sourceId);
            if (source == null) {
                throw AppException.notFound("线索不存在：" + sourceId);
            }
            requireTriage(source);
            if (leadMapper.updateMerged(workspaceId, sourceId, targetId) != 1) {
                throw AppException.conflict("线索 " + Nos.lead(source.getLeadNo()) + " 已处理，请刷新后重试");
            }
            addLog(workspaceId, sourceId, ACTION_MERGE, userId, actorName,
                    actorName + " 将线索合并到 " + targetCode + "（" + target.getTitle() + "）"
                            + (notify ? "，已回告提交人" : ""));
            notifySubmitter(source, userId, "你提交的线索已合并处理",
                    "你提交的线索「" + source.getTitle() + "」已合并到线索 " + targetCode
                            + "「" + target.getTitle() + "」，后续由产品统一跟进。", notify);
            merged++;
        }
        addLog(workspaceId, targetId, ACTION_MERGE, userId, actorName,
                actorName + " 合并了 " + merged + " 条重复线索");
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("target", detail(workspaceId, userId, targetId));
        out.put("merged", merged);
        return out;
    }

    @Transactional
    public DemandLead reject(String userId, String workspaceId, String leadId, LeadRejectRequest req) {
        DemandLead lead = leadMapper.selectByIdForUpdate(workspaceId, leadId);
        if (lead == null) {
            throw AppException.notFound("线索不存在");
        }
        requireTriage(lead);
        String reason = Texts.trimToNull(req == null ? null : req.getReason());
        if (reason == null) {
            reason = "不在规划范围";
        }
        reason = Texts.cut(reason, 40);
        String note = cutOrNull(req == null ? null : req.getNote(), 500);
        if (leadMapper.updateRejected(workspaceId, leadId, reason, note) != 1) {
            throw AppException.conflict("该线索已处理，请刷新后重试");
        }
        String actorName = actorName(userId);
        boolean notify = req == null || req.getNotify() == null || req.getNotify();
        addLog(workspaceId, leadId, ACTION_REJECT, userId, actorName,
                actorName + " 不采纳：" + reason + (note == null ? "" : "（" + note + "）")
                        + (notify ? "，已回告提交人" : ""));
        notifySubmitter(lead, userId, "你提交的线索暂不采纳",
                "你提交的线索「" + lead.getTitle() + "」暂不采纳，原因：" + reason
                        + (note == null ? "" : "（" + note + "）"), notify);
        return detail(workspaceId, userId, leadId);
    }

    /* ==================== 内部 ==================== */

    private DemandLead requireLead(String workspaceId, String leadId) {
        DemandLead lead = leadMapper.selectById(workspaceId, leadId);
        if (lead == null) {
            throw AppException.notFound("线索不存在");
        }
        return lead;
    }

    private static void requireTriage(DemandLead lead) {
        if (!STATUS_TRIAGE.equals(lead.getStatus())) {
            throw AppException.conflict("该线索已处理（" + statusLabel(lead.getStatus()) + "）");
        }
    }

    private void insertWithNo(DemandLead lead) {
        for (int attempt = 0; attempt < 3; attempt++) {
            lead.setLeadNo(numberSeq.nextLead(lead.getWorkspaceId()));
            try {
                leadMapper.insert(lead);
                return;
            } catch (DuplicateKeyException e) {
                String message = e.getMessage();
                if (message == null || !message.contains("uk_demand_lead_no")) {
                    throw e;
                }
            }
        }
        throw AppException.badRequest("线索编号生成冲突，请重试");
    }

    private void addLog(String workspaceId, String leadId, String action, String actorId,
                        String actorName, String detail) {
        DemandLeadLog log = new DemandLeadLog();
        log.setWorkspaceId(workspaceId);
        log.setLeadId(leadId);
        log.setAction(action);
        log.setActorId(actorId);
        log.setActorName(actorName == null ? "" : Texts.cut(actorName, 64));
        log.setDetail(Texts.cut(detail == null ? "" : detail, 500));
        logMapper.insert(log);
    }

    private void notifySubmitter(DemandLead lead, String actorId, String title, String body, boolean notify) {
        if (!notify) {
            return;
        }
        String submitterUserId = Texts.trimToNull(lead.getSubmitterUserId());
        if (submitterUserId != null) {
            if (submitterUserId.equals(actorId)) {
                return;
            }
            notifications.notifyLinkedActor(actorId, submitterUserId, lead.getWorkspaceId(),
                    UserNotificationPreferenceService.DEMAND_STATUS, title, body, "lead", lead.getId(), null);
            return;
        }
        String email = Texts.trimToNull(lead.getSubmitterEmail());
        if (email != null) {
            mailDelivery.enqueue(email, title, body, "lead_update", lead.getId(), lead.getWorkspaceId());
        }
    }

    private void enrichList(String workspaceId, String userId, List<DemandLead> items) {
        if (items == null || items.isEmpty()) {
            return;
        }
        List<SimilarSourceRow> demandRows = null;
        List<DemandLead> leadRows = null;
        boolean anyTriage = false;
        for (DemandLead item : items) {
            if (STATUS_TRIAGE.equals(item.getStatus())) {
                anyTriage = true;
                break;
            }
        }
        if (anyTriage) {
            List<SimilarSourceRow> raw = demandMapper.selectSimilarSources(
                    workspaceId, projectAccess.viewerScope(workspaceId, userId), null, SIMILAR_DEMAND_SCAN);
            demandRows = raw == null ? new ArrayList<SimilarSourceRow>() : raw;
            List<DemandLead> open = leadMapper.selectOpenTriage(workspaceId, SIMILAR_LEAD_SCAN);
            leadRows = open == null ? new ArrayList<DemandLead>() : open;
        }
        for (DemandLead item : items) {
            fill(workspaceId, userId, item, STATUS_TRIAGE.equals(item.getStatus()), demandRows, leadRows);
        }
    }

    private void fill(String workspaceId, String userId, DemandLead lead, boolean withSimilar,
                      List<SimilarSourceRow> demandRows, List<DemandLead> leadRows) {
        lead.setLeadCode(Nos.lead(lead.getLeadNo()));
        lead.setStatusLabel(statusLabel(lead.getStatus()));
        if (Texts.trimToNull(lead.getLinkedDemandId()) != null) {
            lead.setLinkedDemand(demandRef(workspaceId, userId, lead.getLinkedDemandId()));
        }
        if (Texts.trimToNull(lead.getMergedIntoId()) != null) {
            DemandLead target = leadMapper.selectById(workspaceId, lead.getMergedIntoId());
            if (target != null) {
                lead.setMergedInto(leadRef(target));
            }
        }
        if (withSimilar) {
            if (demandRows == null) {
                List<SimilarSourceRow> raw = demandMapper.selectSimilarSources(
                        workspaceId, projectAccess.viewerScope(workspaceId, userId), null, SIMILAR_DEMAND_SCAN);
                demandRows = raw == null ? new ArrayList<SimilarSourceRow>() : raw;
            }
            if (leadRows == null) {
                List<DemandLead> open = leadMapper.selectOpenTriage(workspaceId, SIMILAR_LEAD_SCAN);
                leadRows = open == null ? new ArrayList<DemandLead>() : open;
            }
            lead.setSimilar(similarOf(workspaceId, userId, lead, demandRows, leadRows));
        }
    }

    private LeadRef demandRef(String workspaceId, String userId, String demandId) {
        Demand d = demandMapper.selectById(demandId);
        if (d == null || !workspaceId.equals(d.getWorkspaceId())) {
            return null;
        }
        if (Texts.trimToNull(d.getReqId()) != null
                && !projectAccess.canView(workspaceId, userId, d.getReqId())) {
            return null;
        }
        LeadRef ref = new LeadRef();
        ref.setKind("demand");
        ref.setId(d.getId());
        ref.setCode(Nos.demand(d.getDemandNo()));
        ref.setTitle(d.getTitle());
        ref.setStatus(effectiveDemandStatus(d.getStatus(), d.getCloseReason()));
        ref.setStatusLabel(demandStatusLabel(d.getStatus(), d.getCloseReason()));
        ref.setReqId(d.getReqId());
        return ref;
    }

    private static LeadRef leadRef(DemandLead target) {
        LeadRef ref = new LeadRef();
        ref.setKind("lead");
        ref.setId(target.getId());
        ref.setCode(Nos.lead(target.getLeadNo()));
        ref.setTitle(target.getTitle());
        ref.setStatus(target.getStatus());
        ref.setStatusLabel(statusLabel(target.getStatus()));
        return ref;
    }

    private List<LeadSimilarView> similarOf(String workspaceId, String userId, DemandLead lead,
                                            List<SimilarSourceRow> demandRows, List<DemandLead> leadRows) {
        List<ScoredSimilar> scored = new ArrayList<ScoredSimilar>();
        Set<String> titleKeys = DemandQualityService.keys(lead.getTitle());
        if (titleKeys.size() < 2) {
            return new ArrayList<LeadSimilarView>();
        }
        for (SimilarSourceRow row : demandRows) {
            if (row == null || Texts.trimToNull(row.getTitle()) == null || row.getId() == null) {
                continue;
            }
            if (Texts.trimToNull(row.getProjectId()) != null
                    && !projectAccess.canView(workspaceId, userId, row.getProjectId())) {
                continue;
            }
            Set<String> other = DemandQualityService.keys(row.getTitle());
            int shared = sharedCount(titleKeys, other);
            if (shared < MIN_SHARED || other.isEmpty()) {
                continue;
            }
            double dice = 2.0 * shared / (titleKeys.size() + other.size());
            if (dice < MIN_SCORE) {
                continue;
            }
            LeadSimilarView v = new LeadSimilarView();
            v.setKind("demand");
            v.setId(row.getId());
            v.setCode(Nos.demand(row.getItemNo()));
            v.setTitle(row.getTitle());
            v.setState(row.getStatus());
            v.setStateLabel(demandStatusLabel(row.getStatus(), null));
            v.setNote("相似度 " + Math.round(dice * 100) + "%");
            scored.add(new ScoredSimilar(dice, v));
        }
        for (DemandLead otherLead : leadRows) {
            if (otherLead == null || otherLead.getId() == null || otherLead.getId().equals(lead.getId())) {
                continue;
            }
            Set<String> other = DemandQualityService.keys(otherLead.getTitle());
            int shared = sharedCount(titleKeys, other);
            if (shared < MIN_SHARED || other.isEmpty()) {
                continue;
            }
            double dice = 2.0 * shared / (titleKeys.size() + other.size());
            if (dice < MIN_SCORE) {
                continue;
            }
            LeadSimilarView v = new LeadSimilarView();
            v.setKind("lead");
            v.setId(otherLead.getId());
            v.setCode(Nos.lead(otherLead.getLeadNo()));
            v.setTitle(otherLead.getTitle());
            v.setState(otherLead.getStatus());
            v.setStateLabel(statusLabel(otherLead.getStatus()));
            v.setNote("待梳理线索 · 相似度 " + Math.round(dice * 100) + "%");
            scored.add(new ScoredSimilar(dice, v));
        }
        Collections.sort(scored, new Comparator<ScoredSimilar>() {
            @Override
            public int compare(ScoredSimilar a, ScoredSimilar b) {
                return Double.compare(b.score, a.score);
            }
        });
        List<LeadSimilarView> out = new ArrayList<LeadSimilarView>();
        for (int i = 0; i < scored.size() && i < MAX_SIMILAR; i++) {
            out.add(scored.get(i).view);
        }
        return out;
    }

    private static int sharedCount(Set<String> a, Set<String> b) {
        int n = 0;
        for (String key : a) {
            if (b.contains(key)) {
                n++;
            }
        }
        return n;
    }

    private static final class ScoredSimilar {
        final double score;
        final LeadSimilarView view;

        ScoredSimilar(double score, LeadSimilarView view) {
            this.score = score;
            this.view = view;
        }
    }

    private String buildDemandSource(DemandLead lead) {
        StringBuilder sb = new StringBuilder();
        String st = Texts.trimToNull(lead.getSourceType());
        if (st != null) {
            sb.append(st);
        }
        String sn = Texts.trimToNull(lead.getSourceName());
        if (sn != null) {
            if (sb.length() > 0) {
                sb.append(" · ");
            }
            sb.append(sn);
        }
        String cust = Texts.trimToNull(lead.getCustomer());
        if (cust != null) {
            if (sb.length() > 0) {
                sb.append(" · ");
            }
            sb.append(cust);
        }
        String code = Nos.lead(lead.getLeadNo());
        if (sb.length() > 0) {
            sb.append("（线索 ").append(code).append("）");
        } else {
            sb.append("线索 ").append(code);
        }
        return Texts.cut(sb.toString(), 40);
    }

    private String buildDemandDescription(DemandLead lead) {
        StringBuilder sb = new StringBuilder();
        String desc = Texts.trimToNull(lead.getDescription());
        if (desc != null) {
            sb.append(desc);
        }
        String scene = Texts.trimToNull(lead.getScene());
        if (scene != null) {
            if (sb.length() > 0) {
                sb.append("\n\n");
            }
            sb.append("使用场景：").append(scene);
        }
        StringBuilder meta = new StringBuilder();
        meta.append("来源线索：").append(Nos.lead(lead.getLeadNo()));
        String name = Texts.trimToNull(lead.getSubmitterName());
        if (name != null) {
            meta.append(" · 提交人：").append(name);
        }
        String role = Texts.trimToNull(lead.getSubmitterRole());
        if (role != null) {
            meta.append("（").append(role).append("）");
        }
        String customer = Texts.trimToNull(lead.getCustomer());
        if (customer != null) {
            meta.append(" · 客户：").append(customer);
        }
        if (sb.length() > 0) {
            sb.append("\n\n");
        }
        sb.append(meta);
        return Texts.cut(sb.toString(), 20000);
    }

    private static boolean isClosedDemand(Demand d) {
        if (d == null) {
            return true;
        }
        String st = d.getStatus();
        if ("closed".equals(st) || "rej".equals(st) || "canceled".equals(st) || "cancelled".equals(st)) {
            return true;
        }
        return false;
    }

    private String actorName(String userId) {
        AppUser u = userMapper.selectById(userId);
        String name = displayNameOf(u);
        return name == null ? "同事" : name;
    }

    private static String displayNameOf(AppUser u) {
        if (u == null) {
            return null;
        }
        String name = Texts.trimToNull(u.getDisplayName());
        if (name != null) {
            return name;
        }
        return Texts.trimToNull(u.getUsername());
    }

    private static String normalizeStatus(String status) {
        String st = Texts.trimToNull(status);
        if (STATUS_TRIAGE.equals(st) || STATUS_CONVERTED.equals(st)
                || STATUS_MERGED.equals(st) || STATUS_REJECTED.equals(st)) {
            return st;
        }
        return null;
    }

    private static String defaultIfBlank(String raw, String def, int max) {
        String v = Texts.trimToNull(raw);
        return Texts.cut(v == null ? def : v, max);
    }

    private static String cutOrNull(String raw, int max) {
        String v = Texts.trimToNull(raw);
        return v == null ? null : Texts.cut(v, max);
    }

    private static String cutOrEmpty(String raw, int max) {
        String v = Texts.trimToNull(raw);
        return v == null ? "" : Texts.cut(v, max);
    }

    public static String statusLabel(String status) {
        if (STATUS_TRIAGE.equals(status)) return "待梳理";
        if (STATUS_CONVERTED.equals(status)) return "已转需求";
        if (STATUS_MERGED.equals(status)) return "已合并";
        if (STATUS_REJECTED.equals(status)) return "不采纳";
        return status == null ? "" : status;
    }

    private static String actionLabel(String action) {
        if (ACTION_CREATE.equals(action)) return "提交";
        if (ACTION_CONVERT.equals(action)) return "转需求";
        if (ACTION_MERGE.equals(action)) return "合并";
        if (ACTION_REJECT.equals(action)) return "不采纳";
        return action == null ? "" : action;
    }

    /** 需求主状态 + 关闭原因 → 单一口径状态码（rej / canceled 用于区分关闭原因） */
    static String effectiveDemandStatus(String status, String closeReason) {
        if ("closed".equals(status)) {
            if ("rej".equals(closeReason)) return "rej";
            if ("cancel".equals(closeReason)) return "canceled";
        }
        return status == null ? "" : status;
    }

    static String demandStatusLabel(String status, String closeReason) {
        if (status == null) return "";
        if ("closed".equals(status)) {
            if ("rej".equals(closeReason)) return "评审不通过";
            if ("cancel".equals(closeReason)) return "中途取消";
            if ("dup".equals(closeReason)) return "重复需求";
            if ("defer".equals(closeReason)) return "暂缓待复核";
            return "已关闭";
        }
        if ("review".equals(status)) return "待评审";
        if ("pass".equals(status)) return "已通过";
        if ("plan".equals(status)) return "已排期";
        if ("done".equals(status)) return "已完成";
        if ("rej".equals(status)) return "评审不通过";
        if ("canceled".equals(status) || "cancelled".equals(status)) return "中途取消";
        return status;
    }
}
