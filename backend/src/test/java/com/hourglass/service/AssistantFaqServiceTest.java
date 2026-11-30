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
}
