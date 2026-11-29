package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;
import java.time.LocalDate;

/** 新建 / 更新风险共用；更新时 revision 用于并发校验。 */
@Data
public class ProjectRiskSaveRequest {

    @NotBlank
    private String reqId;
    @NotBlank
    @Size(max = 200)
    private String title;
    @Size(max = 4000)
    private String description;
    /** low / medium / high */
    @NotBlank
    private String probability;
    /** low / medium / high */
    @NotBlank
    private String impact;
    private String versionId;
    private String demandId;
    private String taskId;
    private String ownerUserId;
    @Size(max = 4000)
    private String response;
    private LocalDate reviewDate;
    /** open / monitoring / closed；新建缺省 open */
    private String status;
    @Size(max = 1000)
    private String closeNote;
    /** 更新时的并发保护；缺省表示不校验 */
    private Long revision;
}