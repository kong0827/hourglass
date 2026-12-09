package com.hourglass.service;

import com.hourglass.common.AiClient;
import com.hourglass.common.AppException;
import com.hourglass.dto.AiCaseStep;
import com.hourglass.dto.AiConfig;
import com.hourglass.dto.AiDraftAdjustRequest;
import com.hourglass.dto.AiDraftAdjustResponse;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** 确认台自然语言调整：补丁字段白名单、候选 id 校验与兜底口径 */
class AiDraftAdjustServiceTest {

    private final AiConfigService configService = mock(AiConfigService.class);
    private final AiClient client = mock(AiClient.class);
    private final AiDraftAdjustService service = new AiDraftAdjustService(configService, client);

    @Test
    @SuppressWarnings("unchecked")
    void taskPatchKeepsWhitelistedFieldsAndRejectsUnknownIds() {
        when(configService.resolve(anyString(), anyString())).thenReturn(new AiConfig());
        reply("{\"reply\":\"第 1 条改为高优先级\",\"changes\":["
                + "{\"index\":0,\"fields\":{\"priority\":\"高\",\"ownerUserId\":\"u2\",\"categoryId\":\"c9\","
                + "\"estimateDays\":1.3,\"startDate\":\"2026-12-10\",\"dueDate\":\"2026/12/11\","
                + "\"itemType\":\"bug\",\"severity\":\"major\",\"steps\":[{\"action\":\"x\"}]}},"
                + "{\"index\":9,\"fields\":{\"priority\":\"P0\"}}]}");

        AiDraftAdjustRequest req = new AiDraftAdjustRequest();
        req.setKind("task");
        req.setText("第 1 条改成高优先级，让张伟处理");
        req.setItems(Arrays.asList(task(0, "登录"), task(1, "退出")));
        req.setOptions(options());

        AiDraftAdjustResponse res = service.adjust("utask1", "W1", req);

        assertEquals(1, res.getChanges().size(), "不存在的 index 应被忽略");
        Map<String, Object> f = res.getChanges().get(0).getFields();
        assertEquals("P1", f.get("priority"));
        assertEquals("u2", f.get("ownerUserId"));
        assertEquals("张伟", f.get("owner"));
        assertFalse(f.containsKey("categoryId"), "候选里没有的分类 id 不能落地");
        assertEquals(1.5, (Double) f.get("estimateDays"), 0.0001);
        assertEquals("2026-12-10", f.get("startDate"));
        assertFalse(f.containsKey("dueDate"), "不合法的日期不能落地");
        assertEquals("bug", f.get("itemType"));
        assertEquals("major", f.get("severity"));
        assertFalse(f.containsKey("steps"), "任务草稿不接受用例步骤字段");
        assertEquals("第 1 条改为高优先级", res.getReply());
    }

