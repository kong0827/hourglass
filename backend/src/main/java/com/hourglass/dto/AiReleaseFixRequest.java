package com.hourglass.dto;

import lombok.Data;

import javax.validation.Valid;
import javax.validation.constraints.NotBlank;
import javax.validation.constraints.Size;
import java.util.List;

/**
 * 发布表单 AI 修正：把当前报错、表单值和候选清单发给模型，只回建议、不落库。
 *
 * <p>候选 id 由前端按当前页面已有数据传入，服务端只在这份候选内校验，
 * 因此模型编造的 id / 目标键 / 制品都会被丢弃。
 */
@Data
public class AiReleaseFixRequest {

    @NotBlank(message = "请选择所属项目")
    @Size(max = 32, message = "所属项目ID不合法")
    private String projectId;

    /** record = 发布记录页，workbench = 版本发布工作台 */
    @NotBlank(message = "缺少修正场景")
    @Size(max = 16, message = "修正场景不合法")
    private String mode;

    @Size(max = 200, message = "版本名称不能超过 200 字")
    private String versionName;

    @NotBlank(message = "缺少需要修正的报错")
    @Size(max = 1000, message = "报错信息不能超过 1000 字")
    private String error;

    @Valid
    private Draft draft;

    @Valid
    private List<Plan> plans;

    @Valid
    private List<Event> events;

    @Valid
    private List<Member> members;

    @Data
    public static class Draft {
        @Size(max = 32)
        private String planId;
        @Size(max = 16)
        private String environment;
        @Size(max = 16)
        private String result;
        @Size(max = 16)
        private String operation;
        @Size(max = 16)
        private String coverage;
        @Size(max = 32)
        private String relatedReleaseId;
        @Size(max = 500)
        private String artifactRef;
        @Size(max = 64)
        private String artifactDigest;
        /** 每行一个目标键 */
        @Size(max = 2000)
        private String targetKeys;
    }

    @Data
    public static class Plan {
        @Size(max = 32)
        private String id;
        @Size(max = 200)
        private String name;
        @Size(max = 16)
        private String environment;
        @Size(max = 16)
        private String coverage;
        @Size(max = 16)
        private String status;
        /** 每行一个目标键 */
        @Size(max = 2000)
        private String targetKeys;
        @Size(max = 32)
        private String plannedAt;
    }

    @Data
    public static class Event {
        @Size(max = 32)
        private String id;
        @Size(max = 200)
        private String label;
        @Size(max = 16)
        private String result;
        @Size(max = 16)
        private String environment;
        @Size(max = 16)
        private String operation;
        @Size(max = 500)
        private String artifactRef;
        @Size(max = 64)
        private String artifactDigest;
        /** 每行一个目标键 */
        @Size(max = 2000)
        private String targetKeys;
        @Size(max = 32)
        private String occurredAt;
    }

    @Data
    public static class Member {
        @Size(max = 32)
        private String id;
        @Size(max = 64)
        private String name;
    }
}
