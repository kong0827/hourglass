package com.hourglass.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AppException;
import com.hourglass.dto.DocFormatSettingsDto;
import com.hourglass.mapper.WorkspaceMapper;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 全空间新建文档格式：空间主 / 管理员决定新建入口能选择哪些正文格式、叫什么名字。
 *
 * <p>默认 Markdown 与表格开启、富文本（Univer）关闭；名称不填即用默认名。
 * 导入与模板统一落 Markdown。只影响新建入口的格式选项，不改已存在文档的格式与数据。</p>
 */
@Service
public class DocFormatSettingService {

    private static final ObjectMapper JSON = new ObjectMapper();

    /** 名称上限：与新建弹窗下拉宽度对齐，避免把选项撑出框 */
    private static final int NAME_MAX = 20;

    private static final List<String> KEYS;
    private static final Map<String, String> LABELS;
    private static final Map<String, Boolean> DEFAULT_ENABLED;

    static {
        List<String> keys = new ArrayList<String>();
        keys.add("markdown");
        keys.add("sheet");
        keys.add("univer");
        KEYS = Collections.unmodifiableList(keys);

        Map<String, String> labels = new LinkedHashMap<String, String>();
        labels.put("markdown", "Markdown 文档");
        labels.put("sheet", "表格（Excel）");
        labels.put("univer", "富文本（Univer，旧格式）");
        LABELS = Collections.unmodifiableMap(labels);

        Map<String, Boolean> enabled = new LinkedHashMap<String, Boolean>();
        enabled.put("markdown", Boolean.TRUE);
        enabled.put("sheet", Boolean.TRUE);
        enabled.put("univer", Boolean.FALSE);
        DEFAULT_ENABLED = Collections.unmodifiableMap(enabled);
    }

    /** 一种格式在空间配置里的样子：显示名称 + 是否出现在新建入口。 */
    private static final class Row {
        String key;
        String label;
        boolean enabled;
    }

    private final WorkspaceMapper workspaceMapper;
    private final ProjectAccessService projectAccess;

    public DocFormatSettingService(WorkspaceMapper workspaceMapper, ProjectAccessService projectAccess) {
        this.workspaceMapper = workspaceMapper;
        this.projectAccess = projectAccess;
    }

    public DocFormatSettingsDto view(String userId, String workspaceId) {
        Map<String, Row> saved = load(workspaceId);
        List<DocFormatSettingsDto.Format> rows = new ArrayList<DocFormatSettingsDto.Format>();
        for (String key : KEYS) {
            Row savedRow = saved.get(key);
            DocFormatSettingsDto.Format row = new DocFormatSettingsDto.Format();
            row.setKey(key);
            row.setLabel(savedRow == null ? LABELS.get(key) : savedRow.label);
            row.setEnabled(savedRow == null ? DEFAULT_ENABLED.get(key) : Boolean.valueOf(savedRow.enabled));
            rows.add(row);
        }
        DocFormatSettingsDto out = new DocFormatSettingsDto();
        out.setFormats(rows);
        out.setCanManage(isManager(userId, workspaceId));
        return out;
    }

    /** 保存全空间配置：返回保存后的完整视图。 */
    public DocFormatSettingsDto save(String userId, String workspaceId, List<DocFormatSettingsDto.Format> rows) {
        requireManager(userId, workspaceId);
        if (rows == null || rows.isEmpty()) {
            throw AppException.badRequest("没有要保存的文档格式");
        }
        Map<String, Row> next = defaults();
        for (DocFormatSettingsDto.Format row : rows) {
            if (row == null || row.getKey() == null || !DEFAULT_ENABLED.containsKey(row.getKey())) {
                throw AppException.badRequest("文档格式不合法");
            }
            Row target = next.get(row.getKey());
            if (row.getLabel() != null) {
                String label = row.getLabel().trim();
                if (label.length() > NAME_MAX) {
                    throw AppException.badRequest(LABELS.get(row.getKey()) + " 的名称不能超过 " + NAME_MAX + " 字");
                }
                target.label = label.isEmpty() ? LABELS.get(row.getKey()) : label;
            }
            if (row.getEnabled() != null) {
                target.enabled = row.getEnabled().booleanValue();
            }
        }
        boolean any = false;
        for (Row row : next.values()) {
            if (row.enabled) {
                any = true;
                break;
            }
        }
        if (!any) {
            throw AppException.badRequest("至少要保留下一种新建文档格式");
        }
        workspaceMapper.updateDocFormats(workspaceId, write(next));
        return view(userId, workspaceId);
    }

