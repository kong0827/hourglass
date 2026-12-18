package com.hourglass.dto;

import lombok.Data;

/**
 * 表格语义导入的一条草稿（缺陷 / 需求 / 文档）。
 *
 * <p>服务端按表头语义识别列并宽松补齐，不调用模型、不落库；
 * 前端确认台逐条勾选、修改、批量调整后再走 apply 接口创建。
 * 字段长度在落库前按目标对象的上限统一裁剪，这里不再做严格校验，避免外部表的长文本被整行拒绝。</p>
 */
@Data
public class AiImportItem {

    private String title;

    /** 缺陷描述 / 需求描述 */
    private String description;

    /** 文档正文（仅目标为文档时使用） */
    private String content;

    /** P0 / P1 / P2 / P3 */
    private String priority;

    /** 缺陷严重度：blocker / critical / major / minor */
    private String severity;

    /** 缺陷发现环境 */
    private String environment;

    /** 缺陷复现步骤 */
    private String reproduceSteps;

    /** 缺陷负责人 / 文档负责人（显示名） */
    private String owner;

    /** 缺陷截止日期（yyyy-MM-dd） */
    private String dueDate;

    /** 所属模块 / 分类名称（落库时按项目内同名分类解析） */
    private String module;

    /** 需求类型：新功能 / 体验优化 / 缺陷 / 其他 */
    private String itemKind;

    /** 需求来源 */
    private String source;

    /** 需求期望日期（yyyy-MM-dd） */
    private String expectDate;

    /** 需求验收标准 */
    private String acceptText;

    /** 文档分类：requirement / technical / acceptance / other 或自定义分类 */
    private String docType;

    /** 来源行号（Excel/CSV 物理行号，1 起），不落库 */
    private Integer sourceRow;

    /** 草稿下标，供确认台对齐，不落库 */
    private Integer draftIndex;
}
