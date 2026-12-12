package com.hourglass.service;

import org.apache.poi.util.Units;
import org.apache.poi.xwpf.usermodel.IBodyElement;
import org.apache.poi.xwpf.usermodel.ParagraphAlignment;
import org.apache.poi.xwpf.usermodel.UnderlinePatterns;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.apache.poi.xwpf.usermodel.XWPFParagraph;
import org.apache.poi.xwpf.usermodel.XWPFRun;
import org.apache.poi.xwpf.usermodel.XWPFStyle;
import org.apache.poi.xwpf.usermodel.XWPFStyles;
import org.apache.poi.xwpf.usermodel.XWPFTable;
import org.apache.poi.xwpf.usermodel.XWPFTableCell;
import org.apache.poi.xwpf.usermodel.XWPFTableRow;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Element;
import org.jsoup.nodes.Node;
import org.jsoup.nodes.TextNode;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.CTBorder;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.CTDocDefaults;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.CTFonts;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.CTHpsMeasure;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.CTP;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.CTPBdr;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.CTPPr;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.CTPPrGeneral;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.CTRPr;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.CTRPrDefault;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.CTShd;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.CTStyle;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.CTStyles;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.CTTblBorders;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.CTTblGrid;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.CTTblPr;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.CTTblWidth;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.CTTcPr;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.STBorder;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.STTblWidth;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.STMerge;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.STShd;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.STStyleType;
import org.springframework.stereotype.Service;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.math.BigInteger;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * 把文档正文 HTML 导出为真实 .docx（不是改扩展名的 HTML）。
 * HTML 里以 base64 内联的图片会重新写入 Word 的 media 部件，Word 打开即可看到；
 * 这也是不用「HTML 存成 .doc」的原因：微软明确 Word 不解析 HTML 中的 base64 图片。
 * 只覆盖编辑器能产生的标签（标题/段落/列表/表格/图片/代码块），未知标签按行内文本降级。
 */
@Service
public class HtmlDocxService {

    private static final int MAX_IMAGES = 200;
    private static final int MAX_IMG_WIDTH_PX = 600;
    private static final int MAX_IMG_HEIGHT_PX = 800;
    private static final String BODY_FONT = "微软雅黑";
    private static final String CODE_FONT = "Consolas";
    /** Word 表格固定表宽（twips）：列宽按 HTML 比例分配在这条总宽里 */
    private static final int TABLE_WIDTH_TWIPS = 9000;
    private static final java.util.regex.Pattern WIDTH_STYLE = java.util.regex.Pattern.compile(
            "(?:^|;)\\s*width\\s*:\\s*([0-9]*\\.?[0-9]+)\\s*(px|pt)\\b",
            java.util.regex.Pattern.CASE_INSENSITIVE);
    /** 图片宽高的行内样式（Univer 拖拽 / Markdown 宽度工具条 / SunEditor 缩放都会落成 style） */
    private static final java.util.regex.Pattern IMG_SIZE_STYLE = java.util.regex.Pattern.compile(
            "(?:^|;)\\s*(width|height)\\s*:\\s*([0-9]*\\.?[0-9]+)\\s*(px|pt)\\b",
            java.util.regex.Pattern.CASE_INSENSITIVE);
    /** 图片 width/height 属性：纯数字按 px，也接受 px/pt 后缀 */
    private static final java.util.regex.Pattern IMG_LENGTH = java.util.regex.Pattern.compile(
            "^\\s*([0-9]{1,5}(?:\\.[0-9]+)?)\\s*(px|pt)?\\s*$",
            java.util.regex.Pattern.CASE_INSENSITIVE);
    private static final java.util.regex.Pattern HEX_COLOR = java.util.regex.Pattern.compile(
            "#[0-9a-fA-F]{3,8}");
    /** 与前端导出补色一致：callout 缺少行内样式时按类型给出底色与色条 */
    private static final Map<String, String[]> CALLOUT_TONES = new HashMap<String, String[]>();
    static {
        CALLOUT_TONES.put("NOTE", new String[]{"f7f8fa", "8f959e"});
        CALLOUT_TONES.put("TIP", new String[]{"ddf4ff", "0969da"});
        CALLOUT_TONES.put("IMPORTANT", new String[]{"fbefff", "8250df"});
        CALLOUT_TONES.put("WARNING", new String[]{"fff8c5", "d4a72c"});
        CALLOUT_TONES.put("CAUTION", new String[]{"ffebe9", "cf222e"});
    }

    public byte[] toDocx(String html) {
        org.jsoup.nodes.Document doc = Jsoup.parseBodyFragment(html == null ? "" : html);
        doc.outputSettings().prettyPrint(false);
        try (XWPFDocument out = new XWPFDocument(); ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
            XWPFStyles styles = out.createStyles();
            defaultStyles(styles);
            headingStyles(styles);
            Ctx ctx = new Ctx();
            Sink sink = new Sink(out, null);
            for (Node n : doc.body().childNodes()) {
                block(sink, n, 0, ctx);
            }
            if (out.getBodyElements().isEmpty()) {
                out.createParagraph().createRun().setText("");
            }
            /* 缺 sectPr 时 xdocreport 反向转 HTML 会在页眉页脚处理处 NPE，整篇退化成纯文本 */
            if (!out.getDocument().getBody().isSetSectPr()) {
                out.getDocument().getBody().addNewSectPr();
            }
            out.write(bytes);
            return bytes.toByteArray();
        } catch (Exception e) {
            throw new IllegalStateException("Word 导出失败", e);
        }
    }

    /**
     * 正文块落点：文档正文或表格单元格。POI 5 的 IBody 没有创建方法，
     * 单元格只能用 CTTc 直接追加 p / tbl 再包成 XWPF 对象。
     */
    private static final class Sink {
        private final XWPFDocument doc;
        private final XWPFTableCell cell;

        Sink(XWPFDocument doc, XWPFTableCell cell) {
            this.doc = doc;
            this.cell = cell;
        }

        XWPFParagraph paragraph() {
            if (doc != null) {
                return doc.createParagraph();
            }
            return new XWPFParagraph(cell.getCTTc().addNewP(), cell);
        }

