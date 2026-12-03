package com.hourglass.mapper;

import com.hourglass.dto.VersionMemberView;
import com.hourglass.entity.ProjectVersion;
import com.hourglass.entity.VersionMember;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.time.LocalDate;
import java.util.List;

@Mapper
public interface VersionMemberMapper {

    List<VersionMemberView> selectManual(@Param("workspaceId") String workspaceId,
                                         @Param("versionId") String versionId);

    /** 版本工作项负责人：owner_user_id 为空时保留 owner 文本，仅展示不通知 */
    List<VersionMemberView> selectOwners(@Param("workspaceId") String workspaceId,
                                         @Param("versionId") String versionId);

    /** 版本历轮提测收件人（去重后的当前空间成员） */
    List<VersionMemberView> selectTesters(@Param("workspaceId") String workspaceId,
                                          @Param("versionId") String versionId);

    List<String> selectManualUserIds(@Param("workspaceId") String workspaceId,
                                     @Param("versionId") String versionId);

    List<String> selectTesterUserIds(@Param("workspaceId") String workspaceId,
                                     @Param("versionId") String versionId);

    /** 手动名单 + 工作项负责人 + 测试收件人，按人去重；提醒统一投递 */
    List<String> selectRelatedUserIds(@Param("workspaceId") String workspaceId,
                                      @Param("versionId") String versionId);

    int insertIgnore(VersionMember member);

    int delete(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId,
               @Param("userId") String userId);

    int deleteByVersion(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);

    int deleteByWorkspace(@Param("workspaceId") String workspaceId);

    int deleteByWorkspaceUser(@Param("workspaceId") String workspaceId, @Param("userId") String userId);

    int deleteAllByUser(@Param("userId") String userId);

    /** 逾期扫描：计划中/进行中且目标日期已过 */
    List<ProjectVersion> selectOverdueVersions(@Param("today") LocalDate today);

    int countOpenTasks(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);

    int countTasks(@Param("workspaceId") String workspaceId, @Param("versionId") String versionId);
}
