package com.hourglass.service;

import com.hourglass.common.AppException;
import fr.opensagres.poi.xwpf.converter.core.ImageManager;
import fr.opensagres.poi.xwpf.converter.xhtml.XHTMLConverter;
import fr.opensagres.poi.xwpf.converter.xhtml.XHTMLOptions;
import org.apache.poi.hwpf.HWPFDocument;
import org.apache.poi.hwpf.extractor.WordExtractor;
import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.ss.usermodel.WorkbookFactory;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.xwpf.extractor.XWPFWordExtractor;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.apache.poi.xwpf.usermodel.XWPFTable;
import org.apache.poi.xwpf.usermodel.XWPFTableCell;
import org.apache.poi.xwpf.usermodel.XWPFTableRow;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.CTTblGrid;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 附件 doc / docx 在线预览：docx 用 xdocreport 转 XHTML（保留标题/表格/列表样式），
 * doc（二进制格式）用 POI WordExtractor 提取段落文本，统一包成 HTML 文档给前端 iframe 渲染。
 * md / txt / xlsx 不走这里：前端分别用 marked 与 Univer 直接渲染。
 */
@Service
public class DocPreviewService {

    private static final Logger log = LoggerFactory.getLogger(DocPreviewService.class);

    public Map<String, String> preview(File file, String ext) {
        if ("docx".equals(ext)) {
            Conversion c = docxToHtml(file);
            Map<String, String> m = result("html", c.html);
            if (c.skipped > 0) {
                m.put("warnings", c.skipped + " 张矢量图（emf/wmf/svg 等）无法在浏览器与文档中显示，已省略");
            }
            return m;
        }
        if ("doc".equals(ext)) {
            return result("html", docToHtml(file));
        }
        throw AppException.badRequest("该格式不支持在线预览：" + ext);
    }

    private Map<String, String> result(String type, String html) {
        Map<String, String> m = new LinkedHashMap<String, String>();
        m.put("type", type);
        m.put("content", html);
        return m;
    }

    private static final class Conversion {
        final String html;
        final int skipped;

        Conversion(String html, int skipped) {
            this.html = html;
            this.skipped = skipped;
        }
    }

    private Conversion docxToHtml(File file) {
        try (InputStream in = new FileInputStream(file);
             XWPFDocument doc = new XWPFDocument(in)) {
            repairMinimalParts(doc);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            EmbedImgManager images = new EmbedImgManager();
            XHTMLOptions options = XHTMLOptions.create().setImageManager(images);
            XHTMLConverter.getInstance().convert(doc, out, options);
            return new Conversion(new String(out.toByteArray(), StandardCharsets.UTF_8), images.skipped());
        } catch (Exception e) {
            /* 部分工具导出的精简 docx 缺 styles 等部件，XHTML 转换会失败；降级为纯文本提取 */
            log.warn("docx XHTML 转换失败，降级文本预览：{}", file.getName(), e);
            return new Conversion(docxTextToHtml(file), 0);
        }
    }

    /**
     * 精简 docx 常缺 sectPr / tblGrid：xdocreport 分别在页眉页脚和列宽计算处 NPE，
     * 整篇降级成纯文本。补最小结构后再转，旧版导出的表格也能保住。
     */
    private static void repairMinimalParts(XWPFDocument doc) {
        if (!doc.getDocument().getBody().isSetSectPr()) {
            doc.getDocument().getBody().addNewSectPr();
        }
        for (XWPFTable table : doc.getTables()) {
            repairTable(table);
        }
    }

    private static void repairTable(XWPFTable table) {
        if (table.getCTTbl().getTblGrid() == null) {
            int cols = 0;
            for (XWPFTableRow row : table.getRows()) {
                cols = Math.max(cols, row.getTableCells().size());
            }
            if (cols > 0) {
                CTTblGrid grid = table.getCTTbl().addNewTblGrid();
                for (int i = 0; i < cols; i++) {
                    grid.addNewGridCol().setW(BigInteger.valueOf(9000 / cols));
                }
            }
        }
        for (XWPFTableRow row : table.getRows()) {
            for (XWPFTableCell cell : row.getTableCells()) {
                for (XWPFTable nested : cell.getTables()) {
                    repairTable(nested);
                }
            }
        }
    }

    /**
     * docx 内嵌图片直接转成浏览器可渲染的 data URL。
     * xdocreport 默认只输出 word/media/xxx 相对路径，正文里没有对应文件，导入后必然裂图；
     * 官方 Base64EmbedImgManager 又写成 data:;base64（缺 MIME），会被正文图片白名单丢弃，
     * 所以这里按图片扩展名补齐 image/png、image/jpeg 等类型。
     */
    private static final class EmbedImgManager extends ImageManager {

