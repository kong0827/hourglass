package com.hourglass.mapper;

import org.apache.ibatis.binding.MapperMethod;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;

import java.io.InputStream;

import static org.junit.jupiter.api.Assertions.assertTrue;

/** 项目集聚合复用的两条查询：XML 必须能解析，并注册新的按集过滤语句。 */
class ProjectSetAggregationMapperXmlTest {

    @Test
    void mapperXmlParsesAndRegistersAggregationStatements() throws Exception {
        Configuration configuration = new Configuration();
        configuration.getTypeAliasRegistry().registerAliases("com.hourglass.entity");
        parse(configuration, "/mapper/ProjectVersionMapper.xml");
        parse(configuration, "/mapper/ReleaseMapper.xml");

        assertTrue(configuration.hasStatement(
                "com.hourglass.mapper.ProjectVersionMapper.selectCrossProjectRowsBySet"));
        assertTrue(configuration.hasStatement(
                "com.hourglass.mapper.ReleaseMapper.selectPlanScheduleBySet"));

        // 两条语句复用分支片段：按集查询只传 4 个参数，未传的可选筛选项不能被 OGNL 判空求值拒绝
        MapperMethod.ParamMap<Object> setParams = new MapperMethod.ParamMap<Object>();
        setParams.put("workspaceId", "ws");
        setParams.put("viewerId", "u1");
        setParams.put("setId", "set1");
        setParams.put("limit", 500);
        BoundSql bound = configuration.getMappedStatement(
                "com.hourglass.mapper.ReleaseMapper.selectPlanScheduleBySet").getBoundSql(setParams);
        assertTrue(bound.getSql().contains("pr.set_id = ?"));
    }

    private static void parse(Configuration configuration, String resource) throws Exception {
        try (InputStream in = ProjectSetAggregationMapperXmlTest.class.getResourceAsStream(resource)) {
            assertTrue(in != null, "mapper XML 必须存在于 classpath：" + resource);
            new XMLMapperBuilder(in, configuration, resource, configuration.getSqlFragments()).parse();
        }
    }
}
