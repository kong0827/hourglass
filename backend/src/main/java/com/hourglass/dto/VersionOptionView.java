package com.hourglass.dto;

import lombok.Data;

/** 跨项目版本候选：只含筛选需要的字段，不做工作项与覆盖聚合。 */
@Data
public class VersionOptionView {
    private String id;
    private String name;
    private String reqId;
    /** 宿主项目名；宿主项目对查看者不可见时为空，避免暴露不可见项目。 */
    private String reqName;
}
