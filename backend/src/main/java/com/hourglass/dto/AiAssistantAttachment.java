package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.Size;

/** 助手对话中随用户消息上传的文件：只传文件名与 base64 内容，格式与大小由服务端重新校验 */
@Data
public class AiAssistantAttachment {

    /** 原始文件名，用于识别扩展名与在回答里引用 */
    @Size(max = 200, message = "文件名最多 200 字")
    private String name;

    /** MIME 类型，仅作参考；格式校验以文件名扩展名为准 */
    @Size(max = 120, message = "文件类型标识过长")
    private String mimeType;

    /** 文件内容 base64（不含 data: 前缀）；一个文件最大约 4MB */
    @Size(max = 6000000, message = "单个文件太大")
    private String data;
}
