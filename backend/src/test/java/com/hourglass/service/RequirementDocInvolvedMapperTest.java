package com.hourglass.service;

import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.io.Resources;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import java.io.InputStream;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 「我参与的」SQL：参与口径（自评/@/被回复）、可见口径与计数复用文档列表同一套谓词 */
class RequirementDocInvolvedMapperTest {

    private static Configuration cfg;

    @BeforeAll
    static void parse() throws Exception {
        cfg = new Configuration();
        cfg.getTypeAliasRegistry().registerAliases("com.hourglass.entity");
        cfg.getTypeAliasRegistry().registerAliases("com.hourglass.dto");
        for (String file : Arrays.asList("mapper/RequirementDocMapper.xml", "mapper/RequirementDocCommentMapper.xml")) {
            try (InputStream in = Resources.getResourceAsStream(file)) {
                new XMLMapperBuilder(in, cfg, file, cfg.getSqlFragments()).parse();
            }
        }
    }

    @Test
    void pageSqlCoversParticipationVisibilityAndFilters() {
        Map<String, Object> p = baseParams();
        p.put("unresolvedOnly", true);
        p.put("mentionOnly", true);
        String sql = cfg.getMappedStatement(
                        "com.hourglass.mapper.RequirementDocCommentMapper.selectInvolvedPage")
                .getBoundSql(p).getSql().replaceAll("\\s+", " ");

        assertTrue(sql.contains("WITH RECURSIVE up AS"), sql);
        assertTrue(sql.contains("JSON_CONTAINS(c.mentions, JSON_QUOTE(?)"), sql);
        assertTrue(sql.contains("pp.user_id = ?"), sql);
        assertTrue(sql.contains("thread_root AS"), sql);
        assertTrue(sql.contains("child.parent_id = tr.id"), sql);
        assertTrue(sql.contains("PARTITION BY c2.workspace_id, tr.root_id"), sql);
        assertFalse(sql.contains("i2.root_id = COALESCE(c2.parent_id, c2.id)"), sql);
        assertTrue(sql.contains("ROW_NUMBER() OVER"), sql);
        assertTrue(sql.contains("d.visibility = 'team'"), sql);
        assertTrue(sql.contains("pm.access = 'none'"), sql);
        assertTrue(sql.contains("d.published_at IS NOT NULL OR d.owner_user_id = ?"), sql);
        assertTrue(sql.contains("AND root.resolved_at IS NULL"), sql);
        assertTrue(sql.contains("AND lc.mentioned_me = 1"), sql);
        assertTrue(sql.contains("ORDER BY doc_last_at DESC"), sql);
        assertFalse(sql.contains("depth"), "参与讨论不能按应用层深度截断：" + sql);
    }

    @Test
    void countSqlReusesThreadAggregateForAllThreeChips() {
        String sql = cfg.getMappedStatement(
                        "com.hourglass.mapper.RequirementDocCommentMapper.countInvolved")
                .getBoundSql(baseParams()).getSql().replaceAll("\\s+", " ");
        assertNotNull(sql);
        assertTrue(sql.contains("AS all_count"), sql);
        assertTrue(sql.contains("AS unresolved_count"), sql);
        assertTrue(sql.contains("AS mentioned_count"), sql);
        assertTrue(sql.contains("AS unresolved_mentioned_count"), sql);
    }

    @Test
    void actorSqlOrdersByFirstComment() {
        Map<String, Object> p = baseParams();
        p.put("rootIds", Arrays.asList("C1", "C2"));
        String sql = cfg.getMappedStatement(
                        "com.hourglass.mapper.RequirementDocCommentMapper.selectInvolvedActors")
                .getBoundSql(p).getSql().replaceAll("\\s+", " ");
        assertTrue(sql.contains("WITH RECURSIVE actor_root AS"), sql);
        assertTrue(sql.contains("child.parent_id = ar.id"), sql);
        assertTrue(sql.contains("root.id IN ( ? , ? )"), sql);
        assertTrue(sql.contains("GROUP BY ar.root_id, c.user_id"), sql);
        assertTrue(sql.contains("ORDER BY MIN(c.created_at) ASC"), sql);
        assertFalse(sql.contains("depth"), "参与人统计不能按应用层深度截断：" + sql);
    }

    @Test
    void notificationVisibilityQueriesUseLockingCurrentReads() {
        Map<String, Object> p = baseParams();
        p.put("id", "D1");
        p.put("docId", "D1");
        String doc = cfg.getMappedStatement("com.hourglass.mapper.RequirementDocMapper.selectByIdForUpdate")
                .getBoundSql(p).getSql().replaceAll("\\s+", " ");
        String members = cfg.getMappedStatement(
                        "com.hourglass.mapper.RequirementDocMapper.selectVisibilityMemberIdsForUpdate")
                .getBoundSql(p).getSql().replaceAll("\\s+", " ");

        assertTrue(doc.contains("workspace_id = ? AND id = ?"), doc);
        assertTrue(doc.contains("FOR UPDATE"), doc);
        assertTrue(members.contains("FOR UPDATE"), members);
    }

    private Map<String, Object> baseParams() {
        Map<String, Object> p = new HashMap<String, Object>();
        p.put("workspaceId", "W1");
        p.put("userId", "U1");
        p.put("viewerId", "U1");
        p.put("seeAllDrafts", false);
        p.put("unresolvedOnly", false);
        p.put("mentionOnly", false);
        p.put("offset", 0);
        p.put("limit", 20);
        return p;
    }
}
