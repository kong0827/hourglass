package com.hourglass.mapper;

import com.hourglass.entity.WorkspaceOptionView;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.List;

/** 空间级字段候选字典：只做下拉建议，不参与鉴权。 */
@Mapper
public interface WorkspaceOptionMapper {

    @Select("SELECT kind, name FROM workspace_option WHERE workspace_id = #{workspaceId} "
            + "ORDER BY kind, sort_order, created_at, name")
    List<WorkspaceOptionView> selectAll(@Param("workspaceId") String workspaceId);

    @Select("SELECT name FROM workspace_option WHERE workspace_id = #{workspaceId} AND kind = #{kind} "
            + "ORDER BY sort_order, created_at, name")
    List<String> selectNames(@Param("workspaceId") String workspaceId, @Param("kind") String kind);

    @Select("SELECT COALESCE(MAX(sort_order), -1) + 1 FROM workspace_option "
            + "WHERE workspace_id = #{workspaceId} AND kind = #{kind}")
    int nextSortOrder(@Param("workspaceId") String workspaceId, @Param("kind") String kind);

    /** 同空间同字段同名只保留一条：并发添加时后到者静默跳过，不报错。 */
    @Insert("INSERT IGNORE INTO workspace_option (workspace_id, kind, name, sort_order, created_by) "
            + "VALUES (#{workspaceId}, #{kind}, #{name}, #{sortOrder}, #{createdBy})")
    int insert(@Param("workspaceId") String workspaceId, @Param("kind") String kind,
               @Param("name") String name, @Param("sortOrder") int sortOrder,
               @Param("createdBy") String createdBy);

    @Delete("DELETE FROM workspace_option WHERE workspace_id = #{workspaceId} AND kind = #{kind} AND name = #{name}")
    int deleteByName(@Param("workspaceId") String workspaceId, @Param("kind") String kind,
                     @Param("name") String name);

    @Delete("DELETE FROM workspace_option WHERE workspace_id = #{workspaceId}")
    int deleteAllByWorkspace(@Param("workspaceId") String workspaceId);
}