        XWPFTable table(int rows, int cols) {
            if (doc != null) {
                return doc.createTable(rows, cols);
            }
            return new XWPFTable(cell.getCTTc().addNewTbl(), cell, rows, cols);
        }

        /** 当前落点：callout 需要给它内部新产生的段落整体加底色与色条 */
        int mark() {
            return doc != null ? doc.getBodyElements().size() : cell.getCTTc().sizeOfPArray();
        }

        void styleSince(int mark, String fill, String border) {
            if (doc != null) {
                List<IBodyElement> els = doc.getBodyElements();
                for (int i = Math.max(0, mark); i < els.size(); i++) {
                    if (els.get(i) instanceof XWPFParagraph) {
                        shadeParagraph((XWPFParagraph) els.get(i), fill, border);
                    }
                }
                return;
            }
            List<CTP> ps = cell.getCTTc().getPList();
            for (int i = Math.max(0, mark); i < ps.size(); i++) {
                shadeCtp(ps.get(i), fill, border);
            }
        }
    }

    /** 段落底纹 + 左侧色条：Word 里实现 callout 的观感（POI 不读 div 的背景/边框） */
    private static void shadeParagraph(XWPFParagraph p, String fill, String border) {
        CTPPr ppr = p.getCTP().isSetPPr() ? p.getCTP().getPPr() : p.getCTP().addNewPPr();
        shadePPr(ppr, fill, border);
        /* 只给原本没有缩进的正文补内边距；列表/代码块保留自己的缩进 */
        if (p.getIndentationLeft() < 0) {
            p.setIndentationLeft(240);
        }
    }

    private static void shadeCtp(CTP ctp, String fill, String border) {
        CTPPr ppr = ctp.isSetPPr() ? ctp.getPPr() : ctp.addNewPPr();
        shadePPr(ppr, fill, border);
        if (!ppr.isSetInd() || !ppr.getInd().isSetLeft()) {
            (ppr.isSetInd() ? ppr.getInd() : ppr.addNewInd()).setLeft(BigInteger.valueOf(240));
        }
    }

    private static void shadePPr(CTPPr ppr, String fill, String border) {
        if (fill != null) {
            CTShd shd = ppr.isSetShd() ? ppr.getShd() : ppr.addNewShd();
            shd.setVal(STShd.CLEAR);
            shd.setColor("auto");
            shd.setFill(fill.toUpperCase(Locale.ROOT));
        }
        if (border != null) {
            CTPBdr bdr = ppr.isSetPBdr() ? ppr.getPBdr() : ppr.addNewPBdr();
            CTBorder left = bdr.isSetLeft() ? bdr.getLeft() : bdr.addNewLeft();
            left.setVal(STBorder.SINGLE);
            /* sz 单位是 1/8 磅：24 = 3 磅，与阅读态的色条粗细接近 */
            left.setSz(BigInteger.valueOf(24));
            left.setSpace(BigInteger.ZERO);
            left.setColor(border.toUpperCase(Locale.ROOT));
        }
    }

    /** 行内格式继承链：strong/em/span 的样式向子节点传递 */
    private static final class Ctx {
        boolean bold, italic, underline, strike, code, link;
        String color;
        /** 行内字号（半磅）；0 表示沿用标题/正文默认 */
        int halfPoints;
        /** 行内字体；null 表示用正文默认字体 */
        String family;
        /** 全篇共用的图片计数，拷贝上下文时共享同一个数组 */
        int[] images = new int[]{0};

        Ctx copy() {
            Ctx c = new Ctx();
            c.bold = bold;
            c.italic = italic;
            c.underline = underline;
            c.strike = strike;
            c.code = code;
            c.link = link;
            c.color = color;
            c.halfPoints = halfPoints;
            c.family = family;
            c.images = images;
            return c;
        }
    }

    private void block(Sink body, Node node, int depth, Ctx ctx) {
        if (node instanceof TextNode) {
            String text = ((TextNode) node).getWholeText();
            if (text != null && !text.trim().isEmpty()) {
                paragraph(body).createRun().setText(text.trim());
            }
            return;
        }
        if (!(node instanceof Element)) {
            return;
        }
        Element el = (Element) node;
        String tag = el.tagName().toLowerCase(Locale.ROOT);
        if ("p".equals(tag) && el.hasClass("UniverHeading")) {
            int level = univerHeadingLevel(el.attr("aria-level"));
            if (level > 0) {
                heading(body, el, level, ctx);
                return;
            }
        }
        if ("h1".equals(tag) || "h2".equals(tag) || "h3".equals(tag)
                || "h4".equals(tag) || "h5".equals(tag) || "h6".equals(tag)) {
            heading(body, el, tag.charAt(1) - '0', ctx);
            return;
        }
        if ("ul".equals(tag) || "ol".equals(tag)) {
            list(body, el, "ol".equals(tag), depth + 1, ctx);
            return;
        }
        if ("table".equals(tag)) {
            table(body, el, depth, ctx);
            return;
        }
        /* callout 在预览 HTML 里可能是 div，也可能被 Lute 输出成 blockquote；两种都按高亮块处理 */
        if ((("div".equals(tag) || "blockquote".equals(tag)) && el.hasClass("callout"))) {
            callout(body, el, depth, ctx);
            return;
        }
        if ("blockquote".equals(tag)) {
            quote(body, el, depth, ctx);
            return;
        }
        if ("pre".equals(tag)) {
            codeBlock(body, el, ctx);
            return;
        }
        if ("hr".equals(tag)) {
            rule(body);
            return;
        }
        if ("img".equals(tag)) {
            XWPFParagraph p = paragraph(body);
            image(p.createRun(), el, ctx);
            return;
        }
        if ("br".equals(tag)) {
            paragraph(body).createRun().addBreak();
            return;
        }
        if (isBlockContainer(tag)) {
            boolean hasBlock = false;
            for (Node child : el.childNodes()) {
                if (child instanceof Element && isBlockTag(((Element) child).tagName())) {
                    hasBlock = true;
                    break;
                }
            }
            if (!hasBlock) {
                XWPFParagraph p = paragraph(body);
                applyAlign(p, el);
                inline(el, p, ctx);
                return;
            }
            for (Node child : el.childNodes()) {
                block(body, child, depth, ctx);
            }
            return;
        }
        /* 行内标签单独处在块级位置时补一个段落 */
        XWPFParagraph p = paragraph(body);
        inline(el, p, ctx);
    }

