package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Ids;
import com.hourglass.common.Nos;
import com.hourglass.common.Paging;
import com.hourglass.common.Texts;
import com.hourglass.dto.LeadRegistrationApproval;
import com.hourglass.dto.LeadRegistrationRejectRequest;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.PublicLeadRequest;
import com.hourglass.dto.PublicRegistrationRequest;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.DemandLead;
import com.hourglass.entity.LeadRegistration;
import com.hourglass.entity.Workspace;
import com.hourglass.mapper.DemandLeadMapper;
import com.hourglass.mapper.LeadRegistrationMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkspaceMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * 公开线索收集与注册申请审批：
 * 访客在收集页匿名提交线索，可同时申请账号；空间主/管理员在「线索池 → 注册申请」审批，
 * 通过后自动创建账号（已有邮箱账号则直接复用）、以普通成员加入空间、生成初始密码并邮件回告。
 */
@Service
public class LeadIntakeService {

    private static final Pattern EMAIL = Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");
    private static final int MAIL_BODY_HINT_LIMIT = 500;

    private final LeadService leadService;
    private final DemandLeadMapper leadMapper;
    private final LeadRegistrationMapper regMapper;
    private final WorkspaceMapper workspaceMapper;
    private final WorkspaceService workspaceService;
    private final WorkspaceMemberMapper memberMapper;
    private final UserService userService;
    private final UserMapper userMapper;
    private final AccountSecurityMailService mailService;

    public LeadIntakeService(LeadService leadService, DemandLeadMapper leadMapper,
                             LeadRegistrationMapper regMapper, WorkspaceMapper workspaceMapper,
                             WorkspaceService workspaceService, WorkspaceMemberMapper memberMapper,
                             UserService userService, UserMapper userMapper,
                             AccountSecurityMailService mailService) {
        this.leadService = leadService;
        this.leadMapper = leadMapper;
        this.regMapper = regMapper;
        this.workspaceMapper = workspaceMapper;
        this.workspaceService = workspaceService;
        this.memberMapper = memberMapper;
        this.userService = userService;
        this.userMapper = userMapper;
        this.mailService = mailService;
    }

    /* ==================== 公开接口 ==================== */

    /** 公开页只需空间名，用于告知"正在向哪个团队提交"；只允许共享空间。 */
    public Workspace requirePublicWorkspace(String workspaceId) {
        String wsId = Texts.trimToNull(workspaceId);
        if (wsId == null) {
            throw AppException.notFound("线索收集链接无效");
        }
        Workspace ws = workspaceMapper.selectById(wsId);
        if (ws == null || !"shared".equals(ws.getType())) {
            throw AppException.notFound("线索收集链接无效或空间已关闭");
        }
        return ws;
    }

    public Map<String, Object> workspaceInfo(String workspaceId) {
        Workspace ws = requirePublicWorkspace(workspaceId);
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("id", ws.getId());
        out.put("name", ws.getName());
        return out;
    }

    /** 匿名提交线索；勾选申请账号时同时登记一条待审批注册申请（按邮箱去重）。 */
    @Transactional
    public Map<String, Object> submitLead(String workspaceId, PublicLeadRequest req) {
        Workspace ws = requirePublicWorkspace(workspaceId);
        String email = normalizeEmail(req.getSubmitterEmail(), false);
        boolean wantsAccount = Boolean.TRUE.equals(req.getRequestAccount());
        if (wantsAccount && email == null) {
            throw AppException.badRequest("申请账号需要填写邮箱，审批通过后账号信息将发送到该邮箱");
        }
        DemandLead lead = leadService.createFromIntake(ws.getId(), req, email);
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        out.put("leadId", lead.getId());
        out.put("leadCode", Nos.lead(lead.getLeadNo()));
        out.put("status", lead.getStatus());
        if (wantsAccount) {
            AppUser existing = userMapper.selectByEmail(email);
            if (existing != null && memberMapper.selectMember(ws.getId(), existing.getId()) != null) {
                out.put("registrationSkipped", "already_member");
            } else {
                LeadRegistration reg = regMapper.selectPendingByEmail(ws.getId(), email);
                if (reg == null) {
                    reg = new LeadRegistration();
                    reg.setId(Ids.gen("R"));
                    reg.setWorkspaceId(ws.getId());
                    reg.setName(Texts.cut(req.getSubmitterName().trim(), 64));
                    reg.setEmail(email);
                    reg.setNote(cutOrNull(req.getNote(), MAIL_BODY_HINT_LIMIT));
                    reg.setLeadId(lead.getId());
                    reg.setStatus("pending");
                    reg.setCreatedAt(LocalDateTime.now());
                    regMapper.insert(reg);
                } else if (Texts.trimToNull(reg.getLeadId()) == null) {
                    regMapper.updateLeadId(ws.getId(), reg.getId(), lead.getId());
                    reg.setLeadId(lead.getId());
                }
                out.put("registration", registrationBrief(reg));
            }
        }
        return out;
    }

