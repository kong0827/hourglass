package com.hourglass.dto;

import lombok.Data;

import java.util.Map;

/** Excel / CSV 导入请求：文件二选一（文本或 base64），mapping 为「字段key → 表头名」。 */
@Data
public class ImportRequest {

    /** task / bug / demand / case / worklog */
    private String kind;

    /** CSV 文本（UTF-8） */
    private String csv;

    /** xlsx / xls 的 base64（不含 data: 前缀） */
    private String file;

    private String fileName;

    /** 可选：整体限定项目（工作项/需求/用例）；不填则按每行「项目」列解析 */
    private String reqId;

    /** 可选（缺陷）：整体限定发现版本；行内留空时使用，填了以行内为准 */
    private String foundVersionId;

    /** 可选（缺陷）：整体限定测试计划；填了则该计划成为导入缺陷的追溯关联 */
    private String planId;

    private Map<String, String> mapping;
}
