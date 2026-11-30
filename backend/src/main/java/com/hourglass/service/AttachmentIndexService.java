package com.hourglass.service;

import com.hourglass.entity.Attachment;
import com.hourglass.entity.AttachmentText;
import com.hourglass.mapper.AttachmentTextMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.io.File;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * 附件正文索引：上传 / 覆盖保存后抽取文本写入 attachment_text，供全局搜索按正文命中。
 * 抽取失败只记 failed 状态，绝不影响上传本身；不支持的类型不建行，避免夜间回填反复重试。
 */
@Service
public class AttachmentIndexService {

    private static final Logger log = LoggerFactory.getLogger(AttachmentIndexService.class);

    /** 与 DocPreviewService.extractText 支持的格式保持一致 */
    private static final Set<String> INDEXABLE = new HashSet<String>(
            Arrays.asList("doc", "docx", "xls", "xlsx", "txt", "md", "csv"));

    private final AttachmentTextMapper textMapper;
    private final DocPreviewService docPreview;

    @Value("${app.attach.dir:./data/attachments}")
    private String attachDir;

    public AttachmentIndexService(AttachmentTextMapper textMapper, DocPreviewService docPreview) {
        this.textMapper = textMapper;
        this.docPreview = docPreview;
    }

    /**
     * 在业务事务提交后再抽取：事务回滚时文件会被清理、索引也不该留下；
     * 提交后原文件已就位（替换回调先注册），直接读目标路径。
     */
    public void indexAfterCommit(final Attachment a, final File file) {
        if (!isIndexable(a)) {
            return;
        }
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCompletion(int status) {
                    /* 必须在事务资源释放后再写：afterCommit 里拿到的仍是已提交的绑定连接，写入不会落库 */
                    if (status != STATUS_COMMITTED) {
                        return;
                    }
                    try {
                        indexNow(a, file);
                    } catch (Exception e) {
                        log.warn("附件正文索引失败：{}", a.getFilename(), e);
                    }
                }
            });
            return;
        }
        indexNow(a, file);
    }

    /** 立即抽取并落库；抽取异常按 failed 记录，不向调用方抛出 */
    public void indexNow(Attachment a, File file) {
        if (!isIndexable(a)) {
            return;
        }
        AttachmentText row = new AttachmentText();
        row.setAttachmentId(a.getId());
        row.setWorkspaceId(a.getWorkspaceId());
        row.setExt(extOf(a.getFilename()));
        row.setIndexedAt(LocalDateTime.now());
        try {
            if (file == null || !file.exists()) {
                throw new IllegalStateException("附件文件不存在");
            }
            String text = docPreview.extractText(file, row.getExt());
            if (text == null) {
                row.setStatus(AttachmentText.STATUS_FAILED);
            } else if (text.trim().isEmpty()) {
                row.setStatus(AttachmentText.STATUS_EMPTY);
                row.setContentText("");
            } else {
                row.setStatus(AttachmentText.STATUS_OK);
                row.setContentText(text);
            }
        } catch (Exception e) {
            log.warn("附件正文抽取失败：{}", a.getFilename(), e);
            row.setStatus(AttachmentText.STATUS_FAILED);
        }
        textMapper.upsert(row);
    }

    /**
     * 关键词检索正文：≥2 字走 ngram 全文，1 字退化为 LIKE；
     * 只返回索引行，可见性由调用方逐条判定。
     */
    public List<AttachmentText> searchContent(String workspaceId, String keyword, int limit) {
        String kw = keyword == null ? "" : keyword.trim();
        if (kw.isEmpty()) {
            return new ArrayList<AttachmentText>();
        }
        if (kw.length() >= 2) {
            return textMapper.searchContent(workspaceId, kw, limit);
        }
        return textMapper.searchContentLike(workspaceId, kw, limit);
    }

    /**
     * 每天回填一次存量附件（新表上线前上传的文件、抽取失败的文件下次再试）。
     * 单次最多 200 个，避免夜间任务长时间占 CPU。
     */
    @Scheduled(cron = "0 15 4 * * *")
    public void backfill() {
        List<Attachment> missing = textMapper.selectMissingIndex(500);
        if (missing == null || missing.isEmpty()) {
            return;
        }
        int done = 0;
        for (Attachment a : missing) {
            if (done >= 200) {
                break;
            }
            if (!isIndexable(a)) {
                continue;
            }
            File file = new File(new File(attachDir).getAbsolutePath(), a.getStoredName());
            try {
                indexNow(a, file);
                done++;
            } catch (Exception e) {
                log.warn("附件正文回填失败：{}", a.getFilename(), e);
            }
        }
        if (done > 0) {
            log.info("附件正文索引回填 {} 个", done);
        }
    }

    private static boolean isIndexable(Attachment a) {
        return a != null && a.getId() != null && !"draft".equals(a.getTargetKind())
                && INDEXABLE.contains(extOf(a.getFilename()));
    }

    private static String extOf(String filename) {
        int idx = filename == null ? -1 : filename.lastIndexOf('.');
        return idx < 0 || idx == filename.length() - 1
                ? "" : filename.substring(idx + 1).toLowerCase();
    }
}