    /** 恢复默认：清空空间配置，回到默认名称与 Markdown / 表格开启、富文本关闭。 */
    public DocFormatSettingsDto reset(String userId, String workspaceId) {
        requireManager(userId, workspaceId);
        workspaceMapper.updateDocFormats(workspaceId, null);
        return view(userId, workspaceId);
    }

    private boolean isManager(String userId, String workspaceId) {
        return ProjectAccessService.isPrivileged(projectAccess.roleOf(workspaceId, userId));
    }

    private void requireManager(String userId, String workspaceId) {
        if (!isManager(userId, workspaceId)) {
            throw AppException.forbidden("只有空间主或管理员可以修改新建文档格式");
        }
    }

    private Map<String, Row> defaults() {
        Map<String, Row> out = new LinkedHashMap<String, Row>();
        for (String key : KEYS) {
            Row row = new Row();
            row.key = key;
            row.label = LABELS.get(key);
            row.enabled = DEFAULT_ENABLED.get(key).booleanValue();
            out.put(key, row);
        }
        return out;
    }

    /** 读取已存 JSON；损坏、未知键与缺项一律回落到默认，绝不因配置坏了打不开新建入口。 */
    private Map<String, Row> load(String workspaceId) {
        Map<String, Row> out = new LinkedHashMap<String, Row>();
        String raw = workspaceMapper.selectDocFormats(workspaceId);
        if (raw == null || raw.trim().isEmpty()) {
            return out;
        }
        try {
            JsonNode root = JSON.readTree(raw);
            JsonNode formats = root == null ? null : root.get("formats");
            if (formats == null || !formats.isArray()) {
                return out;
            }
            for (JsonNode node : formats) {
                String key = node.path("key").asText("");
                if (!DEFAULT_ENABLED.containsKey(key)) {
                    continue;
                }
                Row row = new Row();
                row.key = key;
                String label = node.path("label").asText("").trim();
                if (label.isEmpty()) {
                    label = LABELS.get(key);
                } else if (label.length() > NAME_MAX) {
                    /* 历史或外部写入的超长名称按上限截断，保证下拉不被撑破 */
                    label = label.substring(0, NAME_MAX);
                }
                row.label = label;
                JsonNode enabled = node.get("enabled");
                row.enabled = enabled == null || enabled.isNull()
                        ? DEFAULT_ENABLED.get(key).booleanValue() : enabled.asBoolean(true);
                out.put(key, row);
            }
        } catch (Exception ignore) {
            return new LinkedHashMap<String, Row>();
        }
        return out;
    }

    private String write(Map<String, Row> formats) {
        Map<String, Object> root = new LinkedHashMap<String, Object>();
        List<Map<String, Object>> rows = new ArrayList<Map<String, Object>>();
        for (String key : KEYS) {
            Row row = formats.get(key);
            Map<String, Object> item = new LinkedHashMap<String, Object>();
            item.put("key", key);
            item.put("label", row.label);
            item.put("enabled", row.enabled);
            rows.add(item);
        }
        root.put("formats", rows);
        try {
            return JSON.writeValueAsString(root);
        } catch (Exception e) {
            throw new IllegalStateException("新建文档格式配置序列化失败", e);
        }
    }

    /** 测试与说明用：格式顺序。 */
    public static List<String> defaultKeys() {
        return KEYS;
    }

    /** 测试与说明用：默认名称。 */
    public static String defaultLabel(String key) {
        return LABELS.get(key);
    }
}
