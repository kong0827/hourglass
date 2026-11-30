package com.hourglass.service;

import com.hourglass.entity.Attachment;
import com.hourglass.entity.AttachmentText;
import com.hourglass.mapper.AttachmentTextMapper;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

/** 附件正文抽取与索引状态：ok / empty / failed，以及不支持的格式不落索引行。 */
class AttachmentIndexServiceTest {

    private final AttachmentTextMapper mapper = mock(AttachmentTextMapper.class);
    private final AttachmentIndexService service = new AttachmentIndexService(mapper, new DocPreviewService());

    @TempDir
    Path dir;

    @Test
    void txtContentIsIndexed() throws Exception {
        File file = file("a.txt", "第三章 结算流程\n按日汇总后统一对账");
        service.indexNow(attachment("A1", "结算说明.txt"), file);

        AttachmentText saved = capture();
        assertEquals(AttachmentText.STATUS_OK, saved.getStatus());
        assertTrue(saved.getContentText().contains("结算流程"));
        assertEquals("A1", saved.getAttachmentId());
        assertEquals("txt", saved.getExt());
    }

    @Test
    void blankContentIsEmptyNotFailed() throws Exception {
        service.indexNow(attachment("A2", "空文件.md"), file("b.md", "   \n\n"));

        assertEquals(AttachmentText.STATUS_EMPTY, capture().getStatus());
    }

    @Test
    void unreadableFileIsFailed() {
        service.indexNow(attachment("A3", "坏文件.docx"), new File(dir.toFile(), "missing.docx"));

        assertEquals(AttachmentText.STATUS_FAILED, capture().getStatus());
    }

    @Test
    void unsupportedExtSkipsIndexRow() throws Exception {
        service.indexNow(attachment("A4", "截图.png"), file("c.png", "not-an-image"));

        verify(mapper, never()).upsert(any(AttachmentText.class));
    }

    @Test
    void draftIsNeverIndexed() throws Exception {
        Attachment draft = attachment("A5", "草稿.docx");
        draft.setTargetKind("draft");
        service.indexNow(draft, file("d.docx", "content"));

        verifyNoInteractions(mapper);
    }

    @Test
    void xlsxCellsBecomeIndexableText() throws Exception {
        File xlsx = new File(dir.toFile(), "case.xlsx");
        try (XSSFWorkbook wb = new XSSFWorkbook()) {
            Sheet sheet = wb.createSheet("对账");
            Row row = sheet.createRow(0);
            row.createCell(0).setCellValue("结算日");
            row.createCell(1).setCellValue(20261130);
            try (FileOutputStream out = new FileOutputStream(xlsx)) {
                wb.write(out);
            }
        }
        service.indexNow(attachment("A6", "对账表.xlsx"), xlsx);

        String text = capture().getContentText();
        assertTrue(text.contains("对账"));
        assertTrue(text.contains("结算日"));
        assertTrue(text.contains("20261130"));
    }

    @Test
    void docxParagraphsAreIndexed() throws Exception {
        File docx = new File(dir.toFile(), "prd.docx");
        try (org.apache.poi.xwpf.usermodel.XWPFDocument doc = new org.apache.poi.xwpf.usermodel.XWPFDocument();
             FileOutputStream out = new FileOutputStream(docx)) {
            doc.createParagraph().createRun().setText("第三章 结算流程与对账规则");
            doc.write(out);
        }
        service.indexNow(attachment("A7", "PRD.docx"), docx);

        assertTrue(capture().getContentText().contains("结算流程与对账规则"));
    }

    @Test
    void csvRowsAreIndexedAsPlainText() throws Exception {
        File csv = file("list.csv", "模块,负责人\n结算,张三\n对账,李四\n");
        service.indexNow(attachment("A8", "接口清单.csv"), csv);

        String text = capture().getContentText();
        assertTrue(text.contains("结算"));
        assertTrue(text.contains("对账"));
        assertEquals("csv", capture().getExt());
    }

    @Test
    void pdfHasNoExtractor() throws Exception {
        assertNull(new DocPreviewService().extractText(file("d.pdf", "%PDF"), "pdf"));
    }

    private AttachmentText capture() {
        org.mockito.ArgumentCaptor<AttachmentText> captor =
                org.mockito.ArgumentCaptor.forClass(AttachmentText.class);
        verify(mapper).upsert(captor.capture());
        return captor.getValue();
    }

    private File file(String name, String content) throws Exception {
        Path p = dir.resolve(name);
        Files.write(p, content.getBytes(StandardCharsets.UTF_8));
        return p.toFile();
    }

    private static Attachment attachment(String id, String filename) {
        Attachment a = new Attachment();
        a.setId(id);
        a.setWorkspaceId("W1");
        a.setTargetId("T1");
        a.setTargetKind("task");
        a.setFilename(filename);
        a.setStoredName(id + filename.substring(filename.lastIndexOf('.')));
        return a;
    }
}
