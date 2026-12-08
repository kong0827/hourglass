-- ============================================================================
-- 184_spring_session.sql · 登录会话持久化到 MySQL（2026-12-07）
--
-- 背景：登录态原先只存在 Tomcat 进程内 HttpSession，后端每次重启 / 升级 / 被强杀后
--       所有人被踢回登录页，与配置的 30 天会话有效期不符。
-- 口径：
--   1. 引入 Spring Session JDBC，会话与属性写入 SPRING_SESSION 两表；重启后第一次
--      请求从库里取回同一会话，登录态与 30 天超时都继续有效。
--   2. 表名保持 Spring Session 默认（SPRING_SESSION / SPRING_SESSION_ATTRIBUTES），
--      列结构取自 spring-session-jdbc 2.7.4（Boot 2.7.18 受管）官方 schema-mysql.sql，只补真实字符集与注释。
--   3. 会话是短生命周期数据：过期行由应用按清理任务自动删除，无需单独纳入业务备份口径，
--      也不参与空间 / 项目级联清理；登出只删本会话行。
--   4. 超时仍由 server.servlet.session.timeout（默认 30 天）控制；改短只影响新登录。
-- 范围：新增 2 张表；不回填、不迁移旧会话（升级后现有用户重登一次即可）。
-- 执行：mysql -uroot -p --default-character-set=utf8mb4 < sql/184_spring_session.sql
-- 可重复执行：CREATE TABLE IF NOT EXISTS；已有表跳过。
-- ============================================================================

USE hourglass;

CREATE TABLE IF NOT EXISTS `SPRING_SESSION` (
  `PRIMARY_ID` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '会话主键（UUID）',
  `SESSION_ID` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '对外会话ID（Cookie 中的值）',
  `CREATION_TIME` bigint NOT NULL COMMENT '创建时间（毫秒时间戳）',
  `LAST_ACCESS_TIME` bigint NOT NULL COMMENT '最近访问时间（毫秒时间戳）',
  `MAX_INACTIVE_INTERVAL` int NOT NULL COMMENT '最大空闲秒数；0 表示永不过期',
  `EXPIRY_TIME` bigint NOT NULL COMMENT '过期时间（毫秒时间戳）',
  `PRINCIPAL_NAME` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '登录账号名（按人排查 / 清理用）',
  PRIMARY KEY (`PRIMARY_ID`),
  UNIQUE KEY `SPRING_SESSION_IX1` (`SESSION_ID`),
  KEY `SPRING_SESSION_IX2` (`EXPIRY_TIME`),
  KEY `SPRING_SESSION_IX3` (`PRINCIPAL_NAME`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='登录会话（Spring Session JDBC）';

CREATE TABLE IF NOT EXISTS `SPRING_SESSION_ATTRIBUTES` (
  `SESSION_PRIMARY_ID` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '所属会话（SPRING_SESSION.PRIMARY_ID）',
  `ATTRIBUTE_NAME` varchar(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '属性名，如 SPRING_SECURITY_CONTEXT / hourglass.sessionEpoch',
  `ATTRIBUTE_BYTES` blob NOT NULL COMMENT 'Java 序列化后的属性值',
  PRIMARY KEY (`SESSION_PRIMARY_ID`,`ATTRIBUTE_NAME`),
  CONSTRAINT `SPRING_SESSION_ATTRIBUTES_FK` FOREIGN KEY (`SESSION_PRIMARY_ID`) REFERENCES `SPRING_SESSION` (`PRIMARY_ID`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='登录会话属性（Spring Session JDBC）';
