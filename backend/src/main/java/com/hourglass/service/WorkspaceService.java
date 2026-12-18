package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Consts;
import com.hourglass.common.Ids;
import com.hourglass.common.Paging;
import com.hourglass.common.Texts;
import com.hourglass.common.Webhooks;
import com.hourglass.dto.MemberCandidate;
import com.hourglass.dto.MemberLabelOptions;
import com.hourglass.dto.PageResult;
import com.hourglass.entity.ProjectMemberRole;
import com.hourglass.mapper.WorkspaceMemberLabelOptionMapper;
import com.hourglass.dto.WorkspaceUpdateRequest;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.BoardColumn;
import com.hourglass.entity.ProjectMember;
import com.hourglass.entity.Workspace;
import com.hourglass.entity.WorkspaceMember;
import com.hourglass.mapper.BoardColumnMapper;
import com.hourglass.mapper.CategoryMapper;
import com.hourglass.mapper.ColumnTransitionMapper;
import com.hourglass.mapper.WorkspacePriorityMapper;
import com.hourglass.mapper.AppNotificationMapper;
import com.hourglass.mapper.InviteMapper;
import com.hourglass.mapper.InviteProjectGrantMapper;
import com.hourglass.mapper.ProjectMemberMapper;
import com.hourglass.mapper.ProjectMemberRoleMapper;
import com.hourglass.mapper.SavedViewMapper;
import com.hourglass.mapper.TaskWatchMapper;
import com.hourglass.mapper.UserListPreferenceMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkspaceMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.annotation.Lazy;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

/**
 * 空间：个人空间（每账号一个）+ 共享空间（空间主按登录名添加成员）
 */
@Service
public class WorkspaceService {

    private static final Logger log = LoggerFactory.getLogger(WorkspaceService.class);
    public static final String PERSONAL_PREFIX = "W";
    public static final String PERSONAL_NAME = "我的看板";

    private final WorkspaceMapper workspaceMapper;
    private final WorkspaceMemberMapper memberMapper;
    private final UserMapper userMapper;
    private final BoardColumnMapper boardColumnMapper;
    private final ColumnTransitionMapper transitionMapper;
    private final CategoryMapper categoryMapper;
    private final WorkspacePriorityMapper workspacePriorityMapper;
    private final SavedViewMapper savedViewMapper;
    private final AppNotificationMapper appNotificationMapper;
    private final UserListPreferenceMapper userListPreferenceMapper;
    private final WorkActivityService workActivityService;
    private final InviteMapper inviteMapper;
    private final InviteProjectGrantMapper inviteGrantMapper;
    private final ProjectMemberMapper projectMemberMapper;
    private final ProjectMemberRoleMapper projectMemberRoleMapper;
    private final TaskWatchMapper taskWatchMapper;
    /** 需求关注关系同样只在本空间有效，成员退出/移除时清理 */
    private final com.hourglass.mapper.DemandWatchMapper demandWatchMapper;
    /** 版本 Related 名单只对本空间有效：负责人/测试人实时派生不需清，手动加入的随成员退出清理 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.hourglass.mapper.VersionMemberMapper versionMemberMapper;
    /** 版本自关注同样只在本空间有效，退出/移除时清理，重新加入需重新关注 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.hourglass.mapper.VersionWatchMapper versionWatchMapper;
    /** 项目集级授权只在本空间有效：成员退出/移除、空间清空时一并清理 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.hourglass.mapper.ProjectSetMemberMapper projectSetMemberMapper;
    /** 执行环境候选是空间配置：清空/删除空间时一并清理（单测未注入时跳过） */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.hourglass.mapper.WorkspaceEnvOptionMapper workspaceEnvOptions;
    /** 字段候选（文档类型/用例类型/阶段/严重度/需求类型）同为空间配置 */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.hourglass.mapper.WorkspaceOptionMapper workspaceOptions;
    /** 任务/项目/文档/分支/依赖/附件等清空清单统一收口在 TaskCascade */
    private final TaskCascade cascade;
    /** 业务线索池三表：空间清空/删除时一并清理（单测未注入时跳过） */
    @Autowired(required = false)
    private com.hourglass.mapper.DemandLeadMapper demandLeadMapper;
    @Autowired(required = false)
    private com.hourglass.mapper.DemandLeadLogMapper demandLeadLogMapper;
    @Autowired(required = false)
    private com.hourglass.mapper.LeadRegistrationMapper leadRegistrationMapper;
    /** 配置审计日志 */
    private final com.hourglass.service.ActivityService activityService;
    /** 成员关系缓存（单实例进程内，TTL 60 秒，写入口主动失效） */
    private final WorkspaceMemberCache memberCache;
    /** 空间 meta 缓存（列/模块/标签，按空间版本号失效） */
    private final WorkspaceMetaCache metaCache;
    private final WorkspaceMemberLabelOptionMapper memberLabelOptions;
    private final MemberLabelLogService memberLabelLogs;
    /** 候选字典的可见性口径与项目读取一致，避免泄露不可见项目的角色标注 */
    private final ProjectAccessService projectAccessService;
    /** 项目集与拆分映射：空间清空/删除时一并清理（拆分映射只是迁移台账） */
    private final com.hourglass.mapper.ProjectSetMapper projectSetMapper;
    private final com.hourglass.mapper.ProjectSplitMapMapper projectSplitMapMapper;

    /** 档位能力：随空间列表下发给前端，避免前端再硬编码一套口径；单测未注入时跳过 */
    @Autowired(required = false)
    private AccessPolicyService accessPolicyService;

    public WorkspaceService(WorkspaceMapper workspaceMapper, WorkspaceMemberMapper memberMapper,
                            UserMapper userMapper, BoardColumnMapper boardColumnMapper,
                            ColumnTransitionMapper transitionMapper,
                            CategoryMapper categoryMapper,
                            WorkspacePriorityMapper workspacePriorityMapper,
                            SavedViewMapper savedViewMapper,
                            AppNotificationMapper appNotificationMapper,
                            UserListPreferenceMapper userListPreferenceMapper,
                            WorkActivityService workActivityService,
                            InviteMapper inviteMapper,
                            InviteProjectGrantMapper inviteGrantMapper,
                            ProjectMemberMapper projectMemberMapper,
                            ProjectMemberRoleMapper projectMemberRoleMapper,
                            TaskWatchMapper taskWatchMapper,
                            com.hourglass.mapper.DemandWatchMapper demandWatchMapper,
                            TaskCascade cascade,
                            com.hourglass.service.ActivityService activityService,
                            WorkspaceMemberCache memberCache,
                            WorkspaceMetaCache metaCache,
                            WorkspaceMemberLabelOptionMapper memberLabelOptions,
                            MemberLabelLogService memberLabelLogs,
                            ProjectAccessService projectAccessService,
                            com.hourglass.mapper.ProjectSetMapper projectSetMapper,
                            com.hourglass.mapper.ProjectSplitMapMapper projectSplitMapMapper) {
        this.workspaceMapper = workspaceMapper;
        this.memberMapper = memberMapper;
        this.userMapper = userMapper;
        this.boardColumnMapper = boardColumnMapper;
        this.transitionMapper = transitionMapper;
        this.categoryMapper = categoryMapper;
        this.workspacePriorityMapper = workspacePriorityMapper;
        this.savedViewMapper = savedViewMapper;
        this.appNotificationMapper = appNotificationMapper;
        this.userListPreferenceMapper = userListPreferenceMapper;
        this.workActivityService = workActivityService;
        this.inviteMapper = inviteMapper;
        this.inviteGrantMapper = inviteGrantMapper;
        this.projectMemberMapper = projectMemberMapper;
        this.projectMemberRoleMapper = projectMemberRoleMapper;
        this.taskWatchMapper = taskWatchMapper;
        this.demandWatchMapper = demandWatchMapper;
        this.cascade = cascade;
        this.activityService = activityService;
        this.memberCache = memberCache;
        this.metaCache = metaCache;
        this.memberLabelOptions = memberLabelOptions;
        this.memberLabelLogs = memberLabelLogs;
        this.projectAccessService = projectAccessService;
        this.projectSetMapper = projectSetMapper;
        this.projectSplitMapMapper = projectSplitMapMapper;
    }

