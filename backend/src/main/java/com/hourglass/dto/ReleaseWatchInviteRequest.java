package com.hourglass.dto;

import lombok.Data;

import java.util.List;

/** 邀请成员关注发布计划：一次性传入多个本空间成员。 */
@Data
public class ReleaseWatchInviteRequest {

    private List<String> userIds;
}
