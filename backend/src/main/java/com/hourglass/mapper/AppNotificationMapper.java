package com.hourglass.mapper;

import com.hourglass.entity.AppNotification;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface AppNotificationMapper {

    List<AppNotification> selectByUser(@Param("userId") String userId,
                                       @Param("workspaceId") String workspaceId,
                                       @Param("filter") String filter,
                                       @Param("offset") int offset,
                                       @Param("limit") int limit);

    int countByUser(@Param("userId") String userId, @Param("workspaceId") String workspaceId,
                    @Param("filter") String filter);

    int countUnread(@Param("userId") String userId, @Param("workspaceId") String workspaceId);

    int countAll(@Param("userId") String userId, @Param("workspaceId") String workspaceId);

    /** 当前筛选下的按类型全量计数（投影 type / cnt），供消息中心类型筛选使用 */
    List<java.util.Map<String, Object>> countByType(@Param("userId") String userId,
                                                    @Param("workspaceId") String workspaceId,
                                                    @Param("filter") String filter);

    /** 未读的 @ 提及数（read_at IS NULL），供通知筛选页签计数；「提及」视图本身仍含已读 */
    int countMentions(@Param("userId") String userId, @Param("workspaceId") String workspaceId);

    int insert(AppNotification n);

    /** 标记单条已读（限本人） */
    int markRead(@Param("id") Long id, @Param("userId") String userId);

    /** 稍后提醒：到点前从列表与计数中隐藏，到点后原样浮回（仍保留未读状态） */
    int snooze(@Param("id") Long id, @Param("userId") String userId,
               @Param("until") java.time.LocalDateTime until);

    /** 按业务对象标记已读：如提测接收后，站内那条提测提醒不再算未读 */
    int markReadByRef(@Param("workspaceId") String workspaceId, @Param("userId") String userId,
                      @Param("type") String type, @Param("refId") String refId);

    int markAllRead(@Param("userId") String userId, @Param("workspaceId") String workspaceId);

    /** 去重：同一收件人 + 同一任务 + 同一类型 在窗口内是否已存在（防止提醒风暴） */
    int countRecent(@Param("userId") String userId, @Param("refTaskId") String refTaskId,
                    @Param("type") String type, @Param("since") java.time.LocalDateTime since);

    /** 无关联任务的站内信（如每日汇总）按 workspace+user+type+时间窗去重 */
    int countRecentNoRef(@Param("workspaceId") String workspaceId, @Param("userId") String userId,
                         @Param("type") String type, @Param("since") java.time.LocalDateTime since);

    /** 文档正文（含表格）@ 提及是否已通知过（按 ref_kind/ref_id 去重，供重新发布时避免重复提醒） */
    int countDocMentionByRef(@Param("userId") String userId, @Param("refKind") String refKind,
                             @Param("refId") String refId);

    /** 关联对象通知去重：站内按通知类型、邮件 outbox 按实际事件类型分别判断 */
    int countRecentDocNotify(@Param("userId") String userId, @Param("refKind") String refKind,
                             @Param("refId") String refId, @Param("type") String type,
                             @Param("mailEventType") String mailEventType,
                             @Param("since") java.time.LocalDateTime since);

    /**
     * 文档评论聚合：取窗口内最近一条非 @ 提及的评论通知，命中则原地合并。
     * 提及通知标题固定以「提到了你」结尾，必须排除，否则会破坏「提及我」筛选。
     */
    String lockDocForCommentDigest(@Param("workspaceId") String workspaceId, @Param("docId") String docId);

    AppNotification selectRecentDocCommentDigest(@Param("userId") String userId,
                                                 @Param("refKind") String refKind,
                                                 @Param("refId") String refId,
                                                 @Param("type") String type,
                                                 @Param("since") java.time.LocalDateTime since);

    /** 合并评论通知：改写标题/正文/项目归属/深链，重置未读，条数与参与人一并更新 */
    int updateDocCommentDigest(@Param("id") Long id, @Param("userId") String userId,
                               @Param("title") String title, @Param("body") String body,
                               @Param("reqId") String reqId, @Param("refSubId") String refSubId,
                               @Param("aggCount") int aggCount, @Param("aggActors") String aggActors);

    int deleteByTaskIds(@Param("workspaceId") String workspaceId, @Param("taskIds") List<String> taskIds);

    int deleteAllByWorkspace(@Param("workspaceId") String workspaceId);

    int deleteAllByUser(@Param("userId") String userId);

    /** 清理窗口外的历史通知，避免 app_notification 无限增长 */
    int deleteOlderThan(@Param("cutoff") java.time.LocalDateTime cutoff);
}