    /* ==================== 解析与校验 ==================== */

    public static String personalId(String userId) {
        if (userId.length() < 32) {
            return PERSONAL_PREFIX + userId;
        }
        // 满 32 位的历史用户 ID 无法再加前缀，使用确定性摘要保持映射稳定且不超过字段宽度
        String digest = UUID.nameUUIDFromBytes(userId.getBytes(StandardCharsets.UTF_8))
                .toString().replace("-", "");
        return PERSONAL_PREFIX + digest.substring(0, 31);
    }

    /** 解析请求里的 workspace 参数：显式指定必须严格校验（失效即 404）；缺省时用上次空间、再退回个人空间 */
    public Workspace resolve(String userId, String workspaceParam) {
        String wsId = Texts.trimToNull(workspaceParam);
        if (wsId != null) {
            // 共享空间被删/被移除后，旧页面的写入必须拿到明确错误，绝不静默落到个人空间
            return requireMember(userId, wsId);
        }
        AppUser u = userMapper.selectById(userId);
        String last = u == null ? null : Texts.trimToNull(u.getLastWorkspaceId());
        if (last != null) {
            Workspace ws = memberCache.view(last, userId);
            if (ws != null) {
                return ws;
            }
        }
        return requireMember(userId, personalId(userId));
    }

    public Workspace requireMember(String userId, String workspaceId) {
        Workspace ws = memberCache.view(workspaceId, userId);
        if (ws == null) {
            throw AppException.notFound("空间不存在：" + workspaceId);
        }
        return ws;
    }

    /** 群机器人地址与 token 对非空间主脱敏，避免成员拿到 webhook 对外发消息 */
    private Workspace maskWebhook(Workspace ws) {
        if (!"owner".equals(ws.getMyRole())) {
            ws.setNotifyWebhook(null);
            ws.setNotifyToken(null);
        }
        return ws;
    }

    public Workspace requireOwner(String userId, String workspaceId) {
        Workspace ws = requireMember(userId, workspaceId);
        if (!"owner".equals(ws.getMyRole())) {
            throw new AppException(403, "仅空间主可执行该操作");
        }
        return ws;
    }

    /** 平台管理员身份（账号级，按数据库实时角色判断） */
    private boolean isPlatformAdmin(String userId) {
        if (userId == null) return false;
        AppUser u = userMapper.selectById(userId);
        return u != null && "admin".equals(u.getRole());
    }

    /** 空间主或平台管理员：后台账号管理按登录名加人 / 搜索候选沿用同一入口 */
    private Workspace requireOwnerOrPlatformAdmin(String userId, String workspaceId) {
        if (!isPlatformAdmin(userId)) {
            return requireOwner(userId, workspaceId);
        }
        Workspace ws = workspaceMapper.selectById(workspaceId);
        if (ws == null) {
            throw AppException.notFound("空间不存在：" + workspaceId);
        }
        return ws;
    }

    /** 成员或平台管理员：平台管理员不在空间内也能只读成员列表（用于账号管理聚合所属空间） */
    private Workspace requireMemberOrPlatformAdmin(String userId, String workspaceId) {
        Workspace ws = memberCache.view(workspaceId, userId);
        if (ws != null) {
            return ws;
        }
        if (!isPlatformAdmin(userId)) {
            throw AppException.notFound("空间不存在：" + workspaceId);
        }
        Workspace raw = workspaceMapper.selectById(workspaceId);
        if (raw == null || !"shared".equals(raw.getType())) {
            throw AppException.notFound("空间不存在：" + workspaceId);
        }
        return raw;
    }

    /** 平台管理员可见的全部共享空间（含成员数），用于账号管理页分配空间 */
    public List<Workspace> sharedWorkspacesForPlatformAdmin(String operatorId) {
        if (!isPlatformAdmin(operatorId)) {
            throw new AppException(403, "没有权限执行该操作");
        }
        return workspaceMapper.selectSharedWithMemberCount();
    }

    /** 空间管理操作（邀请/移除成员、调整成员与查看者角色）：空间主或管理员 */
    public Workspace requireManager(String userId, String workspaceId) {
        Workspace ws = requireMember(userId, workspaceId);
        String role = ws.getMyRole();
        if (!"owner".equals(role) && !"admin".equals(role)) {
            throw new AppException(403, "仅空间主或管理员可执行该操作");
        }
        return ws;
    }

    /** 空间内的写入基线：查看者只能读，任何写配置/数据都走这一层 */
    public Workspace requireWriter(String userId, String workspaceId) {
        Workspace ws = requireMember(userId, workspaceId);
        if ("viewer".equals(ws.getMyRole())) {
            throw new AppException(403, "你在此空间是查看者，只能查看不能修改");
        }
        return ws;
    }

    /**
     * 取未脱敏的空间配置（仅空间主可用）。
     * 推送测试、推送状态读取都必须基于真实配置，否则会被 maskWebhook 清空地址/token 而误报"未配置"。
     */
    public Workspace requireOwnerRaw(String userId, String workspaceId) {
        Workspace ws = requireMember(userId, workspaceId);
        if (!"owner".equals(ws.getMyRole())) {
            throw new AppException(403, "仅空间主可执行该操作");
        }
        Workspace raw = workspaceMapper.selectById(workspaceId);
        if (raw == null) {
            throw AppException.notFound("空间不存在：" + workspaceId);
        }
        raw.setMyRole(ws.getMyRole());
        return raw;
    }

    /* ==================== 列表 / 创建 / 删除 ==================== */

    public List<Workspace> list(String userId) {
        List<Workspace> list = workspaceMapper.selectByUser(userId);
        for (Workspace ws : list) {
            maskWebhook(ws);
            ws.setProjectAccess(grantsFor(ws, userId));
            if (accessPolicyService != null) {
                ws.setAccessPolicy(accessPolicyService.effective(ws.getId()));
            }
        }
        return list;
    }

