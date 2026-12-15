package com.hourglass.common;

/** 列表分页参数归一：默认每页 20，单页上限 100，offset 不为负。 */
public final class Paging {

    public static final int DEFAULT_LIMIT = 20;
    public static final int MAX_LIMIT = 100;

    private Paging() {
    }

    public static int offset(Integer offset) {
        return offset == null || offset < 0 ? 0 : offset;
    }

    public static int limit(Integer limit) {
        return limit(limit, DEFAULT_LIMIT, MAX_LIMIT);
    }

    public static int limit(Integer limit, int def, int max) {
        if (limit == null || limit <= 0) {
            return def;
        }
        return Math.min(limit, max);
    }

    /** 内存切片：适用于聚合结果或已按可见性过滤后的列表，避免重复写子列表边界判断。 */
    public static <T> java.util.List<T> slice(java.util.List<T> rows, int offset, int limit) {
        if (rows == null || rows.isEmpty() || offset >= rows.size()) {
            return new java.util.ArrayList<T>();
        }
        int from = Math.max(0, offset);
        int size = Math.max(1, limit);
        int to = Math.min(rows.size(), from + size);
        return new java.util.ArrayList<T>(rows.subList(from, to));
    }

    /** 内存列表直接转 PageResult（total 取原列表长度）。 */
    public static <T> com.hourglass.dto.PageResult<T> slicePage(java.util.List<T> rows, Integer offset, Integer limit) {
        int off = offset(offset);
        int lim = limit(limit);
        int total = rows == null ? 0 : rows.size();
        return com.hourglass.dto.PageResult.of(slice(rows, off, lim), total, off, lim);
    }
}
