package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.common.Paging;
import com.hourglass.dto.PageResult;
import com.hourglass.dto.ReminderAnchor;
import com.hourglass.dto.ReminderOptionView;

import java.util.Collections;
import java.util.List;

/**
 * 提醒目标类型扩展点：新增一种可提醒对象 = 实现一个 Provider Bean，
 * 不改提醒表结构、不改 ReminderService 的核心流程。
 *
 * <p>resolve 返回标题快照与所属项目；canView 决定谁可以被点名提醒（收件人范围）。
 * search 只给 AI「只选了类型」时按标题找对象用，找不到就不实现，返回空列表。
 */
public interface ReminderTargetProvider {

    /** 落库的类型值，同时是深链 #/go?kind= 的 kind（version / test_plan 等标准页）。 */
    String type();

    String label();

    /** 对象不存在或不属于该空间时返回 null。 */
    ReminderService.Target resolve(String workspaceId, String objectId);

    /** 收件人是否对该对象有查看权限；不通过的人不可被提醒，也不收到对象标题。 */
    boolean canView(String workspaceId, String userId, ReminderService.Target target);

    default List<ReminderOptionView> search(String workspaceId, String userId, String keyword) {
        return Collections.emptyList();
    }

    /** 分页搜索：默认对 search 结果内存切片；有分页查询的实现可覆写为数据库分页。 */
    default PageResult<ReminderOptionView> searchPage(String workspaceId, String userId, String keyword,
                                                      Integer offset, Integer limit) {
        return Paging.slicePage(search(workspaceId, userId, keyword), offset, limit);
    }

    /**
     * 校验并规范化对象内锚点：确认评论属于该对象、引用长度与 A1 格式合法，
     * 并由服务端补全 label / quote 快照（不信任客户端）。类型不支持锚点时抛 400。
     * 默认不支持：未覆写的 Provider（测试计划 / 发布计划等）保持对象级。
     */
    default ReminderAnchor normalizeAnchor(String workspaceId, String userId, String objectId, ReminderAnchor input) {
        throw AppException.badRequest("这类对象不支持按选中内容提醒");
    }

    /**
     * 投递时锚点是否仍然有效：目前只核对评论是否还在且仍属于该对象。
     * 正文 / 表格由前端定位时容错，默认 true。
     */
    default boolean anchorAlive(String workspaceId, String objectId, ReminderAnchor anchor) {
        return true;
    }
}
