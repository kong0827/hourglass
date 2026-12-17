package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.NotEmpty;
import javax.validation.constraints.Size;
import java.util.List;

/** 需求详情「关联已有工作项」：批量把同项目工作项绑定到需求，已关联本需求的跳过。 */
@Data
public class DemandTaskBindRequest {

    @NotEmpty(message = "请选择要关联的工作项")
    @Size(max = 100, message = "单次最多关联 100 个工作项")
    private List<String> taskIds;
}
