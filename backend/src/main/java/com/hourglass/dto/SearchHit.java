package com.hourglass.dto;

import lombok.Data;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

/** 全局搜索的一条结果：项目 / 工作项 / 文档 / 需求 / 用例共用。 */
@Data
public class SearchHit {

    /** project/task/doc/demand/case/attachment */
    private String type;
    private String id;
    private String title;
    private String reqId;
    private String reqName;
    /** 原始状态码，由前端翻译 */
    private String status;
    /** 类型特有的补充信息：负责人、模块、文档分类等 */
    private String extra;
    /** 用例编号，仅 type=case 时有值；由服务层并入 extra 展示 */
    private Integer caseNo;
    /** 搜索命中摘要：围绕关键词截取的正文片段（文档 / 工作项 / 需求 / 用例 / 附件） */
    private String snippet;
    /** 搜索命中字段：标题 / 描述 / 备注 / 项目 / 模块 / 需求 / 附件 / 标签 / 编号 */
    private List<String> matchFields = new ArrayList<String>();
    /** 章节命中：命中的标题文本，仅 type=doc 且命中正文标题时有值 */
    private String section;
    /** 章节在阅读大纲中的序号（从 0 起），配合 ?h= 深链直达该节 */
    private Integer head;
    /** 附件命中时：所属对象类型 task/demand/doc/case；点击后跳到该对象而不是直接下载 */
    private String targetKind;
    /** 附件命中时：所属对象标题 */
    private String targetTitle;
    private LocalDateTime updatedAt;
}
