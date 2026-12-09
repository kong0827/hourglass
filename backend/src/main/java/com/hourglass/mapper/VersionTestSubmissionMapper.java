package com.hourglass.mapper;

import com.hourglass.dto.VersionTestSubmissionSummary;
import com.hourglass.dto.VersionTestTaskRow;
import com.hourglass.entity.VersionTestSubmission;
import com.hourglass.entity.VersionTestSubmissionRecipient;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

@Mapper
public interface VersionTestSubmissionMapper {

    int insertSubmission(VersionTestSubmission submission);

    VersionTestSubmission selectSubmission(@Param("workspaceId") String workspaceId, @Param("id") String id);

    /** 版本下的提测单，轮次倒序；limit 控制每次读取的轮数 */
    List<VersionTestSubmission> selectByVersion(@Param("workspaceId") String workspaceId,
                                                @Param("versionId") String versionId,
                                                @Param("limit") int limit);

    Integer selectMaxRound(@Param("versionId") String versionId);

    /** 列表批量：每个版本只取最近一轮提测单与接收进度，未提测的版本不返回行 */
    List<VersionTestSubmissionSummary> selectLatestSummaries(@Param("workspaceId") String workspaceId,
                                                             @Param("versionIds") List<String> versionIds);

    /** 版本测试范围：进度读工作项看板列，排除已取消与回收站 */
    List<VersionTestTaskRow> selectVersionTasks(@Param("workspaceId") String workspaceId,
                                                @Param("versionId") String versionId);

    int insertRecipient(VersionTestSubmissionRecipient recipient);

    List<VersionTestSubmissionRecipient> selectRecipients(@Param("submissionId") String submissionId);

    VersionTestSubmissionRecipient selectRecipient(@Param("submissionId") String submissionId,
                                                   @Param("userId") String userId);

    /** 收件人是我且未接收的提测单（跨版本），供「我的工作」聚合；可见性在服务层按覆盖项目复核 */
    List<com.hourglass.dto.MyTestSubmissionRow> selectMyPending(@Param("workspaceId") String workspaceId,
                                                                @Param("userId") String userId,
                                                                @Param("limit") int limit);

    int markReceived(@Param("workspaceId") String workspaceId, @Param("submissionId") String submissionId,
                     @Param("userId") String userId);

    int markDelivered(@Param("workspaceId") String workspaceId, @Param("submissionId") String submissionId,
                      @Param("userId") String userId, @Param("delivered") boolean delivered);

    /** JSON 清单显式映射，避免全局 List 类型处理器副作用（同 ReleaseMapper）。 */
    class StringListTypeHandler extends org.apache.ibatis.type.BaseTypeHandler<List<String>> {
        private static final com.fasterxml.jackson.databind.ObjectMapper JSON = new com.fasterxml.jackson.databind.ObjectMapper();
        @Override
        public void setNonNullParameter(java.sql.PreparedStatement ps, int i, List<String> value,
                                        org.apache.ibatis.type.JdbcType jdbcType) throws java.sql.SQLException {
            try { ps.setString(i, JSON.writeValueAsString(value)); }
            catch (java.io.IOException e) { throw new java.sql.SQLException("Invalid scope task ids", e); }
        }
        private List<String> parse(String value) throws java.sql.SQLException {
            if (value == null) return new java.util.ArrayList<String>();
            try { return JSON.readValue(value, new com.fasterxml.jackson.core.type.TypeReference<List<String>>() {}); }
            catch (java.io.IOException e) { throw new java.sql.SQLException("Invalid scope task ids", e); }
        }
        @Override public List<String> getNullableResult(java.sql.ResultSet rs, String name) throws java.sql.SQLException { return parse(rs.getString(name)); }
        @Override public List<String> getNullableResult(java.sql.ResultSet rs, int i) throws java.sql.SQLException { return parse(rs.getString(i)); }
        @Override public List<String> getNullableResult(java.sql.CallableStatement cs, int i) throws java.sql.SQLException { return parse(cs.getString(i)); }
    }
}
