package com.hourglass.dto;

import com.hourglass.entity.DocumentType;
import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Pattern;
import javax.validation.constraints.Size;

/** 新建 / 保存文档 */
@Data
public class ReqDocSaveRequest {

    /** 所属项目 ID；空 = 空间级文档（不归属任何项目）。关联可选，但所选范围必须有写权限 */
    @Size(max = 32, message = "所属项目不合法")
    private String reqId;

    @NotBlank(message = "文档标题不能为空")
    @Size(max = 100, message = "标题最多 100 字")
    private String title;

    /** 分类；新建省略归入其他，编辑省略沿用原分类；内置 code 或空间自定义名称 */
    @Size(max = DocumentType.MAX_CODE_LENGTH, message = "文档分类不合法")
    private String docType;

    /** 所属分类 ID（doc_category.id，可选）；给了分类则归属范围由分类带出，须与 reqId 一致 */
    @Size(max = 32, message = "所属分类不合法")
    private String categoryId;

    /** 父文档 ID（可选，同范围内层级） */
    @Size(max = 32, message = "上级文档不合法")
    private String parentId;

    /** 正文：html 会做白名单清洗；markdown 原样保存；univer / sheet 为在线文档快照 JSON（校验结构后原样保存） */
    private String content;

    /** html / markdown / univer / sheet；新建时为空按 markdown 处理 */
    @Pattern(regexp = "^(html|markdown|univer|sheet)?$", message = "正文格式不合法")
    private String format;

    /** draft / active / done，空则按 draft */
    @Pattern(regexp = "^(draft|active|done)?$", message = "文档状态不合法")
    private String status;

    /** 可见范围：team 团队共享 / members 指定成员 / personal 仅负责人；新建省略按 team，编辑省略沿用原值 */
    @Pattern(regexp = "^(team|members|personal)?$", message = "文档可见范围不合法")
    private String visibility;

    /** 指定可见成员账号 ID（visibility=members 时必填 1–50 人） */
    private java.util.List<String> memberIds;

    /** 指定成员角色（userId -> view/comment/edit）；省略按 edit，仅 visibility=members 生效 */
    private java.util.Map<String, String> memberRoles;

    @Size(max = 32, message = "负责人不合法")
    private String owner;

    /** 正文来源类型（留痕）：ai_file 助手文件生成/更新 / import_file 新建时导入文件；空=人工创建或其他 */
    @Pattern(regexp = "^(ai_file|import_file)?$", message = "正文来源不合法")
    private String sourceKind;

    /** 正文来源文件清单 JSON（name/ext/chars/truncated 数组），最多 3 个文件 */
    @Size(max = 2000, message = "来源文件清单过长")
    private String sourceFiles;

    /**
     * 乐观锁：打开文档时拿到的 updatedAt，原样带回。
     * 他人先保存导致版本变化时整篇保存被拒绝（409），避免静默覆盖。
     * 为空表示旧客户端/旧数据，跳过校验保持兼容。
     */
    @Size(max = 40, message = "文档版本不合法")
    private String updatedAt;

    /**
     * 阅读态就地编辑的静默自动保存：正文已变化也只落库，不再逐次生成历史版本、
     * 「更新了正文」动态与负责人通知；一次编辑会话的首次保存仍按常规保存记录
     * （同一作者 10 分钟内的连续会话首存由服务端合并为一版）。
     */
    private Boolean autosave;

    /**
     * 用户确认保存（阅读态点「完成」、全量编辑器的保存按钮）：为 true 时把正文里的内联
     * base64 图片抽成附件存储；自动保存与切走文档时的提交都不带此标志，老文档保持原样。
     * 不能复用 autosave 判断——首次自动保存的 autosave 也是 false。
     */
    @com.fasterxml.jackson.annotation.JsonProperty("final")
    private Boolean finalSave;

    /**
     * 强制留一版历史快照：评论结论写入 / 撤销等系统回写正文时置为 true，
     * 不参与同一作者 10 分钟内合并成 v1 的合并，确保每次回写都可在历史版本里单独回溯。
     */
    private Boolean forceVersion;
}
