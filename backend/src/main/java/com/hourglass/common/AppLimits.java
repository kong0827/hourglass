package com.hourglass.common;

import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Set;

/**
 * 部署级限制的默认值与解析口径。
 *
 * <p>application.yml 里 {@code app.upload.* / app.trash.* / app.share.* / app.wecom.msg-retain-days}
 * 用这里的常量做默认值，保证「代码直接 new（单测）」与「配置缺省（部署）」口径一致；
 * 改默认值只改这一处。运行时的实际值仍以配置为准。
 */
public final class AppLimits {

    /** 单个附件 / 导入文件上限（字节），默认 10MB */
    public static final long UPLOAD_MAX_BYTES = 10L * 1024 * 1024;
    /** 附件框一次最多选几个文件 */
    public static final int UPLOAD_MAX_FILES = 20;
    /** 评论附件一次最多几个（比任务附件更严，避免评论区被附件淹没） */
    public static final int UPLOAD_COMMENT_MAX_FILES = 5;
    /** 允许的扩展名（逗号分隔，不带点） */
    public static final String UPLOAD_ALLOWED_EXT =
            "jpg,jpeg,png,gif,webp,pdf,txt,md,html,htm,zip,7z,rar,xlsx,doc,docx,xls,ppt,pptx";
    /** 回收站保留天数（工作项与需求文档共用） */
    public static final int TRASH_RETAIN_DAYS = 30;
    /** 企微消息记录保留天数 */
    public static final int WECOM_MSG_RETAIN_DAYS = 30;
    /** 公开分享链接默认有效期（天）：甘特图固定期，文档与交付单未显式传 days 时的默认值 */
    public static final int SHARE_DEFAULT_DAYS = 30;

    private AppLimits() {
    }

    /** 解析逗号分隔的扩展名；空值回落默认白名单，结果小写且去重 */
    public static Set<String> parseExt(String csv) {
        if (csv == null || csv.trim().isEmpty()) {
            return parseExt(UPLOAD_ALLOWED_EXT);
        }
        Set<String> out = new LinkedHashSet<String>();
        for (String part : csv.split(",")) {
            String ext = part.trim().toLowerCase(Locale.ROOT);
            if (ext.startsWith(".")) {
                ext = ext.substring(1);
            }
            if (!ext.isEmpty()) {
                out.add(ext);
            }
        }
        return out.isEmpty() ? parseExt(UPLOAD_ALLOWED_EXT) : Collections.unmodifiableSet(out);
    }

    /** 字节数转用户可读标签：10MB / 12.5MB / 512KB / 123B，用于错误提示 */
    public static String sizeLabel(long bytes) {
        if (bytes <= 0) {
            return bytes + "B";
        }
        if (bytes >= 1024L * 1024L) {
            double mb = bytes / (1024.0 * 1024.0);
            String text = String.format(Locale.ROOT, "%.1f", mb);
            if (text.endsWith(".0")) {
                text = text.substring(0, text.length() - 2);
            }
            return text + "MB";
        }
        if (bytes >= 1024L) {
            double kb = bytes / 1024.0;
            String text = String.format(Locale.ROOT, "%.1f", kb);
            if (text.endsWith(".0")) {
                text = text.substring(0, text.length() - 2);
            }
            return text + "KB";
        }
        return bytes + "B";
    }
}