package com.hourglass.entity;

import com.fasterxml.jackson.annotation.JsonIgnore;
import lombok.Data;

import java.time.LocalDateTime;

/** 文档只读分享令牌：每文档一个，可重置 / 撤销；访问控制口径对齐交付说明分享。 */
@Data
public class ReqDocShare {

    private String workspaceId;
    private String docId;
    private String token;
    private LocalDateTime createdAt;
    private LocalDateTime expiresAt;
    /** 1=允许复制与打印 / 0=仅在线阅读；NULL 按允许处理（兼容旧链接） */
    private Boolean allowCopy;
    /** BCrypt 哈希；空=打开链接无需密码。永不通过接口回显 */
    @JsonIgnore
    private String passwordHash;
    /** 公开页与打印水印；空=无水印 */
    private String watermarkText;
    /** 访问次数上限；空=不限 */
    private Integer maxVisits;
    /** 已打开次数（含密码通过） */
    private Integer visitCount;
    /** 是否已设密码：由服务层按 passwordHash 装配，不落库，仅供管理端回显 */
    private Boolean passwordSet;
}
