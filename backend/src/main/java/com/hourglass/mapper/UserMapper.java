package com.hourglass.mapper;

import com.hourglass.dto.MemberCandidate;
import com.hourglass.entity.AppUser;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface UserMapper {

    List<AppUser> selectAll();

    List<AppUser> selectPage(@Param("offset") int offset, @Param("limit") int limit);

    /** 添加成员时的候选搜索：空关键词只列可加入账号；输入关键词时也保留已在空间内的账号 */
    List<MemberCandidate> searchCandidates(@Param("workspaceId") String workspaceId,
                                           @Param("q") String q,
                                           @Param("limit") int limit);

    int countCandidates(@Param("workspaceId") String workspaceId, @Param("q") String q);

    List<MemberCandidate> searchCandidatesPage(@Param("workspaceId") String workspaceId,
                                               @Param("q") String q,
                                               @Param("offset") int offset,
                                               @Param("limit") int limit);

    AppUser selectById(String id);

    /** 串行化同账号的计时开始/停止（SELECT ... FOR UPDATE，须在事务内调用） */
    String lockById(@Param("id") String id);

    /** 账号级会话代次（不存在返回 null） */
    Long selectSessionVersion(@Param("id") String id);

    int bumpSessionVersion(@Param("id") String id);

    /** 批量按 ID 查账号（通知里解析成员显示名用，避免逐个 selectById） */
    List<AppUser> selectByIds(@Param("ids") List<String> ids);

    List<AppUser> selectWorkspaceAssignable(@Param("workspaceId") String workspaceId);

    AppUser selectByUsername(String username);

    /** 按邮箱查账号（登录回退用；写入口有唯一校验，历史脏数据取最早一条） */
    AppUser selectByEmail(@Param("email") String email);

    /** 邮箱占用计数（excludeId 非空表示编辑时排除自己）；登录按邮箱取人，必须保证不重复 */
    int countByEmail(@Param("email") String email, @Param("excludeId") String excludeId);

    int countAll();

    /**
     * 锁定当前全部管理员行（SELECT ... FOR UPDATE，须在事务内调用）。
     * 降权/删除管理员前先调用再按返回数量校验，串行化"至少保留一名管理员"约束。
     */
    List<String> lockAdmins();

    int insert(AppUser user);

    int update(AppUser user);

    int updatePassword(@Param("id") String id, @Param("passwordHash") String passwordHash);

    /** 停用/启用账号（A4）：只改 disabled 位；代次 bump 由 Service 决定 */
    int updateDisabled(@Param("id") String id, @Param("disabled") boolean disabled);

    int updateLastWorkspace(@Param("id") String id, @Param("workspaceId") String workspaceId);

    /** 删除共享空间后清空停留位置，下次访问由 WorkspaceService 解析回各自个人空间 */
    int resetLastWorkspaceForAll(@Param("workspaceId") String workspaceId);

    /** 只改计时设置（工作时段 + 每天上限），不动显示名/角色 */
    int updateWorkHours(@Param("id") String id, @Param("startHour") int startHour,
                        @Param("endHour") int endHour, @Param("maxHours") int maxHours);

    /** 只改 AI 配置（apiKey 传 null 表示保持原值，由 Service 决定） */
    int updateAiConfig(@Param("id") String id, @Param("provider") String provider,
                       @Param("baseUrl") String baseUrl, @Param("model") String model,
                       @Param("apiKey") String apiKey, @Param("enabled") boolean enabled,
                       @Param("prefer") String prefer);

    int deleteById(String id);
}
