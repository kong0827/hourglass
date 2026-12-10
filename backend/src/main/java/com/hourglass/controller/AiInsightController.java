package com.hourglass.controller;

import com.hourglass.common.ApiResult;
import com.hourglass.common.CurrentUser;
import com.hourglass.common.Texts;
import com.hourglass.dto.AiAssistantResponse;
import com.hourglass.entity.Workspace;
import com.hourglass.service.AiAssistantInsightService;
import com.hourglass.service.AiCapabilityGuard;
import com.hourglass.service.AiCapabilityRegistry;
import com.hourglass.service.AiUsageService;
import com.hourglass.service.WorkspaceService;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.HashMap;
import java.util.Map;

/**
 * 只读洞察卡：项目周报摘要 / 缺陷分诊 / 权限说明 / 跨文档检索。
 *
 * <p>四个入口都不调模型、不写库：复用 {@link AiAssistantInsightService} 的确定性聚合，
 * 数字与权限全部由服务端按当前用户的可见范围算好。响应结构与助手查询一致（answer/facts/links），
 * 前端可以沿用同一套渲染。用量记入 ai_usage_daily，管理员能看到入口花费。
 */
@RestController
public class AiInsightController {

    private final AiAssistantInsightService insightService;
    private final WorkspaceService workspaceService;
    private final AiUsageService usageService;
    private final AiCapabilityGuard capabilityGuard;

    public AiInsightController(AiAssistantInsightService insightService, WorkspaceService workspaceService,
                               AiUsageService usageService, AiCapabilityGuard capabilityGuard) {
        this.insightService = insightService;
        this.workspaceService = workspaceService;
        this.usageService = usageService;
        this.capabilityGuard = capabilityGuard;
    }

    /** 项目周报摘要：项目健康 + 需求缺口 + 测试覆盖 + 风险合成一段 */
    @PostMapping("/api/ai/insights/project-digest")
    public ApiResult<AiAssistantResponse> projectDigest(@RequestBody(required = false) InsightQuery body,
                                                        @RequestParam(required = false) String workspace) {
        return run("project.digest", body, workspace);
    }

    /** 缺陷分诊：未关闭缺陷按严重度 / 逾期 / 阻塞排序，给处理顺序 */
    @PostMapping("/api/ai/insights/bug-triage")
    public ApiResult<AiAssistantResponse> bugTriage(@RequestBody(required = false) InsightQuery body,
                                                    @RequestParam(required = false) String workspace) {
        return run("bug.triage", body, workspace);
    }

    /** 权限说明：解释自己或成员的角色、可见范围与可写来源 */
    @PostMapping("/api/ai/insights/access-explain")
    public ApiResult<AiAssistantResponse> accessExplain(@RequestBody(required = false) InsightQuery body,
                                                        @RequestParam(required = false) String workspace) {
        return run("access.explain", body, workspace);
    }

    /** 跨文档检索：在可见文档里按关键词找章节并带引用回答 */
    @PostMapping("/api/ai/insights/doc-search")
    public ApiResult<AiAssistantResponse> docSearch(@RequestBody(required = false) InsightQuery body,
                                                    @RequestParam(required = false) String workspace) {
        return run("doc.search", body, workspace);
    }

    private ApiResult<AiAssistantResponse> run(String capabilityId, InsightQuery body, String workspace) {
        String userId = CurrentUser.id();
        Workspace ws = workspaceService.resolve(userId, workspace);
        capabilityGuard.check(ws.getId(), capabilityId);
        String intent = AiCapabilityRegistry.find(capabilityId).getUsageIntent();
        InsightQuery q = body == null ? new InsightQuery() : body;
        Map<String, String> args = new HashMap<String, String>();
        put(args, "project", q.getProject());
        put(args, "member", q.getMember());
        put(args, "question", q.getQuestion());
        long started = System.currentTimeMillis();
        try {
            String tool = capabilityId.replace('.', '_');
            AiAssistantResponse res = insightService.run(tool, userId, ws.getId(), null,
                    Texts.trimToNull(q.getQuestion()), args);
            usageService.record(ws.getId(), intent, null, true, System.currentTimeMillis() - started);
            if (res == null) {
                res = new AiAssistantResponse();
                res.setIntent("answer");
                res.setAnswer("这次没有取到数据，可以打开对应页面查看。");
            }
            return ApiResult.ok(res);
        } catch (RuntimeException e) {
            usageService.record(ws.getId(), intent, null, false, System.currentTimeMillis() - started);
            throw e;
        }
    }

    private static void put(Map<String, String> args, String key, String value) {
        String v = Texts.trimToNull(value);
        if (v != null) {
            args.put(key, v);
        }
    }

    /** 四个只读入口共用一份入参：项目 / 成员 / 检索问题，均可留空 */
    public static class InsightQuery {
        private String project;
        private String member;
        private String question;

        public String getProject() {
            return project;
        }

        public void setProject(String project) {
            this.project = project;
        }

        public String getMember() {
            return member;
        }

        public void setMember(String member) {
            this.member = member;
        }

        public String getQuestion() {
            return question;
        }

        public void setQuestion(String question) {
            this.question = question;
        }
    }
}
