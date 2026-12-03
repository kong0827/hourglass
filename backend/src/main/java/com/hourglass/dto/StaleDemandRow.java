package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDateTime;

/** 文档陈旧检测用的需求时间戳快照。 */
@Data
public class StaleDemandRow {

    private String id;
    private String title;
    private String status;
    private LocalDateTime updatedAt;
    /** demand_doc_link.created_at：文档更新后才建立的关联也算变化 */
    private LocalDateTime linkedAt;
}