        private byte[] picture;
        private String mime;
        private final Set<String> skipped = new HashSet<String>();

        EmbedImgManager() {
            super(new File(""), "");
        }

        @Override
        public void extract(String uri, byte[] bytes) {
            this.picture = bytes;
            this.mime = mimeOf(uri);
        }

        @Override
        public String resolve(String uri) {
            if (picture == null) {
                return uri;
            }
            if (mime == null) {
                /* emf/wmf 等矢量图浏览器不认，正文白名单也会丢；记下来给导入结果提示 */
                if (uri != null) {
                    skipped.add(uri);
                }
                return uri;
            }
            return "data:" + mime + ";base64," + java.util.Base64.getEncoder().encodeToString(picture);
        }

        int skipped() {
            return skipped.size();
        }

        /** 只映射浏览器与正文白名单都认的位图格式；emf/wmf 等矢量图保持原样，由清洗阶段丢弃 */
        private static String mimeOf(String uri) {
            String name = uri == null ? "" : uri.toLowerCase(java.util.Locale.ROOT);
            if (name.endsWith(".png")) {
                return "image/png";
            }
            if (name.endsWith(".jpg") || name.endsWith(".jpeg")) {
                return "image/jpeg";
            }
            if (name.endsWith(".gif")) {
                return "image/gif";
            }
            if (name.endsWith(".webp")) {
                return "image/webp";
            }
            if (name.endsWith(".bmp")) {
                return "image/bmp";
            }
            return null;
        }
    }

    private String docxTextToHtml(File file) {
        try (InputStream in = new FileInputStream(file);
             XWPFDocument doc = new XWPFDocument(in);
             XWPFWordExtractor extractor = new XWPFWordExtractor(doc)) {
            String[] paras = extractor.getText().split("\n");
            StringBuilder sb = new StringBuilder();
            sb.append("<html><head><meta charset=\"utf-8\"></head><body>");
            for (String p : paras) {
                String t = clean(p);
                sb.append(t.isEmpty() ? "<p>&nbsp;</p>" : "<p>" + esc(t) + "</p>");
            }
            sb.append("</body></html>");
            return sb.toString();
        } catch (Exception e) {
            log.warn("docx 预览转换失败：{}", file.getName(), e);
            throw AppException.badRequest("该 docx 文件无法预览（可能不是有效的 Word 文档）");
        }
    }

    private String docToHtml(File file) {
        try (InputStream in = new FileInputStream(file);
             HWPFDocument doc = new HWPFDocument(in);
             WordExtractor extractor = new WordExtractor(doc)) {
            String[] paras = extractor.getParagraphText();
            StringBuilder sb = new StringBuilder();
            sb.append("<html><head><meta charset=\"utf-8\"></head><body>");
            for (String p : paras) {
                String t = clean(p);
                if (t.isEmpty()) {
                    sb.append("<p>&nbsp;</p>");
                } else {
                    sb.append("<p>").append(esc(t)).append("</p>");
                }
            }
            sb.append("</body></html>");
            return sb.toString();
        } catch (Exception e) {
            log.warn("doc 预览转换失败：{}", file.getName(), e);
            throw AppException.badRequest("该 doc 文件无法预览（可能不是有效的 Word 文档）");
        }
    }

    /** 正文索引单篇上限：足够覆盖常规文档，又不会让 FULLTEXT 与片段截取失控 */
    public static final int INDEX_MAX_CHARS = 200000;

    /**
     * 附件正文索引用的纯文本抽取：doc/docx/xls/xlsx/txt/md/csv。
     * 不支持的格式（图片 / pdf / 压缩包 / ppt 等）返回 null，由调用方跳过、不建索引行。
     */
    public String extractText(File file, String ext) {
        String e = ext == null ? "" : ext.toLowerCase(java.util.Locale.ROOT);
        String text;
        try {
            if ("txt".equals(e) || "md".equals(e) || "csv".equals(e)) {
                text = readPlain(file);
            } else if ("docx".equals(e)) {
                text = docxPlain(file);
            } else if ("doc".equals(e)) {
                text = docPlain(file);
            } else if ("xlsx".equals(e) || "xls".equals(e)) {
                text = sheetPlain(file);
            } else {
                return null;
            }
        } catch (Exception ex) {
            log.warn("附件正文抽取失败：{}", file.getName(), ex);
            throw AppException.badRequest("附件正文抽取失败");
        }
        return cutIndexText(text);
    }

    private String readPlain(File file) throws Exception {
        byte[] bytes = Files.readAllBytes(file.toPath());
        return new String(bytes, StandardCharsets.UTF_8);
    }