    @Test
    @SuppressWarnings("unchecked")
    void casePatchCleansStepsAndEnums() {
        when(configService.resolve(anyString(), anyString())).thenReturn(new AiConfig());
        reply("{\"reply\":\"调整步骤\",\"changes\":[{\"index\":3,\"fields\":{"
                + "\"priority\":\"p0\",\"caseType\":\"API\",\"stage\":\"unknown\",\"module\":\" 登录 \","
                + "\"steps\":[{\"action\":\" 输入账号 \",\"expected\":\" 进入首页 \"},{\"action\":\" \",\"expected\":\" \"}],"
                + "\"ownerUserId\":\"u9\"}}]}");

        AiDraftAdjustRequest req = new AiDraftAdjustRequest();
        req.setKind("case");
        req.setText("第 4 条改成接口用例，步骤写细一点");
        req.setItems(Arrays.asList(testCase(3, "登录成功")));
        req.setOptions(options());

        AiDraftAdjustResponse res = service.adjust("ucase1", "W1", req);

        Map<String, Object> f = res.getChanges().get(0).getFields();
        assertEquals("P0", f.get("priority"));
        assertEquals("api", f.get("caseType"));
        assertTrue(f.containsKey("stage"));
        assertEquals("", f.get("stage"));
        assertEquals("登录", f.get("module"));
        assertFalse(f.containsKey("ownerUserId"), "用例草稿不接受处理人字段");
        List<Map<String, Object>> steps = (List<Map<String, Object>>) f.get("steps");
        assertEquals(1, steps.size());
        assertEquals("输入账号", steps.get(0).get("action"));
        assertEquals("进入首页", steps.get(0).get("expected"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void removeAndAddAreReturnedAsSeparateChanges() {
        when(configService.resolve(anyString(), anyString())).thenReturn(new AiConfig());
        reply("{\"reply\":\"删掉第 2 条并补一条回归\",\"changes\":["
                + "{\"index\":1,\"remove\":true},"
                + "{\"add\":{\"title\":\"  补充回归用例  \",\"priority\":\"P1\",\"steps\":[{\"action\":\"a\"}]}}]}");

        AiDraftAdjustRequest req = new AiDraftAdjustRequest();
        req.setKind("case");
        req.setText("第 2 条不要了，再补一条回归");
        req.setItems(Arrays.asList(testCase(0, "登录"), testCase(1, "退出")));

        AiDraftAdjustResponse res = service.adjust("ucase2", "W1", req);

        assertEquals(2, res.getChanges().size());
        assertTrue(res.getChanges().get(0).getRemove());
        Map<String, Object> add = res.getChanges().get(1).getAdd();
        assertEquals("补充回归用例", add.get("title"));
        assertEquals("P1", add.get("priority"));
        assertNull(res.getChanges().get(1).getIndex());
    }

    @Test
    @SuppressWarnings("unchecked")
    void attrPatchOnlyAcceptsOwnCandidatesAndSkipsAddRemove() {
        when(configService.resolve(anyString(), anyString())).thenReturn(new AiConfig());
        reply("{\"reply\":\"第 1 条关联登录改造\",\"changes\":["
                + "{\"index\":0,\"fields\":{\"demandId\":\"d1\",\"ownerUserId\":\"u2\",\"title\":\"不该改标题\",\"priority\":\"P0\"}},"
                + "{\"index\":1,\"fields\":{\"demandId\":\"d9\"}},"
                + "{\"index\":1,\"fields\":{\"demandId\":\"\",\"ownerUserId\":\"\"}},"
                + "{\"index\":0,\"remove\":true},"
                + "{\"add\":{\"title\":\"不该新增\"}}]}");

        AiDraftAdjustRequest req = new AiDraftAdjustRequest();
        req.setKind("attr");
        req.setText("第 1 条关联登录改造，第 2 条先不关联");
        req.setItems(Arrays.asList(attr(0, "回调处理", "d1"), attr(1, "账号绑定", "d2")));
        req.setOptions(options());

        AiDraftAdjustResponse res = service.adjust("uattr1", "W1", req);

        assertEquals(2, res.getChanges().size(), "增删被忽略，重复 index 只保留一次");
        Map<String, Object> f = res.getChanges().get(0).getFields();
        assertEquals("d1", f.get("demandId"));
        assertEquals("登录改造", f.get("demandTitle"));
        assertEquals("u2", f.get("ownerUserId"));
        assertEquals("张伟", f.get("owner"));
        assertFalse(f.containsKey("title"), "归因调整不能改工作项标题");
        assertFalse(f.containsKey("priority"), "归因调整不能改优先级");
        Map<String, Object> clear = res.getChanges().get(1).getFields();
        assertEquals("", clear.get("demandId"), "保持未关联会清空关联");
        assertEquals("", clear.get("ownerUserId"), "不动负责人会清空指派");
        assertEquals("第 1 条关联登录改造", res.getReply());
    }

    @Test
    void emptyPatchIsRejected() {
        when(configService.resolve(anyString(), anyString())).thenReturn(new AiConfig());
        reply("{\"reply\":\"没改\",\"changes\":[]}");

        AiDraftAdjustRequest req = new AiDraftAdjustRequest();
        req.setKind("task");
        req.setText("什么都不用改");
        req.setItems(Arrays.asList(task(0, "登录")));

        assertThrows(AppException.class, () -> service.adjust("utask2", "W1", req));
    }

    private static AiDraftAdjustRequest.Item task(int index, String title) {
        AiDraftAdjustRequest.Item it = new AiDraftAdjustRequest.Item();
        it.setIndex(index);
        it.setTitle(title);
        it.setPriority("P2");
        it.setItemType("task");
        return it;
    }

    private static AiDraftAdjustRequest.Item testCase(int index, String title) {
        AiDraftAdjustRequest.Item it = new AiDraftAdjustRequest.Item();
        it.setIndex(index);
        it.setTitle(title);
        it.setPriority("P2");
        AiCaseStep step = new AiCaseStep();
        step.setAction("打开页面");
        step.setExpected("页面正常");
        it.setSteps(new ArrayList<AiCaseStep>(Arrays.asList(step)));
        return it;
    }

    private static AiDraftAdjustRequest.Item attr(int index, String title, String... demandIds) {
        AiDraftAdjustRequest.Item it = new AiDraftAdjustRequest.Item();
        it.setIndex(index);
        it.setTitle(title);
        List<AiDraftAdjustRequest.Option> cands = new ArrayList<AiDraftAdjustRequest.Option>();
        for (String id : demandIds) {
            cands.add(option(id, id.equals("d1") ? "登录改造" : "账号绑定"));
        }
        it.setCandidates(cands);
        return it;
    }

    private static AiDraftAdjustRequest.Options options() {
        AiDraftAdjustRequest.Options o = new AiDraftAdjustRequest.Options();
        o.setOwners(Arrays.asList(option("u1", "李雷"), option("u2", "张伟")));
        o.setTestOwners(Arrays.asList(option("u2", "张伟")));
        o.setCategories(Arrays.asList(option("c1", "前端")));
        o.setVersions(Arrays.asList(option("v1", "v1.0")));
        o.setDemands(Arrays.asList(option("d1", "登录改造")));
        o.setModules(Arrays.asList("登录", "退出"));
        return o;
    }

    private static AiDraftAdjustRequest.Option option(String id, String name) {
        AiDraftAdjustRequest.Option o = new AiDraftAdjustRequest.Option();
        o.setId(id);
        o.setName(name);
        return o;
    }

    private void reply(String content) {
        AiClient.Reply r = new AiClient.Reply();
        r.content = content;
        r.model = "test-model";
        r.promptTokens = 4;
        r.completionTokens = 2;
        when(client.chat(any(AiConfig.class), anyString(), anyString(), anyBoolean())).thenReturn(r);
    }
}