    private boolean isBlockContainer(String tag) {
        return "div".equals(tag) || "section".equals(tag) || "article".equals(tag)
                || "header".equals(tag) || "footer".equals(tag) || "figure".equals(tag)
                || "figcaption".equals(tag) || "p".equals(tag) || "center".equals(tag);
    }

    private boolean isBlockTag(String tag) {
        String t = tag == null ? "" : tag.toLowerCase(Locale.ROOT);
        return "div".equals(t) || "p".equals(t) || "ul".equals(t) || "ol".equals(t)
                || "table".equals(t) || "blockquote".equals(t) || "pre".equals(t)
                || "hr".equals(t) || "h1".equals(t) || "h2".equals(t) || "h3".equals(t)
                || "h4".equals(t) || "h5".equals(t) || "h6".equals(t)
                || "section".equals(t) || "article".equals(t);
    }

    private XWPFParagraph paragraph(Sink body) {
        XWPFParagraph p = body.paragraph();
        p.setSpacingAfter(80);
        return p;
    }

    private void heading(Sink body, Element el, int level, Ctx ctx) {
        XWPFParagraph p = paragraph(body);
        p.setSpacingBefore(200);
        p.setSpacingAfter(100);
        applyAlign(p, el);
        /* 写入内置标题样式 + 大纲级别：Word 导航窗格与「引用-目录」都按它取层级 */
        p.setStyle("Heading" + level);
        CTPPr ppr = p.getCTP().isSetPPr() ? p.getCTP().getPPr() : p.getCTP().addNewPPr();
        if (ppr.isSetOutlineLvl()) {
            ppr.getOutlineLvl().setVal(BigInteger.valueOf(level - 1));
        } else {
            ppr.addNewOutlineLvl().setVal(BigInteger.valueOf(level - 1));
        }
        Ctx c = ctx.copy();
        c.bold = true;
        int halfPoints = level == 1 ? 32 : level == 2 ? 28 : level == 3 ? 24 : level == 4 ? 22 : 20;
        inline(el, p, c, halfPoints);
    }

    /** 导出文档需要自己的 styles.xml：定义 Heading1-6，Word 才能把它们识别成大纲标题 */
    private void headingStyles(XWPFStyles styles) {
        for (int level = 1; level <= 6; level++) {
            CTStyle style = CTStyle.Factory.newInstance();
            style.setStyleId("Heading" + level);
            style.setType(STStyleType.PARAGRAPH);
            style.addNewName().setVal("heading " + level);
            style.addNewQFormat();
            CTPPrGeneral ppr = style.addNewPPr();
            ppr.addNewOutlineLvl().setVal(BigInteger.valueOf(level - 1));
            styles.addStyle(new XWPFStyle(style));
        }
    }

    /**
     * 只有 Heading1-6 的 styles.xml 缺 docDefaults / Normal 时，xdocreport 反向转 HTML 会 NPE，
     * 自家导出的 docx 再导入就退化成纯文本；补上默认字体与正文样式保证往返可读。
     */
    private void defaultStyles(XWPFStyles styles) {
        CTStyles ct = styles.getCtStyles();
        CTDocDefaults defaults = ct.isSetDocDefaults() ? ct.getDocDefaults() : ct.addNewDocDefaults();
        CTRPrDefault rprDefault = defaults.isSetRPrDefault() ? defaults.getRPrDefault()
                : defaults.addNewRPrDefault();
        CTRPr rpr = rprDefault.isSetRPr() ? rprDefault.getRPr() : rprDefault.addNewRPr();
        CTFonts fonts = rpr.sizeOfRFontsArray() > 0 ? rpr.getRFontsArray(0) : rpr.addNewRFonts();
        fonts.setAscii("Calibri");
        fonts.setHAnsi("Calibri");
        fonts.setCs("Calibri");
        fonts.setEastAsia("宋体");
        CTHpsMeasure size = rpr.sizeOfSzArray() > 0 ? rpr.getSzArray(0) : rpr.addNewSz();
        size.setVal(BigInteger.valueOf(21));

        CTStyle normal = CTStyle.Factory.newInstance();
        normal.setStyleId("Normal");
        normal.setType(STStyleType.PARAGRAPH);
        normal.addNewName().setVal("Normal");
        normal.addNewQFormat();
        styles.addStyle(new XWPFStyle(normal));
    }

    /** Univer 导出的标题是 p.UniverHeading + aria-level，没有 hN 标签 */
    private int univerHeadingLevel(String ariaLevel) {
        String v = ariaLevel == null ? "" : ariaLevel.trim();
        return v.matches("[1-6]") ? Integer.parseInt(v) : 0;
    }

    /** 高亮块：先按常规块写内容，再给这批段落补底纹与左边色条 */
    private void callout(Sink body, Element el, int depth, Ctx ctx) {
        String type = el.attr("data-subtype").trim().toUpperCase(Locale.ROOT);
        String[] tone = CALLOUT_TONES.get(type);
        String fill = hexOrNull(styleValue(el, "background-color"));
        String border = calloutBorderColor(el);
        if (fill == null && tone != null) {
            fill = tone[0];
        }
        if (border == null && tone != null) {
            border = tone[1];
        }
        int mark = body.mark();
        boolean hasBlock = false;
        for (Node child : el.childNodes()) {
            if (child instanceof Element && isBlockTag(((Element) child).tagName())) {
                hasBlock = true;
                break;
            }
        }
        if (hasBlock) {
            for (Node child : el.childNodes()) {
                block(body, child, depth, ctx);
            }
        } else {
            inline(el, paragraph(body), ctx);
        }
        body.styleSince(mark, fill, border);
    }