    /**
     * 当前用户的项目级范围（projectId → read/none）。
     * 只有 member 需要它：owner/admin 全量可写、viewer 全局只读，
     * 下发空表让前端按角色判定，避免两份口径互相打架。
     */
    private Map<String, String> grantsFor(Workspace ws, String userId) {
        Map<String, String> grants = new LinkedHashMap<String, String>();
        if (!ProjectAccessService.ROLE_MEMBER.equals(ws.getMyRole())) {
            return grants;
        }
        for (ProjectMember pm : projectMemberMapper.selectByUser(ws.getId(), userId)) {
            String value = ProjectAccessService.normalizeAccess(pm.getAccess());
            if (!value.isEmpty()) {
                grants.put(pm.getProjectId(), value);
            }
        }
        return grants;
    }

    @Transactional
    public Workspace createShared(String userId, String name) {
        String n = Texts.trimToNull(name);
        if (n == null) {
            throw AppException.badRequest("请填写空间名称");
        }
        Workspace ws = new Workspace();
        ws.setId(Ids.gen("S"));
        ws.setName(Texts.cut(n, 20));
        ws.setType("shared");
        /* owner_id 仅记录创建者；空间权限一律以 workspace_member.role 为准，支持多位空间主 */
        ws.setOwnerId(userId);
        workspaceMapper.insert(ws);
        addMemberInternal(ws.getId(), userId, "owner", ProjectAccessService.MODE_ALL);
        seedColumns(ws.getId());
        activityService.logConfig(ws.getId(), userId, "创建共享空间「" + ws.getName() + "」");
        log.info("创建共享空间：id={} 名称={}（操作人 {}）", ws.getId(), ws.getName(), userId);
        return workspaceMapper.selectById(ws.getId());
    }

    /** 建号时调用：创建个人空间（幂等） */
    @Transactional
    public void createPersonal(String userId) {
        String wsId = personalId(userId);
        if (workspaceMapper.selectById(wsId) != null) {
            return;
        }
        Workspace ws = new Workspace();
        ws.setId(wsId);
        ws.setName(PERSONAL_NAME);
        ws.setType("personal");
        ws.setOwnerId(userId);
        workspaceMapper.insert(ws);
        addMemberInternal(wsId, userId, "owner", ProjectAccessService.MODE_ALL);
        /* 历史异常删除可能只删了 workspace 行、留下列/模块（主键含 workspace_id），先清理再灌默认，避免启动补齐时主键冲突 */
        boardColumnMapper.deleteAllByWorkspace(wsId);
        transitionMapper.deleteAllByWorkspace(wsId);
        categoryMapper.deleteAllByWorkspace(wsId);
        seedColumns(wsId);
    }

    @Transactional
    public void select(String userId, String workspaceId) {
        requireMember(userId, workspaceId);
        userMapper.updateLastWorkspace(userId, workspaceId);
    }

    @Transactional
    public Workspace update(String userId, String workspaceId, WorkspaceUpdateRequest req) {
        /* 鉴权走缓存，但要把完整字段写回库，必须以库里的最新配置为底稿：
           缓存里的空间快照可能落后于最近一次推送结果/改名，直接写回会覆盖别人的修改 */
        Workspace ws = requireOwnerRaw(userId, workspaceId);
        /* 变更摘要用：update 会原地改 ws，先留住旧值才能说清这次改了什么 */
        String oldName = ws.getName();
        String oldChannel = ws.getNotifyChannel();
        String oldHook = ws.getNotifyWebhook();
        Boolean oldEnabled = ws.getNotifyEnabled();
        Boolean oldInApp = ws.getNotifyInAppEnabled();
        boolean oldHadToken = Texts.trimToNull(ws.getNotifyToken()) != null;
        String name = Texts.trimToNull(req.getName());
        if (!"personal".equals(ws.getType()) && name != null) {
            ws.setName(Texts.cut(name, 20));
        }
        /* 两个保存入口（空间信息 / 推送配置）提交的字段不同：
           没提交的渠道、开关、Token、地址必须保持原值，不能当“清空”处理。
           否则改一次空间名就会把已配好的推送悄悄关掉。 */
        String rawHook = req.getNotifyWebhook();
        String hook = Texts.trimToNull(rawHook);
        if (rawHook == null) {
            /* 字段没提交（空间信息面板）→ 保持原地址 */
            hook = ws.getNotifyWebhook();
        }
        String channel = Texts.trimToNull(req.getNotifyChannel());
        if (channel == null) {
            channel = ws.getNotifyChannel();
        }
        /* O-1：渠道下沉到空间级。地址校验只在"按地址发送"的渠道上做：
           pushplus 统一发官方端点，空间地址仅作启用开关，不参与解析（与 NotificationService 一致）。 */
        if (hook != null && !"pushplus".equals(channel)) {
            String err = Webhooks.check(hook);
            if (err != null) {
                throw AppException.badRequest(err);
            }
        }
        ws.setNotifyWebhook(hook);
        ws.setNotifyChannel(channel);
        if (req.getNotifyEnabled() != null) {
            ws.setNotifyEnabled(req.getNotifyEnabled());
        }
        if (req.getNotifyInAppEnabled() != null) {
            ws.setNotifyInAppEnabled(req.getNotifyInAppEnabled());
        }
        if (Boolean.TRUE.equals(req.getClearToken())) {
            ws.setNotifyToken(null);
        } else {
            String token = Texts.trimToNull(req.getNotifyToken());
            if (token != null) {
                ws.setNotifyToken(token);
            }
        }
        workspaceMapper.update(ws);
        /* 活动流只记改了哪些项，不写推送地址/令牌本身（成员可见，避免泄露） */
        List<String> changed = new ArrayList<String>();
        if (!java.util.Objects.equals(oldName, ws.getName())) {
            changed.add("名称");
        }
        if (!java.util.Objects.equals(oldChannel, ws.getNotifyChannel())) {
            changed.add("通知渠道");
        }
        if (!java.util.Objects.equals(oldHook, ws.getNotifyWebhook())) {
            changed.add("推送地址");
        }
        if (!java.util.Objects.equals(oldEnabled, ws.getNotifyEnabled())) {
            changed.add("通知开关");
        }
        if (!java.util.Objects.equals(oldInApp, ws.getNotifyInAppEnabled())) {
            changed.add("站内通知");
        }
        if (oldHadToken != (Texts.trimToNull(ws.getNotifyToken()) != null)) {
            changed.add("推送令牌");
        }
        if (!changed.isEmpty()) {
            activityService.logConfig(workspaceId, userId, "更新空间设置：" + String.join("、", changed));
            log.info("更新空间设置：workspace={} 变更=[{}]（操作人 {}）",
                    workspaceId, String.join("、", changed), userId);
        }
        /* 名称/推送配置对成员可见，缓存里每个成员都存了一份空间快照 */
        CacheSync.evictAfterCommitOrNow(() -> memberCache.evictWorkspace(workspaceId));
        return workspaceMapper.selectById(workspaceId);
    }

