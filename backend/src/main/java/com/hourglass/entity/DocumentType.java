package com.hourglass.entity;

/** 文档分类；与文档层级、正文格式和需求/工作项关联相互独立。 */
public enum DocumentType {
    REQUIREMENT("requirement", "需求文档"),
    TECHNICAL("technical", "技术方案"),
    ACCEPTANCE("acceptance", "测试验收"),
    OTHER("other", "其他");

    /** 与 requirement_doc / doc_template 的 doc_type 列宽一致 */
    public static final int MAX_CODE_LENGTH = 16;

    private final String code;
    private final String label;

    DocumentType(String code, String label) {
        this.code = code;
        this.label = label;
    }

    public String getCode() {
        return code;
    }

    public String getLabel() {
        return label;
    }

    public static DocumentType parse(String code) {
        if (code != null) {
            for (DocumentType type : values()) {
                if (type.code.equals(code.trim())) {
                    return type;
                }
            }
        }
        return null;
    }

    /**
     * 保存用：内置分类归一为枚举 code，空间自定义分类原样保留（最长 16 字）。
     * 空值回落到 fallback，保证编辑旧数据时不丢自定义分类。
     */
    public static String normalize(String raw, String fallback) {
        if (raw == null) {
            return fallback;
        }
        String value = raw.trim();
        if (value.isEmpty()) {
            return fallback;
        }
        DocumentType type = parse(value);
        if (type != null) {
            return type.getCode();
        }
        return value.length() > MAX_CODE_LENGTH ? value.substring(0, MAX_CODE_LENGTH) : value;
    }

    /** 展示用：内置分类给中文名，自定义分类原样返回。 */
    public static String label(String code) {
        if (code == null || code.trim().isEmpty()) {
            return OTHER.getLabel();
        }
        DocumentType type = parse(code);
        return type == null ? code.trim() : type.getLabel();
    }
}
