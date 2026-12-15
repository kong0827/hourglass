package com.hourglass.service;

import com.hourglass.common.AppException;
import com.hourglass.entity.RequirementDoc;
import com.hourglass.entity.RequirementDocWatchPrompt;
import com.hourglass.mapper.DemandMapper;
import com.hourglass.mapper.ReqDocShareMapper;
import com.hourglass.mapper.RequirementDocCommentMapper;
import com.hourglass.mapper.RequirementDocHistoryMapper;
import com.hourglass.mapper.RequirementDocMapper;
import com.hourglass.mapper.RequirementMapper;
import com.hourglass.mapper.TaskMapper;
import com.hourglass.mapper.UserMapper;
import com.hourglass.mapper.WorkspaceMapper;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 文档关注提示状态：2 天暂停、最多 3 次、关注清状态、取消关注等价不再提示。 */
class RequirementDocWatchPromptTest {

    private static final String WS = "W1";
    private static final String USER = "U1";
    private static final String DOC = "D1";

    private final RequirementDocMapper docs = mock(RequirementDocMapper.class);
    private final ProjectAccessService access = mock(ProjectAccessService.class);
    private final UserNotificationPreferenceService preferences = mock(UserNotificationPreferenceService.class);
    private final RequirementDocService service = new RequirementDocService(docs,
            mock(RequirementDocHistoryMapper.class), mock(RequirementDocCommentMapper.class),
            mock(RequirementMapper.class), mock(UserMapper.class), mock(TaskMapper.class),
            mock(WorkActivityService.class), mock(DemandMapper.class), access,
            mock(NotificationEventService.class), mock(ReqDocShareMapper.class),
            mock(WorkspaceMapper.class), mock(DocPreviewService.class), mock(DeletionTraceService.class));

    RequirementDocWatchPromptTest() {
        service.notificationPreferences = preferences;
    }

    private RequirementDoc doc() {
        RequirementDoc d = new RequirementDoc();
        d.setId(DOC);
        d.setWorkspaceId(WS);
        d.setTitle("结算方案");
        d.setFormat("markdown");
        d.setStatus("active");
        d.setPublishedAt(LocalDateTime.now());
        d.setVisibility("team");
        d.setOwnerUserId("U2");
        return d;
    }

    private void stubVisible(RequirementDoc d) {
        when(docs.selectById(DOC)).thenReturn(d);
        when(access.roleOf(WS, USER)).thenReturn(ProjectAccessService.ROLE_MEMBER);
        when(docs.countFavorite(WS, USER, DOC)).thenReturn(0);
        when(docs.countWatch(WS, USER, DOC)).thenReturn(0);
        when(preferences.inAppEnabled(USER, UserNotificationPreferenceService.DOC_WATCH)).thenReturn(true);
    }

    private RequirementDocWatchPrompt prompt(int count, boolean never, boolean snoozeActive) {
        RequirementDocWatchPrompt p = new RequirementDocWatchPrompt();
        p.setDocId(DOC);
        p.setUserId(USER);
        p.setWorkspaceId(WS);
        p.setPromptCount(count);
        p.setNeverPrompt(never);
        p.setSnoozeActive(snoozeActive);
        return p;
    }

    @Test
    void followClearsPromptStateAndUnfollowMeansNeverPrompt() {
        RequirementDoc d = doc();
        when(docs.selectById(DOC)).thenReturn(d);
        when(access.roleOf(WS, USER)).thenReturn(ProjectAccessService.ROLE_MEMBER);
        when(docs.countFavorite(WS, USER, DOC)).thenReturn(0);

        assertTrue(service.setWatch(WS, USER, DOC, true));
        verify(docs).insertWatch(WS, USER, DOC);
        verify(docs).deleteWatchPrompt(WS, USER, DOC);
        verify(docs, never()).neverPromptWatch(WS, USER, DOC);

        assertFalse(service.setWatch(WS, USER, DOC, false));
        verify(docs).deleteWatch(WS, USER, DOC);
        verify(docs).neverPromptWatch(WS, USER, DOC);
    }

    @Test
    void draftDocIsNeverPrompted() {
        RequirementDoc d = doc();
        d.setPublishedAt(null);
        stubVisible(d);

        assertFalse(service.canPromptWatch(d, WS, USER));
    }

