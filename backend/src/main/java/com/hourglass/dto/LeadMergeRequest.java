package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.NotEmpty;
import javax.validation.constraints.Size;
import java.util.List;

/** 批量合并重复线索：sourceIds 合并到 targetId（目标保持待梳理） */
@Data
public class LeadMergeRequest {

    @NotBlank(message = "请选择合并到的目标线索")
    @Size(max = 32, message = "目标线索ID不合法")
    private String targetId;

    @NotEmpty(message = "请选择至少一条待合并的线索")
    @Size(max = 100, message = "一次最多合并 100 条线索")
    private List<String> sourceIds;

    /** 是否回告提交人，默认 true */
    private Boolean notify;
}
