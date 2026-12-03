package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/**
 * 一个 AI 能力的声明：菜单、助手与用量共用这份元数据。
 *
 * <p>只有 id / 名称 / 上下文 / 参数 / 权限 / 生成与落库端点 / 用量类型是静态事实；
 * 限额与实际可用性由 {@code AiCapabilityRegistry} 按当前用户、空间与当日用量补齐。
 */
@Data
public class AiCapability {

    /** 稳定标识，如 reqdoc.testcases；前端菜单与助手路由都用它 */
    private String id;
    private String name;
    /** 一句话说明，直接用作菜单 title */
    private String summary;
    /** 分组：doc / demand / field / release / report / assistant */
    private String group;
    /** 适用页面上下文，前端按当前页面筛；如 reqdoc.reader、task.drawer */
    private List<String> contexts = new ArrayList<String>();
    private List<AiCapabilityParam> params = new ArrayList<AiCapabilityParam>();
    /** 是否要求项目写权限（只产出草稿但不落库的能力为 false） */
    private boolean requiresWrite;
    /** 目标必须归属项目（如测试用例只能建在项目下） */
    private boolean requiresProject;
    /** 模型生成通常超过 15 秒，前端应走统一长请求进度 */
    private boolean longRunning;
    /** 产出类型：task_draft / testcase_draft / audit / field_items / text / markdown / assistant */
    private String resultKind;
    /** 生成草稿的端点模板（{id} 由页面替换） */
    private String generateEndpoint;
    /** 勾选确认后落库的端点；null 表示只回填表单或只读输出 */
    private String applyEndpoint;
    /** 用量类型（ai_usage_daily.intent）；null 表示不计入能力额度（助手走独立限流） */
    private String usageIntent;
    /** 前端进度文案用的预估秒数 */
    private int estimatedSeconds;

    /** 能力域：draft / compose / attribution / governance；null = 不参与域开关（助手） */
    private String domain;

    /** 每日额度；null = 不限额（部署配置 app.ai.capability.daily-limit 为 0） */
    private Integer dailyLimit;
    /** 今日已用次数；null = 该能力不按次数计量 */
    private Integer usedToday;
    /** 今日剩余次数；null = 不限额或不计量 */
    private Integer remainingToday;
    /** 当前用户此刻能否使用 */
    private boolean available;
    /** 不可用原因，直接展示给用户 */
    private String unavailableReason;
}
