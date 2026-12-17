package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Texts;
import com.hourglass.dto.InviteCreateRequest;
import com.hourglass.dto.InviteRegisterRequest;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.Invite;
import com.hourglass.entity.InviteProjectGrant;
import com.hourglass.entity.ProjectMember;
import com.hourglass.entity.Requirement;
import com.hourglass.entity.Workspace;
import com.hourglass.mapper.InviteMapper;
import com.hourglass.mapper.InviteProjectGrantMapper;
import com.hourglass.mapper.ProjectMemberMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkspaceMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * 空间邀请链接：空间主生成 7 天有效的邀请码；
 * 新用户凭链接注册账号并加入，已有账号登录后凭链接加入。
 */
@Service
public class InviteService {

    private static final int EXPIRE_DAYS = 7;
    /** 去掉易混淆字符（I/L/O/0/1）的邀请码字符集 */
    private static final String CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    private static final SecureRandom RANDOM = new SecureRandom();

    private final InviteMapper inviteMapper;
    private final InviteProjectGrantMapper inviteGrantMapper;
    private final ProjectMemberMapper projectMemberMapper;
    private final RequirementMapper requirementMapper;
    private final WorkspaceMapper workspaceMapper;
    private final WorkspaceMemberMapper memberMapper;
    private final UserMapper userMapper;
    private final UserService userService;
    private final WorkspaceService workspaceService;
    /** 空间活动流：邀请生成/撤销属于空间配置变更，成员在活动页可见 */
    private final ActivityService activityService;
    /** 安全审计：邀请码是进入空间的凭证，创建/撤销需可追责 */
    private final AuditService auditService;

    public InviteService(InviteMapper inviteMapper, InviteProjectGrantMapper inviteGrantMapper,
                         ProjectMemberMapper projectMemberMapper, RequirementMapper requirementMapper,
                         WorkspaceMapper workspaceMapper,
                         WorkspaceMemberMapper memberMapper, UserMapper userMapper,
                         UserService userService, WorkspaceService workspaceService,
                         ActivityService activityService, AuditService auditService) {
        this.inviteMapper = inviteMapper;
        this.inviteGrantMapper = inviteGrantMapper;
        this.projectMemberMapper = projectMemberMapper;
        this.requirementMapper = requirementMapper;
        this.workspaceMapper = workspaceMapper;
        this.memberMapper = memberMapper;
        this.userMapper = userMapper;
        this.userService = userService;
        this.workspaceService = workspaceService;
        this.activityService = activityService;
        this.auditService = auditService;
    }

    /* ==================== 空间主管理 ==================== */

    public Map<String, Object> create(String userId, String workspaceId) {
        return create(userId, workspaceId, null);
    }

    /**
     * 生成邀请链接。grants 可为空：加入后默认不参与任何项目；
     * 非空时接受 write（可参与）/ test（可测试）/ read（只读），未列出的项目一律不可见。
     */
    @Transactional
    public Map<String, Object> create(String userId, String workspaceId, InviteCreateRequest request) {
        requireShared(userId, workspaceId);
        Invite inv = new Invite();
        inv.setId(generateCode());
        inv.setWorkspaceId(workspaceId);
        inv.setCreatedBy(userId);
        String targetEmail = request == null ? null : Texts.trimToNull(request.getTargetEmail());
        if (targetEmail != null) {
            AppUser target = userMapper.selectByEmail(targetEmail);
            if (target != null && Boolean.TRUE.equals(target.getDisabled())) {
                throw AppException.badRequest("该邮箱对应账号已停用，请先启用后再邀请");
            }
            if (target != null && memberMapper.selectMember(workspaceId, target.getId()) != null) {
                throw AppException.badRequest("该邮箱对应账号已在当前空间内");
            }
            inv.setTargetEmail(targetEmail);
            inv.setTargetUserId(target == null ? null : target.getId());
        }
        inv.setExpiresAt(LocalDateTime.now().plusDays(EXPIRE_DAYS));
        inviteMapper.insert(inv);

        int grantCount = 0;
        if (request != null && request.getGrants() != null) {
            Set<String> seen = new HashSet<String>();
            for (InviteCreateRequest.Grant item : request.getGrants()) {
                if (item == null) {
                    continue;
                }
                String projectId = Texts.trimToNull(item.getProjectId());
                if (projectId == null || !seen.add(projectId)) {
                    continue;
                }
                String access = ProjectAccessService.normalizeAccess(item.getAccess());
                if (access.isEmpty() || ProjectAccessService.ACCESS_NONE.equals(access)) {
                    continue;
                }
                if (!ProjectAccessService.ACCESS_WRITE.equals(access)
                        && !ProjectAccessService.ACCESS_TEST.equals(access)
                        && !ProjectAccessService.ACCESS_READ.equals(access)) {
                    throw AppException.badRequest("项目权限只能是可参与 / 可测试 / 只读 / 不可见");
                }
                Requirement project = requirementMapper.selectById(projectId);
                if (project == null || !workspaceId.equals(project.getWorkspaceId())) {
                    throw AppException.notFound("项目不存在或不属于当前空间：" + projectId);
                }
                InviteProjectGrant grant = new InviteProjectGrant();
                grant.setInviteId(inv.getId());
                grant.setWorkspaceId(workspaceId);
                grant.setProjectId(projectId);
                grant.setAccess(access);
                inviteGrantMapper.insert(grant);
                grantCount++;
            }
        }

        String inviteKind = inv.getTargetEmail() == null ? "邀请链接" : "定向邀请（" + maskEmail(inv.getTargetEmail()) + "）";
        activityService.logConfig(workspaceId, userId,
                "生成" + inviteKind + "（预分配 " + grantCount + " 个项目，" + EXPIRE_DAYS + " 天内有效）");
        /* 邀请码本身是 bearer 凭证，审计只记不可逆指纹，避免管理端二次扩散 */
        auditService.recordCurrent(workspaceId, "invite_create", "invite", inviteFingerprint(inv.getId()), null,
                true, "生成" + inviteKind + "，预分配 " + grantCount + " 个项目，" + EXPIRE_DAYS + " 天内有效", null);

        Map<String, Object> res = new LinkedHashMap<String, Object>();
        res.put("id", inv.getId());
        res.put("expiresAt", inv.getExpiresAt());
        res.put("grantCount", grantCount);
        res.put("targeted", inv.getTargetEmail() != null);
        res.put("targetEmail", inv.getTargetEmail());
        res.put("targetUserId", inv.getTargetUserId());
        return res;
    }

