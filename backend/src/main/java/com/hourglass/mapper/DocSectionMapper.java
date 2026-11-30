package com.hourglass.mapper;

import com.hourglass.entity.DocSection;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface DocSectionMapper {

    int deleteByDoc(@Param("workspaceId") String workspaceId, @Param("docId") String docId);

    int insert(DocSection section);

    List<DocSection> listByDoc(@Param("workspaceId") String workspaceId, @Param("docId") String docId);

    /** 正文检索：关键词 >=2 字走 ngram FULLTEXT；1 字走 LIKE（与全局搜索同口径） */
    List<DocSection> search(@Param("workspaceId") String workspaceId, @Param("docId") String docId,
                            @Param("keyword") String keyword, @Param("limit") int limit);

    List<DocSection> searchLike(@Param("workspaceId") String workspaceId, @Param("docId") String docId,
                                @Param("keyword") String keyword, @Param("limit") int limit);
}
