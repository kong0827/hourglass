package com.hourglass.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hourglass.common.AppException;
import com.hourglass.dto.DocTabSettingsDto;
import com.hourglass.mapper.WorkspaceMapper;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 全空间文档页签：空间主 / 管理员统一决定「显示哪些页签、叫什么名字」，
 * 个人仍可在该基线之上再隐藏或改名；全局隐藏的页签个人不能重新打开。
 *
 * <p>未配置或配置损坏时回落到内置默认：新「阅读」（原「新阅读」）默认显示，
 * 老阅读（原「阅读」）默认隐藏，其余页签显示。只存界面偏好，不改文档数据与权限。</p>
 */
@Service
public class DocTabSettingService {

    public static final int MAX_LABEL_LENGTH = 8;

    private static final List<Map.Entry<String, String>> DEFAULTS;
    private static final Map<String, String> DEFAULT_LABELS;
    /* 老阅读默认隐藏；空间配置保存过显隐时仍以保存值为准 */
    private static final List<String> DEFAULT_HIDDEN = Collections.singletonList("read");
    /* 改名前的内置名称：历史配置里出现旧名按「未改名」处理，回落到新默认名 */
    private static final Map<String, String> LEGACY_LABELS;
    private static final ObjectMapper JSON = new ObjectMapper();

    static {
        List<Map.Entry<String, String>> rows = new ArrayList<Map.Entry<String, String>>();
        rows.add(entry("read", "老阅读"));
        rows.add(entry("newread", "阅读"));
        rows.add(entry("tree", "列表"));
        rows.add(entry("kanban", "看板"));
        rows.add(entry("feed", "动态"));
        rows.add(entry("mine", "我的"));
        rows.add(entry("involved", "参与"));
        DEFAULTS = Collections.unmodifiableList(rows);
        Map<String, String> labels = new LinkedHashMap<String, String>();
        for (Map.Entry<String, String> row : rows) {
            labels.put(row.getKey(), row.getValue());
        }
        DEFAULT_LABELS = Collections.unmodifiableMap(labels);
        Map<String, String> legacy = new LinkedHashMap<String, String>();
        legacy.put("read", "阅读");
        legacy.put("newread", "新阅读");
        LEGACY_LABELS = Collections.unmodifiableMap(legacy);
    }

    private static Map.Entry<String, String> entry(String key, String label) {
        return new java.util.AbstractMap.SimpleImmutableEntry<String, String>(key, label);
    }

    private final WorkspaceMapper workspaceMapper;
    private final ProjectAccessService projectAccess;

    public DocTabSettingService(WorkspaceMapper workspaceMapper, ProjectAccessService projectAccess) {
        this.workspaceMapper = workspaceMapper;
        this.projectAccess = projectAccess;
    }

    public DocTabSettingsDto view(String userId, String workspaceId) {
        Map<String, DocTabSettingsDto.Tab> saved = load(workspaceId);
        List<DocTabSettingsDto.Tab> tabs = new ArrayList<DocTabSettingsDto.Tab>();
        for (Map.Entry<String, String> def : DEFAULTS) {
            DocTabSettingsDto.Tab row = saved.get(def.getKey());
            if (row == null) {
                row = new DocTabSettingsDto.Tab();
                row.setKey(def.getKey());
                row.setDefaultLabel(def.getValue());
                row.setLabel(def.getValue());
                row.setVisible(defaultVisible(def.getKey()));
            }
            tabs.add(row);
        }
        DocTabSettingsDto out = new DocTabSettingsDto();
        out.setTabs(tabs);
        out.setCanManage(isManager(userId, workspaceId));
        out.setMaxLabelLength(MAX_LABEL_LENGTH);
        return out;
    }

    /** 保存全空间配置：返回保存后的完整视图。 */
    public DocTabSettingsDto save(String userId, String workspaceId, List<DocTabSettingsDto.Tab> rows) {
        requireManager(userId, workspaceId);
        if (rows == null || rows.isEmpty()) {
            throw AppException.badRequest("没有要保存的文档页签");
        }
        Map<String, DocTabSettingsDto.Tab> next = defaults();
        for (DocTabSettingsDto.Tab row : rows) {
            if (row == null || row.getKey() == null || !DEFAULT_LABELS.containsKey(row.getKey())) {
                throw AppException.badRequest("文档页签不合法");
            }
            DocTabSettingsDto.Tab tab = next.get(row.getKey());
            if (row.getVisible() != null) {
                tab.setVisible(row.getVisible());
            }
            if (row.getLabel() != null) {
                String label = upgradedLabel(row.getKey(), row.getLabel());
                tab.setLabel(label.isEmpty() ? tab.getDefaultLabel() : label);
            }
        }
        int visible = 0;
        boolean reading = false;
        for (DocTabSettingsDto.Tab tab : next.values()) {
            if (!Boolean.TRUE.equals(tab.getVisible())) {
                continue;
            }
            visible++;
            if ("read".equals(tab.getKey()) || "newread".equals(tab.getKey())) {
                reading = true;
            }
        }
        if (visible == 0) {
            throw AppException.badRequest("至少要保留一个文档页签");
        }
        if (!reading) {
            throw AppException.badRequest("阅读与老阅读至少要保留一个");
        }
        workspaceMapper.updateDocTabs(workspaceId, write(next));
        return view(userId, workspaceId);
    }