    public com.hourglass.dto.PageResult<Invite> list(
            String userId, String workspaceId, int offset, int limit) {
        requireShared(userId, workspaceId);
        int safeOffset = Math.max(0, offset);
        int safeLimit = Math.max(1, Math.min(100, limit));
        int total = inviteMapper.countByWorkspace(workspaceId);
        List<Invite> items = total <= safeOffset ? new java.util.ArrayList<Invite>()
                : inviteMapper.selectByWorkspace(workspaceId, safeOffset, safeLimit);
        return com.hourglass.dto.PageResult.of(items, total, safeOffset, safeLimit);
    }

    /** 撤销与加入共用邀请行锁：撤销提交后，并发中的加入会读到「邀请不存在」而不是按旧授权落库 */
    @Transactional
    public void revoke(String userId, String workspaceId, String inviteId) {
        requireShared(userId, workspaceId);
        Invite inv = inviteId == null ? null : inviteMapper.selectByIdForUpdate(inviteId);
        if (inv == null || !workspaceId.equals(inv.getWorkspaceId())) {
            throw AppException.notFound("邀请不存在或已被撤销");
        }
        inviteGrantMapper.deleteByInvite(inviteId);
        inviteMapper.delete(inviteId);
        /* 不把邀请码写进摘要或 targetId：审计按空间可查，码本身不需要二次扩散 */
        activityService.logConfig(workspaceId, userId, "撤销邀请链接");
        auditService.recordCurrent(workspaceId, "invite_revoke", "invite", inviteFingerprint(inviteId), null,
                true, "撤销邀请链接", null);
    }

    /* ==================== 凭链接加入（公开 / 登录用户） ==================== */

