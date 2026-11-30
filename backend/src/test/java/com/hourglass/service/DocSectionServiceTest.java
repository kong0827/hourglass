package com.hourglass.service;

import com.hourglass.entity.DocSection;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.mapper.DocSectionMapper;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 章节抽取口径：html / markdown / univer / sheet，以及保存后 slug 沿用。 */
class DocSectionServiceTest {

    private final DocSectionMapper mapper = mock(DocSectionMapper.class);
    private final DocSectionService service = new DocSectionService(mapper);

    @Test
    void htmlSplitsByHeadingAndKeepsPreamble() {
        RequirementDoc doc = doc("html", "<p>开头说明</p><h1>背景</h1><p>背景正文</p>"
                + "<h2>结算流程</h2><p>按日汇总</p><h1>约束</h1><p>只读</p>");

        List<DocSectionService.Draft> drafts = service.extract(doc);

        assertEquals(3, drafts.size());
        assertEquals("背景", drafts.get(0).heading);
        assertEquals(1, drafts.get(0).level);
        assertTrue(drafts.get(0).text.contains("开头说明"));
        assertTrue(drafts.get(0).text.contains("背景正文"));
        assertEquals("结算流程", drafts.get(1).heading);
        assertEquals(2, drafts.get(1).level);
        assertEquals("按日汇总", drafts.get(1).text);
        assertEquals("约束", drafts.get(2).heading);
    }

    @Test
    void htmlWithoutHeadingUsesDocTitle() {
        List<DocSectionService.Draft> drafts = service.extract(doc("html", "<p>只有一段话</p>"));

        assertEquals(1, drafts.size());
        assertEquals("需求说明", drafts.get(0).heading);
        assertEquals("只有一段话", drafts.get(0).text);
    }

    @Test
    void markdownHandlesAtxSetextAndFences() {
        RequirementDoc doc = doc("markdown", "开头\n\n# 背景\n背景正文\n\n结算流程\n===\n按日汇总\n\n"
                + "```\n# 这不是标题\n```\n\n## 约束\n只读\n");

        List<DocSectionService.Draft> drafts = service.extract(doc);

        assertEquals(3, drafts.size());
        assertEquals("背景", drafts.get(0).heading);
        assertTrue(drafts.get(0).text.contains("开头"));
        assertEquals("结算流程", drafts.get(1).heading);
        assertEquals(1, drafts.get(1).level);
        assertTrue(drafts.get(1).text.startsWith("按日汇总"));
        /* 围栏里的 # 不当标题，但代码内容仍保留在本节里供检索 */
        assertTrue(drafts.get(1).text.contains("# 这不是标题"));
        assertEquals("约束", drafts.get(2).heading);
        assertEquals(2, drafts.get(2).level);
    }

    @Test
    void univerBecomesSingleSectionWithDocTitle() {
        RequirementDoc doc = doc("univer", "{\"body\":{\"dataStream\":\"第一段\\r\\n第二段\\r\\n\"}}");

        List<DocSectionService.Draft> drafts = service.extract(doc);

        assertEquals(1, drafts.size());
        assertEquals("需求说明", drafts.get(0).heading);
        assertTrue(drafts.get(0).text.contains("第一段"));
        assertTrue(drafts.get(0).text.contains("第二段"));
    }

    @Test
    void sheetSplitsByWorksheetName() {
        RequirementDoc doc = doc("sheet", "");
        doc.setSheetContent("{\"sheets\":[{\"name\":\"对账\",\"cellData\":{\"0\":{\"0\":{\"v\":\"结算日\"},\"1\":{\"v\":\"金额\"}},"
                + "\"1\":{\"0\":{\"v\":\"20261130\"},\"1\":{\"v\":\"100\"}}}},"
                + "{\"name\":\"汇总\",\"cellData\":{\"0\":{\"0\":{\"v\":\"合计\"}}}}]}");

        List<DocSectionService.Draft> drafts = service.extract(doc);

        assertEquals(2, drafts.size());
        assertEquals("对账", drafts.get(0).heading);
        assertTrue(drafts.get(0).text.contains("结算日 | 金额"));
        assertTrue(drafts.get(0).text.contains("20261130 | 100"));
        assertEquals("汇总", drafts.get(1).heading);
    }

    @Test
    void rebuildDeletesThenInsertsRowsWithStableSlug() {
        RequirementDoc doc = doc("html", "<h1>背景</h1><p>正文</p><h1>约束</h1><p>只读</p>");
        doc.setId("D1");
        doc.setWorkspaceId("W1");
        DocSection old = new DocSection();
        old.setHeading("背景");
        old.setLevel(1);
        old.setSlug("keep-me");
        when(mapper.listByDoc("W1", "D1")).thenReturn(Collections.singletonList(old));

        service.rebuild(doc);

        verify(mapper).deleteByDoc("W1", "D1");
        org.mockito.ArgumentCaptor<DocSection> captor = org.mockito.ArgumentCaptor.forClass(DocSection.class);
        verify(mapper, times(2)).insert(captor.capture());
        List<DocSection> rows = captor.getAllValues();
        assertEquals("keep-me", rows.get(0).getSlug());
        assertEquals("s2", rows.get(1).getSlug());
        assertEquals(Integer.valueOf(1), rows.get(0).getSortOrder());
        assertEquals(32, rows.get(0).getContentHash().length());
    }

    @Test
    void emptyBodyClearsIndexWithoutInserting() {
        RequirementDoc doc = doc("markdown", "   ");
        doc.setId("D1");
        doc.setWorkspaceId("W1");

        service.rebuild(doc);

        verify(mapper).deleteByDoc("W1", "D1");
        verify(mapper, never()).insert(any(DocSection.class));
    }

    @Test
    void searchFallsBackToLikeWhenFulltextFindsNothing() {
        when(mapper.search("W1", "D1", "结算", 4)).thenReturn(new ArrayList<DocSection>());
        when(mapper.searchLike("W1", "D1", "结算", 4)).thenReturn(Collections.singletonList(new DocSection()));

        assertEquals(1, service.search("W1", "D1", "结算", 4).size());
    }

    private static RequirementDoc doc(String format, String content) {
        RequirementDoc d = new RequirementDoc();
        d.setId("D1");
        d.setWorkspaceId("W1");
        d.setTitle("需求说明");
        d.setFormat(format);
        d.setContent(content);
        return d;
    }
}