    /** 公开页单独申请账号（不随线索）；同空间同邮箱已有待审批申请时幂等返回。 */
    @Transactional
    public Map<String, Object> applyRegistration(String workspaceId, PublicRegistrationRequest req) {
        Workspace ws = requirePublicWorkspace(workspaceId);
        String name = Texts.trimToNull(req.getName());
        if (name == null) {
            throw AppException.badRequest("请填写姓名");
        }
        String email = normalizeEmail(req.getEmail(), true);
        AppUser existing = userMapper.selectByEmail(email);
        if (existing != null && memberMapper.selectMember(ws.getId(), existing.getId()) != null) {
            throw AppException.badRequest("该邮箱已是空间成员，请直接登录");
        }
        LeadRegistration reg = regMapper.selectPendingByEmail(ws.getId(), email);
        if (reg == null) {
            reg = new LeadRegistration();
            reg.setId(Ids.gen("R"));
            reg.setWorkspaceId(ws.getId());
            reg.setName(Texts.cut(name, 64));
            reg.setEmail(email);
            reg.setNote(cutOrNull(req.getNote(), MAIL_BODY_HINT_LIMIT));
            reg.setStatus("pending");
            reg.setCreatedAt(LocalDateTime.now());
            regMapper.insert(reg);
        }
        Map<String, Object> out = registrationBrief(reg);
        out.put("email", reg.getEmail());
        out.put("name", reg.getName());
        return out;
    }

    /* ==================== 空间主 / 管理员 ==================== */

    public PageResult<LeadRegistration> listRegistrations(String operatorId, String workspaceId,
                                                          String status, Integer offset, Integer limit) {
        workspaceService.requireManager(operatorId, workspaceId);
        String st = Texts.trimToNull(status);
        if (st != null && !"pending".equals(st) && !"approved".equals(st) && !"rejected".equals(st)) {
            throw AppException.badRequest("申请状态筛选不合法");
        }
        int off = Paging.offset(offset);
        int lim = Paging.limit(limit);
        int total = regMapper.countPage(workspaceId, st);
        List<LeadRegistration> items = total <= off ? new ArrayList<LeadRegistration>()
                : regMapper.selectPage(workspaceId, st, off, lim);
        for (LeadRegistration item : items) {
            enrichRegistration(workspaceId, item);
        }
        return PageResult.of(items, total, off, lim);
    }

    public int countPending(String workspaceId) {
        return regMapper.countPending(workspaceId);
    }

    /**
     * 审批通过：已有邮箱账号 → 复用并加入空间；否则生成唯一登录名 + 初始密码创建普通账号。
     * 账号信息邮件入队成功时 mailSent=true；未配置 SMTP 等导致未入队时，仅本次返回初始密码供当面告知。
     */
    @Transactional
    public LeadRegistrationApproval approve(String operatorId, String workspaceId, String registrationId) {
        Workspace ws = workspaceService.requireManager(operatorId, workspaceId);
        LeadRegistration reg = regMapper.selectByIdForUpdate(workspaceId, Texts.trimToNull(registrationId));
        if (reg == null) {
            throw AppException.notFound("注册申请不存在");
        }
        if (!"pending".equals(reg.getStatus())) {
            throw AppException.conflict("该申请已处理（" + regStatusLabel(reg.getStatus()) + "）");
        }
        String email = reg.getEmail();
        AppUser account = userMapper.selectByEmail(email);
        boolean newAccount = account == null;
        String username;
        String initialPassword = null;
        if (newAccount) {
            username = uniqueUsernameFromEmail(email);
            initialPassword = userService.generateInitialPassword();
            account = userService.createForApprovedRegistration(username, initialPassword, reg.getName(), email);
        } else {
            username = account.getUsername();
        }
        workspaceService.joinApprovedMember(workspaceId, account.getId(), operatorId);
        leadMapper.backfillSubmitterUser(workspaceId, email, account.getId());
        boolean mailSent = mailService.leadRegistrationApproved(reg.getName(), username, email,
                newAccount ? initialPassword : null, ws.getName(), reg.getId(), workspaceId);
        AppUser operator = userMapper.selectById(operatorId);
        String operatorName = displayNameOf(operator);
        if (regMapper.updateApproved(workspaceId, reg.getId(), account.getId(), username,
                operatorId, Texts.cut(operatorName == null ? "" : operatorName, 64),
                LocalDateTime.now(), mailSent) != 1) {
            throw AppException.conflict("该申请已处理，请刷新后重试");
        }
        LeadRegistrationApproval out = new LeadRegistrationApproval();
        LeadRegistration updated = regMapper.selectById(workspaceId, reg.getId());
        enrichRegistration(workspaceId, updated);
        out.setRegistration(updated);
        out.setNewAccount(newAccount);
        out.setUsername(username);
        out.setMailSent(mailSent);
        out.setInitialPassword(newAccount && !mailSent ? initialPassword : null);
        return out;
    }

