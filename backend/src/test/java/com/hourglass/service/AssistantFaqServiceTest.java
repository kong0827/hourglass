package com.hourglass.service;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;

class AssistantFaqServiceTest {

    private final AssistantFaqService faq = new AssistantFaqService();

    @Test
    void defectFlowIsNotHijackedByTestEntry() {
        assertEquals("defect-flow", faq.match("缺陷的流程和状态").id);
        assertEquals("defect-flow", faq.match("缺陷流程").id);
        assertEquals("defect-flow", faq.match("缺陷状态怎么流转").id);
        assertEquals("defect-flow", faq.match("缺陷回归状态是什么").id);
    }

    @Test
    void flowQuestionsOnlyMatchFlowEntries() {
        assertEquals("task-flow", faq.match("工作项状态怎么流转").id);
        assertEquals("demand-flow", faq.match("需求评审流程").id);
        assertEquals("test-flow", faq.match("提测流程").id);
        assertNull(faq.match("版本发布流程"), "发布条目没有流程口径，交给模型结合手册回答");
    }

    @Test
    void genericTwoCharWordAloneDoesNotAnswer() {
        assertNull(faq.match("缺陷"), "单说「缺陷」信息不足，不予抢答");
        assertEquals("bug", faq.match("怎么创建缺陷").id);
        assertEquals("timer", faq.match("工时对不上").id);
        assertEquals("mobile", faq.match("手机上能用吗").id);
        assertNotNull(faq.match("如何创建一个任务？"));
    }

    @Test
    void dataQuestionsGoToToolsOrModelNotFaq() {
        assertNull(faq.match("版本进度"), "问当前进度应交给只读工具");
        assertNull(faq.match("这个版本测试用例怎么样"), "带数据问法不交给 FAQ");
        assertNull(faq.match("还有哪些高风险没关闭"), "问清单/数量不交给 FAQ");
        assertNull(faq.match("版本列表"), "只提对象名、没有用法问法，交给模型");
        assertNull(faq.match("工时记录"), "只提对象名、没有用法问法，交给模型");
        assertNull(faq.match("本周周报"), "带本周数据的周报请求交给模型");
        assertNull(faq.match("这个版本测试用例"), "只提页内对象，交给模型结合上下文");
        assertNull(faq.match("这个版本测试用例", true), "页内指代问题交给模型结合上下文");
    }

    @Test
    void usageQuestionsKeepFaqAnswers() {
        assertEquals("release", faq.match("版本发布记录在哪").id);
        assertEquals("timer", faq.match("工时对不上").id);
        assertEquals("review", faq.match("周报怎么导出").id, "周报导出应命中周回顾，而不是导出备份");
        assertEquals("mobile", faq.match("手机上能用吗").id);
    }
}