    @Transactional
    public void deleteShared(String userId, String workspaceId) {
        Workspace ws = requireOwner(userId, workspaceId);
        if ("personal".equals(ws.getType())) {
            throw AppException.badRequest("个人空间不可删除");
        }
        wipeData(workspaceId);
        memberMapper.deleteAllByWorkspace(workspaceId);
        projectMemberMapper.deleteAllByWorkspace(workspaceId);
        projectMemberRoleMapper.deleteAllByWorkspace(workspaceId);
        if (projectSetMemberMapper != null) projectSetMemberMapper.deleteAllByWorkspace(workspaceId);
        inviteMapper.deleteAllByWorkspace(workspaceId);
        inviteGrantMapper.deleteAllByWorkspace(workspaceId);
        memberLabelOptions.deleteAllByWorkspace(workspaceId);
        workspaceMapper.deleteById(workspaceId);
        userMapper.resetLastWorkspaceForAll(workspaceId);
        CacheSync.evictAfterCommitOrNow(() -> {
            memberCache.evictWorkspace(workspaceId);
            metaCache.evict(workspaceId);
        });
    }

    /** 清空一个空间的全部数据（任务/项目/需求文档/子任务/日志/标签/附件/工时/视图/模块/列/评论/通知/分支） */
    @Transactional
    public void wipeData(String workspaceId) {
        cascade.wipeWorkspaceData(workspaceId);
        /* 看板列/模块/保存视图属于空间配置，不属于任务级联，清空空间时单独处理 */
        savedViewMapper.deleteAllByWorkspace(workspaceId);
        userListPreferenceMapper.deleteAllByWorkspace(workspaceId);
        workActivityService.deleteAllByWorkspace(workspaceId);
        categoryMapper.deleteAllByWorkspace(workspaceId);
        if (workspaceEnvOptions != null) workspaceEnvOptions.deleteAllByWorkspace(workspaceId);
        if (workspaceOptions != null) workspaceOptions.deleteAllByWorkspace(workspaceId);
        workspacePriorityMapper.deleteAllByWorkspace(workspaceId);
        boardColumnMapper.deleteAllByWorkspace(workspaceId);
        transitionMapper.deleteAllByWorkspace(workspaceId);
        projectMemberMapper.deleteAllByWorkspace(workspaceId);
        projectMemberRoleMapper.deleteAllByWorkspace(workspaceId);
        if (projectSetMemberMapper != null) projectSetMemberMapper.deleteAllByWorkspace(workspaceId);
        projectSetMapper.deleteAllByWorkspace(workspaceId);
        projectSplitMapMapper.deleteAllByWorkspace(workspaceId);
        if (demandLeadLogMapper != null) demandLeadLogMapper.deleteByWorkspace(workspaceId);
        if (demandLeadMapper != null) demandLeadMapper.deleteByWorkspace(workspaceId);
        if (leadRegistrationMapper != null) leadRegistrationMapper.deleteByWorkspace(workspaceId);
        CacheSync.evictAfterCommitOrNow(() -> metaCache.evict(workspaceId));
    }

    /** 删除账号时清理跨空间仍残留的用户级数据 */
    @Transactional
    public void deleteUserArtifacts(String userId) {
        savedViewMapper.deleteAllByUser(userId);
        appNotificationMapper.deleteAllByUser(userId);
        userListPreferenceMapper.deleteAllByUser(userId);
    }

    /* ==================== 成员 ==================== */

    public List<WorkspaceMember> members(String userId, String workspaceId) {
        requireMember(userId, workspaceId);
        return memberMapper.selectByWorkspace(workspaceId);
    }

    /** 成员列表分页：COUNT 与明细分离，无参数默认第一页。 */
    public PageResult<WorkspaceMember> membersPage(String userId, String workspaceId,
                                                   Integer offset, Integer limit) {
        requireMemberOrPlatformAdmin(userId, workspaceId);
        int off = Paging.offset(offset);
        int lim = Paging.limit(limit);
        int total = memberMapper.countByWorkspace(workspaceId);
        if (total == 0 || off >= total) {
            return PageResult.of(new ArrayList<WorkspaceMember>(), total, off, lim);
        }
        return PageResult.of(memberMapper.selectByWorkspacePage(workspaceId, off, lim), total, off, lim);
    }

    /** 标注成员公司：空间级自由文本，只影响展示/筛选，不触碰任何权限字段。 */
    @Transactional
    public String updateMemberCompany(String operatorId, String workspaceId, String targetUserId,
                                      String companyName) {
        requireMemberLabelEditor(operatorId, workspaceId, targetUserId);
        WorkspaceMember target = memberMapper.selectMember(workspaceId, targetUserId);
        if (target == null) {
            throw AppException.notFound("成员不存在：" + targetUserId);
        }
        String name = Texts.trimToNull(companyName);
        if (name != null && name.codePointCount(0, name.length()) > 64) {
            throw AppException.badRequest("公司名称不能超过 64 个字符");
        }
        memberMapper.updateCompanyName(workspaceId, targetUserId, name);
        AppUser u = userMapper.selectById(targetUserId);
        String display = u == null || Texts.trimToNull(u.getDisplayName()) == null
                ? targetUserId : u.getDisplayName();
        boolean self = operatorId != null && operatorId.equals(targetUserId);
        activityService.logConfig(workspaceId, operatorId, name == null
                ? (self ? "清除自己的公司标注" : "清除成员「" + display + "」的公司标注")
                : (self ? "修改自己的公司为「" + name + "」"
                        : "标注成员「" + display + "」的公司为「" + name + "」"));
        return name == null ? "" : name;
    }

    /** 供助手预检复用：不写库，仅按当前权限校验成员标签编辑资格。 */
    public void assertMemberLabelEditor(String operatorId, String workspaceId, String targetUserId) {
        requireMemberLabelEditor(operatorId, workspaceId, targetUserId);
    }

    /** 公司/岗位是展示属性：空间主/管理员可改任意成员，非查看者可改自己；个人空间不展示这两项。 */
    private void requireMemberLabelEditor(String operatorId, String workspaceId, String targetUserId) {
        if (operatorId != null && operatorId.equals(targetUserId)) {
            Workspace ws = requireWriter(operatorId, workspaceId);
            if ("personal".equals(ws.getType())) {
                throw AppException.badRequest("个人空间不展示公司与岗位");
            }
            return;
        }
        requireManager(operatorId, workspaceId);
    }

