package com.hourglass.dto;

import lombok.Data;

/** 关注周摘要的一行：某个关注人在某空间关注的一个长期无变化对象。 */
@Data
public class WatchDigestRow {

    private String workspaceId;
    private String userId;
    private String objectType;
    private String objectId;
    private String title;
}
