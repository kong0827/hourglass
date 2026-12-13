package com.hourglass.dto;

import lombok.Data;

import java.util.List;

/** 全空间文档页签：显示哪些页签、各自名称；个人可在全局基础上再隐藏或改名。 */
@Data
public class DocTabSettingsDto {

    private List<Tab> tabs;
    /** 当前用户是否可修改空间全局配置（空间主 / 管理员） */
    private Boolean canManage;
    private Integer maxLabelLength;

    @Data
    public static class Tab {
        /** read / newread / tree / kanban / feed / mine / involved */
        private String key;
        /** 内置名称，用于留空回落与个人页占位 */
        private String defaultLabel;
        private String label;
        /** 全局是否显示；个人不能把全局隐藏的页签重新打开 */
        private Boolean visible;
    }
}