    /** 空间默认岗位：只改 job_title，不修改成员角色或项目权限。 */
    @Transactional
    public String updateMemberJobTitle(String operatorId, String workspaceId, String targetUserId, String jobTitle) {
        requireMemberLabelEditor(operatorId, workspaceId, targetUserId);
        memberLabelOptions.lockWorkspace(workspaceId);
        WorkspaceMember target = memberMapper.selectMember(workspaceId, targetUserId);
        if (target == null) throw AppException.notFound("成员不存在：" + targetUserId);
        String title = ProjectMemberRoleService.normalizeTitle(jobTitle, 32);
        memberMapper.updateJobTitle(workspaceId, targetUserId, title.isEmpty() ? null : title);
        boolean self = operatorId != null && operatorId.equals(targetUserId);
        memberLabelLogs.record(workspaceId, operatorId, "member_job_title", "member", targetUserId,
                target.getDisplayName(), self
                        ? "修改自己的默认岗位：" + (title.isEmpty() ? "清除" : title)
                        : "成员「" + targetUserId + "」的空间默认岗位："
                                + (title.isEmpty() ? "清除" : title));
        return title;
    }

    /** 部门：空间级自由文本，仅展示与筛选，不参与鉴权；最大 32 字符。 */
    @Transactional
    public String updateMemberDepartment(String operatorId, String workspaceId, String targetUserId,
                                         String department) {
        requireMemberLabelEditor(operatorId, workspaceId, targetUserId);
        WorkspaceMember target = memberMapper.selectMember(workspaceId, targetUserId);
        if (target == null) throw AppException.notFound("成员不存在：" + targetUserId);
        String dept = normalizeDepartment(department);
        memberMapper.updateDepartment(workspaceId, targetUserId, dept);
        boolean self = operatorId != null && operatorId.equals(targetUserId);
        memberLabelLogs.record(workspaceId, operatorId, "member_department", "member", targetUserId,
                target.getDisplayName(), self
                        ? "修改自己的部门：" + (dept == null ? "清除" : dept)
                        : "成员「" + displayNameOf(target) + "」的部门：" + (dept == null ? "清除" : dept));
        return dept == null ? "" : dept;
    }

    /**
     * 批量设置部门：整批一个事务，任一项失败全部回滚。
     * 返回实际写入的 userId 顺序与展示名，供控制器写一条汇总审计。
     */
    @Transactional
    public List<String> batchUpdateMemberDepartment(String operatorId, String workspaceId,
                                                    List<String> userIds, String department) {
        requireManager(operatorId, workspaceId);
        List<String> targets = normalizeUserIds(userIds);
        String dept = normalizeDepartment(department);
        memberLabelOptions.lockWorkspace(workspaceId);
        List<String> updated = new ArrayList<String>();
        for (String uid : targets) {
            WorkspaceMember target = memberMapper.selectMember(workspaceId, uid);
            if (target == null) throw AppException.notFound("成员不存在：" + uid);
            memberMapper.updateDepartment(workspaceId, uid, dept);
            memberLabelLogs.record(workspaceId, operatorId, "member_department", "member", uid,
                    target.getDisplayName(), "批量设置「" + displayNameOf(target) + "」的部门："
                            + (dept == null ? "清除" : dept));
            updated.add(uid);
        }
        return updated;
    }

    /**
     * 批量调整空间角色：整批一个事务，沿用单人的全部规则（仅空间主可授予 owner/admin、
     * 最后一位空间主不可降级…），任何一人不合法则整批回滚。
     *
     * @return 角色确实发生变化的 userId（提交了但角色相同的成员不计入）
     */
    @Transactional
    public List<String> batchUpdateMemberRole(String operatorId, String workspaceId,
                                              List<String> userIds, String role) {
        Workspace ws = requireManager(operatorId, workspaceId);
        if ("personal".equals(ws.getType())) {
            throw AppException.badRequest("个人空间没有空间角色可调整");
        }
        boolean toOwner = ProjectAccessService.ROLE_OWNER.equals(role);
        if (!toOwner && !ProjectAccessService.isValidRole(role)) {
            throw AppException.badRequest("空间角色只能是空间主 / 管理员 / 成员 / 查看者");
        }
        List<String> targets = normalizeUserIds(userIds);
        List<String> changed = new ArrayList<String>();
        for (String uid : targets) {
            WorkspaceMember before = memberMapper.selectMember(workspaceId, uid);
            if (before == null) throw AppException.notFound("成员不存在：" + uid);
            updateMemberRole(operatorId, workspaceId, uid, role);
            if (!role.equals(before.getRole())) changed.add(uid);
        }
        return changed;
    }

    /** 设置页成员表的「项目角色」汇总：按项目可见性过滤，不可见项目按不存在处理 */
    public List<ProjectMemberRole> memberProjectRoles(String userId, String workspaceId) {
        Workspace requester = requireMember(userId, workspaceId);
        boolean seesEveryProject = ProjectAccessService.isPrivileged(requester.getMyRole())
                || ProjectAccessService.isViewer(requester.getMyRole());
        List<ProjectMemberRole> result = new ArrayList<ProjectMemberRole>();
        Map<String, Boolean> visibleProjects = new LinkedHashMap<String, Boolean>();
        for (ProjectMemberRole row : projectMemberRoleMapper.selectByWorkspace(workspaceId)) {
            String projectId = row.getProjectId();
            if (!seesEveryProject && projectId != null) {
                Boolean visible = visibleProjects.get(projectId);
                if (visible == null) {
                    visible = projectAccessService.canView(workspaceId, userId, projectId);
                    visibleProjects.put(projectId, visible);
                }
                if (!visible) continue;
            }
            result.add(row);
        }
        return result;
    }

    /** 项目角色汇总按可见性过滤后内存切片，total 为过滤后的总数。 */
    public PageResult<ProjectMemberRole> memberProjectRolesPage(String userId, String workspaceId,
                                                                Integer offset, Integer limit) {
        return Paging.slicePage(memberProjectRoles(userId, workspaceId), offset, limit);
    }

    private static String normalizeDepartment(String department) {
        String dept = Texts.trimToNull(department);
        if (dept != null && dept.codePointCount(0, dept.length()) > 32) {
            throw AppException.badRequest("部门不能超过 32 个字符");
        }
        return dept;
    }

    /** 批量操作的成员清单：去重保序，最多 100 人（与列表分页上限一致） */
    private static List<String> normalizeUserIds(List<String> userIds) {
        if (userIds == null || userIds.isEmpty()) {
            throw AppException.badRequest("请选择成员");
        }
        Set<String> seen = new LinkedHashSet<String>();
        for (String raw : userIds) {
            String uid = Texts.trimToNull(raw);
            if (uid != null) seen.add(uid);
        }
        if (seen.isEmpty()) {
            throw AppException.badRequest("请选择成员");
        }
        if (seen.size() > 100) {
            throw AppException.badRequest("一次最多批量操作 100 位成员");
        }
        return new ArrayList<String>(seen);
    }

    private static String displayNameOf(WorkspaceMember member) {
        return Texts.trimToNull(member.getDisplayName()) == null
                ? member.getUserId() : member.getDisplayName();
    }

    private static final List<String> DEFAULT_ROLE_TITLES = Arrays.asList(
            "项目经理", "项目负责人", "产品负责人", "产品", "后端开发", "前端开发", "测试", "测试负责人",
            "技术负责人", "视觉设计", "交互设计", "实施顾问", "客户项目负责人", "业务代表", "全栈工程师", "产品经理");

