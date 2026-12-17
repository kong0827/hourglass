package com.hourglass.mapper;

import com.hourglass.entity.Reminder;
import com.hourglass.entity.ReminderRecipient;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

@Mapper
public interface ReminderMapper {

    int insert(Reminder reminder);

    int insertRecipient(ReminderRecipient recipient);

    Reminder selectById(@Param("id") String id);

    List<Reminder> selectCreated(@Param("workspaceId") String workspaceId, @Param("userId") String userId,
                                 @Param("status") String status, @Param("objectType") String objectType,
                                 @Param("descending") boolean descending, @Param("since") LocalDateTime since,
                                 @Param("limit") int limit, @Param("offset") int offset);

    List<Reminder> selectReceived(@Param("workspaceId") String workspaceId, @Param("userId") String userId,
                                  @Param("status") String status, @Param("objectType") String objectType,
                                  @Param("descending") boolean descending, @Param("since") LocalDateTime since,
                                  @Param("limit") int limit, @Param("offset") int offset);

    int countCreated(@Param("workspaceId") String workspaceId, @Param("userId") String userId,
                     @Param("status") String status, @Param("objectType") String objectType,
                     @Param("since") LocalDateTime since);

    int countReceived(@Param("workspaceId") String workspaceId, @Param("userId") String userId,
                      @Param("status") String status, @Param("objectType") String objectType,
                      @Param("since") LocalDateTime since);

    List<Reminder> selectByObject(@Param("workspaceId") String workspaceId,
                                  @Param("objectType") String objectType, @Param("objectId") String objectId,
                                  @Param("userId") String userId, @Param("status") String status,
                                  @Param("limit") int limit);

    int countByObject(@Param("workspaceId") String workspaceId,
                      @Param("objectType") String objectType, @Param("objectId") String objectId,
                      @Param("userId") String userId, @Param("status") String status);

    List<Reminder> selectByObjectPage(@Param("workspaceId") String workspaceId,
                                      @Param("objectType") String objectType, @Param("objectId") String objectId,
                                      @Param("userId") String userId, @Param("status") String status,
                                      @Param("offset") int offset, @Param("limit") int limit);

    List<ReminderRecipient> selectRecipients(@Param("reminderId") String reminderId);

    List<ReminderRecipient> selectRecipientsByReminderIds(@Param("ids") List<String> ids);

    int updateSchedule(@Param("id") String id, @Param("creatorId") String creatorId,
                       @Param("fireAt") LocalDateTime fireAt, @Param("note") String note,
                       @Param("repeatRule") String repeatRule, @Param("ruleBase") LocalDate ruleBase);

    int updateAnchor(@Param("id") String id, @Param("fireAt") LocalDateTime fireAt,
                     @Param("ruleBase") LocalDate ruleBase, @Param("now") LocalDateTime now);

    int cancel(@Param("id") String id, @Param("creatorId") String creatorId);

    int cancelSystem(@Param("id") String id, @Param("now") LocalDateTime now);

    int removeRecipient(@Param("reminderId") String reminderId, @Param("userId") String userId);

    int deleteRecipients(@Param("reminderId") String reminderId);

    int countRecipient(@Param("reminderId") String reminderId, @Param("userId") String userId);

    int countPendingCreated(@Param("workspaceId") String workspaceId, @Param("userId") String userId);

    int countPendingObject(@Param("workspaceId") String workspaceId,
                           @Param("objectType") String objectType, @Param("objectId") String objectId);

    /** 同一对象、同一锚点上的待提醒数：用于同一位置软上限（MAX_PER_ANCHOR）。 */
    int countPendingAnchor(@Param("workspaceId") String workspaceId,
                           @Param("objectType") String objectType, @Param("objectId") String objectId,
                           @Param("anchorKind") String anchorKind, @Param("anchorRef") String anchorRef);

    /** 当前用户在该对象上已有未触发的提醒（自己设置或被列为收件人）。用于临期建议去重。 */
    int countPendingMine(@Param("workspaceId") String workspaceId, @Param("userId") String userId,
                         @Param("objectType") String objectType, @Param("objectId") String objectId);

    List<Reminder> selectDue(@Param("now") LocalDateTime now, @Param("limit") int limit);

    int claim(@Param("id") String id, @Param("token") String token,
              @Param("now") LocalDateTime now, @Param("until") LocalDateTime until);

    int release(@Param("id") String id, @Param("token") String token);

    int markSent(@Param("id") String id, @Param("token") String token, @Param("now") LocalDateTime now);

    int updateRecipient(@Param("reminderId") String reminderId, @Param("userId") String userId,
                        @Param("status") String status, @Param("reason") String reason,
                        @Param("deliveredAt") LocalDateTime deliveredAt);

    int countUnfinishedRecipients(@Param("reminderId") String reminderId);
}
