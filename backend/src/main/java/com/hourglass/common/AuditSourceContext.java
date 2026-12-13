package com.hourglass.common;

/**
 * 审计来源上下文：AI / 定时任务与人工操作共用同一业务服务时，
 * 用它把「谁触发的」透传到底层 task_log，避免逐层加参数。
 */
public final class AuditSourceContext {

    public static final String USER = "user";
    public static final String AI = "ai";
    public static final String SYSTEM = "system";

    private static final ThreadLocal<String> SOURCE = new ThreadLocal<String>();

    private AuditSourceContext() {
    }

    public static String current() {
        String source = SOURCE.get();
        return source == null ? USER : source;
    }

    /** 返回进入前的来源，交给 {@link #exit(String)} 还原，支持嵌套调用。 */
    public static String enter(String source) {
        String previous = SOURCE.get();
        SOURCE.set(source == null ? USER : source);
        return previous;
    }

    public static void exit(String previous) {
        if (previous == null) {
            SOURCE.remove();
        } else {
            SOURCE.set(previous);
        }
    }
}
