package com.hourglass.config;

import org.springframework.boot.web.embedded.tomcat.TomcatServletWebServerFactory;
import org.springframework.boot.web.server.WebServerFactoryCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import java.util.List;

/** 注册自定义参数解析器（BE-ARCH-2） */
@Configuration
public class WebMvcConfig implements WebMvcConfigurer {

    private final WorkspaceArgumentResolver workspaceResolver;
    private final BoardQueryArgumentResolver boardQueryResolver;

    public WebMvcConfig(WorkspaceArgumentResolver workspaceResolver,
                        BoardQueryArgumentResolver boardQueryResolver) {
        this.workspaceResolver = workspaceResolver;
        this.boardQueryResolver = boardQueryResolver;
    }

    @Override
    public void addArgumentResolvers(List<HandlerMethodArgumentResolver> resolvers) {
        resolvers.add(workspaceResolver);
        resolvers.add(boardQueryResolver);
    }

    /** Tomcat 默认 maxPartHeaderSize 只有 512 字节，长中文文件名在 multipart 解析阶段就抛异常，
        被兜底成上传失败；放宽到 8KB，文件名长度由应用层截断控制（AttachmentService.cutFilename） */
    @Bean
    public WebServerFactoryCustomizer<TomcatServletWebServerFactory> multipartHeaderCustomizer() {
        return factory -> factory.addConnectorCustomizers(connector -> connector.setMaxPartHeaderSize(8192));
    }
}
