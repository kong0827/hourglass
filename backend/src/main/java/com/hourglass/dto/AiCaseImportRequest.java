package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;

/** 测试用例页直接上传表格（xlsx/xls/csv）转草稿：服务端按表头确定性解析，不调用模型 */
@Data
public class AiCaseImportRequest {

    @NotBlank(message = "请选择所属项目")
    @Size(max = 32, message = "所属项目不合法")
    private String reqId;

    @NotBlank(message = "请选择要导入的文件")
    @Size(max = 255, message = "文件名过长")
    private String fileName;

    /** base64 编码的文件内容（可带 data: 前缀） */
    @NotBlank(message = "文件内容为空")
    private String data;
}
