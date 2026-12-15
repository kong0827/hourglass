package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.Size;
import java.util.ArrayList;
import java.util.List;

/** create_demand_tasks 的逐条草稿/确认项：草稿下发展示，确认时按 demandId 逐条复核并写入 */
@Data
public class AiAssistantDemandTaskItem {

    private String demandId;
    private String demandTitle;
    @Size(max = 60, message = "工作项标题不能超过 60 字")
    private String title;
    /** 默认 true；卡片上取消勾选的不会创建 */
    private Boolean selected;
    /* ---- 以下为服务端回填的展示字段，确认时不作为权限依据 ---- */
    private String reqId;
    private String projectName;
    private String priority;
    private String status;
    private String statusName;
    private List<String> gaps = new ArrayList<String>();
    private String plannedStart;
    private String plannedEnd;
    private String expectDate;
    private String disabledReason;
    private String ownerUserId;
    private String ownerName;
    /** 推荐预填负责人时的依据（用户可改选或留空）；确认时仍按空间成员与项目权限复核 */
    private String ownerReason;
}
