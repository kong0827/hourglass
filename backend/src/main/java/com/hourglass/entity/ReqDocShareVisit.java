package com.hourglass.entity;

import lombok.Data;

import java.time.LocalDateTime;

/** 文档只读分享的一次访问：打开、密码通过或密码错误，用于次数统计与失败锁定。 */
@Data
public class ReqDocShareVisit {

    private String id;
    private String workspaceId;
    private String docId;
    private String shareToken;
    /** view=打开页面，unlock=密码校验通过，unlock_fail=密码错误 */
    private String action;
    private String ip;
    private String userAgent;
    private String referer;
    private String domain;
    private LocalDateTime createdAt;
}
