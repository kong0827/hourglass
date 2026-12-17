package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/**
 * 通知中心页面内 AI 解读的对话请求。
 *
 * <p>未读通知与到期工作项由服务端按当前用户重新取数，前端只传本轮问题与最近几轮文本，
 * 不信任前端回传的任何统计。</p>
 */
@Data
public class AiMessageDigestChatRequest {

    /** 本轮问题或调整要求；留空按默认结构给出总结 */
    private String message;
    /** 最近几轮对话，服务端只取最后 8 条 */
    private List<Turn> history = new ArrayList<Turn>();

    @Data
    public static class Turn {
        /** user / assistant */
        private String role;
        private String content;
    }
}
