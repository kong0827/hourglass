package com.hourglass.mapper;

import com.hourglass.entity.Attachment;
import com.hourglass.entity.AttachmentText;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface AttachmentTextMapper {

    int upsert(AttachmentText text);

    AttachmentText selectById(@Param("attachmentId") String attachmentId);

    /** 全文命中（ngram，关键词 ≥2 字）；只返回附件 ID 与正文，可见性由调用方判定 */
    List<AttachmentText> searchContent(@Param("workspaceId") String workspaceId,
                                       @Param("keyword") String keyword, @Param("limit") int limit);

    /** 关键词过短（1 字）时 ngram 宽不足，退化为 LIKE */
    List<AttachmentText> searchContentLike(@Param("workspaceId") String workspaceId,
                                           @Param("keyword") String keyword, @Param("limit") int limit);

    /** 夜间回填候选：尚未建索引行的非草稿附件 */
    List<Attachment> selectMissingIndex(@Param("limit") int limit);
}
