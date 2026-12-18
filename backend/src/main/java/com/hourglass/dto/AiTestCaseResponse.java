package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** AI 生成测试用例的结果（草稿，不落库） */
@Data
public class AiTestCaseResponse {

    private String reqId;
    /** doc / demand */
    private String source;
    private String sourceId;
    private String sourceTitle;
    /** 读取到的来源正文字数（截断前） */
    private int sourceChars;
    /** 正文过长时只喂了前若干字 */
    private boolean truncated;
    /** 生成模式：ai（模型生成）/ table（表格按表头逐行转草稿，不调用模型） */
    private String importMode;
    /** 表格导入：识别到的表头所在行（1 起，Excel/CSV 物理行号） */
    private Integer headerRow;
    /** 表格导入：数据区总行数（不含表头与空行以外的说明行） */
    private Integer totalRows;
    /** 表格导入：因空标题、缺步骤或超上限被跳过的行数 */
    private Integer skippedRows;
    /** 表格导入：识别到但无法落库而忽略的列名（如执行结果、缺陷、版本） */
    private List<String> ignoredColumns = new ArrayList<String>();
    /** 导入/生成过程中的提醒（列未识别、行被跳过、超出上限截断等） */
    private List<String> warnings = new ArrayList<String>();
    private List<AiCaseDraft> cases = new ArrayList<AiCaseDraft>();
    private AiUsage usage;
}
