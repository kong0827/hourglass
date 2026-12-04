package com.hourglass.mapper;

import com.hourglass.entity.Attachment;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.time.LocalDateTime;
import java.util.List;

@Mapper
public interface AttachmentMapper {

    /** 按目标取附件（target_kind：task / demand / case_run） */
    List<Attachment> selectByTarget(@Param("workspaceId") String workspaceId,
                                    @Param("targetId") String targetId, @Param("targetKind") String targetKind);

    List<Attachment> selectPageByTarget(@Param("workspaceId") String workspaceId,
                                        @Param("targetId") String targetId, @Param("targetKind") String targetKind,
                                        @Param("offset") int offset, @Param("limit") int limit);

    int countByTarget(@Param("workspaceId") String workspaceId,
                      @Param("targetId") String targetId, @Param("targetKind") String targetKind);

    /** 批量取附件（执行记录列表一次取全部证据，避免 N+1） */
    List<Attachment> selectByTargets(@Param("workspaceId") String workspaceId,
                                     @Param("targetKind") String targetKind,
                                     @Param("targetIds") List<String> targetIds);

    /** 用例/项目删除后遗留的执行证据（执行记录已不存在） */
    List<Attachment> selectOrphanCaseRuns(@Param("workspaceId") String workspaceId);

    int deleteOrphanCaseRuns(@Param("workspaceId") String workspaceId);

    List<Attachment> selectAllByWorkspace(@Param("workspaceId") String workspaceId);

    /** 按任务 id 批量取附件（拼搜索字段用，避免整空间加载） */
    List<Attachment> selectByTaskIds(@Param("workspaceId") String workspaceId,
                                     @Param("taskIds") List<String> taskIds);

    Attachment selectById(String id);

    /** 全局搜索：按文件名包含匹配，草稿不参与；可见性由调用方逐条判定 */
    List<Attachment> searchByFilename(@Param("workspaceId") String workspaceId,
                                      @Param("keyword") String keyword, @Param("limit") int limit);

    int insert(Attachment attachment);

    /** 草稿图认领：仅当仍是同一空间、同一上传者名下的草稿时改挂到业务实体，返回 0 表示已认领/不是草稿 */
    int updateTarget(@Param("id") String id, @Param("workspaceId") String workspaceId,
                     @Param("ownerId") String ownerId,
                     @Param("targetKind") String targetKind, @Param("targetId") String targetId);

    /** 过期草稿（未保存就放弃的新建表单图片） */
    List<Attachment> selectStaleDrafts(@Param("before") LocalDateTime before);

    /** 逐条条件删除，避免与认领并发时误删已挂到任务上的图片 */
    int deleteStaleDraft(@Param("id") String id, @Param("before") LocalDateTime before);

    int updateContent(Attachment attachment);

    int deleteById(String id);

    int deleteByTaskIds(@Param("workspaceId") String workspaceId, @Param("taskIds") List<String> taskIds);

    /** 任务评论上的附件（target_id = task_comment.id） */
    List<Attachment> selectByCommentTaskIds(@Param("workspaceId") String workspaceId,
                                            @Param("taskIds") List<String> taskIds);

    int deleteByCommentTaskIds(@Param("workspaceId") String workspaceId,
                               @Param("taskIds") List<String> taskIds);

    int deleteByTarget(@Param("workspaceId") String workspaceId,
                       @Param("targetId") String targetId, @Param("targetKind") String targetKind);

    /** 按目标类型批量删除（需求评论连同回复删除时用） */
    int deleteByTargets(@Param("workspaceId") String workspaceId,
                        @Param("targetKind") String targetKind, @Param("targetIds") List<String> targetIds);

    /** 需求/评论删除后遗留的需求评论附件（评论行已不存在） */
    List<Attachment> selectOrphanDemandComments(@Param("workspaceId") String workspaceId);

    int deleteOrphanDemandComments(@Param("workspaceId") String workspaceId);

    /** 文档/评论删除后遗留的文档评论附件（评论行已不存在） */
    List<Attachment> selectOrphanDocComments(@Param("workspaceId") String workspaceId);

    int deleteOrphanDocComments(@Param("workspaceId") String workspaceId);

    int deleteAllByWorkspace(@Param("workspaceId") String workspaceId);
}
