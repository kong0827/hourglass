package com.hourglass.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.entity.RequirementDocHistory;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 历史快照变更摘要：正文计数、属性差异、初始版本与跨格式摊平。 */
class DocHistorySummaryTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    private static RequirementDocHistory prev(String title, String content, String format,
                                               String sheetContent, String visibility, Boolean published) {
        RequirementDocHistory h = new RequirementDocHistory();
        h.setVersionNo(1);
        h.setTitle(title);
        h.setContent(content);
        h.setFormat(format);
        h.setSheetContent(sheetContent);
        h.setVisibility(visibility);
        h.setPublished(published);
        return h;
    }

    private static JsonNode parse(String json) throws Exception {
        assertNotNull(json);
        return JSON.readTree(json);
    }

    @Test
    void firstSnapshotIsInitial() throws Exception {
        JsonNode s = parse(DocHistorySummary.build(null, "标题", "正文", null, "markdown",
                "team", false, null));
        assertTrue(s.path("initial").asBoolean());
        assertFalse(s.has("body"));
        assertFalse(s.has("title"));
    }

    @Test
    void markdownBodyCountsAddModifyDelete() throws Exception {
        RequirementDocHistory p = prev("标题", "# 标题\n第一段内容\n第二段内容旧", "markdown", null, "team", false);
        String cur = "# 标题\n第一段内容\n第二段内容新\n新增段落";
        JsonNode s = parse(DocHistorySummary.build(p, "标题", cur, null, "markdown", "team", false, null));
        assertEquals(1, s.path("body").path("add").asInt());
        assertEquals(1, s.path("body").path("mod").asInt());
        assertEquals(0, s.path("body").path("del").asInt());
        assertFalse(s.has("title"));
        assertFalse(s.has("visibility"));
        assertFalse(s.has("published"));
    }

    @Test
    void dissimilarLineCountsAsDeleteAndAdd() throws Exception {
        RequirementDocHistory p = prev("标题", "甲乙丙丁", "markdown", null, "team", false);
        JsonNode s = parse(DocHistorySummary.build(p, "标题", "子丑寅卯", null, "markdown", "team", false, null));
        assertEquals(1, s.path("body").path("add").asInt());
        assertEquals(0, s.path("body").path("mod").asInt());
        assertEquals(1, s.path("body").path("del").asInt());
    }

    @Test
    void titleVisibilityAndPublishedDiffsAreRecorded() throws Exception {
        RequirementDocHistory p = prev("旧标题", "同一段", "markdown", null, "team", false);
        JsonNode s = parse(DocHistorySummary.build(p, "新标题", "同一段", null, "markdown",
                "members", true, null));
        assertEquals("旧标题", s.path("title").path("old").asText());
        assertEquals("新标题", s.path("title").path("new").asText());
        assertEquals("team", s.path("visibility").path("old").asText());
        assertEquals("members", s.path("visibility").path("new").asText());
        assertFalse(s.path("published").path("old").asBoolean());
        assertTrue(s.path("published").path("new").asBoolean());
        assertFalse(s.has("body"));
    }

    @Test
    void legacySnapshotWithoutAttributesSkipsAttributeDiffs() throws Exception {
        RequirementDocHistory p = prev("标题", "同一段", "markdown", null, null, null);
        JsonNode s = parse(DocHistorySummary.build(p, "标题", "同一段", null, "markdown",
                "team", true, null));
        assertTrue(s.isObject());
        assertFalse(s.has("visibility"));
        assertFalse(s.has("published"));
        assertFalse(s.has("body"));
    }

    @Test
    void restoreReasonIsKeptWithoutChanges() throws Exception {
        RequirementDocHistory p = prev("标题", "同一段", "markdown", null, "team", true);
        JsonNode s = parse(DocHistorySummary.build(p, "标题", "同一段", null, "markdown",
                "team", true, "restore"));
        assertEquals("restore", s.path("reason").asText());
        assertFalse(s.has("body"));
        assertFalse(s.has("title"));
    }

    @Test
    void crossFormatPlainLinesIgnoreMarkup() throws Exception {
        RequirementDocHistory p = prev("标题", "## 标题\n\n- 事项一\n- 事项二", "markdown", null, "team", false);
        String html = "<h2>标题</h2><ul><li>事项一</li><li>事项二</li></ul>";
        JsonNode s = parse(DocHistorySummary.build(p, "标题", html, null, "html", "team", false, null));
        assertFalse(s.has("body"), "排版记号不同但文字相同，不应算正文改动");
    }

    @Test
    void htmlBlocksDiffCountsAddedParagraph() throws Exception {
        RequirementDocHistory p = prev("标题", "<h1>标题</h1><p>一段</p>", "html", null, "team", false);
        String cur = "<h1>标题</h1><p>一段</p><p>二段</p>";
        JsonNode s = parse(DocHistorySummary.build(p, "标题", cur, null, "html", "team", false, null));
        assertEquals(1, s.path("body").path("add").asInt());
        assertEquals(0, s.path("body").path("mod").asInt());
        assertEquals(0, s.path("body").path("del").asInt());
    }

    @Test
    void univerDataStreamLinesAreExtracted() {
        String snap = "{\"body\":{\"dataStream\":\"甲方条款\\r乙方条款\\r\"}}";
        List<String> lines = DocHistorySummary.docLines("univer", snap, null);
        assertEquals(Arrays.asList("甲方条款", "乙方条款"), lines);
    }

    @Test
    void sheetSnapshotLinesIncludeSheetNameRowsAndMergedCellText() {
        String sheet = "{\"sheetOrder\":[\"s1\"],\"sheets\":{\"s1\":{\"name\":\"Sheet1\",\"cellData\":{"
                + "\"0\":{\"0\":{\"v\":\"A1\"},\"1\":{\"v\":2}},"
                + "\"1\":{\"0\":{\"v\":true}},"
                + "\"2\":{\"0\":{\"p\":{\"body\":{\"dataStream\":\"段落\"}}}}}}}}";
        List<String> lines = DocHistorySummary.docLines("sheet", null, sheet);
        assertEquals(Arrays.asList("Sheet1", "A1\t2", "TRUE", "段落"), lines);
    }

    @Test
    void malformedBodyDoesNotBreakSummary() throws Exception {
        RequirementDocHistory p = prev("旧标题", "{bad json", "univer", null, "team", false);
        JsonNode s = parse(DocHistorySummary.build(p, "新标题", "{bad json too", null, "univer",
                "team", false, null));
        assertEquals("新标题", s.path("title").path("new").asText());
    }
}