    /** border-left:4px solid #0969da / border-left-color:#0969da 都取其中的色值 */
    private String calloutBorderColor(Element el) {
        String shorthand = styleValue(el, "border-left");
        if (shorthand != null) {
            java.util.regex.Matcher m = HEX_COLOR.matcher(shorthand);
            if (m.find()) {
                return hexOrNull(m.group());
            }
        }
        return hexOrNull(styleValue(el, "border-left-color"));
    }

    private String hexOrNull(String color) {
        if (color == null || color.trim().isEmpty()) {
            return null;
        }
        return hex(color);
    }

    private void quote(Sink body, Element el, int depth, Ctx ctx) {
        boolean hasBlock = false;
        for (Node child : el.childNodes()) {
            if (child instanceof Element && isBlockTag(((Element) child).tagName())) {
                hasBlock = true;
                break;
            }
        }
        if (hasBlock) {
            for (Node child : el.childNodes()) {
                block(body, child, depth, ctx);
            }
            return;
        }
        XWPFParagraph p = paragraph(body);
        p.setIndentationLeft(360);
        Ctx c = ctx.copy();
        c.color = "646A73";
        inline(el, p, c);
    }

    private void list(Sink body, Element listEl, boolean ordered, int depth, Ctx ctx) {
        int index = 0;
        for (Element li : listEl.children()) {
            if (!"li".equalsIgnoreCase(li.tagName())) {
                continue;
            }
            index++;
            boolean hasBlock = false;
            for (Node child : li.childNodes()) {
                if (child instanceof Element && isBlockTag(((Element) child).tagName())) {
                    hasBlock = true;
                    break;
                }
            }
            String marker = ordered ? (index + ". ") : "• ";
            XWPFParagraph p = paragraph(body);
            p.setIndentationLeft(360 * depth + 360);
            p.setIndentationHanging(360);
            p.createRun().setText(marker);
            if (hasBlock) {
                /* 列表项里嵌了子列表：本行文字照常带项目符号，子块再按块级缩进 */
                Element inlineOnly = li.clone();
                for (Element child : inlineOnly.children()) {
                    if (isBlockTag(child.tagName())) {
                        child.remove();
                    }
                }
                inline(inlineOnly, p, ctx);
                boolean wrote = !inlineOnly.text().trim().isEmpty();
                for (Node child : li.childNodes()) {
                    if (!(child instanceof Element)) {
                        continue;
                    }
                    Element ce = (Element) child;
                    String ct = ce.tagName().toLowerCase(Locale.ROOT);
                    if ("ul".equals(ct) || "ol".equals(ct) || "table".equals(ct)
                            || "blockquote".equals(ct) || "pre".equals(ct) || "hr".equals(ct)) {
                        block(body, ce, depth, ctx);
                        continue;
                    }
                    /* Univer 列表项的正文包在 <p> 里：并入同一行，避免项目符号单独成段 */
                    if (wrote) {
                        p.createRun().setText(" ");
                    }
                    inline(ce, p, ctx);
                    wrote = true;
                }
                continue;
            }
            inline(li, p, ctx);
        }
    }

    private void codeBlock(Sink body, Element pre, Ctx ctx) {
        String text = pre.wholeText();
        String[] lines = text.replace("\r\n", "\n").replace('\r', '\n').split("\n", -1);
        for (String line : lines) {
            XWPFParagraph p = paragraph(body);
            p.setIndentationLeft(240);
            p.setSpacingAfter(0);
            CTShd shd = shading(p);
            shd.setVal(STShd.CLEAR);
            shd.setFill("F6F8FA");
            XWPFRun run = p.createRun();
            run.setFontFamily(CODE_FONT);
            /* 与行内代码同一字号：19 半磅 = 9.5 磅 */
            run.setFontSize(9.5);
            run.setColor("24292F");
            run.setText(line.isEmpty() ? " " : line);
        }
    }

    private void rule(Sink body) {
        XWPFParagraph p = body.paragraph();
        p.setSpacingBefore(120);
        p.setSpacingAfter(120);
        CTPPr ppr = p.getCTP().isSetPPr() ? p.getCTP().getPPr() : p.getCTP().addNewPPr();
        CTPBdr bdr = ppr.isSetPBdr() ? ppr.getPBdr() : ppr.addNewPBdr();
        CTBorder bottom = bdr.isSetBottom() ? bdr.getBottom() : bdr.addNewBottom();
        bottom.setVal(STBorder.SINGLE);
        bottom.setSz(BigInteger.valueOf(6));
        bottom.setColor("DCDFE6");
    }

    private CTShd shading(XWPFParagraph p) {
        CTPPr ppr = p.getCTP().isSetPPr() ? p.getCTP().getPPr() : p.getCTP().addNewPPr();
        return ppr.isSetShd() ? ppr.getShd() : ppr.addNewShd();
    }

