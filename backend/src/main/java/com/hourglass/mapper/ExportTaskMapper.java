package com.hourglass.mapper;

import com.hourglass.entity.ExportTask;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface ExportTaskMapper {

    int insert(ExportTask task);

    ExportTask selectById(@Param("workspaceId") String workspaceId, @Param("id") String id);

    ExportTask selectByIdGlobal(@Param("id") String id);

    int markRunning(@Param("id") String id);

    int updateProgress(@Param("id") String id, @Param("processed") int processed);

    /** 只允许排队/运行中的任务收口，已被取消的任务不被覆盖。 */
    int finish(@Param("id") String id, @Param("status") String status,
               @Param("processed") int processed, @Param("fileName") String fileName,
               @Param("filePath") String filePath, @Param("error") String error);

    int cancel(@Param("id") String id);

    String statusOf(@Param("id") String id);
}
