package com.hourglass.entity;

import lombok.Data;

/**
 * 仓库关联项目：同一项目集内多个项目共用一条仓库绑定与一次 Git 同步。
 *
 * <p>非项目集项目只允许单条关联；project_repo.req_id 仍作为「主项目」，
 * 新建同步分支默认归属它，列表也以它作为主项目展示。</p>
 */
@Data
public class ProjectRepoProject {

    private String repoId;
    private String projectId;
    private String projectName;
    /** 项目集ID，用于服务端校验关联项目同集 */
    private String setId;
}