    /** 恢复默认：清空空间配置，回到七个页签全部显示、使用内置名称。 */
    public DocTabSettingsDto reset(String userId, String workspaceId) {
        requireManager(userId, workspaceId);
        workspaceMapper.updateDocTabs(workspaceId, null);
        return view(userId, workspaceId);
    }

    private boolean isManager(String userId, String workspaceId) {
        return ProjectAccessService.isPrivileged(projectAccess.roleOf(workspaceId, userId));
    }

    private void requireManager(String userId, String workspaceId) {
        if (!isManager(userId, workspaceId)) {
            throw AppException.forbidden("只有空间主或管理员可以修改全空间文档页签");
        }
    }

    private Map<String, DocTabSettingsDto.Tab> defaults() {
        Map<String, DocTabSettingsDto.Tab> out = new LinkedHashMap<String, DocTabSettingsDto.Tab>();
        for (Map.Entry<String, String> def : DEFAULTS) {
            DocTabSettingsDto.Tab tab = new DocTabSettingsDto.Tab();
            tab.setKey(def.getKey());
            tab.setDefaultLabel(def.getValue());
            tab.setLabel(def.getValue());
            tab.setVisible(defaultVisible(def.getKey()));
            out.put(def.getKey(), tab);
        }
        return out;
    }

    /** 读取已存 JSON；损坏、未知键与空名称一律回落到默认，绝不因配置坏了打不开文档页。 */
    private Map<String, DocTabSettingsDto.Tab> load(String workspaceId) {
        Map<String, DocTabSettingsDto.Tab> out = new LinkedHashMap<String, DocTabSettingsDto.Tab>();
        String raw = workspaceMapper.selectDocTabs(workspaceId);
        if (raw == null || raw.trim().isEmpty()) {
            return out;
        }
        try {
            JsonNode root = JSON.readTree(raw);
            JsonNode tabs = root == null ? null : root.get("tabs");
            if (tabs == null || !tabs.isArray()) {
                return out;
            }
            for (JsonNode node : tabs) {
                String key = node.path("key").asText("");
                if (!DEFAULT_LABELS.containsKey(key)) {
                    continue;
                }
                DocTabSettingsDto.Tab tab = new DocTabSettingsDto.Tab();
                tab.setKey(key);
                tab.setDefaultLabel(DEFAULT_LABELS.get(key));
                String label = upgradedLabel(key, node.path("label").asText(""));
                tab.setLabel(label.isEmpty() ? tab.getDefaultLabel() : label);
                JsonNode visible = node.get("visible");
                tab.setVisible(visible == null || visible.isNull()
                        ? defaultVisible(key) : Boolean.valueOf(visible.asBoolean(true)));
                out.put(key, tab);
            }
        } catch (Exception ignore) {
            return new LinkedHashMap<String, DocTabSettingsDto.Tab>();
        }
        return out;
    }

    private String write(Map<String, DocTabSettingsDto.Tab> tabs) {
        Map<String, Object> root = new LinkedHashMap<String, Object>();
        List<Map<String, Object>> rows = new ArrayList<Map<String, Object>>();
        for (DocTabSettingsDto.Tab tab : tabs.values()) {
            Map<String, Object> row = new LinkedHashMap<String, Object>();
            row.put("key", tab.getKey());
            row.put("label", tab.getLabel());
            row.put("visible", Boolean.TRUE.equals(tab.getVisible()));
            rows.add(row);
        }
        root.put("tabs", rows);
        try {
            return JSON.writeValueAsString(root);
        } catch (Exception e) {
            throw new IllegalStateException("文档页签配置序列化失败", e);
        }
    }

    private static boolean defaultVisible(String key) {
        return !DEFAULT_HIDDEN.contains(key);
    }

    /** 旧内置名视作未改名，回到新默认名；其余按前端同名口径清洗。 */
    private static String upgradedLabel(String key, String value) {
        String label = normalizeLabel(value);
        return label.equals(LEGACY_LABELS.get(key)) ? "" : label;
    }

    /** 前端同名口径：去掉控制字符与多余空白，最多 8 个字符（按码点，避免截断表情）。 */
    public static String normalizeLabel(String value) {
        if (value == null) {
            return "";
        }
        String compact = value.replaceAll("[\\u0000-\\u001f\\u007f]", " ").replaceAll("\\s+", " ").trim();
        if (compact.isEmpty()) {
            return "";
        }
        int[] points = compact.codePoints().toArray();
        if (points.length <= MAX_LABEL_LENGTH) {
            return compact;
        }
        return new String(points, 0, MAX_LABEL_LENGTH);
    }

    /** 测试与说明用：内置页签顺序。 */
    public static List<String> defaultKeys() {
        return Collections.unmodifiableList(Arrays.asList(
                "read", "newread", "tree", "kanban", "feed", "mine", "involved"));
    }
}
