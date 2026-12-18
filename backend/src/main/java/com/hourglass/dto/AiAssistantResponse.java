package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 助手一轮回答：answer 是给人看的正文，draft 只是待确认建议 */
@Data
public class AiAssistantResponse {

    /** answer / query / create_task / create_demand / demand_action / move_task / update_task / update_demand / add_subtask / add_dependency / add_comment / log_time / plan / clarify / navigate / case_draft */
    private String intent;
    private String answer;
    private List<AiAssistantLink> links = new ArrayList<AiAssistantLink>();
    /** intent=query 的结果：服务端按固定模板或只读工具查询，标题不进对话历史 */
    private String queryType;
    /** 当前页面上下文说明，例如「版本详情 · v2.3 · 支付网关」 */
    private String contextLabel;
    /** 引用口径：只读查询 / 帮助手册 / AI 归纳 */
    private String sourceLabel;
    /** 数据统计时间（yyyy-MM-dd HH:mm），让用户知道数字是什么时候的 */
    private String asOf;
    /** 只读工具产出的指标摘要；模型不能伪造 */
    private List<AiAssistantFact> facts = new ArrayList<AiAssistantFact>();
    private List<AiAssistantTaskItem> tasks = new ArrayList<AiAssistantTaskItem>();
    /** demand_gaps：完整缺口候选清单，前端勾选后可为缺工作项的需求批量新建工作项 */
    private List<AiAssistantDemandGap> demandGaps = new ArrayList<AiAssistantDemandGap>();
    /** demand_assign_suggest：需求适配推荐，每条需求给出候选成员与依据；只读不自动指派 */
    private List<AiAssistantDemandAssignSuggestion> demandAssignSuggestions =
            new ArrayList<AiAssistantDemandAssignSuggestion>();
    private int total;
    private boolean hasMore;
    private AiAssistantDraft draft;
    /** intent=plan：一句话里的多个写操作，按顺序执行由 /plans/confirm 逐步复核 */
    private AiAssistantPlan plan;
    /** intent=capability：可直接执行的页面 AI 能力，参数来自服务端校验过的上下文 */
    private AiAssistantUiAction uiAction;
    /** intent=case_draft：从上传文件生成的测试用例草稿，前端在确认台勾选后走 /api/ai/testcases/apply 创建 */
    private AiTestCaseResponse caseDraft;
    /** intent=import_draft：表格语义导入生成的缺陷/需求/文档草稿，前端确认台勾选后走 /api/ai/table-import/apply 创建 */
    private AiTableImportResponse importDraft;
    /** 表格语义导入还需追问时下发；用户回复时带回请求，服务端据此续接（30 分钟有效） */
    private String pendingImportId;
    /** 服务端盘点的缺失字段，绝不采用模型自报的选项 */
    private List<AiAssistantMissing> missing = new ArrayList<AiAssistantMissing>();
    private String question;
    /** 草稿确认凭据；不是前端自生成的幂等键 */
    private String requestId;
    private AiUsage usage;
    /** 命中 FAQ 或降级时没有调用模型 */
    private boolean degraded;
    /** 降级原因：内置说明的来源，或模型不可用的具体原因 */
    private String degradedReason;
    /** 已按显式 auto 授权执行，前端无需再展示确认卡 */
    private AiAssistantConfirmResponse executed;
}