    /** 自定义字典 + 内置职能 + 本空间现有标注；不查询其它空间。 */
    public MemberLabelOptions memberLabelOptions(String userId, String workspaceId) {
        Workspace requester = requireMember(userId, workspaceId);
        Set<String> roles = new LinkedHashSet<String>(
                memberLabelOptions.selectTitles(workspaceId, "role"));
        Set<String> companies = new LinkedHashSet<String>(
                memberLabelOptions.selectTitles(workspaceId, "company"));
        Set<String> departments = new LinkedHashSet<String>(
                memberLabelOptions.selectTitles(workspaceId, "department"));
        roles.addAll(DEFAULT_ROLE_TITLES);
        for (WorkspaceMember member : memberMapper.selectByWorkspace(workspaceId)) {
            addLabel(roles, member.getJobTitle());
            addLabel(companies, member.getCompanyName());
            addLabel(departments, member.getDepartment());
        }
        /* 项目角色标注同样按项目可见性收口：不可见项目按“不存在”处理，逐项目缓存判定。 */
        boolean seesEveryProject = ProjectAccessService.isPrivileged(requester.getMyRole())
                || ProjectAccessService.isViewer(requester.getMyRole());
        Map<String, Boolean> visibleProjects = new LinkedHashMap<String, Boolean>();
        for (ProjectMemberRole row : projectMemberRoleMapper.selectByWorkspace(workspaceId)) {
            String projectId = row.getProjectId();
            if (!seesEveryProject && projectId != null) {
                Boolean visible = visibleProjects.get(projectId);
                if (visible == null) {
                    visible = projectAccessService.canView(workspaceId, userId, projectId);
                    visibleProjects.put(projectId, visible);
                }
                if (!visible) continue;
            }
            addLabel(roles, row.getRoleTitle());
            if (row.getSecondaryRoleTitles() != null) {
                for (String title : row.getSecondaryRoleTitles()) addLabel(roles, title);
            }
        }
        MemberLabelOptions result = new MemberLabelOptions();
        result.setRoleTitles(new ArrayList<String>(roles));
        result.setCompanyNames(new ArrayList<String>(companies));
        result.setDepartmentNames(new ArrayList<String>(departments));
        return result;
    }

    /** 只返回自定义字典，不含内置职能与成员现有标注；权限策略维护以此为基线。 */
    public List<String> customMemberLabelTitles(String workspaceId, String kind) {
        String normalized = kind == null ? "" : kind.trim().toLowerCase(Locale.ROOT);
        if (!"role".equals(normalized) && !"company".equals(normalized) && !"department".equals(normalized)) {
            throw AppException.badRequest("标签类别只能是 role / company / department");
        }
        return new ArrayList<String>(memberLabelOptions.selectTitles(workspaceId, normalized));
    }

    /** 先验证各类字典，再原子替换整个空间字典并强一致留痕；未提交 departmentNames 时保留现有部门候选。 */
    @Transactional
    public void updateMemberLabelOptions(String operatorId, String workspaceId,
                                          MemberLabelOptions req) {
        requireManager(operatorId, workspaceId);
        if (req == null || req.getRoleTitles() == null || req.getCompanyNames() == null) {
            throw AppException.badRequest("请同时提供 roleTitles 和 companyNames 数组");
        }
        List<String> roles = normalizeOptions(req.getRoleTitles(), 32);
        List<String> companies = normalizeOptions(req.getCompanyNames(), 64);
        /* null 表示本次不维护部门，保留已存候选；[] 表示清空 */
        List<String> departments = req.getDepartmentNames() == null
                ? null : normalizeOptions(req.getDepartmentNames(), 32);
        memberLabelOptions.lockWorkspace(workspaceId);
        memberLabelOptions.deleteByKind(workspaceId, "role");
        memberLabelOptions.deleteByKind(workspaceId, "company");
        if (departments != null) memberLabelOptions.deleteByKind(workspaceId, "department");
        for (int i = 0; i < roles.size(); i++) memberLabelOptions.insert(workspaceId, "role", roles.get(i), i);
        for (int i = 0; i < companies.size(); i++) memberLabelOptions.insert(workspaceId, "company", companies.get(i), i);
        if (departments != null) {
            for (int i = 0; i < departments.size(); i++) memberLabelOptions.insert(workspaceId, "department", departments.get(i), i);
        }
        memberLabelLogs.record(workspaceId, operatorId, "member_label_options", "workspace", workspaceId,
                workspaceId, "替换成员标签字典：职能 " + roles.size() + " 项，公司 " + companies.size() + " 项"
                        + (departments == null ? "" : "，部门 " + departments.size() + " 项"));
    }

    private static List<String> normalizeOptions(List<String> raw, int maxLength) {
        if (raw.size() > 100) throw AppException.badRequest("每类字典最多 100 项");
        Set<String> titles = new LinkedHashSet<String>();
        for (String value : raw) {
            String title = ProjectMemberRoleService.normalizeTitle(value, maxLength);
            if (!title.isEmpty()) titles.add(title);
        }
        return new ArrayList<String>(titles);
    }

    private static void addLabel(Set<String> values, String raw) {
        String value = Texts.trimToNull(raw);
        if (value != null) values.add(value);
    }

    @Transactional
    public void addMember(String operatorId, String workspaceId, String username) {
        Workspace ws = requireOwnerOrPlatformAdmin(operatorId, workspaceId);
        if ("personal".equals(ws.getType())) {
            throw AppException.badRequest("个人空间仅自己可见，不能添加成员");
        }
        String un = Texts.trimToNull(username);
        if (un == null) {
            throw AppException.badRequest("请填写用户登录名");
        }
        AppUser u = userMapper.selectByUsername(un);
        if (u == null) {
            throw AppException.notFound("用户不存在（账号需先由管理员创建）：" + un);
        }
        if (memberMapper.selectMember(workspaceId, u.getId()) != null) {
            throw AppException.badRequest("该用户已在空间中");
        }
        addMemberInternal(workspaceId, u.getId(), "member", ProjectAccessService.MODE_ASSIGNED);
        /* 直接加人也遵循「默认不参与」：先落不可见种子，再由管理员分配 */
        projectMemberMapper.seedAssignedNone(workspaceId);
        activityService.logConfig(workspaceId, operatorId, "添加成员「"
                + (Texts.trimToNull(u.getDisplayName()) == null ? u.getUsername() : u.getDisplayName()) + "」");
        CacheSync.evictAfterCommitOrNow(() -> memberCache.evict(workspaceId, u.getId()));
    }

    /** 添加成员时的候选搜索：排除已在空间内的账号；旧全量入口保留给内部调用 */
    public List<MemberCandidate> searchMemberCandidates(String operatorId, String workspaceId, String keyword) {
        Workspace ws = requireOwnerOrPlatformAdmin(operatorId, workspaceId);
        if ("personal".equals(ws.getType())) {
            return Collections.emptyList();
        }
        return userMapper.searchCandidates(workspaceId, Texts.trimToNull(keyword), 20);
    }

