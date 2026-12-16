package com.hourglass.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AppException;
import com.hourglass.common.Csv;
import com.hourglass.common.Ids;
import com.hourglass.dto.DemandPage;
import com.hourglass.dto.DemandQuery;
import com.hourglass.entity.Demand;
import com.hourglass.entity.ExportTask;
import com.hourglass.entity.Requirement;
import com.hourglass.mapper.ExportTaskMapper;
import com.hourglass.mapper.RequirementMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.BufferedWriter;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ThreadFactory;

/**
 * 需求池后台导出：条件快照落 export_task，分页读取后逐行写 CSV。
 * 前台只负责轮询进度与下载，不再让一个请求线程等几分钟。
 */
@Service
public class DemandExportService {

    private static final int PAGE_SIZE = 100;

    @Value("${hourglass.export.dir:data/exports}")
    private String exportDir = "data/exports";

    private static final ExecutorService POOL = Executors.newFixedThreadPool(2, new ThreadFactory() {
        @Override
        public Thread newThread(Runnable r) {
            Thread t = new Thread(r, "demand-export");
            t.setDaemon(true);
            return t;
        }
    });

    private final DemandService demandService;
    private final ExportTaskMapper taskMapper;
    private final RequirementMapper reqMapper;
    private final NotificationEventService notifications;
    private final ObjectMapper json;

    public DemandExportService(DemandService demandService, ExportTaskMapper taskMapper,
                               RequirementMapper reqMapper, NotificationEventService notifications,
                               ObjectMapper json) {
        this.demandService = demandService;
        this.taskMapper = taskMapper;
        this.reqMapper = reqMapper;
        this.notifications = notifications;
        this.json = json;
    }

    /** 创建任务：先用轻量分页拿到总数，再交给后台线程生成文件。 */
    public ExportTask start(String userId, String workspaceId, DemandQuery query) {
        DemandQuery probe = copy(query);
        probe.setLite(true);
        probe.setOffset(0);
        probe.setLimit(1);
        DemandPage first = demandService.page(workspaceId, userId, probe);

        ExportTask task = new ExportTask();
        task.setId(Ids.gen("EXP"));
        task.setWorkspaceId(workspaceId);
        task.setUserId(userId);
        task.setScope("demand");
        task.setFormat("csv");
        task.setStatus(ExportTask.STATUS_QUEUED);
        task.setTotal(first.getTotal());
        task.setProcessed(0);
        task.setQueryLabel(labelOf(query, first.getTotal()));
        try {
            task.setQueryJson(json.writeValueAsString(query));
        } catch (Exception e) {
            throw AppException.badRequest("导出条件无法保存，请刷新后重试");
        }
        taskMapper.insert(task);
        final String taskId = task.getId();
        POOL.submit(new Runnable() {
            @Override
            public void run() {
                runTask(taskId);
            }
        });
        return taskMapper.selectById(workspaceId, taskId);
    }

    public ExportTask get(String workspaceId, String userId, String id) {
        ExportTask task = taskMapper.selectById(workspaceId, id);
        if (task == null || !task.getUserId().equals(userId)) {
            throw AppException.notFound("导出任务不存在或已过期");
        }
        return task;
    }

    public void cancel(String workspaceId, String userId, String id) {
        get(workspaceId, userId, id);
        taskMapper.cancel(id);
    }

    public File file(String workspaceId, String userId, String id) {
        ExportTask task = get(workspaceId, userId, id);
        if (!ExportTask.STATUS_SUCCESS.equals(task.getStatus()) || task.getFilePath() == null) {
            throw AppException.badRequest("导出尚未完成");
        }
        File f = new File(task.getFilePath());
        if (!f.isFile()) {
            throw AppException.notFound("导出文件已过期，请重新导出");
        }
        return f;
    }

    private void runTask(String taskId) {
        ExportTask task = taskMapper.selectByIdGlobal(taskId);
        if (task == null || taskMapper.markRunning(taskId) != 1) {
            // 已被取消或不存在：直接退出，不覆盖取消状态
            return;
        }
        File file = null;
        try {
            DemandQuery query;
            try {
                query = json.readValue(task.getQueryJson(), DemandQuery.class);
            } catch (Exception e) {
                finish(task, ExportTask.STATUS_FAILED, "导出条件解析失败", null, null, "导出条件解析失败");
                return;
            }
            query.setLite(true);
            query.setOffset(0);
            query.setLimit(PAGE_SIZE);

            File dir = new File(exportDir);
            if (!dir.isDirectory() && !dir.mkdirs()) {
                finish(task, ExportTask.STATUS_FAILED, "无法创建导出目录", null, null, "无法创建导出目录");
                return;
            }
            String stamp = LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss"));
            String fileName = "需求池导出-" + stamp + ".csv";
            file = new File(dir, taskId + ".csv");

            Map<String, String> projectNames = new HashMap<String, String>();
            int processed = 0;
            try (BufferedWriter writer = new BufferedWriter(
                    new OutputStreamWriter(new FileOutputStream(file), StandardCharsets.UTF_8))) {
                writer.write('\uFEFF');
                writer.write(Csv.row("编号", "标题", "项目", "状态", "优先级", "类型", "来源",
                        "目标版本", "期望交付", "提交人", "冻结", "关闭原因", "更新时间") + "\r\n");
                while (true) {
                    if (ExportTask.STATUS_CANCELED.equals(taskMapper.statusOf(taskId))) {
                        writer.flush();
                        file.delete();
                        return;
                    }
                    DemandPage page = demandService.page(task.getWorkspaceId(), task.getUserId(), query);
                    List<Demand> items = page.getItems();
                    if (items.isEmpty()) {
                        break;
                    }
                    for (Demand d : items) {
                        writer.write(Csv.row(
                                d.getDemandNo() == null ? "" : String.format("DM-%03d", d.getDemandNo()),
                                d.getTitle(),
                                projectName(projectNames, task.getWorkspaceId(), d.getReqId()),
                                statusName(d.getStatus()),
                                d.getPriority(),
                                d.getItemKind(),
                                d.getSource(),
                                d.getVersionName(),
                                d.getExpectDate(),
                                d.getCreatedByName(),
                                Boolean.TRUE.equals(d.getHeld()) ? "是" : "",
                                closeReasonName(d.getCloseReason()),
                                d.getUpdatedAt()) + "\r\n");
                    }
                    processed += items.size();
                    taskMapper.updateProgress(taskId, processed);
                    if (items.size() < PAGE_SIZE) {
                        break;
                    }
                    query.setOffset(query.getOffset() + PAGE_SIZE);
                }
            }
            task.setProcessed(processed);
            /* 参数顺序是 (task,status,fileName,filePath,error,failMessage)，别把文件名和路径写反 */
            finish(task, ExportTask.STATUS_SUCCESS, fileName, file.getAbsolutePath(), null, null);
            notifications.notify(task.getUserId(), task.getWorkspaceId(),
                    UserNotificationPreferenceService.DEMAND_STATUS,
                    "需求导出已完成", "「" + task.getQueryLabel() + "」共 " + processed + " 条，可到任务卡下载。",
                    null, null);
        } catch (Exception e) {
            if (file != null && file.exists()) {
                file.delete();
            }
            finish(task, ExportTask.STATUS_FAILED, null, null, null,
                    e.getMessage() == null ? "导出失败" : e.getMessage());
        }
    }

