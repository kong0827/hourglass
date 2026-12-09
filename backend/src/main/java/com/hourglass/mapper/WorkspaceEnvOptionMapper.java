package com.hourglass.mapper;

import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.List;

/** 空间级执行环境候选字典：只做输入建议，不参与鉴权。 */
@Mapper
public interface WorkspaceEnvOptionMapper {

    @Select("SELECT name FROM workspace_env_option WHERE workspace_id = #{workspaceId} "
            + "ORDER BY sort_order, created_at, name")
    List<String> selectNames(@Param("workspaceId") String workspaceId);

    @Select("SELECT COALESCE(MAX(sort_order), -1) + 1 FROM workspace_env_option WHERE workspace_id = #{workspaceId}")
    int nextSortOrder(@Param("workspaceId") String workspaceId);

    /** 同空间同名只保留一条：并发添加时后到者静默跳过，不报错。 */
    @Insert("INSERT IGNORE INTO workspace_env_option (workspace_id, name, sort_order, created_by) "
            + "VALUES (#{workspaceId}, #{name}, #{sortOrder}, #{createdBy})")
    int insert(@Param("workspaceId") String workspaceId, @Param("name") String name,
               @Param("sortOrder") int sortOrder, @Param("createdBy") String createdBy);

    @Delete("DELETE FROM workspace_env_option WHERE workspace_id = #{workspaceId} AND name = #{name}")
    int deleteByName(@Param("workspaceId") String workspaceId, @Param("name") String name);

    @Delete("DELETE FROM workspace_env_option WHERE workspace_id = #{workspaceId}")
    int deleteAllByWorkspace(@Param("workspaceId") String workspaceId);
}