    /** 添加成员候选分页：COUNT 与明细分离，无参数默认第一页 20 条。 */
    public PageResult<MemberCandidate> searchMemberCandidatesPage(String operatorId, String workspaceId,
                                                                  String keyword, Integer offset, Integer limit) {
        Workspace ws = requireOwnerOrPlatformAdmin(operatorId, workspaceId);
        int off = Paging.offset(offset);
        int lim = Paging.limit(limit);
        if ("personal".equals(ws.getType())) {
            return PageResult.of(new ArrayList<MemberCandidate>(), 0, off, lim);
        }
        String q = Texts.trimToNull(keyword);
        int total = userMapper.countCandidates(workspaceId, q);
        if (total == 0 || off >= total) {
            return PageResult.of(new ArrayList<MemberCandidate>(), total, off, lim);
        }
        return PageResult.of(userMapper.searchCandidatesPage(workspaceId, q, off, lim), total, off, lim);
    }

    /** 通过邀请链接加入共享空间（不校验操作者，由 InviteService 校验邀请有效性后调用） */
    @Transactional
    public void joinByInvite(String workspaceId, String userId) {
        Workspace ws = workspaceMapper.selectById(workspaceId);
        if (ws == null || !"shared".equals(ws.getType())) {
            throw AppException.badRequest("邀请对应的空间不存在或已删除");
        }
        if (memberMapper.selectMember(workspaceId, userId) != null) {
            return;
        }
        addMemberInternal(workspaceId, userId, "member", ProjectAccessService.MODE_ASSIGNED);
        /* 新成员默认不参与任何项目：先补齐全部项目的 none，邀请上预分配的 write/read 由调用方覆盖 */
        projectMemberMapper.seedAssignedNone(workspaceId);
        activityService.logConfig(workspaceId, userId, "通过邀请链接加入空间");
        /* 退出后再次通过邀请加入：清掉可能残留的旧视图，加入后立即可用 */
        CacheSync.evictAfterCommitOrNow(() -> memberCache.evict(workspaceId, userId));
    }

    /**
     * 线索注册申请审批通过后加入共享空间（不校验操作者角色，由 LeadIntakeService 校验空间主/管理员）。
     * 已是成员时不重复插入，仅返回；与邀请加入同一套默认权限：普通成员 + 新成员默认不参与任何项目。
     */
    @Transactional
    public void joinApprovedMember(String workspaceId, String userId, String operatorId) {
        Workspace ws = workspaceMapper.selectById(workspaceId);
        if (ws == null || !"shared".equals(ws.getType())) {
            throw AppException.badRequest("申请对应的空间不存在或不是共享空间");
        }
        if (memberMapper.selectMember(workspaceId, userId) != null) {
            return;
        }
        addMemberInternal(workspaceId, userId, "member", ProjectAccessService.MODE_ASSIGNED);
        projectMemberMapper.seedAssignedNone(workspaceId);
        activityService.logConfig(workspaceId, operatorId, "审批通过线索注册申请，加入空间");
        CacheSync.evictAfterCommitOrNow(() -> memberCache.evict(workspaceId, userId));
    }

    /** 调整成员的空间角色（空间主可调整全部角色；管理员只能调整成员/查看者，不能授予空间主） */
    @Transactional
    public void updateMemberRole(String operatorId, String workspaceId, String targetUserId, String role) {
        Workspace ws = requireManager(operatorId, workspaceId);
        if ("personal".equals(ws.getType())) {
            throw AppException.badRequest("个人空间没有空间角色可调整");
        }
        boolean toOwner = ProjectAccessService.ROLE_OWNER.equals(role);
        if (!toOwner && !ProjectAccessService.isValidRole(role)) {
            throw AppException.badRequest("空间角色只能是空间主 / 管理员 / 成员 / 查看者");
        }
        WorkspaceMember target = memberMapper.selectMember(workspaceId, targetUserId);
        if (target == null) {
            throw AppException.notFound("成员不存在：" + targetUserId);
        }
        boolean actorIsOwner = ProjectAccessService.ROLE_OWNER.equals(ws.getMyRole());
        boolean targetIsOwner = ProjectAccessService.ROLE_OWNER.equals(target.getRole());
        if (!actorIsOwner) {
            if (targetIsOwner) {
                throw new AppException(403, "仅空间主可调整空间主角色");
            }
            if ("admin".equals(target.getRole())) {
                throw new AppException(403, "仅空间主可调整管理员角色");
            }
            if (toOwner) {
                throw new AppException(403, "仅空间主可授予空间主角色");
            }
            if ("admin".equals(role)) {
                throw new AppException(403, "仅空间主可授予管理员角色");
            }
        }
        /* 多空间主等权，但任何时刻都必须保留至少一位，否则空间会失去管理入口 */
        if (targetIsOwner && !toOwner && memberMapper.countOwners(workspaceId) <= 1) {
            throw AppException.badRequest("至少保留一位空间主，请先将其他成员设为空间主");
        }
        memberMapper.updateRole(workspaceId, targetUserId, role);
        /* 角色变化不再清空按项目配置，也不改 project_access_mode：
           管理员/查看者期间这些配置不参与判定（全量 / 全局只读），退回成员时原样恢复。
           以前「退回成员即切到 all」会让按项目分配的新成员经一次升降级后看到全部项目。 */
        boolean backToMember = ProjectAccessService.ROLE_MEMBER.equals(role) && !role.equals(target.getRole());
        if (backToMember) {
            /* 担任管理员/查看者期间新建的项目不会补种子（只对 member 补），这里补齐 none，
               让按 access='none' 过滤的 SQL 与 Java 判定保持一致 */
            projectMemberMapper.seedAssignedNone(workspaceId);
            /* 项目集默认授权在担任管理员期间不会物化到新项目，退回成员时补展开（幂等） */
            projectAccessService.rematerializeSetGrants(workspaceId, targetUserId);
        }
        AppUser u = userMapper.selectById(targetUserId);
        activityService.logConfig(workspaceId, operatorId, "调整成员空间角色「"
                + (u == null || u.getDisplayName() == null ? targetUserId : u.getDisplayName()) + "」→ " + role
                + (backToMember && ProjectAccessService.isAssigned(target) ? "（沿用此前分配的项目权限）" : ""));
        CacheSync.evictAfterCommitOrNow(() -> memberCache.evict(workspaceId, targetUserId));
    }

