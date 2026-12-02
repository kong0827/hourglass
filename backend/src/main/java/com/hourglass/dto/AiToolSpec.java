package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/**
 * 一条 AI 工具的静态声明：助手、多步计划、治理授权与提示词共用这一份元数据。
 *
 * <p>刻意只放「静态事实」——id / 模块 / 类别 / 必需权限 / 确认策略 / 参数 / 审计结果类型，
 * 不放执行器。执行逻辑依赖运行时 Bean 与 AiAssistantService 的私有方法，由
 * {@code AiToolRegistry} 在启动时按 id 绑定，避免把业务服务塞进静态注册表，也避免循环依赖。
 *
 * <p>新增模块时：这里加一条 spec，再在 AiToolRegistry 里补一条 build 记录、在 AiAssistantService
 * 里 bind 一个执行器即可；提示词、计划白名单与 auto 授权集合都由注册表派生，不用手改。
 */
@Data
public class AiToolSpec {

    /** 工具类别：WRITE 写动作；READ 只读查询；CAPABILITY 页面能力（桥接 AiCapabilityRegistry） */
    public enum Kind { WRITE, READ, CAPABILITY }

    /**
     * 声明式权限级别：只用于预检与治理提示；更细的按动作升级
     * （如需求排期要 MANAGE）仍在各自执行器里校验，不靠这里兜底。
     */
    public enum Access { READ, WRITE, MANAGE, TEST }

    /**
     * 确认策略：AUTO_OPTIONAL = 仅当本人显式授予 auto 且覆盖该动作/项目时免确认；
     * CONFIRM_ONLY = 永远先确认。默认确认，绝不默认免确认。
     */
    public enum ConfirmPolicy { CONFIRM_ONLY, AUTO_OPTIONAL }

    /** 稳定标识：同时用作模型意图 action、治理 grant key、审计 kind 来源与用量归属 */
    private String id;
    /** 所属模块：demand / task / doc / test / release / version / project / member / report */
    private String module;
    private Kind kind;
    /** 菜单与动作卡标题，也是提示词里的动作名 */
    private String label;
    /** 一句话说明，直接进提示词 */
    private String summary;

    private Access required = Access.READ;
    private ConfirmPolicy confirm = ConfirmPolicy.CONFIRM_ONLY;
    /** 能否作为多步 plan 的一步 */
    private boolean supportsPlan;
    /** 用量类型（ai_usage_daily.intent）；null = 不计入能力额度（助手走独立限流） */
    private String usageIntent;
    /** 执行结果 kind，前端据此选渲染卡，也是审计 ai_assistant_exec 的 kind */
    private String auditKind;

    private List<Param> params = new ArrayList<Param>();

    /** 模型可见参数：既是提示词字段说明，也是确认前的补字段契约 */
    @Data
    public static class Param {
        private String name;
        private boolean required;
        private String desc;

        public static Param of(String name, boolean required, String desc) {
            Param p = new Param();
            p.name = name;
            p.required = required;
            p.desc = desc;
            return p;
        }
    }
}
