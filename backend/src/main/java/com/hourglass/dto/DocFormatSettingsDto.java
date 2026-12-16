package com.hourglass.dto;

import lombok.Data;

import java.util.List;

/** 全空间新建文档格式：决定新建入口能选择哪些正文格式、叫什么名字。 */
@Data
public class DocFormatSettingsDto {

    private List<Format> formats;
    /** 当前用户是否可修改空间配置（空间主 / 管理员） */
    private Boolean canManage;

    @Data
    public static class Format {
        /** markdown / sheet / univer */
        private String key;
        /** 新建入口显示的名称；留空保存时回落到默认名 */
        private String label;
        /** 新建入口是否提供该格式 */
        private Boolean enabled;
    }
}
