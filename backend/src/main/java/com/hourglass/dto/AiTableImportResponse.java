package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** 通用表格语义导入的草稿结果（缺陷 / 需求 / 文档），不落库，交确认台勾选后 apply */
@Data
public class AiTableImportResponse {

    private String reqId;
    /** 服务端已校验的所属项目名称（仅用于确认台展示，便于只读但可提缺陷的项目也能正确显示） */
    private String reqName;
    /** defect / demand / doc */
    private String target;
    private String fileName;
    /** 识别到的表头所在行（1 起，物理行号）；未识别到表头时为 null */
    private Integer headerRow;
    /** 原始表头（未识别到表头时为「第1列」「第2列」…） */
    private List<String> headers = new ArrayList<String>();
    /** 识别出的字段 -> 表头列名，便于向用户解释哪些列被用上了 */
    private Map<String, String> mapping = new LinkedHashMap<String, String>();
    private Integer totalRows;
    private Integer skippedRows;
    private boolean truncated;
    /** 未能映射而忽略的列名 */
    private List<String> ignoredColumns = new ArrayList<String>();
    /** 语义识别与补齐过程中的提醒（缺列默认值、标题自动提取、目标与表头不一致等） */
    private List<String> warnings = new ArrayList<String>();
    private List<AiImportItem> items = new ArrayList<AiImportItem>();
}
