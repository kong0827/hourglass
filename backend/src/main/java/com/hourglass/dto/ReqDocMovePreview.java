package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 文档更换所属项目的迁移预览：留在原项目的内容与引用影响，供前端二次确认。 */
@Data
public class ReqDocMovePreview {

    private String id;
    private String title;

    private String fromReqId;
    private String fromName;
    private String targetReqId;
    private String targetName;

    /** 子文档数：留在原项目，提升到当前文档原来的父级 */
    private int childCount;
    /** 当前父文档标题（子文档提升到它；为空表示提升到根级） */
    private String parentTitle;
    /** 当前分类名：原分类属于旧项目，迁移后清空 */
    private String categoryName;

    /** 引用该文档的工作项总数 / 同项目集保留数 / 跨集解绑数 */
    private int taskRefs;
    private int taskRefsKept;
    private int taskRefsUnbound;

    /** 会解除的需求关联数（关联要求同项目） */
    private int demandLinks;

    /** 目标项目的分类（id / name / parentId），供迁移时选择新归类 */
    private List<Category> categories = new ArrayList<Category>();

    @Data
    public static class Category {
        private String id;
        private String name;
        private String parentId;

        public Category() {
        }

        public Category(String id, String name, String parentId) {
            this.id = id;
            this.name = name;
            this.parentId = parentId;
        }
    }
}