    private void table(Sink body, Element tblEl, int depth, Ctx ctx) {
        List<Element> rows = new ArrayList<Element>();
        for (Element child : tblEl.children()) {
            String t = child.tagName().toLowerCase(Locale.ROOT);
            if ("tr".equals(t)) {
                rows.add(child);
            } else if ("thead".equals(t) || "tbody".equals(t) || "tfoot".equals(t)) {
                for (Element tr : child.children()) {
                    if ("tr".equalsIgnoreCase(tr.tagName())) {
                        rows.add(tr);
                    }
                }
            }
        }
        if (rows.isEmpty()) {
            return;
        }
        int rowCount = rows.size();
        /* 先按 colspan/rowspan 铺一张逻辑网格：被合并覆盖的位置也登记锚点，
           之后逐格还原成 Word 的 gridSpan / vMerge，而不是只把 colspan 当列数占位 */
        Map<Long, GridCell> grid = new HashMap<Long, GridCell>();
        int cols = 0;
        for (int r = 0; r < rowCount; r++) {
            int c = 0;
            for (Element cellEl : rows.get(r).children()) {
                String t = cellEl.tagName().toLowerCase(Locale.ROOT);
                if (!"td".equals(t) && !"th".equals(t)) {
                    continue;
                }
                int colspan = Math.min(64, intAttr(cellEl, "colspan"));
                int rowspan = Math.min(rowCount - r, Math.min(64, intAttr(cellEl, "rowspan")));
                /* 与浏览器一致：整段 colspan 都空闲才落位，否则右移，避免跨到上方合并区 */
                while (!spanFree(grid, r, c, colspan)) {
                    c++;
                }
                GridCell gc = new GridCell(cellEl, r, c, colspan, rowspan, "th".equals(t));
                for (int dr = 0; dr < rowspan; dr++) {
                    for (int dc = 0; dc < colspan; dc++) {
                        long key = gridKey(r + dr, c + dc);
                        if (!grid.containsKey(key)) {
                            grid.put(key, gc);
                        }
                    }
                }
                cols = Math.max(cols, c + colspan);
                c += colspan;
            }
        }
        if (cols <= 0) {
            return;
        }
        /* 列宽照正文里的 width 样式按比例还原；没有宽度信息时退回等宽 */
        int[] colWidths = columnWidthsTwips(grid, cols);
        XWPFTable table = body.table(rowCount, cols);
        table.setWidth(TABLE_WIDTH_TWIPS);
        borders(table);
        /* POI 建表不写 tblGrid；xdocreport 反向转 HTML 缺它会 NPE，退化成纯文本 */
        CTTblGrid tblGrid = table.getCTTbl().getTblGrid();
        if (tblGrid == null) {
            tblGrid = table.getCTTbl().addNewTblGrid();
        }
        while (tblGrid.sizeOfGridColArray() > 0) {
            tblGrid.removeGridCol(0);
        }
        for (int i = 0; i < cols; i++) {
            tblGrid.addNewGridCol().setW(BigInteger.valueOf(colWidths[i]));
        }
        for (int r = 0; r < rowCount; r++) {
            XWPFTableRow row = table.getRow(r);
            /* POI 建表时每行会带默认单元格；合并网格要按需重建，先清空 */
            while (!row.getTableCells().isEmpty()) {
                row.removeCell(0);
            }
            for (int c = 0; c < cols; c++) {
                GridCell gc = grid.get(gridKey(r, c));
                if (gc == null) {
                    /* 行尾缺格：补空格，保证 Word 表格列对齐 */
                    row.createCell();
                    continue;
                }
                if (gc.row < r) {
                    /* 纵向合并：只在锚点列写一个 vMerge continue，横向被 colspan 覆盖的列跳过 */
                    if (gc.col == c) {
                        XWPFTableCell cell = row.createCell();
                        cellPr(cell, gc.colspan, true, false);
                        cellWidth(cell, colWidths, gc.col, gc.colspan);
                    }
                    continue;
                }
                if (gc.col < c) {
                    /* 同行内已被锚点单元格的 gridSpan 覆盖 */
                    continue;
                }
                XWPFTableCell cell = row.createCell();
                cellPr(cell, gc.colspan, gc.rowspan > 1, true);
                cellWidth(cell, colWidths, gc.col, gc.colspan);
                fillCell(cell, gc.el, depth, ctx, gc.header);
            }
        }
        /* 表格后留一个空段，避免与后续正文粘连 */
        paragraph(body);
    }

    private static final class GridCell {
        final Element el;
        final int row;
        final int col;
        final int colspan;
        final int rowspan;
        final boolean header;

        GridCell(Element el, int row, int col, int colspan, int rowspan, boolean header) {
            this.el = el;
            this.row = row;
            this.col = col;
            this.colspan = colspan;
            this.rowspan = rowspan;
            this.header = header;
        }
    }

    private long gridKey(int row, int col) {
        return ((long) row << 20) | col;
    }

    private boolean spanFree(Map<Long, GridCell> grid, int row, int col, int colspan) {
        for (int dc = 0; dc < colspan; dc++) {
            if (grid.containsKey(gridKey(row, col + dc))) {
                return false;
            }
        }
        return true;
    }

    /**
     * 列宽换算：先取单列单元格的 width 样式，跨列单元格用总宽反推未知列，
     * 剩下的未知列取已知列均值；最后按比例归一到固定表宽。全无宽度信息时退化为等宽。
     */
    private int[] columnWidthsTwips(Map<Long, GridCell> grid, int cols) {
        int[] widths = new int[cols];
        java.util.LinkedHashSet<GridCell> cells = new java.util.LinkedHashSet<GridCell>(grid.values());
        for (GridCell gc : cells) {
            if (gc.colspan == 1 && gc.col < cols && widths[gc.col] == 0) {
                widths[gc.col] = elementWidthTwips(gc.el);
            }
        }
        for (GridCell gc : cells) {
            if (gc.colspan <= 1 || gc.col >= cols) {
                continue;
            }
            int total = elementWidthTwips(gc.el);
            if (total <= 0) {
                continue;
            }
            int known = 0;
            int unknown = 0;
            int end = Math.min(cols, gc.col + gc.colspan);
            for (int i = gc.col; i < end; i++) {
                if (widths[i] > 0) {
                    known += widths[i];
                } else {
                    unknown++;
                }
            }
            if (unknown == 0) {
                continue;
            }
            int share = Math.max(0, total - known) / unknown;
            for (int i = gc.col; i < end; i++) {
                if (widths[i] == 0) {
                    widths[i] = share;
                }
            }
        }
        int knownSum = 0;
        int knownCount = 0;
        for (int w : widths) {
            if (w > 0) {
                knownSum += w;
                knownCount++;
            }
        }
        int fallback = knownCount > 0 ? Math.max(1, knownSum / knownCount) : 1;
        int sum = 0;
        for (int i = 0; i < cols; i++) {
            if (widths[i] <= 0) {
                widths[i] = fallback;
            }
            sum += widths[i];
        }
        int total = 0;
        int widest = 0;
        for (int i = 0; i < cols; i++) {
            widths[i] = Math.max(1, (int) Math.round((double) widths[i] * TABLE_WIDTH_TWIPS / sum));
            total += widths[i];
            if (widths[i] > widths[widest]) {
                widest = i;
            }
        }
        /* 四舍五入的零头补到最宽列，保证 tblGrid 合计正好等于表宽 */
        widths[widest] += TABLE_WIDTH_TWIPS - total;
        return widths;
    }

