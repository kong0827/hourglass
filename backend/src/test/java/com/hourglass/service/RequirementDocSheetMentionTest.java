package com.hourglass.service;

import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 文档表格与正文 @ 提及的片段/单元格定位解析。 */
class RequirementDocSheetMentionTest {

    @Test
    void sheetCellsExtractA1RefAndTextOnlyForMentionCells() {
        String json = "{\"sheets\":{\"s1\":{\"cellData\":{"
                + "\"13\":{\"1\":{\"v\":\"@李四 确认下\"},\"2\":{\"v\":\"普通单元格\"}},"
                + "\"0\":{\"7\":{\"v\":\"请＠王五 看看\"},\"0\":{\"dataStream\":\"@赵六 富文本\"}}"
                + "}}}}";

        List<RequirementDocService.SheetMentionCell> cells = RequirementDocService.sheetMentionCells(json);

        assertEquals(3, cells.size());
        assertEquals("B14", cells.get(0).ref);
        assertEquals("@李四 确认下", cells.get(0).text);
        assertEquals("H1", cells.get(1).ref);
        assertEquals("请＠王五 看看", cells.get(1).text);
        assertEquals("A1", cells.get(2).ref);
        assertEquals("@赵六 富文本", cells.get(2).text);
    }

    @Test
    void collectsCellValuesAndRichTextButNotSheetName() {
        String snapshot = "{\"sheetOrder\":[\"s1\"],\"sheets\":{\"s1\":{\"name\":\"张三\",\"rowCount\":2,"
                + "\"cellData\":{\"0\":{\"0\":{\"v\":\"@李四 \"},\"1\":{\"p\":{\"body\":{\"dataStream\":\"@王五 \"}}}}}}}}";

        String text = RequirementDocService.sheetMentionText(snapshot);

        assertTrue(text.contains("@李四"));
        assertTrue(text.contains("@王五"));
        assertFalse(text.contains("张三"), "表名不是单元格内容，不能参与 @ 匹配");
    }

    @Test
    void malformedSnapshotReturnsWhatWasParsedAndDoesNotThrow() {
        assertEquals("", RequirementDocService.sheetMentionText(null));
        assertEquals("", RequirementDocService.sheetMentionText("not-json"));
        String broken = "{\"sheets\":{\"s1\":{\"cellData\":{\"0\":{\"0\":{\"v\":\"@李四\"}}";
        assertTrue(RequirementDocService.sheetMentionText(broken).contains("@李四"));
    }

    @Test
    void sheetCellsConvertMultiLetterColumns() {
        String json = "{\"sheets\":{\"s1\":{\"cellData\":{\"0\":{"
                + "\"26\":{\"v\":\"@A\"},\"27\":{\"v\":\"@B\"},\"701\":{\"v\":\"@C\"},\"702\":{\"v\":\"@D\"}"
                + "}}}}}";

        List<RequirementDocService.SheetMentionCell> cells = RequirementDocService.sheetMentionCells(json);

        List<String> refs = new ArrayList<String>();
        for (RequirementDocService.SheetMentionCell c : cells) {
            refs.add(c.ref);
        }
        assertEquals(Arrays.asList("AA1", "AB1", "ZZ1", "AAA1"), refs);
    }

    @Test
    void sheetCellsHandleEmptyAndMalformedInput() {
        assertTrue(RequirementDocService.sheetMentionCells(null).isEmpty());
        assertTrue(RequirementDocService.sheetMentionCells("").isEmpty());
        assertNotNull(RequirementDocService.sheetMentionCells("{\"sheets\":"));
        assertNotNull(RequirementDocService.sheetMentionCells("not json"));
    }

    @Test
    void sheetLocationListsFirstFourRefsThenCount() {
        assertEquals("表格", RequirementDocService.sheetMentionLocation(null));
        assertEquals("表格", RequirementDocService.sheetMentionLocation(Collections.<RequirementDocService.SheetMentionCell>emptyList()));
        assertEquals("表格 单元格 B14", RequirementDocService.sheetMentionLocation(Collections.singletonList(
                new RequirementDocService.SheetMentionCell("B14", "@李四"))));

        List<RequirementDocService.SheetMentionCell> many = new ArrayList<RequirementDocService.SheetMentionCell>();
        many.add(new RequirementDocService.SheetMentionCell("A1", "@a"));
        many.add(new RequirementDocService.SheetMentionCell("B2", "@b"));
        many.add(new RequirementDocService.SheetMentionCell("C3", "@c"));
        many.add(new RequirementDocService.SheetMentionCell("D4", "@d"));
        many.add(new RequirementDocService.SheetMentionCell("E5", "@e"));
        assertEquals("表格 单元格 A1、B2、C3、D4 等 5 处", RequirementDocService.sheetMentionLocation(many));
    }

    @Test
    void sheetSnippetJoinsTrimmedCellTextsAndCapsLength() {
        assertEquals("", RequirementDocService.sheetMentionSnippet(null));
        assertEquals("@李四  @王五", RequirementDocService.sheetMentionSnippet(Arrays.asList(
                new RequirementDocService.SheetMentionCell("A1", "  @李四 "),
                new RequirementDocService.SheetMentionCell("B2", "   "),
                new RequirementDocService.SheetMentionCell("C3", "@王五"))));

        StringBuilder big = new StringBuilder();
        for (int i = 0; i < 1500; i++) {
            big.append('字');
        }
        List<RequirementDocService.SheetMentionCell> longCells = Arrays.asList(
                new RequirementDocService.SheetMentionCell("A1", "@李四 " + big));
        String snippet = RequirementDocService.sheetMentionSnippet(longCells);
        assertTrue(snippet.length() <= 1201, "超长片段截断并加省略号");
        assertTrue(snippet.endsWith("…"));
        assertTrue(snippet.startsWith("@李四"));
    }

    @Test
    void markdownSnippetKeepsShortTextAndCentersLongTextAroundFirstMention() {
        assertEquals("请@李四 看下", RequirementDocService.markdownMentionSnippet("请@李四 看下"));
        assertEquals("请@李四 看下", RequirementDocService.markdownMentionSnippet("请＠李四 看下"), "全角 ＠ 归一");

        StringBuilder prefix = new StringBuilder();
        for (int i = 0; i < 400; i++) {
            prefix.append('前');
        }
        StringBuilder suffix = new StringBuilder();
        for (int i = 0; i < 1500; i++) {
            suffix.append('后');
        }
        String snippet = RequirementDocService.markdownMentionSnippet(prefix + "@李四 看下" + suffix);
        assertTrue(snippet.startsWith("…"));
        assertTrue(snippet.endsWith("…"));
        assertTrue(snippet.contains("@李四"), "以首个 @ 为中心保留上下文");
        assertTrue(snippet.length() <= 1202);
        int leading = 0;
        String body = snippet.substring(1);
        while (leading < body.length() && body.charAt(leading) == '前') {
            leading++;
        }
        assertEquals(200, leading, "只保留 @ 前最多 200 字上下文");
    }
}
