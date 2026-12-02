package com.hourglass.mapper;

import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.Test;

import java.io.InputStream;

import static org.junit.jupiter.api.Assertions.assertTrue;

/** Mapper XML 语法与语句注册（不连库，保证打包时不会因 XML 写错在启动期失败）。 */
class PlatformOperationMapperXmlTest {

    @Test
    void xmlParsesAndRegistersStatements() throws Exception {
        Configuration configuration = new Configuration();
        try (InputStream in = getClass().getResourceAsStream("/mapper/PlatformOperationMapper.xml")) {
            assertTrue(in != null, "mapper XML 必须存在于 classpath");
            new XMLMapperBuilder(in, configuration,
                    "mapper/PlatformOperationMapper.xml", configuration.getSqlFragments()).parse();
        }
        String ns = "com.hourglass.mapper.PlatformOperationMapper.";
        assertTrue(configuration.hasStatement(ns + "selectPage"));
        assertTrue(configuration.hasStatement(ns + "count"));
        assertTrue(configuration.hasStatement(ns + "selectWorkspaces"));
    }
}
