package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Paging;
import com.hourglass.common.Texts;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.WorkSnoozeCreateRequest;
import com.hourglass.dto.WorkSnoozeRow;
import com.hourglass.entity.WorkSnooze;
import com.hourglass.mapper.WorkSnoozeMapper;
import com.hourglass.mapper.WorkspaceMemberMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/**
 * 我的工作：一键稍后。
 *
 * <p>稍后是「现在别烦我，到点再回到视野」：到期前从待我处理队列消失，到点自动回来。
 * 只影响本人队列，不改对象状态，也不发通知；与「设为提醒」是两件事。
 * 到期判定直接比较 snooze_until，不设扫描任务。
 */
@Service
public class WorkSnoozeService {

    private static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");
    private static final Set<String> TYPES = Collections.unmodifiableSet(
            new HashSet<String>(Arrays.asList("task", "demand", "test_plan", "milestone")));
    private static final String[] DATETIME_PATTERNS = {
            "yyyy-MM-dd'T'HH:mm:ss", "yyyy-MM-dd'T'HH:mm",
            "yyyy-MM-dd HH:mm:ss", "yyyy-MM-dd HH:mm"
    };
    private static final String TYPE_LABEL = "稍后处理";

    private final WorkSnoozeMapper mapper;
    private final WorkspaceMemberMapper memberMapper;

    public WorkSnoozeService(WorkSnoozeMapper mapper, WorkspaceMemberMapper memberMapper) {
        this.mapper = mapper;
        this.memberMapper = memberMapper;
    }

    /** 当前有效的稍后条目；顺手清掉本人已到期的行，避免表无限增长。 */
    @Transactional
    public List<WorkSnoozeRow> active(String workspaceId, String userId) {
        LocalDateTime now = LocalDateTime.now(ZONE);
        mapper.deleteExpired(userId, now);
        List<WorkSnoozeRow> rows = mapper.selectActive(userId, workspaceId, now);
        return rows == null ? Collections.<WorkSnoozeRow>emptyList() : rows;
    }

    /** 当前有效的稍后条目（分页）：先清到期行，再 COUNT 与当前页分离查询。 */
    @Transactional
    public PageResult<WorkSnoozeRow> activePage(String workspaceId, String userId,
                                                Integer offset, Integer limit) {
        LocalDateTime now = LocalDateTime.now(ZONE);
        mapper.deleteExpired(userId, now);
        int off = Paging.offset(offset);
        int lim = Paging.limit(limit);
        int total = mapper.countActive(userId, workspaceId, now);
        List<WorkSnoozeRow> rows = total == 0 || off >= total
                ? Collections.<WorkSnoozeRow>emptyList()
                : mapper.selectActivePage(userId, workspaceId, now, off, lim);
        return PageResult.of(rows, total, off, lim);
    }

    /** 稍后一个待办；同一对象重复稍后只更新到期时间。 */
    @Transactional
    public WorkSnoozeRow create(String currentWorkspaceId, String userId, WorkSnoozeCreateRequest req) {
        if (req == null) {
            throw AppException.badRequest("缺少稍后参数");
        }
        String objectType = Texts.trimToNull(req.getObjectType());
        if (objectType == null || !TYPES.contains(objectType)) {
            throw AppException.badRequest("不支持稍后的对象类型");
        }
        String objectId = Texts.trimToNull(req.getObjectId());
        if (objectId == null) {
            throw AppException.badRequest("缺少对象ID");
        }
        /* 工作项来自跨空间列表，必须按行上的空间校验；其余类型归属当前空间 */
        String workspaceId = "task".equals(objectType) ? Texts.trimToNull(req.getWorkspaceId()) : null;
        if (workspaceId == null) {
            workspaceId = currentWorkspaceId;
        }
        if (workspaceId == null || memberMapper.selectMember(workspaceId, userId) == null) {
            throw AppException.badRequest("你已不在该空间，无法稍后");
        }
        LocalDateTime until = parseUntil(req.getUntil());

        WorkSnooze snooze = new WorkSnooze();
        snooze.setId(UUID.randomUUID().toString().replace("-", "").substring(0, 32));
        snooze.setWorkspaceId(workspaceId);
        snooze.setUserId(userId);
        snooze.setObjectType(objectType);
        snooze.setObjectId(objectId);
        String title = Texts.cut(Texts.trimToNull(req.getObjectTitle()), 255);
        snooze.setObjectTitle(title == null ? TYPE_LABEL : title);
        snooze.setProjectName(Texts.cut(Texts.trimToNull(req.getProjectName()), 128));
        snooze.setSnoozeUntil(until);
        mapper.upsert(snooze);

        WorkSnooze saved = mapper.selectOne(workspaceId, userId, objectType, objectId);
        if (saved == null) {
            throw AppException.conflict("稍后失败，请重试");
        }
        WorkSnoozeRow row = new WorkSnoozeRow();
        row.setId(saved.getId());
        row.setWorkspaceId(saved.getWorkspaceId());
        row.setObjectType(saved.getObjectType());
        row.setObjectId(saved.getObjectId());
        row.setObjectTitle(saved.getObjectTitle());
        row.setProjectName(saved.getProjectName());
        row.setSnoozeUntil(saved.getSnoozeUntil());
        return row;
    }

    /** 提前恢复或撤销：只删本人的记录；已被到期清理时视为成功。 */
    @Transactional
    public void restore(String userId, String id) {
        String key = Texts.trimToNull(id);
        if (key == null) {
            throw AppException.badRequest("缺少稍后记录ID");
        }
        mapper.deleteById(key, userId);
    }

    private LocalDateTime parseUntil(String raw) {
        String value = Texts.trimToNull(raw);
        if (value == null) {
            throw AppException.badRequest("请选择稍后到什么时候");
        }
        LocalDateTime parsed = null;
        for (String pattern : DATETIME_PATTERNS) {
            try {
                parsed = LocalDateTime.parse(value, DateTimeFormatter.ofPattern(pattern));
                break;
            } catch (DateTimeParseException e) {
                /* 换下一个格式 */
            }
        }
        if (parsed == null) {
            throw AppException.badRequest("稍后时间格式不正确");
        }
        LocalDateTime now = LocalDateTime.now(ZONE);
        if (!parsed.isAfter(now)) {
            throw AppException.badRequest("稍后时间需要晚于现在");
        }
        if (parsed.isAfter(now.plusDays(90))) {
            throw AppException.badRequest("稍后时间最远 90 天");
        }
        return parsed;
    }
}
