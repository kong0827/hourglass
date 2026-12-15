package com.hourglass.service;

import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 语义检索：HTML 去标签、分块、中文二元组分词与本地混合打分（不依赖数据库） */
class AiKnowledgeServiceTest {

    @Test
    void plainTextStripsTagsScriptsAndDecodesEntities() {
        String html = "<p>支付<strong>超时</strong>重试</p><script>alert('x')</script>"
                + "<ul><li>第一项 &amp; 说明</li><li>第二项</li></ul>";
        String text = AiKnowledgeService.plainText(html);
        assertTrue(text.contains("支付超时重试"));
        assertTrue(text.contains("- 第一项 & 说明"));
        assertTrue(text.contains("- 第二项"));
        assertFalse(text.contains("<"));
        assertFalse(text.contains("alert"));
        assertEquals("纯文本保持不变", AiKnowledgeService.plainText("纯文本保持不变"));
    }

    @Test
    void chunkTextSplitsWithOverlapAndRespectsBoundaries() {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < 120; i++) {
            sb.append("第").append(i).append("段支付超时重试说明。");
        }
        List<String> chunks = AiKnowledgeService.chunkText(sb.toString(), 200, 40);
        assertTrue(chunks.size() > 2);
        for (String c : chunks) {
            assertTrue(c.length() <= 200, "分块不应超过窗口大小：" + c.length());
        }
        assertTrue(chunks.get(0).length() >= 100, "尽量在句子边界断开而非只切一半");
        assertFalse(AiKnowledgeService.chunkText("   ", 100, 20).iterator().hasNext());
    }

    @Test
    void chunkObjectPrefixesTitleAndCapsChunks() {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < 400; i++) {
            sb.append("需求条目").append(i).append("：用户提交订单后若支付超时需要自动重试三次。");
        }
        List<AiKnowledgeService.ChunkDoc> docs = AiKnowledgeService.chunkObject("doc", "D1", "P1",
                "支付重试设计", "#/requirements?doc=D1", sb.toString());
        assertFalse(docs.isEmpty());
        assertTrue(docs.size() <= 16, "单对象分块要有上限");
        for (AiKnowledgeService.ChunkDoc d : docs) {
            assertEquals("doc", d.objectType);
            assertEquals("D1", d.objectId);
            assertEquals("P1", d.projectId);
            assertTrue(d.content.startsWith("支付重试设计\n"));
        }
        assertEquals(0, docs.get(0).chunkIndex);
    }

    @Test
    void queryTermsUsesChineseBigramsAndAsciiWordsWhileSkippingStopwords() {
        Map<String, Double> terms = AiKnowledgeService.queryTerms("退款流程怎么配置 timeout retry?");
        assertTrue(terms.containsKey("退款"));
        assertTrue(terms.containsKey("款流"));
        assertTrue(terms.containsKey("流程"));
        assertTrue(terms.containsKey("timeout"));
        assertTrue(terms.containsKey("retry"));
        assertFalse(terms.containsKey("怎么"));
        assertFalse(terms.containsKey("的"));
        assertEquals(0.15, terms.get("退"), 0.0001);
        /* 单字查询保留单字 */
        Map<String, Double> single = AiKnowledgeService.queryTerms("钱");
        assertTrue(single.containsKey("钱"));
    }

    @Test
    void rankPutsMostRelevantChunkFirstAndRespectsLimit() {
        List<AiKnowledgeService.Candidate> docs = new ArrayList<AiKnowledgeService.Candidate>();
        docs.add(candidate("1", "文档", "支付超时后需要自动重试三次，并在第三次失败时提醒用户。", 0));
        docs.add(candidate("2", "文档", "订单列表按创建时间倒序展示，支持按状态筛选。", 0));
        docs.add(candidate("3", "文档", "前端按钮样式统一使用主色，圆角 8px。", 0));
        docs.add(candidate("4", "文档", "支付超时重试策略：间隔 1s、3s、9s 指数退避。", 0));

        List<AiKnowledgeService.Candidate> ranked = AiKnowledgeService.rank(docs, "支付超时重试", 2);
        assertEquals(2, ranked.size());
        assertTrue(ranked.get(0).score > ranked.get(1).score);
        assertEquals("4", ranked.get(0).objectId, "包含全部查询词的块应排最前");
        for (AiKnowledgeService.Candidate c : ranked) {
            assertTrue(c.score > 0);
        }
        assertTrue(AiKnowledgeService.rank(docs, "怎么", 3).isEmpty(), "纯停用词不产生结果");
        assertTrue(AiKnowledgeService.rank(docs, "不存在的词汇组合xyz", 3).isEmpty());
    }

    @Test
    void rankBoostsExactPhraseAndTitleMatches() {
        List<AiKnowledgeService.Candidate> docs = new ArrayList<AiKnowledgeService.Candidate>();
        AiKnowledgeService.Candidate phrase = candidate("1", "说明", "这里提到了支付超时重试，但描述较短。", 0);
        AiKnowledgeService.Candidate scattered = candidate("2", "说明",
                "支付是核心能力，超时由网关控制，重试需要幂等，三者分开讲。", 0);
        docs.add(phrase);
        docs.add(scattered);
        List<AiKnowledgeService.Candidate> ranked = AiKnowledgeService.rank(docs, "支付超时重试", 2);
        assertEquals("1", ranked.get(0).objectId, "精确短语命中的块应获得加权");

        AiKnowledgeService.Candidate titled = candidate("3", "支付超时重试方案",
                "支付超时后的处理策略与重试次数说明。", 0);
        AiKnowledgeService.Candidate plain = candidate("4", "其他说明",
                "支付超时后的处理策略与重试次数说明。", 0);
        List<AiKnowledgeService.Candidate> byTitle = AiKnowledgeService.rank(
                Arrays.asList(titled, plain), "支付超时重试", 2);
        assertEquals("3", byTitle.get(0).objectId, "标题命中应获得加权");
    }

    @Test
    void snippetCentersOnMatchedTermAndAddsEllipsis() {
        String content = "前面是一段与问题无关的背景说明文字，占据了很长一段篇幅，用来把命中位置推到中间。"
                + "再补充一些背景描述，确保关键词前面有足够多的文字，这样截取时才会带上省略号。"
                + "真正的答案是支付超时后自动重试三次。"
                + "后面还有更多补充说明，同样占据了很长一段篇幅，用来验证截断。";
        String snip = AiKnowledgeService.snippet(content, "支付超时重试", 60);
        assertTrue(snip.contains("支付超时"));
        assertTrue(snip.startsWith("…"));
        assertTrue(snip.endsWith("…"));
        assertTrue(snip.length() <= 64);
        assertEquals("", AiKnowledgeService.snippet(null, "x", 60));
    }

    private static AiKnowledgeService.Candidate candidate(String id, String title, String content, int chunkIndex) {
        AiKnowledgeService.Candidate c = new AiKnowledgeService.Candidate();
        c.objectType = "doc";
        c.objectId = id;
        c.projectId = "P1";
        c.title = title;
        c.href = "#/requirements?doc=" + id;
        c.chunkIndex = chunkIndex;
        c.content = title + "\n" + content;
        return c;
    }
}
