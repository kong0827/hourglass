package com.hourglass.dto;

import lombok.Data;

import javax.validation.Valid;
import javax.validation.constraints.Size;
import java.util.List;

/** 助手对话中的一条消息（只允许 user / assistant，system 由服务端拼装） */
@Data
public class AiAssistantMessage {

    private String role;

    @Size(max = 2000, message = "单条消息不能超过 2000 字")
    private String content;

    /** 本轮附带的图片（data:image/...;base64），只有最后一条用户消息会生效 */
    @Size(max = 3, message = "一次最多携带 3 张图片")
    private List<String> images;

    /** 本轮附带的文件（base64），只有最后一条用户消息会生效；支持 xlsx/xls/csv/docx/doc/txt/md */
    @Valid
    @Size(max = 3, message = "一次最多携带 3 个文件")
    private List<AiAssistantAttachment> attachments;
}