    /** td/th 的 width 样式换算 twips：pt×20、px×15；百分比与非法值视为未指定 */
    private int elementWidthTwips(Element cellEl) {
        String style = cellEl.attr("style");
        if (style != null && !style.isEmpty()) {
            java.util.regex.Matcher m = WIDTH_STYLE.matcher(style);
            if (m.find()) {
                return toTwips(m.group(1), m.group(2));
            }
        }
        String attr = cellEl.attr("width");
        if (attr != null && !attr.trim().isEmpty()) {
            return toTwips(attr, "px");
        }
        return 0;
    }

    private int toTwips(String value, String unit) {
        try {
            double v = Double.parseDouble(value.trim());
            if (v <= 0) {
                return 0;
            }
            return (int) Math.round(v * ("px".equalsIgnoreCase(unit) ? 15d : 20d));
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    /** 单元格首选宽度（tcW, dxa）：跨列取各列合计；回导 Word 时按此还原列宽 */
    private void cellWidth(XWPFTableCell cell, int[] colWidths, int col, int colspan) {
        int end = Math.min(colWidths.length, col + colspan);
        int sum = 0;
        for (int i = col; i < end; i++) {
            sum += colWidths[i];
        }
        if (sum <= 0) {
            return;
        }
        CTTcPr pr = cell.getCTTc().isSetTcPr() ? cell.getCTTc().getTcPr() : cell.getCTTc().addNewTcPr();
        CTTblWidth tcw = pr.isSetTcW() ? pr.getTcW() : pr.addNewTcW();
        tcw.setW(BigInteger.valueOf(sum));
        tcw.setType(STTblWidth.DXA);
    }

    /** colspan 写 gridSpan；纵向合并起点写 vMerge restart，续格写 continue */
    private void cellPr(XWPFTableCell cell, int colspan, boolean vMerge, boolean restart) {
        CTTcPr pr = cell.getCTTc().isSetTcPr() ? cell.getCTTc().getTcPr() : cell.getCTTc().addNewTcPr();
        if (colspan > 1) {
            pr.addNewGridSpan().setVal(BigInteger.valueOf(colspan));
        }
        if (vMerge) {
            pr.addNewVMerge().setVal(restart ? STMerge.RESTART : STMerge.CONTINUE);
        }
    }

    /**
     * 单元格底纹：正文里的 background-color 落到 tcPr/shd。
     * 之前只给代码块写了段落底纹，表格首行底纹在 docx 里整体丢失（导出没有、导入自然也没有）。
     */
    private void cellShading(XWPFTableCell cell, Element cellEl) {
        String bg = styleValue(cellEl, "background-color");
        if (bg == null) {
            return;
        }
        String fill = hex(bg);
        if (fill == null || "ffffff".equalsIgnoreCase(fill)) {
            return;
        }
        CTTcPr pr = cell.getCTTc().isSetTcPr() ? cell.getCTTc().getTcPr() : cell.getCTTc().addNewTcPr();
        CTShd shd = pr.isSetShd() ? pr.getShd() : pr.addNewShd();
        shd.setVal(STShd.CLEAR);
        shd.setColor("auto");
        shd.setFill(fill.toUpperCase(Locale.ROOT));
    }

    private void fillCell(XWPFTableCell cell, Element cellEl, int depth, Ctx ctx, boolean header) {
        cellShading(cell, cellEl);
        boolean empty = cell.getParagraphs().isEmpty();
        if (!empty) {
            cell.removeParagraph(0);
        }
        Ctx c = ctx.copy();
        if (header) {
            c.bold = true;
        }
        boolean hasBlock = false;
        for (Node child : cellEl.childNodes()) {
            if (child instanceof Element && isBlockTag(((Element) child).tagName())) {
                hasBlock = true;
                break;
            }
        }
        if (hasBlock) {
            for (Node child : cellEl.childNodes()) {
                block(new Sink(null, cell), child, depth, c);
            }
        } else {
            XWPFParagraph p = cell.addParagraph();
            p.setSpacingAfter(0);
            inline(cellEl, p, c);
        }
        if (cell.getParagraphs().isEmpty()) {
            cell.addParagraph();
        }
    }

    private void borders(XWPFTable table) {
        CTTblPr pr = table.getCTTbl().getTblPr();
        if (pr == null) {
            pr = table.getCTTbl().addNewTblPr();
        }
        CTTblBorders b = pr.isSetTblBorders() ? pr.getTblBorders() : pr.addNewTblBorders();
        setBorder(b.isSetTop() ? b.getTop() : b.addNewTop());
        setBorder(b.isSetLeft() ? b.getLeft() : b.addNewLeft());
        setBorder(b.isSetBottom() ? b.getBottom() : b.addNewBottom());
        setBorder(b.isSetRight() ? b.getRight() : b.addNewRight());
        setBorder(b.isSetInsideH() ? b.getInsideH() : b.addNewInsideH());
        setBorder(b.isSetInsideV() ? b.getInsideV() : b.addNewInsideV());
    }

    private void setBorder(CTBorder border) {
        border.setVal(STBorder.SINGLE);
        border.setSz(BigInteger.valueOf(4));
        border.setColor("BFBFBF");
    }

    private int intAttr(Element el, String name) {
        try {
            return Math.max(1, Integer.parseInt(el.attr(name).trim()));
        } catch (Exception e) {
            return 1;
        }
    }

    private void inline(Element el, XWPFParagraph p, Ctx ctx) {
        inline(el, p, ctx, 0);
    }

    private void inline(Element el, XWPFParagraph p, Ctx ctx, int baseHalfPoints) {
        /* 块级 / 行内元素自身的 font-size、font-family、color 先读进来，再向子节点传 */
        ctx = inlineCtx(el, ctx);
        for (Node child : el.childNodes()) {
            if (child instanceof TextNode) {
                String text = ((TextNode) child).getWholeText();
                if (text == null || text.isEmpty()) {
                    continue;
                }
                String[] lines = text.replace("\r\n", "\n").replace('\r', '\n').split("\n", -1);
                for (int i = 0; i < lines.length; i++) {
                    if (i > 0) {
                        p.createRun().addBreak();
                    }
                    if (!lines[i].isEmpty()) {
                        run(p, lines[i], ctx, baseHalfPoints);
                    }
                }
                continue;
            }
            if (!(child instanceof Element)) {
                continue;
            }
            Element e = (Element) child;
            String tag = e.tagName().toLowerCase(Locale.ROOT);
            if ("br".equals(tag)) {
                p.createRun().addBreak();
                continue;
            }
            if ("img".equals(tag)) {
                image(p.createRun(), e, ctx);
                continue;
            }
            Ctx c = ctx.copy();
            if ("strong".equals(tag) || "b".equals(tag)) {
                c.bold = true;
            } else if ("em".equals(tag) || "i".equals(tag)) {
                c.italic = true;
            } else if ("u".equals(tag) || "ins".equals(tag)) {
                c.underline = true;
            } else if ("s".equals(tag) || "strike".equals(tag) || "del".equals(tag)) {
                c.strike = true;
            } else if ("code".equals(tag) || "kbd".equals(tag) || "samp".equals(tag)) {
                c.code = true;
            } else if ("a".equals(tag)) {
                c.link = true;
            }
            inline(e, p, c, baseHalfPoints);
        }
    }

    /** 读取元素自身的行内样式（字号 / 字体 / 颜色），其余格式在子节点遍历里处理 */
    private Ctx inlineCtx(Element el, Ctx ctx) {
        String style = el.attr("style");
        if (style == null || style.isEmpty()) {
            return ctx;
        }
        String size = styleValue(el, "font-size");
        String family = styleValue(el, "font-family");
        String color = styleValue(el, "color");
        if (size == null && family == null && color == null) {
            return ctx;
        }
        Ctx c = ctx.copy();
        int halfPoints = halfPoints(size);
        if (halfPoints > 0) {
            c.halfPoints = halfPoints;
        }
        String font = firstFontFamily(family);
        if (font != null) {
            c.family = font;
        }
        if (color != null) {
            c.color = color;
        }
        return c;
    }

    /** 15pt → 30 半磅；20px → 15pt → 30 半磅；其它单位跳过 */
    private int halfPoints(String size) {
        if (size == null) {
            return 0;
        }
        String s = size.trim().toLowerCase(Locale.ROOT);
        try {
            float pt;
            if (s.endsWith("pt")) {
                pt = Float.parseFloat(s.substring(0, s.length() - 2).trim());
            } else if (s.endsWith("px")) {
                pt = Float.parseFloat(s.substring(0, s.length() - 2).trim()) * 0.75f;
            } else {
                return 0;
            }
            int hp = Math.round(pt * 2);
            return hp >= 4 && hp <= 400 ? hp : 0;
        } catch (Exception e) {
            return 0;
        }
    }

    /** font-family 可能是 "Arial, 微软雅黑, sans-serif" 的候选列表，Word 只认一个 */
    private String firstFontFamily(String family) {
        if (family == null) {
            return null;
        }
        String first = family.split(",")[0].trim().replace("\"", "").replace("'", "").trim();
        if (first.isEmpty() || first.length() > 64) {
            return null;
        }
        return first.replaceAll("[^\\p{L}\\p{N} _-]", "");
    }

    private static boolean hasCjk(String name) {
        for (int i = 0; i < name.length(); i++) {
            char c = name.charAt(i);
            if (c >= 0x2E80 && c <= 0x9FFF) {
                return true;
            }
        }
        return false;
    }

    private void run(XWPFParagraph p, String text, Ctx ctx, int baseHalfPoints) {
        XWPFRun run = p.createRun();
        run.setText(text);
        if (ctx.bold) {
            run.setBold(true);
        }
        if (ctx.italic) {
            run.setItalic(true);
        }
        if (ctx.underline || ctx.link) {
            run.setUnderline(UnderlinePatterns.SINGLE);
        }
        if (ctx.strike) {
            run.setStrikeThrough(true);
        }
        int size = ctx.halfPoints > 0 ? ctx.halfPoints : baseHalfPoints;
        if (ctx.code) {
            run.setFontFamily(CODE_FONT);
            run.setFontSize(size > 0 ? Math.max(4, size - 2) / 2.0 : 9.5);
            if (ctx.color == null) {
                run.setColor("C7254E");
            }
        } else if (size > 0) {
            /* 内部按半磅存（w:sz 单位），setFontSize 收的是磅 */
            run.setFontSize(size / 2.0);
        }
        if (ctx.color != null) {
            String color = hex(ctx.color);
            if (color != null) {
                run.setColor(color);
            }
        } else if (ctx.link) {
            run.setColor("3370FF");
        }
        if (!ctx.code) {
            try {
                if (ctx.family != null) {
                    run.setFontFamily(ctx.family);
                    /* 西文字体（如 Arial）不能顶掉中文字体，否则中文回落到 Word 默认 */
                    run.setFontFamily(hasCjk(ctx.family) ? ctx.family : BODY_FONT, XWPFRun.FontCharRange.eastAsia);
                } else {
                    run.setFontFamily(BODY_FONT, XWPFRun.FontCharRange.eastAsia);
                }
            } catch (Exception ignored) {
                /* 老版本 POI 没有 eastAsia 重载；西文仍用默认字体，不影响文字内容 */
            }
        }
    }

    private void applyAlign(XWPFParagraph p, Element el) {
        String align = styleValue(el, "text-align");
        if (align == null) {
            return;
        }
        String v = align.toLowerCase(Locale.ROOT);
        if ("center".equals(v)) {
            p.setAlignment(ParagraphAlignment.CENTER);
        } else if ("right".equals(v)) {
            p.setAlignment(ParagraphAlignment.RIGHT);
        } else if ("justify".equals(v)) {
            p.setAlignment(ParagraphAlignment.BOTH);
        } else if ("left".equals(v)) {
            p.setAlignment(ParagraphAlignment.LEFT);
        }
    }

    private String styleValue(Element el, String prop) {
        String style = el.attr("style");
        if (style == null || style.isEmpty()) {
            return null;
        }
        for (String part : style.split(";")) {
            int i = part.indexOf(':');
            if (i <= 0) {
                continue;
            }
            if (prop.equals(part.substring(0, i).trim().toLowerCase(Locale.ROOT))) {
                String v = part.substring(i + 1).trim();
                return v.isEmpty() ? null : v;
            }
        }
        return null;
    }

    /** rgb(51,112,255) / #3370ff / red 统一成 Word 认的六位十六进制 */
    private String hex(String color) {
        String v = color.trim().toLowerCase(Locale.ROOT);
        if (v.startsWith("#")) {
            String h = v.substring(1);
            if (h.length() == 3) {
                return "" + h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
            }
            return h.length() >= 6 ? h.substring(0, 6) : null;
        }
        if (v.startsWith("rgb")) {
            int l = v.indexOf('(');
            int r = v.indexOf(')');
            if (l > 0 && r > l) {
                String[] nums = v.substring(l + 1, r).split(",");
                if (nums.length >= 3) {
                    try {
                        return String.format("%02x%02x%02x",
                                clamp(Integer.parseInt(nums[0].trim())),
                                clamp(Integer.parseInt(nums[1].trim())),
                                clamp(Integer.parseInt(nums[2].trim())));
                    } catch (Exception ignored) {
                        return null;
                    }
                }
            }
        }
        return null;
    }

    private int clamp(int v) {
        return Math.max(0, Math.min(255, v));
    }

    private void image(XWPFRun run, Element img, Ctx ctx) {
        String src = img.attr("src");
        if (src == null || !src.startsWith("data:image/")) {
            /* 外链图片不代服务端抓取（SSRF），按 alt 文本给出可见提示 */
            String alt = img.attr("alt");
            if (alt != null && !alt.isEmpty()) {
                run.setText("[" + alt + "]");
            }
            return;
        }
        if (ctx.images[0] >= MAX_IMAGES) {
            return;
        }
        int comma = src.indexOf(',');
        if (comma < 0) {
            return;
        }
        byte[] bytes;
        try {
            bytes = Base64.getDecoder().decode(src.substring(comma + 1));
        } catch (Exception e) {
            return;
        }
        if (bytes.length == 0) {
            return;
        }
        int type = pictureType(src);
        int[] size = imageSize(img, bytes);
        try {
            run.addPicture(new ByteArrayInputStream(bytes), type, "image" + (++ctx.images[0]) + extOf(src),
                    Units.toEMU(size[0] * 0.75), Units.toEMU(size[1] * 0.75));
        } catch (Exception ignored) {
            /* 单张图片写入失败不阻断整篇导出 */
        }
    }

    private int pictureType(String src) {
        String s = src.toLowerCase(Locale.ROOT);
        if (s.startsWith("data:image/jpeg") || s.startsWith("data:image/jpg")) {
            return XWPFDocument.PICTURE_TYPE_JPEG;
        }
        if (s.startsWith("data:image/gif")) {
            return XWPFDocument.PICTURE_TYPE_GIF;
        }
        if (s.startsWith("data:image/bmp")) {
            return XWPFDocument.PICTURE_TYPE_BMP;
        }
        return XWPFDocument.PICTURE_TYPE_PNG;
    }

    private String extOf(String src) {
        String s = src.toLowerCase(Locale.ROOT);
        if (s.startsWith("data:image/jpeg") || s.startsWith("data:image/jpg")) {
            return ".jpg";
        }
        if (s.startsWith("data:image/gif")) {
            return ".gif";
        }
        if (s.startsWith("data:image/bmp")) {
            return ".bmp";
        }
        if (s.startsWith("data:image/webp")) {
            return ".webp";
        }
        return ".png";
    }

    /**
     * 图片在 Word 里的显示尺寸：优先用正文里缩放后的 width/height（属性或行内样式），
     * 只给了一边就按原图比例补另一边；两者都没有才退回原图尺寸。
     * 最后收敛到页宽/页高内，避免超出纸张。
     */
    private int[] imageSize(Element img, byte[] bytes) {
        double nw = 0;
        double nh = 0;
        try {
            BufferedImage natural = ImageIO.read(new ByteArrayInputStream(bytes));
            if (natural != null && natural.getWidth() > 0 && natural.getHeight() > 0) {
                nw = natural.getWidth();
                nh = natural.getHeight();
            }
        } catch (Exception ignored) {
            /* webp 等 ImageIO 不支持的格式走显式尺寸或默认值 */
        }
        double w = imgLength(img.attr("width"));
        double h = imgLength(img.attr("height"));
        java.util.regex.Matcher sm = IMG_SIZE_STYLE.matcher(img.attr("style"));
        while (sm.find()) {
            double v = imgLength(sm.group(2) + sm.group(3));
            if (v <= 0) {
                continue;
            }
            if ("width".equalsIgnoreCase(sm.group(1)) && w <= 0) {
                w = v;
            } else if ("height".equalsIgnoreCase(sm.group(1)) && h <= 0) {
                h = v;
            }
        }
        if (nw <= 0 || nh <= 0) {
            nw = 320;
            nh = 240;
        }
        if (w <= 0 && h <= 0) {
            w = nw;
            h = nh;
        } else if (w <= 0) {
            w = h * nw / nh;
        } else if (h <= 0) {
            h = w * nh / nw;
        }
        double scale = Math.min(1.0, Math.min(MAX_IMG_WIDTH_PX / w, MAX_IMG_HEIGHT_PX / h));
        return new int[]{Math.max(16, (int) Math.round(w * scale)), Math.max(16, (int) Math.round(h * scale))};
    }

    /** 解析 width/height：纯数字按 px，pt 按 96dpi 换算；百分比/auto/非法值返回 0（表示未指定） */
    private static double imgLength(String value) {
        if (value == null) {
            return 0;
        }
        java.util.regex.Matcher m = IMG_LENGTH.matcher(value.trim());
        if (!m.matches()) {
            return 0;
        }
        try {
            double n = Double.parseDouble(m.group(1));
            if ("pt".equalsIgnoreCase(m.group(2))) {
                n = n * 4 / 3;
            }
            return n > 0 && n <= 5000 ? n : 0;
        } catch (NumberFormatException e) {
            return 0;
        }
    }
}