    @Test
    void ownerAndFollowerAreNeverPrompted() {
        RequirementDoc d = doc();
        stubVisible(d);
        assertTrue(service.canPromptWatch(d, WS, USER));

        d.setOwnerUserId(USER);
        assertFalse(service.canPromptWatch(d, WS, USER));

        RequirementDoc d2 = doc();
        stubVisible(d2);
        when(docs.countWatch(WS, USER, DOC)).thenReturn(1);
        assertFalse(service.canPromptWatch(d2, WS, USER));
    }

    @Test
    void preferenceOffSuppressesPrompt() {
        RequirementDoc d = doc();
        stubVisible(d);
        when(preferences.inAppEnabled(USER, UserNotificationPreferenceService.DOC_WATCH)).thenReturn(false);

        assertFalse(service.canPromptWatch(d, WS, USER));
    }

    @Test
    void neverSnoozeAndCapSuppressPrompt() {
        RequirementDoc d = doc();
        stubVisible(d);

        when(docs.selectWatchPrompt(WS, USER, DOC)).thenReturn(prompt(1, true, false));
        assertFalse(service.canPromptWatch(d, WS, USER));

        when(docs.selectWatchPrompt(WS, USER, DOC)).thenReturn(prompt(1, false, true));
        assertFalse(service.canPromptWatch(d, WS, USER));

        when(docs.selectWatchPrompt(WS, USER, DOC)).thenReturn(prompt(3, false, false));
        assertFalse(service.canPromptWatch(d, WS, USER));

        when(docs.selectWatchPrompt(WS, USER, DOC)).thenReturn(prompt(2, false, false));
        assertTrue(service.canPromptWatch(d, WS, USER));
    }

    @Test
    void claimInsertsFirstShownAndBumpsExisting() {
        RequirementDoc d = doc();
        stubVisible(d);
        when(docs.selectWatchPrompt(WS, USER, DOC)).thenReturn(null);
        when(docs.insertWatchPromptClaim(WS, USER, DOC)).thenReturn(1);
        assertTrue(service.claimWatchPrompt(WS, USER, DOC));
        verify(docs).insertWatchPromptClaim(WS, USER, DOC);

        when(docs.selectWatchPrompt(WS, USER, DOC)).thenReturn(prompt(1, false, false));
        when(docs.bumpWatchPromptClaim(WS, USER, DOC, RequirementDocService.WATCH_PROMPT_MAX)).thenReturn(1);
        assertTrue(service.claimWatchPrompt(WS, USER, DOC));
        verify(docs).bumpWatchPromptClaim(WS, USER, DOC, 3);
    }

    @Test
    void claimStopsAtCapAndWhenSnoozed() {
        RequirementDoc d = doc();
        stubVisible(d);
        when(docs.selectWatchPrompt(WS, USER, DOC)).thenReturn(prompt(3, false, false));
        assertFalse(service.claimWatchPrompt(WS, USER, DOC));
        verify(docs, never()).bumpWatchPromptClaim(WS, USER, DOC, 3);
        verify(docs, never()).insertWatchPromptClaim(WS, USER, DOC);

        when(docs.selectWatchPrompt(WS, USER, DOC)).thenReturn(prompt(1, false, true));
        assertFalse(service.claimWatchPrompt(WS, USER, DOC));
        verify(docs, never()).bumpWatchPromptClaim(WS, USER, DOC, 3);
    }

    @Test
    void ackRoutesSnoozeAndNever() {
        RequirementDoc d = doc();
        when(docs.selectById(DOC)).thenReturn(d);
        when(access.roleOf(WS, USER)).thenReturn(ProjectAccessService.ROLE_MEMBER);

        service.ackWatchPrompt(WS, USER, DOC, "snooze");
        verify(docs).snoozeWatchPrompt(WS, USER, DOC);

        service.ackWatchPrompt(WS, USER, DOC, "never");
        verify(docs).neverPromptWatch(WS, USER, DOC);

        assertThrows(AppException.class, () -> service.ackWatchPrompt(WS, USER, DOC, "other"));
    }
}