    /**
     * 邀请信息（公开）：空间名、邀请人、有效期、预分配项目数。
     * viewerId 非空且已是该空间成员时，额外返回 workspaceId 供加入页直接「进入空间」，
     * 匿名访问不暴露空间 ID。
     */
    public Map<String, Object> info(String code, String viewerId) {
        Invite inv = requireValid(code);
        Workspace ws = requireSharedWorkspace(inv);
        Map<String, Object> res = new LinkedHashMap<String, Object>();
        res.put("workspaceName", ws.getName());
        AppUser inviter = userMapper.selectById(inv.getCreatedBy());
        res.put("inviterName", inviter == null ? "" : inviter.getDisplayName());
        res.put("expiresAt", inv.getExpiresAt());
        boolean targeted = inv.getTargetEmail() != null;
        res.put("targeted", targeted);
        res.put("targetEmailMasked", targeted ? maskEmail(inv.getTargetEmail()) : null);
        res.put("status", inv.getAcceptedAt() == null ? "pending" : "joined");
        int write = 0;
        int test = 0;
        int read = 0;
        List<InviteProjectGrant> grants = inviteGrantMapper.selectByInvite(inv.getId());
        if (grants != null) {
            for (InviteProjectGrant g : grants) {
                String access = ProjectAccessService.normalizeAccess(g.getAccess());
                if (ProjectAccessService.ACCESS_WRITE.equals(access)) {
                    write++;
                } else if (ProjectAccessService.ACCESS_TEST.equals(access)) {
                    test++;
                } else if (ProjectAccessService.ACCESS_READ.equals(access)) {
                    read++;
                }
            }
        }
        res.put("writeGrantCount", write);
        res.put("testGrantCount", test);
        res.put("readGrantCount", read);
        boolean member = viewerId != null && memberMapper.selectMember(inv.getWorkspaceId(), viewerId) != null;
        res.put("alreadyMember", member);
        AppUser viewer = viewerId == null ? null : userMapper.selectById(viewerId);
        boolean viewerMatchesTarget = targeted && viewer != null && inv.getTargetUserId() != null
                && inv.getTargetUserId().equals(viewer.getId());
        if (targeted && viewer != null && inv.getTargetUserId() == null) {
            viewerMatchesTarget = viewer.getEmail() != null
                    && viewer.getEmail().equalsIgnoreCase(inv.getTargetEmail());
        }
        res.put("viewerMatchesTarget", viewerMatchesTarget);
        boolean emailTaken = targeted && userMapper.selectByEmail(inv.getTargetEmail()) != null;
        res.put("canSelfRegister", targeted && inv.getAcceptedAt() == null
                && inv.getTargetUserId() == null && !emailTaken);
        if (member) {
            res.put("workspaceId", inv.getWorkspaceId());
        }
        return res;
    }

    public Map<String, Object> info(String code) {
        return info(code, null);
    }

    /**
     * 已有账号加入（需登录）。
     * 先锁邀请行再锁用户行：同一邀请的加入/撤销串行，同一用户的并发加入（双击、多标签页）
     * 在用户行上排队，第二个请求读到已是成员直接返回，不会撞主键也不会重复计数。
     */
    @Transactional
    public Map<String, Object> join(String code, String userId) {
        Invite inv = requireValid(code, true);
        return joinLocked(inv, userId);
    }

    /** 凭定向邀请创建账号并加入；账号、空间成员与项目授权在同一事务内完成。 */
    @Transactional
    public Map<String, Object> register(String code, InviteRegisterRequest request) {
        Invite inv = requireValid(code, true);
        if (inv.getTargetEmail() == null) {
            throw AppException.badRequest("通用邀请不支持自助注册，请先登录后加入");
        }
        if (inv.getAcceptedAt() != null) {
            throw AppException.badRequest("该邀请已被使用，不能重复注册");
        }
        if (inv.getTargetUserId() != null || userMapper.selectByEmail(inv.getTargetEmail()) != null) {
            throw AppException.conflict("该邮箱已有账号，请使用原账号登录后加入");
        }
        AppUser created = userService.registerFromInvite(request.getUsername(), request.getPassword(),
                request.getDisplayName(), inv.getTargetEmail());
        Map<String, Object> res = joinLocked(inv, created.getId());
        auditService.record(inv.getWorkspaceId(), created.getId(), created.getDisplayName(),
                "invite_register", "invite", inviteFingerprint(inv.getId()), null, true,
                "凭定向邀请自助注册并加入空间", null);
        return res;
    }

    private Map<String, Object> joinLocked(Invite inv, String userId) {
        Workspace ws = requireSharedWorkspace(inv);
        userMapper.lockById(userId);
        AppUser user = userMapper.selectById(userId);
        if (user == null || Boolean.TRUE.equals(user.getDisabled())) {
            throw new AppException(403, "账号不存在或已停用");
        }
        validateTarget(inv, user);
        Map<String, Object> res = new LinkedHashMap<String, Object>();
        res.put("workspaceId", inv.getWorkspaceId());
        res.put("workspaceName", ws.getName());
        if (memberMapper.selectMember(inv.getWorkspaceId(), userId) != null) {
            if (inv.getTargetEmail() != null && inviteMapper.acceptTargeted(inv.getId(), userId) != 1) {
                throw AppException.badRequest("该邀请已被使用");
            }
            res.put("already", true);
            return res;
        }
        workspaceService.joinByInvite(inv.getWorkspaceId(), userId);
        int granted = applyGrants(inv, userId);
        int updated = inv.getTargetEmail() == null
                ? inviteMapper.incrUsedCount(inv.getId())
                : inviteMapper.acceptTargeted(inv.getId(), userId);
        if (updated != 1) {
            /* 行锁下仍未更新到，说明邀请已被撤销或使用：整笔回滚，不留下半加入状态 */
            throw AppException.notFound("邀请链接无效、已被撤销或已使用");
        }
        res.put("already", false);
        res.put("grantCount", granted);
        return res;
    }

