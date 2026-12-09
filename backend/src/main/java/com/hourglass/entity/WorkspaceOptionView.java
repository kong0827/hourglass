package com.hourglass.entity;

import lombok.Data;

/** 空间级字段候选：一条自定义候选（kind + name）。 */
@Data
public class WorkspaceOptionView {

    private String kind;
    private String name;
}
