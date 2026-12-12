package com.hourglass.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/**
 * 周期回顾 AI 对话：工具条「AI 总结」与成员抽屉「AI 总结此人」共用。
 *
 * <p>周期参数与 /api/review/team 同口径；history 只带最近的追问，服务端重新按周期取数，
 * 不信任前端回传的任何统计。</p>
 */
@Data
public class AiReviewChatRequest {

    /** team / me；team 需要空间主或管理员 */
    private String scope;
    /** 成员职能过滤：all/dev/test/pm/design/lead */
    private String role;
    /** week / month / range */
    private String period;
    private Integer weekOffset;
    private Integer offset;
    private String from;
    private String to;
    private String reqId;
    /** 非空时把总结聚焦到这个人 */
    private String memberUserId;
    /** 本轮问题或调整要求；留空按默认结构总结 */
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