    private void validateTarget(Invite inv, AppUser user) {
        if (inv.getTargetEmail() == null) {
            return;
        }
        if (inv.getAcceptedAt() != null) {
            throw AppException.badRequest("该邀请已被使用，不能重复加入");
        }
        if (inv.getTargetUserId() != null) {
            if (!inv.getTargetUserId().equals(user.getId())) {
                throw new AppException(403, "该邀请仅限指定账号加入，请使用受邀邮箱对应的账号登录");
            }
            return;
        }
        if (user.getEmail() == null || !user.getEmail().equalsIgnoreCase(inv.getTargetEmail())) {
            throw new AppException(403, "该邀请仅限受邀邮箱加入，请使用 " + inv.getTargetEmail() + " 登录");
        }
    }

    /** 把邀请上预分配的项目权限落到新成员；项目已删除的授权跳过 */
    private int applyGrants(Invite inv, String userId) {
        List<InviteProjectGrant> grants = inviteGrantMapper.selectByInvite(inv.getId());
        if (grants == null || grants.isEmpty()) {
            return 0;
        }
        int applied = 0;
        for (InviteProjectGrant grant : grants) {
            String access = ProjectAccessService.normalizeAccess(grant.getAccess());
            if (ProjectAccessService.ACCESS_NONE.equals(access) || access.isEmpty()) {
                continue;
            }
            Requirement project = requirementMapper.selectById(grant.getProjectId());
            if (project == null || !inv.getWorkspaceId().equals(project.getWorkspaceId())) {
                continue;
            }
            ProjectMember pm = new ProjectMember();
            pm.setWorkspaceId(inv.getWorkspaceId());
            pm.setProjectId(grant.getProjectId());
            pm.setUserId(userId);
            pm.setAccess(access);
            /* 邀请上预分配的是项目级明确授权，之后项目集变更不应改写 */
            pm.setOrigin(ProjectAccessService.ORIGIN_PROJECT);
            projectMemberMapper.upsert(pm);
            applied++;
        }
        return applied;
    }

    /* ==================== 内部 ==================== */

    /** 邀请只属于共享空间；个人空间不可邀请也不能查询/撤销邀请 */
    private Workspace requireShared(String userId, String workspaceId) {
        Workspace ws = workspaceService.requireManager(userId, workspaceId);
        if ("personal".equals(ws.getType())) {
            throw AppException.badRequest("个人空间不可邀请成员，请先新建共享空间");
        }
        return ws;
    }

    private Invite requireValid(String code) {
        return requireValid(code, false);
    }

    private Invite requireValid(String code, boolean forUpdate) {
        String c = Texts.trimToNull(code);
        if (c != null) {
            c = c.toUpperCase(Locale.ROOT);
        }
        Invite inv = c == null ? null : (forUpdate ? inviteMapper.selectByIdForUpdate(c) : inviteMapper.selectById(c));
        if (inv == null) {
            throw AppException.notFound("邀请链接无效或已被撤销");
        }
        if (inv.getExpiresAt() != null && inv.getExpiresAt().isBefore(LocalDateTime.now())) {
            throw AppException.badRequest("邀请链接已过期，请联系空间主重新生成");
        }
        return inv;
    }

    private Workspace requireSharedWorkspace(Invite inv) {
        Workspace ws = workspaceMapper.selectById(inv.getWorkspaceId());
        if (ws == null || !"shared".equals(ws.getType())) {
            throw AppException.badRequest("邀请对应的空间不存在或已删除");
        }
        return ws;
    }

    private static String maskEmail(String email) {
        if (email == null) {
            return null;
        }
        int at = email.indexOf('@');
        if (at <= 0) {
            return "***";
        }
        String local = email.substring(0, at);
        String head = local.substring(0, Math.min(1, local.length()));
        return head + "***@" + email.substring(at + 1);
    }

    /**
     * 审计用的邀请码指纹：同一邀请码在创建/撤销两条记录中可关联，但无法从审计表还原出可用的码。
     * 算法不可用时退化为不带标识，也绝不回退成明文邀请码。
     */
    private static String inviteFingerprint(String code) {
        if (code == null) {
            return null;
        }
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest(("hourglass-invite:" + code).getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder("invite:");
            for (int i = 0; i < 16; i++) {
                sb.append(Character.forDigit((digest[i] >> 4) & 0xF, 16))
                        .append(Character.forDigit(digest[i] & 0xF, 16));
            }
            return sb.toString();
        } catch (Exception e) {
            return "invite";
        }
    }

    private String generateCode() {
        for (int attempt = 0; attempt < 5; attempt++) {
            StringBuilder sb = new StringBuilder(10);
            for (int i = 0; i < 10; i++) {
                sb.append(CODE_CHARS.charAt(RANDOM.nextInt(CODE_CHARS.length())));
            }
            String code = sb.toString();
            if (inviteMapper.selectById(code) == null) {
                return code;
            }
        }
        throw new AppException(500, "邀请码生成失败，请重试");
    }
}
