package com.hourglass.dto;

import lombok.Data;

import javax.validation.Valid;
import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Pattern;
import javax.validation.constraints.Size;
import java.util.List;

/** 新建 / 保存测试用例 */
@Data
public class TestCaseSaveRequest {

    @NotBlank(message = "请选择所属项目")
    @Size(max = 32, message = "所属项目不合法")
    private String reqId;

    /** 关联需求（选填，须为同一项目下的需求池条目） */
    @Size(max = 32, message = "关联需求不合法")
    private String demandId;

    @NotBlank(message = "用例标题不能为空")
    @Size(max = 100, message = "标题最多 100 字")
    private String title;

    @Size(max = 1000, message = "前置条件最多 1000 字")
    private String precondition;

    @Size(max = 1000, message = "测试数据最多 1000 字")
    private String testData;

    @Size(max = 50, message = "分类最多 50 字")
    private String module;

    /** 目录节点（单归属）：给了就以节点为准，module 文本只作为旧客户端 / CSV 的兜底 */
    @Size(max = 32, message = "目录节点不合法")
    private String moduleId;

    @Pattern(regexp = "P0|P1|P2|P3", message = "优先级不合法")
    private String priority;

    /** 用例类型；空 = 未设置（前端默认功能） */
    @Pattern(regexp = "functional|api|perf|security|compat|usability", message = "用例类型不合法")
    private String caseType;

    /** 适用阶段；空 = 不限定（前端默认回归） */
    @Pattern(regexp = "smoke|regress|accept|system", message = "适用阶段不合法")
    private String stage;

    /** 用例标签：最多 8 个，每个 ≤16 字；服务层去重并序列化为 JSON */
    @Size(max = 8, message = "最多 8 个标签")
    private List<String> tags;

    @Valid
    @Size(max = 30, message = "步骤最多 30 条")
    private List<StepItem> steps;

    /**
     * 验证的工作项（选填）。填写时必须先关联主需求，且每个工作项都属于该需求。
     * 编辑时传 null 表示保持原关联，传空数组表示清空。
     */
    @Size(max = 100, message = "单条用例最多关联 100 个工作项")
    private List<String> taskIds;

    @Data
    public static class StepItem {
        @Size(max = 200, message = "单条操作步骤最多 200 字")
        private String action;
        @Size(max = 500, message = "单条预期结果最多 500 字")
        private String expected;
    }
}
