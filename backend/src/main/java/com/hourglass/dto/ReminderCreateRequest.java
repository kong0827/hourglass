package com.hourglass.dto;

import lombok.Data;

import javax.validation.constraints.Size;
import java.util.List;

/**
 * 新建定时提醒。
 * objectType 取 personal 时是个人提醒：只填 title，不关联业务对象、只提醒自己；
 * 其余取值对应已注册的目标类型（demand | task | doc | version | test_plan），需要 objectId。
 */
@Data
public class ReminderCreateRequest {

    @Size(max = 32, message = "对象类型不合法")
    private String objectType;

    @Size(max = 32, message = "对象ID不合法")
    private String objectId;

    /** 个人提醒的标题；对象提醒沿用对象标题，不需要传 */
    @Size(max = 120, message = "提醒标题不能超过 120 字")
    private String title;

    /* 传 repeatRule 时可以不传 fireAt；两者都空由服务端返回「请选择提醒时间」 */
    @Size(max = 32, message = "提醒时间不合法")
    private String fireAt;

    /** 不传表示只提醒自己；最多 20 人 */
    @Size(max = 20, message = "提醒对象最多 20 人")
    private List<String> recipientIds;

    @Size(max = 200, message = "备注不能超过 200 字")
    private String note;

    /**
     * 相对/重复规则：weekly:1@09:00（每周一 9:00，直到完成/取消）、
     * due:1@09:00（截止前 1 天 9:00）、expect:3@09:00（期望交付前 3 天 9:00）。
     * 传规则时 fireAt 可留空，由服务端按对象日期重算；不传则保持一次性绝对时间。
     */
    @Size(max = 40, message = "提醒规则不合法")
    private String repeatRule;

    /**
     * 可选锚点（对象内位置）：{kind, ref, quote}。
     * 不传或 kind 为空 = 对象级提醒；label 与评论引用由服务端重算，不信任客户端。
     */
    private ReminderAnchor anchor;
}
