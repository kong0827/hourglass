package com.hourglass.service;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class AssistantManualServiceTest {

    private final AssistantManualService manual = new AssistantManualService();

    @Test
    void indexLoadsAllManualDocs() {
        assertTrue(manual.sectionCount() > 100, "四份手册应切出上百节，实际 " + manual.sectionCount());
    }

    @Test
    void defectFlowQuestionHitsDefectSection() {
        String ctx = manual.contextFor("缺陷的流程和状态");
        assertTrue(ctx.contains("9.2 缺陷"), ctx);
        assertTrue(ctx.contains("回归"), ctx);
        assertTrue(ctx.contains("#/testcases"), ctx);
    }

    @Test
    void workItemFlowQuestionHitsBoardSection() {
        String ctx = manual.contextFor("工作项状态怎么流转");
        assertTrue(ctx.contains("待测试") || ctx.contains("看板"), ctx);
    }

    @Test
    void unrelatedQuestionReturnsNothing() {
        assertEquals("", manual.contextFor("量子纠缠和黑体辐射"));
    }

    @Test
    void questionWordsDoNotOutrankTopicSection() {
        String ctx = manual.contextFor("缺陷和任务的状态有什么区别？");
        assertTrue(ctx.contains("9.2 缺陷"), ctx);
    }

    @Test
    void closeDefectQuestionRanksDefectSectionFirst() {
        String ctx = manual.contextFor("缺陷怎么关闭");
        assertTrue(ctx.indexOf("9.2 缺陷") > 0 && ctx.indexOf("9.2 缺陷") < ctx.indexOf("9.1 用例"), ctx);
    }

    @Test
    void rollbackQuestionStillRetrievesReleaseFactSection() {
        String ctx = manual.contextFor("生产发布被回滚后还能重新部署吗");
        assertTrue(ctx.contains("11.3 已完成与生产发布事实"), ctx);
        assertTrue(ctx.contains("回滚"), ctx);
    }

    @Test
    void testSubmissionQuestionHitsVersionTestSection() {
        String ctx = manual.contextFor("提测流程是什么");
        assertTrue(ctx.indexOf("9.6 版本提测") > 0, ctx);
    }

    @Test
    void normalizeQueryDropsQuestionAndFillerWords() {
        assertEquals("缺陷关闭", AssistantManualService.normalizeQuery("缺陷 怎么 关闭？"));
        assertEquals("回滚发布", AssistantManualService.normalizeQuery("回滚一次发布会怎样"));
        assertEquals("冻结版本内容", AssistantManualService.normalizeQuery("什么时候冻结版本内容"));
    }
}
