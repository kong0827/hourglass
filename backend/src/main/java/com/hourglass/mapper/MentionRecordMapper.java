package com.hourglass.mapper;

import com.hourglass.dto.MentionKindCount;
import com.hourglass.dto.MentionPersonOption;
import com.hourglass.dto.MentionRecipientRow;
import com.hourglass.dto.MentionRecipientStateRow;
import com.hourglass.entity.MentionRecord;
import com.hourglass.entity.MentionRecordRecipient;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 「我发出的提及」记录与收件人（sql/220_mention_record.sql）。
 * 列表一律分页：count 与明细分开查询，明细按 (created_at DESC, id DESC) 走 idx_mr_actor_time。
 */
@Mapper
public interface MentionRecordMapper {

    MentionRecord selectByRef(@Param("workspaceId") String workspaceId,
                              @Param("refKind") String refKind,
                              @Param("refId") String refId,
                              @Param("refSubId") String refSubId);

    int insert(MentionRecord record);

    /** 编辑评论 / 更新文档正文：只更新最新快照，保留原发表时间与主键 */
    int updateSnapshot(@Param("id") Long id,
                       @Param("reqId") String reqId,
                       @Param("objectTitle") String objectTitle,
                       @Param("location") String location,
                       @Param("content") String content);

    int deleteById(@Param("id") Long id);

    /** 删除评论（含整棵回复子树）：保留记录，仅标记原评论已删除 */
    int markCommentDeleted(@Param("workspaceId") String workspaceId,
                           @Param("refKind") String refKind,
                           @Param("refId") String refId,
                           @Param("subIds") List<String> subIds);

    /** 工作项被彻底删除：其下评论类提及记录保留，统一标记原评论已删除 */
    int markTaskCommentsDeleted(@Param("workspaceId") String workspaceId, @Param("taskIds") List<String> taskIds);

    int deleteRecipientsByMentionId(@Param("mentionId") Long mentionId);

    int insertRecipient(MentionRecordRecipient recipient);

    List<MentionRecipientRow> selectRecipientsByMentionIds(@Param("mentionIds") List<Long> mentionIds);

    /** 某一页提及记录对应的被 @ 人通知阅读状态（按 mention_id + recipient_id 聚合） */
    List<MentionRecipientStateRow> selectRecipientStates(@Param("mentionIds") List<Long> mentionIds);

    int countSent(@Param("workspaceId") String workspaceId,
                  @Param("actorId") String actorId,
                  @Param("kind") String kind,
                  @Param("recipientId") String recipientId,
                  @Param("since") LocalDateTime since);

    List<MentionRecord> selectSent(@Param("workspaceId") String workspaceId,
                                   @Param("actorId") String actorId,
                                   @Param("kind") String kind,
                                   @Param("recipientId") String recipientId,
                                   @Param("since") LocalDateTime since,
                                   @Param("offset") int offset,
                                   @Param("limit") int limit);

    /** 各对象类型的全量计数（忽略 kind 筛选，仍受被 @ 人筛选与保留期约束） */
    List<MentionKindCount> countSentByKind(@Param("workspaceId") String workspaceId,
                                           @Param("actorId") String actorId,
                                           @Param("recipientId") String recipientId,
                                           @Param("since") LocalDateTime since);

    /** 「被 @ 的人」筛选项：按最近一次提及时间倒序，取前 N 个 */
    List<MentionPersonOption> selectSentRecipients(@Param("workspaceId") String workspaceId,
                                                   @Param("actorId") String actorId,
                                                   @Param("kind") String kind,
                                                   @Param("since") LocalDateTime since,
                                                   @Param("limit") int limit);

    int deleteRecipientsOlderThan(@Param("cutoff") LocalDateTime cutoff);

    int deleteRecordsOlderThan(@Param("cutoff") LocalDateTime cutoff);

    int deleteRecipientsByWorkspace(@Param("workspaceId") String workspaceId);

    int deleteRecordsByWorkspace(@Param("workspaceId") String workspaceId);
}