    @Transactional
    public void removeMember(String userId, String workspaceId, String targetUserId) {
        Workspace ws = requireMember(userId, workspaceId);
        boolean isPersonal = "personal".equals(ws.getType());
        if (userId.equals(targetUserId)) {
            if (isPersonal) {
                throw AppException.badRequest("个人空间不可退出");
            }
            /* 多空间主等权：存在其他空间主时可退出，唯一空间主必须先移交或删除空间 */
            if (ProjectAccessService.ROLE_OWNER.equals(ws.getMyRole())
                    && memberMapper.countOwners(workspaceId) <= 1) {
                throw AppException.badRequest("你是当前唯一空间主，请先将其他成员设为空间主，或直接删除空间");
            }
            memberMapper.delete(workspaceId, targetUserId);
            projectMemberMapper.deleteByUser(workspaceId, targetUserId);
            projectMemberRoleMapper.deleteByUser(workspaceId, targetUserId);
            if (projectSetMemberMapper != null) projectSetMemberMapper.deleteByUser(workspaceId, targetUserId);
            /* 关注关系只在本空间有效，退出后清理，重新加入需重新关注 */
            taskWatchMapper.deleteByWorkspaceUser(workspaceId, targetUserId);
            demandWatchMapper.deleteByWorkspaceUser(workspaceId, targetUserId);
            if (versionMemberMapper != null) versionMemberMapper.deleteByWorkspaceUser(workspaceId, targetUserId);
            if (versionWatchMapper != null) versionWatchMapper.deleteByWorkspaceUser(workspaceId, targetUserId);
            activityService.logConfig(workspaceId, userId, "退出空间");
            CacheSync.evictAfterCommitOrNow(() -> memberCache.evict(workspaceId, targetUserId));
            return;
        }
        // 移除他人：空间主可移除全部；管理员只能移除成员/查看者
        if (!ProjectAccessService.isPrivileged(ws.getMyRole())) {
            throw new AppException(403, "仅空间主或管理员可移除成员");
        }
        WorkspaceMember targetMember = memberMapper.selectMember(workspaceId, targetUserId);
        if (targetMember == null) {
            throw AppException.notFound("成员不存在：" + targetUserId);
        }
        boolean actorIsOwner = ProjectAccessService.ROLE_OWNER.equals(ws.getMyRole());
        boolean targetIsOwner = ProjectAccessService.ROLE_OWNER.equals(targetMember.getRole());
        if (!actorIsOwner && targetIsOwner) {
            throw new AppException(403, "仅空间主可移除空间主");
        }
        if (!actorIsOwner && "admin".equals(targetMember.getRole())) {
            throw new AppException(403, "仅空间主可移除管理员");
        }
        if (targetIsOwner && memberMapper.countOwners(workspaceId) <= 1) {
            throw AppException.badRequest("至少保留一位空间主，不能移除最后一位空间主");
        }
        memberMapper.delete(workspaceId, targetUserId);
        projectMemberMapper.deleteByUser(workspaceId, targetUserId);
        projectMemberRoleMapper.deleteByUser(workspaceId, targetUserId);
        if (projectSetMemberMapper != null) projectSetMemberMapper.deleteByUser(workspaceId, targetUserId);
        /* 关注关系只在本空间有效，移除后清理，重新加入需重新关注 */
        taskWatchMapper.deleteByWorkspaceUser(workspaceId, targetUserId);
        demandWatchMapper.deleteByWorkspaceUser(workspaceId, targetUserId);
        if (versionMemberMapper != null) versionMemberMapper.deleteByWorkspaceUser(workspaceId, targetUserId);
        if (versionWatchMapper != null) versionWatchMapper.deleteByWorkspaceUser(workspaceId, targetUserId);
        AppUser target = userMapper.selectById(targetUserId);
        activityService.logConfig(workspaceId, userId, "移除成员「"
                + (target == null || target.getDisplayName() == null ? targetUserId : target.getDisplayName()) + "」");
        CacheSync.evictAfterCommitOrNow(() -> memberCache.evict(workspaceId, targetUserId));
    }

    /* ==================== 初始化与种子 ==================== */

    /**
     * 自身代理（第九轮审查 #7）。
     * ensureDefaults() 需要"每个空间各自一个事务"：某个空间补齐失败不应牵连其它空间，
     * 但同类内部直接调用 ensureDefaultsFor() 不会经过 Spring 代理，其 @Transactional 不生效
     * （每个 mapper 调用各自自动提交）。这里注入自身代理（@Lazy 打破构造期循环依赖），
     * 由代理调用以保证事务语义。
     */
    @Autowired
    @Lazy
    private WorkspaceService self;

    /** 启动时兜底 + 导入后调用：为缺列/缺模块的空间补齐（含历史异常状态下创建的空间） */
    @EventListener(ApplicationReadyEvent.class)
    public void ensureDefaults() {
        try {
            for (Workspace ws : workspaceMapper.selectAll()) {
                self.ensureDefaultsFor(ws.getId());
            }
        } catch (Exception e) {
            log.warn("空间默认配置补齐失败", e);
        }
    }

    /** 确保空间至少有内置看板列（幂等）；模块挂在项目下，由项目创建时预置，空间级不再补齐 */
    @Transactional
    public void ensureDefaultsFor(String workspaceId) {
        if (boardColumnMapper.selectAll(workspaceId).isEmpty()) {
            seedColumns(workspaceId);
        }
        /* 历史数据自检：assigned 成员缺失项目记录时补 none，避免列表与详情口径不一致 */
        projectMemberMapper.seedAssignedNone(workspaceId);
        CacheSync.evictAfterCommitOrNow(() -> metaCache.evict(workspaceId));
    }

    private void addMemberInternal(String workspaceId, String userId, String role, String projectAccessMode) {
        WorkspaceMember m = new WorkspaceMember();
        m.setWorkspaceId(workspaceId);
        m.setUserId(userId);
        m.setRole(role);
        m.setProjectAccessMode(projectAccessMode);
        memberMapper.insert(m);
    }

    private void seedColumns(String workspaceId) {
        /* 列从零重建时旧规则已失去意义（可能引用自定义列 id） */
        transitionMapper.deleteAllByWorkspace(workspaceId);
        BoardColumn backlog = new BoardColumn();
        backlog.setId(Consts.COL_BACKLOG);
        backlog.setWorkspaceId(workspaceId);
        backlog.setName("待处理");
        backlog.setColor("#98A2B3");
        backlog.setProcessingRule("normal");
        backlog.setSortOrder(0);
        boardColumnMapper.insert(backlog);

        BoardColumn doing = new BoardColumn();
        doing.setId(Consts.COL_DOING);
        doing.setWorkspaceId(workspaceId);
        doing.setName("进行中");
        doing.setColor("#5b83ad");
        doing.setProcessingRule("normal");
        doing.setSortOrder(1);
        boardColumnMapper.insert(doing);

        /* 测试流程：待测试是排队等待（不计时），测试中才实际执行（计时） */
        BoardColumn test = new BoardColumn();
        test.setId(Consts.COL_TEST);
        test.setWorkspaceId(workspaceId);
        test.setName("待测试");
        test.setColor("#8b6fb5");
        test.setProcessingRule("waiting");
        test.setSortOrder(2);
        boardColumnMapper.insert(test);

        BoardColumn testing = new BoardColumn();
        testing.setId(Consts.COL_TESTING);
        testing.setWorkspaceId(workspaceId);
        testing.setName("测试中");
        testing.setColor("#6b4e97");
        testing.setProcessingRule("normal");
        testing.setSortOrder(3);
        boardColumnMapper.insert(testing);
    }

}
