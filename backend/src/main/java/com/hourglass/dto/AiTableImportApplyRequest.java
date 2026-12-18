package com.hourglass.dto;

import lombok.Data;

import javax.validation.Valid;
import javax.validation.constraints.NotBlank;
import javax.validation.constraints.NotEmpty;
import javax.validation.constraints.Pattern;
import javax.validation.constraints.Size;
import java.util.List;

/** 把确认台选中的表格导入草稿创建成缺陷 / 需求 / 文档 */
@Data
public class AiTableImportApplyRequest {

    /** 单次提交上限；大列表由前端分片多次提交 */
    public static final int MAX_ITEMS = 50;

    @NotBlank(message = "请选择所属项目")
    @Size(max = 32, message = "所属项目不合法")
    private String reqId;

    @NotBlank(message = "请选择导入目标")
    @Pattern(regexp = "defect|demand|doc", message = "导入目标不合法")
    private String target;

    @Valid
    @NotEmpty(message = "没有选中的条目")
    @Size(max = MAX_ITEMS, message = "每次最多创建 " + MAX_ITEMS + " 条")
    private List<AiImportItem> items;
}