    /** 拒绝申请：不建账号、不改空间成员；可选邮件告知申请人（SMTP 未启用时不入队）。 */
    @Transactional
    public Map<String, Object> reject(String operatorId, String workspaceId, String registrationId,
                                      LeadRegistrationRejectRequest req) {
        Workspace ws = workspaceService.requireManager(operatorId, workspaceId);
        LeadRegistration reg = regMapper.selectByIdForUpdate(workspaceId, Texts.trimToNull(registrationId));
        if (reg == null) {
            throw AppException.notFound("注册申请不存在");
        }
        if (!"pending".equals(reg.getStatus())) {
            throw AppException.conflict("该申请已处理（" + regStatusLabel(reg.getStatus()) + "）");
        }
        String note = cutOrNull(req == null ? null : req.getNote(), MAIL_BODY_HINT_LIMIT);
        AppUser operator = userMapper.selectById(operatorId);
        String operatorName = displayNameOf(operator);
        if (regMapper.updateRejected(workspaceId, reg.getId(), operatorId,
                Texts.cut(operatorName == null ? "" : operatorName, 64),
                LocalDateTime.now(), note) != 1) {
            throw AppException.conflict("该申请已处理，请刷新后重试");
        }
        boolean notify = req == null || req.getNotify() == null || req.getNotify();
        boolean mailSent = notify && mailService.leadRegistrationRejected(reg.getName(), reg.getEmail(),
                ws.getName(), note, reg.getId(), workspaceId);
        Map<String, Object> out = new LinkedHashMap<String, Object>();
        LeadRegistration updated = regMapper.selectById(workspaceId, reg.getId());
        enrichRegistration(workspaceId, updated);
        out.put("registration", updated);
        out.put("mailSent", mailSent);
        return out;
    }

    /* ==================== 内部 ==================== */

    private static Map<String, Object> registrationBrief(LeadRegistration reg) {
        Map<String, Object> info = new LinkedHashMap<String, Object>();
        info.put("id", reg.getId());
        info.put("status", reg.getStatus());
        info.put("statusLabel", regStatusLabel(reg.getStatus()));
        info.put("createdAt", reg.getCreatedAt());
        return info;
    }

    private void enrichRegistration(String workspaceId, LeadRegistration reg) {
        if (reg == null) {
            return;
        }
        reg.setStatusLabel(regStatusLabel(reg.getStatus()));
        String leadId = Texts.trimToNull(reg.getLeadId());
        if (leadId != null) {
            DemandLead lead = leadMapper.selectById(workspaceId, leadId);
            if (lead != null) {
                reg.setLeadCode(Nos.lead(lead.getLeadNo()));
            }
        }
    }

    private String uniqueUsernameFromEmail(String email) {
        String local = email != null && email.indexOf('@') > 0 ? email.substring(0, email.indexOf('@')) : (email == null ? "" : email);
        String base = local.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9_.-]", "");
        if (base.length() > 24) {
            base = base.substring(0, 24);
        }
        if (base.length() < 2) {
            base = "user";
        }
        String candidate = base;
        int i = 1;
        while (userMapper.selectByUsername(candidate) != null) {
            i++;
            String suffix = String.valueOf(i);
            int maxBase = Math.max(1, 24 - suffix.length());
            String head = base.length() > maxBase ? base.substring(0, maxBase) : base;
            candidate = head + suffix;
            if (i >= 100000) {
                candidate = "user" + (System.currentTimeMillis() % 1000000L);
                if (userMapper.selectByUsername(candidate) == null) {
                    break;
                }
            }
        }
        return candidate;
    }

    private static String normalizeEmail(String raw, boolean required) {
        String email = Texts.trimToNull(raw);
        if (email == null) {
            if (required) {
                throw AppException.badRequest("请填写邮箱");
            }
            return null;
        }
        if (email.length() > 254) {
            throw AppException.badRequest("邮箱不能超过 254 个字符");
        }
        if (!EMAIL.matcher(email).matches()) {
            throw AppException.badRequest("邮箱格式不正确");
        }
        return email;
    }

    private static String cutOrNull(String raw, int max) {
        String v = Texts.trimToNull(raw);
        return v == null ? null : Texts.cut(v, max);
    }

    private static String displayNameOf(AppUser u) {
        if (u == null) {
            return null;
        }
        String name = Texts.trimToNull(u.getDisplayName());
        return name != null ? name : Texts.trimToNull(u.getUsername());
    }

    public static String regStatusLabel(String status) {
        if ("pending".equals(status)) return "待审批";
        if ("approved".equals(status)) return "已通过";
        if ("rejected".equals(status)) return "已拒绝";
        return status == null ? "" : status;
    }
}
