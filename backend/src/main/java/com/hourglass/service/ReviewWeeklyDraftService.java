package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.dto.ReviewWeeklyDraftRequest;
import com.hourglass.dto.ReviewWeeklyDraftView;
import com.hourglass.entity.AppUser;
import com.hourglass.entity.ReviewWeeklyDraft;
import com.hourglass.mapper.ReviewWeeklyDraftMapper;
import com.hourglass.mapper.UserMapper;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;

/**
 * 团队周回顾草稿：读 / 存人编辑后的「本周总结 + 下周关注点」。
 *
 * <p>周的唯一标识用周一日期（与 {@link ReviewTeamService} 的 range 同口径），
 * 不存 weekOffset —— 偏移量会随日期漂移，周一日期不会。
 * 权限与团队周回顾一致：只有空间主 / 管理员可读写。
 */
@Service
public class ReviewWeeklyDraftService {

    private static final int MAX_TEXT = 4000;
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");

    private final ReviewTeamService reviewTeamService;
    private final ReviewWeeklyDraftMapper mapper;
    private final UserMapper userMapper;

    public ReviewWeeklyDraftService(ReviewTeamService reviewTeamService, ReviewWeeklyDraftMapper mapper,
                                    UserMapper userMapper) {
        this.reviewTeamService = reviewTeamService;
        this.mapper = mapper;
        this.userMapper = userMapper;
    }

    public ReviewWeeklyDraftView load(String userId, String workspaceId, Integer weekOffset, String reqId) {
        reviewTeamService.requireTeam(workspaceId, userId);
        ReviewTeamService.Range r = reviewTeamService.range(weekOffset);
        String scopeReq = reqId == null ? "" : reqId.trim();
        ReviewWeeklyDraft draft = mapper.select(workspaceId, scopeReq, r.start);

        ReviewWeeklyDraftView v = base(weekOffset, r, reqId);
        if (draft != null) {
            v.setSaved(true);
            v.setSummary(draft.getSummary());
            v.setNextFocus(draft.getNextFocus());
            v.setUpdatedAt(draft.getUpdatedAt() == null ? null : draft.getUpdatedAt().format(TIME));
            v.setUpdatedBy(displayName(draft.getUpdatedBy()));
        }
        return v;
    }

    public ReviewWeeklyDraftView save(String userId, String workspaceId, ReviewWeeklyDraftRequest req) {
        reviewTeamService.requireTeam(workspaceId, userId);
        ReviewWeeklyDraftRequest body = req == null ? new ReviewWeeklyDraftRequest() : req;
        String summary = clean(body.getSummary(), "本周总结");
        String nextFocus = clean(body.getNextFocus(), "下周关注点");
        if ((summary == null || summary.isEmpty()) && (nextFocus == null || nextFocus.isEmpty())) {
            throw AppException.badRequest("本周总结与下周关注点不能都为空");
        }

        ReviewTeamService.Range r = reviewTeamService.range(body.getWeekOffset());
        String scopeReq = body.getReqId() == null ? "" : body.getReqId().trim();
        ReviewWeeklyDraft draft = new ReviewWeeklyDraft();
        draft.setWorkspaceId(workspaceId);
        draft.setReqId(scopeReq);
        draft.setWeekStart(r.start);
        draft.setSummary(summary);
        draft.setNextFocus(nextFocus);
        draft.setUpdatedBy(userId);
        draft.setUpdatedAt(LocalDateTime.now());
        mapper.upsert(draft);
        return load(userId, workspaceId, body.getWeekOffset(), body.getReqId());
    }

    private ReviewWeeklyDraftView base(Integer weekOffset, ReviewTeamService.Range r, String reqId) {
        ReviewWeeklyDraftView v = new ReviewWeeklyDraftView();
        v.setWeekOffset(r.offset);
        v.setLabel(r.label);
        v.setWeekStart(r.start.toString());
        v.setWeekEnd(r.end.toString());
        v.setReqId(reqId == null ? "" : reqId.trim());
        return v;
    }

    private String clean(String text, String label) {
        if (text == null) {
            return "";
        }
        String s = text.replace("\r\n", "\n").trim();
        if (s.length() > MAX_TEXT) {
            throw AppException.badRequest(label + "不能超过 " + MAX_TEXT + " 字");
        }
        return s;
    }

    private String displayName(String userId) {
        if (userId == null || userId.trim().isEmpty()) {
            return null;
        }
        AppUser user = userMapper.selectById(userId);
        if (user == null) {
            return userId;
        }
        String name = user.getDisplayName();
        return name == null || name.trim().isEmpty() ? user.getUsername() : name;
    }
}
