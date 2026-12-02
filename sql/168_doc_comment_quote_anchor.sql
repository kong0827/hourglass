-- ============================================================================
-- 168_doc_comment_quote_anchor.sql · 文档划线评论引用锚点（2026-12-02）
--
-- 背景：划线评论只存 quote_text 文本副本，高亮与跳转都靠全文查第一个同文案，
--       当正文里同一句出现多次（如表格里的「发送信息」）时，评论会标到错误的位置。
-- 口径：记录引用片段在阅读正文里的字符区间（阅读页渲染后的纯文本偏移），
--       打开文档时按区间精确还原高亮；正文被改到区间之前导致校验失败时，
--       前端回退为文本查找，不影响旧评论展示。
-- 范围：只给 req_doc_comment 加两列，不改表数与索引。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/168_doc_comment_quote_anchor.sql
-- 可重复执行：列已存在时跳过。
-- ============================================================================

USE hourglass;

-- req_doc_comment.quote_start
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'req_doc_comment' AND COLUMN_NAME = 'quote_start'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `req_doc_comment` ADD COLUMN `quote_start` int DEFAULT NULL COMMENT ''引用片段在阅读正文中的起始字符偏移（含前导空白修正）'' AFTER `quote_text`',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- req_doc_comment.quote_end
SET @col_exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'req_doc_comment' AND COLUMN_NAME = 'quote_end'
);
SET @ddl := IF(@col_exists = 0,
  'ALTER TABLE `req_doc_comment` ADD COLUMN `quote_end` int DEFAULT NULL COMMENT ''引用片段在阅读正文中的结束字符偏移（不含）'' AFTER `quote_start`',
  'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SELECT 'req_doc_comment.quote_start' AS check_item, COUNT(*) AS present
FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'req_doc_comment' AND COLUMN_NAME = 'quote_start'
UNION ALL
SELECT 'req_doc_comment.quote_end', COUNT(*) FROM information_schema.COLUMNS
WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'req_doc_comment' AND COLUMN_NAME = 'quote_end';