    private void finish(ExportTask task, String status, String fileName, String filePath, String error, String failMessage) {
        if (ExportTask.STATUS_FAILED.equals(status)) {
            taskMapper.finish(task.getId(), ExportTask.STATUS_FAILED, task.getProcessed() == null ? 0 : task.getProcessed(),
                    null, null, error == null ? failMessage : error);
            notifications.notify(task.getUserId(), task.getWorkspaceId(),
                    UserNotificationPreferenceService.DEMAND_STATUS,
                    "需求导出失败", failMessage == null ? error : failMessage, null, null);
        } else {
            taskMapper.finish(task.getId(), status,
                    task.getProcessed() == null ? 0 : task.getProcessed(),
                    fileName, filePath, null);
        }
    }

    private String projectName(Map<String, String> cache, String workspaceId, String reqId) {
        if (reqId == null) {
            return "";
        }
        String name = cache.get(reqId);
        if (name == null) {
            Requirement r = reqMapper.selectById(reqId);
            name = r == null || r.getName() == null ? reqId : r.getName();
            cache.put(reqId, name);
        }
        return name;
    }

    private String labelOf(DemandQuery q, int total) {
        StringBuilder sb = new StringBuilder("筛选结果 ").append(total).append(" 条");
        if (q.getQ() != null && !q.getQ().isEmpty()) {
            sb.append(" · 搜索「").append(q.getQ()).append("」");
        }
        if (q.getStatus() != null) {
            sb.append(" · ").append(statusName(q.getStatus()));
        }
        if (q.getDeliveryStage() != null) {
            sb.append(" · ").append(deliveryStageName(q.getDeliveryStage()));
        }
        if (q.isHeld()) {
            sb.append(" · 已冻结");
        }
        return sb.toString();
    }

    private static String deliveryStageName(String stage) {
        if ("waiting".equals(stage)) return "待开工";
        if ("active".equals(stage)) return "推进中";
        if ("donePending".equals(stage)) return "待发布";
        if ("delivered".equals(stage)) return "已交付";
        return stage == null ? "" : stage;
    }

    private static String statusName(String status) {
        if ("review".equals(status)) return "待评审";
        if ("pass".equals(status)) return "已通过";
        if ("plan".equals(status)) return "已排期";
        if ("done".equals(status)) return "已完成";
        if ("closed".equals(status)) return "已关闭";
        return status == null ? "" : status;
    }

    private static String closeReasonName(String reason) {
        if ("rej".equals(reason)) return "评审不通过";
        if ("cancel".equals(reason)) return "中途取消";
        if ("dup".equals(reason)) return "重复需求";
        if ("defer".equals(reason)) return "暂缓待复核";
        return "";
    }

    private DemandQuery copy(DemandQuery src) {
        DemandQuery q = new DemandQuery();
        q.setWorkspaceId(src.getWorkspaceId());
        q.setReqId(src.getReqId());
        q.setStatus(src.getStatus());
        q.setStatuses(src.getStatuses());
        q.setDeliveryStage(src.getDeliveryStage());
        q.setVersionId(src.getVersionId());
        q.setCloseReason(src.getCloseReason());
        q.setCloseStage(src.getCloseStage());
        q.setFocus(src.getFocus());
        q.setQ(src.getQ());
        q.setOwner(src.getOwner());
        q.setPris(src.getPris());
        q.setKinds(src.getKinds());
        q.setCats(src.getCats());
        q.setCreators(src.getCreators());
        q.setReqs(src.getReqs());
        q.setExpectFrom(src.getExpectFrom());
        q.setExpectTo(src.getExpectTo());
        q.setHeld(src.isHeld());
        q.setSort(src.getSort());
        q.setSortDir(src.getSortDir());
        q.setLite(src.isLite());
        return q;
    }
}
