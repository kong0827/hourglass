package com.hourglass.service;

import com.hourglass.entity.Attachment;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.security.MessageDigest;
import java.util.Base64;
import java.util.HashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 把正文里的内联 base64 图片抽成正式附件，并把地址改写为站内相对路径
 * {@code /api/attachments/{id}/download}。
 *
 * <p>只处理"新写入"和"用户确认保存"两条路径，读取端始终双读（base64 与附件 URL 都认），
 * 因此转换失败时原样保留 base64 也不会丢图。</p>
 *
 * <p>支持四种正文形态：html、markdown（含混排的 img 标签）、univer 与 sheet 快照 JSON。
 * 同一篇文档内按图片内容的 SHA-256 去重，重复粘贴同一张图只落一份附件。</p>
 */
@Service
public class InlineImageService {

    private static final Logger log = LoggerFactory.getLogger(InlineImageService.class);

    /** 与前端上传、HTML 清洗同口径：单张图 base64 串不超过 3M 字符，超出保持内联 */
    private static final int MAX_DATA_URL_CHARS = 3_000_000;

    /** HTML img 的 src 属性；只替换属性值，避免误改代码块里出现的同样字符串 */
    private static final Pattern HTML_IMG = Pattern.compile(
            "src=(\"|')data:image/(png|jpeg|jpg|gif|webp);base64,([A-Za-z0-9+/=]+)\\1");
    /** Markdown 图片语法 ![alt](data:image/...) */
    private static final Pattern MD_IMG = Pattern.compile(
            "(!\\[[^\\]]*\\]\\()data:image/(png|jpeg|jpg|gif|webp);base64,([A-Za-z0-9+/=]+)(\\))");
    /** 快照 JSON 里的 data URL（Univer drawings / 单元格富文本都按普通字符串处理） */
    private static final Pattern RAW_IMG = Pattern.compile(
            "data:image/(png|jpeg|jpg|gif|webp);base64,([A-Za-z0-9+/=]+)");

    private final AttachmentService attachments;

    public InlineImageService(AttachmentService attachments) {
        this.attachments = attachments;
    }

    /**
     * 抽取并改写正文；没有内联图或转换失败时原样返回（调用方据此判断是否变化）。
     *
     * @param seen 一次保存内共享的去重表：sha256 → 附件 URL；调用方可为 content / sheetContent 传同一个表
     */
    public String extract(String format, String content, String userId, String workspaceId,
                          String targetId, String kind, Map<String, String> seen) {
        if (content == null || content.indexOf("data:image/") < 0) {
            return content;
        }
        Map<String, String> cache = seen == null ? new HashMap<String, String>() : seen;
        try {
            if ("univer".equals(format) || "sheet".equals(format)) {
                return replaceRaw(content, userId, workspaceId, targetId, kind, cache);
            }
            /* Markdown 正文里可能混排 HTML 图片：先处理 img 标签，再处理 ![]() 语法 */
            String out = replaceHtml(content, userId, workspaceId, targetId, kind, cache);
            return "markdown".equals(format)
                    ? replaceMarkdown(out, userId, workspaceId, targetId, kind, cache)
                    : out;
        } catch (RuntimeException e) {
            /* 任何意外都退回原文：保存优先，不能因为抽图失败让用户存不了 */
            log.warn("内联图片抽取失败，保留原文：target={}", targetId, e);
            return content;
        }
    }

    private String replaceHtml(String html, String userId, String workspaceId,
                               String targetId, String kind, Map<String, String> cache) {
        Matcher m = HTML_IMG.matcher(html);
        StringBuffer out = new StringBuffer();
        while (m.find()) {
            String url = store(m.group(2), m.group(3), userId, workspaceId, targetId, kind, cache);
            String replacement = url == null
                    ? m.group()
                    : "src=" + m.group(1) + url + m.group(1);
            m.appendReplacement(out, Matcher.quoteReplacement(replacement));
        }
        m.appendTail(out);
        return out.toString();
    }

    private String replaceMarkdown(String md, String userId, String workspaceId,
                                   String targetId, String kind, Map<String, String> cache) {
        Matcher m = MD_IMG.matcher(md);
        StringBuffer out = new StringBuffer();
        while (m.find()) {
            String url = store(m.group(2), m.group(3), userId, workspaceId, targetId, kind, cache);
            String replacement = url == null
                    ? m.group()
                    : m.group(1) + url + m.group(4);
            m.appendReplacement(out, Matcher.quoteReplacement(replacement));
        }
        m.appendTail(out);
        return out.toString();
    }

    private String replaceRaw(String json, String userId, String workspaceId,
                              String targetId, String kind, Map<String, String> cache) {
        Matcher m = RAW_IMG.matcher(json);
        StringBuffer out = new StringBuffer();
        while (m.find()) {
            String url = store(m.group(1), m.group(2), userId, workspaceId, targetId, kind, cache);
            m.appendReplacement(out, Matcher.quoteReplacement(url == null ? m.group() : url));
        }
        m.appendTail(out);
        return out.toString();
    }

    /** 落盘并返回站内 URL；失败返回 null，由调用方保留原 data URL */
    private String store(String mime, String base64, String userId, String workspaceId,
                         String targetId, String kind, Map<String, String> cache) {
        if (base64 == null || base64.length() > MAX_DATA_URL_CHARS) {
            return null;
        }
        byte[] bytes;
        try {
            bytes = Base64.getDecoder().decode(base64);
        } catch (IllegalArgumentException e) {
            return null;
        }
        if (bytes.length == 0) {
            return null;
        }
        String hash = sha256(bytes);
        String cached = cache.get(hash);
        if (cached != null) {
            return cached;
        }
        String ext = "jpeg".equals(mime) ? "jpg" : mime;
        String contentType = "jpg".equals(ext) ? "image/jpeg" : "image/" + ext;
        try {
            Attachment a = attachments.storeInlineImage(userId, workspaceId, targetId, kind,
                    "inline." + ext, contentType, bytes);
            if (a == null || a.getId() == null) {
                return null;
            }
            String url = "/api/attachments/" + a.getId() + "/download";
            cache.put(hash, url);
            return url;
        } catch (RuntimeException e) {
            log.warn("内联图片落盘失败，保留 base64：target={} size={}", targetId, bytes.length, e);
            return null;
        }
    }

    private static String sha256(byte[] bytes) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] out = digest.digest(bytes);
            StringBuilder sb = new StringBuilder(out.length * 2);
            for (byte b : out) {
                sb.append(Character.forDigit((b >> 4) & 0xF, 16));
                sb.append(Character.forDigit(b & 0xF, 16));
            }
            return sb.toString();
        } catch (Exception e) {
            /* SHA-256 不可用时退回长度+首尾字节，仍能挡住同一次保存里的重复图片 */
            return bytes.length + ":" + (bytes[0] & 0xFF) + ":" + (bytes[bytes.length - 1] & 0xFF);
        }
    }
}
