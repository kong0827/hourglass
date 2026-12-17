package com.hourglass.mapper;

import com.hourglass.entity.Workspace;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface WorkspaceMapper {

    /** 当前用户参与的空间（含我的角色与成员数；个人空间排前） */
    List<Workspace> selectByUser(@Param("userId") String userId);

    /** 全量空间（启动兜底补齐配置用） */
    List<Workspace> selectAll();

    /** 全部共享空间（含成员数），供平台管理员在账号管理中分配空间 */
    List<Workspace> selectSharedWithMemberCount();

    Workspace selectById(String id);

    int insert(Workspace workspace);

    int update(Workspace workspace);

    /** 回写最近一次推送尝试结果（设置页「是否真正生效」的依据） */
    int updateNotifyResult(@Param("id") String id, @Param("status") String status);

    /** 空间级发布维护权限（逗号分隔身份集合；空值按默认管理者口径处理） */
    String selectReleaseAccessScope(@Param("id") String id);

    int updateReleaseAccessScope(@Param("id") String id, @Param("scope") String scope);

    /** 空间级人工标记发布权限（逗号分隔身份集合；空值按默认管理者口径处理） */
    String selectPublicationAccessScope(@Param("id") String id);

    int updatePublicationAccessScope(@Param("id") String id, @Param("scope") String scope);

    /** 空间级缺陷关闭权限（逗号分隔身份集合；空值按默认口径处理） */
    String selectBugCloseAccessScope(@Param("id") String id);

    int updateBugCloseAccessScope(@Param("id") String id, @Param("scope") String scope);

    /** 档位能力覆盖（JSON；空值按内置默认处理） */
    String selectAccessPolicy(@Param("id") String id);

    int updateAccessPolicy(@Param("id") String id, @Param("policy") String policy);

    /** 全空间文档页签（JSON；NULL=全部显示并用默认名） */
    String selectDocTabs(@Param("id") String id);

    int updateDocTabs(@Param("id") String id, @Param("json") String json);

    /** 新建文档可选格式（JSON；NULL=Markdown/表格开、富文本关） */
    String selectDocFormats(@Param("id") String id);

    int updateDocFormats(@Param("id") String id, @Param("json") String json);

    /** 更新周扫开关与下次执行时间（关：nextAt 传 null） */
    int updateGovScan(@Param("id") String id, @Param("enabled") boolean enabled,
                      @Param("nextAt") java.time.LocalDateTime nextAt);

    /** 回写周扫完成时间、计数与下一次执行时间 */
    int finishGovScan(@Param("id") String id, @Param("lastAt") java.time.LocalDateTime lastAt,
                      @Param("counts") String counts, @Param("nextAt") java.time.LocalDateTime nextAt);

    /** 到期待扫的空间（next_at 为空也返回，用于首次排期而不立即扫描） */
    List<String> selectDueGovScans(@Param("now") java.time.LocalDateTime now, @Param("limit") int limit);

    /** 乐观占位：只有仍在到期状态的记录才能推进 next_at，避免多实例重复扫描 */
    int claimGovScan(@Param("id") String id, @Param("now") java.time.LocalDateTime now,
                     @Param("nextAt") java.time.LocalDateTime nextAt);

    int deleteById(String id);

    /** 该账号是唯一空间主的共享空间数量（删账号前校验，其他空间主不受影响） */
    int countSharedWithSoleOwner(@Param("userId") String userId);
}