    private String docxPlain(File file) throws Exception {
        try (InputStream in = new FileInputStream(file);
             XWPFDocument doc = new XWPFDocument(in);
             XWPFWordExtractor extractor = new XWPFWordExtractor(doc)) {
            return extractor.getText();
        }
    }

    private String docPlain(File file) throws Exception {
        try (InputStream in = new FileInputStream(file);
             HWPFDocument doc = new HWPFDocument(in);
             WordExtractor extractor = new WordExtractor(doc)) {
            return extractor.getText();
        }
    }

    /**
     * 表格按「行 → 单元格」展开，只取显示值；空单元格保留制表符占位，
     * 合并单元格（表头跨列、纵向合并）把左上角的值回填到整个区域，避免列错位或后续行取不到内容。
     */
    private String sheetPlain(File file) throws Exception {
        try (Workbook wb = WorkbookFactory.create(file)) {
            DataFormatter fmt = new DataFormatter();
            StringBuilder sb = new StringBuilder();
            for (int s = 0; s < wb.getNumberOfSheets() && sb.length() < INDEX_MAX_CHARS; s++) {
                Sheet sheet = wb.getSheetAt(s);
                sb.append(sheet.getSheetName()).append('\n');
                int width = 0;
                for (Row row : sheet) {
                    if (row != null) {
                        width = Math.max(width, Math.min(60, row.getLastCellNum()));
                    }
                }
                Map<String, String> merged = new HashMap<String, String>();
                for (CellRangeAddress region : sheet.getMergedRegions()) {
                    width = Math.max(width, Math.min(60, region.getLastColumn() + 1));
                    Row top = sheet.getRow(region.getFirstRow());
                    String v = top == null ? "" : safeText(fmt, top, region.getFirstColumn());
                    if (v.isEmpty()) {
                        continue;
                    }
                    for (int r = region.getFirstRow(); r <= region.getLastRow(); r++) {
                        for (int c = region.getFirstColumn(); c <= region.getLastColumn() && c < width; c++) {
                            merged.put(r + ":" + c, v);
                        }
                    }
                }
                width = Math.min(60, width);
                List<List<String>> rows = new ArrayList<List<String>>();
                int lastRow = sheet.getLastRowNum();
                for (CellRangeAddress region : sheet.getMergedRegions()) {
                    lastRow = Math.max(lastRow, region.getLastRow());
                }
                for (int r = 0; r <= lastRow; r++) {
                    Row row = sheet.getRow(r);
                    List<String> cells = new ArrayList<String>(width);
                    for (int c = 0; c < width; c++) {
                        String v = merged.get(r + ":" + c);
                        if (v == null) {
                            v = row == null ? "" : safeText(fmt, row, c);
                        }
                        cells.add(v);
                    }
                    rows.add(cells);
                }
                while (!rows.isEmpty() && allBlank(rows.get(rows.size() - 1))) {
                    rows.remove(rows.size() - 1);
                }
                for (List<String> cells : rows) {
                    if (sb.length() >= INDEX_MAX_CHARS) {
                        break;
                    }
                    for (int c = 0; c < cells.size(); c++) {
                        if (c > 0) {
                            sb.append('\t');
                        }
                        sb.append(cells.get(c));
                    }
                    sb.append('\n');
                }
            }
            return sb.toString();
        }
    }

    private static String safeText(DataFormatter fmt, Row row, int col) {
        try {
            String v = fmt.formatCellValue(row.getCell(col));
            return v == null ? "" : v;
        } catch (Exception ignored) {
            return "";
        }
    }

    private static boolean allBlank(List<String> cells) {
        for (String c : cells) {
            if (c != null && !c.trim().isEmpty()) {
                return false;
            }
        }
        return true;
    }

    /** 截断但保留换行：超长正文只索引前段，避免大表 / 长文撑爆索引行 */
    private static String cutIndexText(String text) {
        if (text == null) {
            return "";
        }
        String t = text.replace("\r\n", "\n").replace('\r', '\n');
        return t.length() <= INDEX_MAX_CHARS ? t : t.substring(0, INDEX_MAX_CHARS);
    }

    /** 去掉 Word 段落里的控制字符（段落标记等），只留可展示文本 */
    private String clean(String s) {
        if (s == null) {
            return "";
        }
        StringBuilder sb = new StringBuilder(s.length());
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '\r' || c == '\n' || c == '\t' || c == 11 || c == 12) {
                continue;
            }
            if (c < 32 || (c >= 127 && c < 160)) {
                continue;
            }
            sb.append(c);
        }
        return sb.toString().trim();
    }

    private String esc(String s) {
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;");
    }
}
