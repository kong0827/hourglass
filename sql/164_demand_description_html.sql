USE hourglass;

ALTER TABLE demand
  MODIFY COLUMN `description` mediumtext CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '需求描述（富文本 HTML，兼容历史纯文本）';
