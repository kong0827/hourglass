package com.hourglass.service;

import com.hourglass.dto.ReminderOptionView;
import com.hourglass.dto.ReminderSuggestionView;
import com.hourglass.mapper.ReminderMapper;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.Collections;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 临期建议只出建议不落库：这里守住「什么时候该问一句」和「什么时候安静」两条边界，
 * 避免详情页每次打开都弹提醒，或在已有提醒、已完成、看不到对象时还去打扰。
 */
class ReminderServiceSuggestTest {

    private static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");

    @Test
    void suggestsTomorrowNineForObjectDueInThreeDays() {
        ReminderMapper mapper = mock(ReminderMapper.class);
        LocalDate due = LocalDate.now(ZONE).plusDays(3);
        StubProvider provider = new StubProvider(true,
                new ReminderService.Target("D1", "登录改版", "R1", due, null, false));
        ReminderService service = service(mapper, provider);

        ReminderSuggestionView view = service.suggest("U1", "W1", "demand", "D1");

        assertTrue(view.isSuggest());
        assertEquals("demand", view.getObjectType());
        assertEquals("D1", view.getObjectId());
        assertEquals("登录改版", view.getTitle());
        assertEquals("还有 3 天到期", view.getReason());
        assertEquals(due.toString(), view.getDueDate());
        assertTrue(view.getNote().startsWith("跟进：登录改版"), view.getNote());
        assertEquals(paidNineOrNext(), view.getFireAt(), "建议时间固定落在 9:00，已过则顺延到明天");
        verify(mapper).countPendingMine("W1", "U1", "demand", "D1");
    }

    @Test
    void staysQuietWhenUserAlreadyHasPendingReminder() {
        ReminderMapper mapper = mock(ReminderMapper.class);
        StubProvider provider = new StubProvider(true,
                new ReminderService.Target("D1", "登录改版", "R1", LocalDate.now(ZONE).plusDays(1), null, false));
        when(mapper.countPendingMine(anyString(), anyString(), anyString(), anyString())).thenReturn(1);
        ReminderService service = service(mapper, provider);

        assertFalse(service.suggest("U1", "W1", "demand", "D1").isSuggest());
    }

    @Test
    void staysQuietForDoneFarFutureOrInvisibleObjects() {
        ReminderMapper mapper = mock(ReminderMapper.class);
        LocalDate today = LocalDate.now(ZONE);

        ReminderService done = service(mapper, new StubProvider(true,
                new ReminderService.Target("D1", "已完成", "R1", today, null, true)));
        assertFalse(done.suggest("U1", "W1", "demand", "D1").isSuggest());

        ReminderService far = service(mapper, new StubProvider(true,
                new ReminderService.Target("D2", "下个月", "R1", today.plusDays(10), null, false)));
        assertFalse(far.suggest("U1", "W1", "demand", "D2").isSuggest());

        ReminderService invisible = service(mapper, new StubProvider(false,
                new ReminderService.Target("D3", "看不到", "R1", today, null, false)));
        assertFalse(invisible.suggest("U1", "W1", "demand", "D3").isSuggest());

        /* 没有日期、个人提醒、已完成都不该走到查重表 */
        verify(mapper, never()).countPendingMine(anyString(), anyString(), anyString(), anyString());
    }

    @Test
    void fallsBackToExpectedDeliveryWhenDueDateMissing() {
        ReminderMapper mapper = mock(ReminderMapper.class);
        LocalDate expect = LocalDate.now(ZONE).plusDays(2);
        StubProvider provider = new StubProvider(true,
                new ReminderService.Target("D1", "待验收", "R1", null, expect, false));
        ReminderService service = service(mapper, provider);

        ReminderSuggestionView view = service.suggest("U1", "W1", "demand", "D1");

        assertTrue(view.isSuggest());
        assertEquals("距离期望交付还有 2 天", view.getReason());
        assertEquals(expect.toString(), view.getDueDate());
    }

    private static String paidNineOrNext() {
        LocalDateTime now = LocalDateTime.now(ZONE);
        LocalDateTime fire = now.toLocalDate().atTime(9, 0);
        if (!fire.isAfter(now)) {
            fire = fire.plusDays(1);
        }
        return fire.format(java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm"));
    }

    private static ReminderService service(ReminderMapper mapper, ReminderTargetProvider provider) {
        ReminderService service = new ReminderService(mapper, null, null, null, null, null,
                Collections.singletonList(provider));
        return service;
    }

    private static final class StubProvider implements ReminderTargetProvider {
        private final boolean visible;
        private final ReminderService.Target target;

        private StubProvider(boolean visible, ReminderService.Target target) {
            this.visible = visible;
            this.target = target;
        }

        @Override
        public String type() {
            return "demand";
        }

        @Override
        public String label() {
            return "需求";
        }

        @Override
        public ReminderService.Target resolve(String workspaceId, String objectId) {
            return target != null && target.getId().equals(objectId) ? target : null;
        }

        @Override
        public boolean canView(String workspaceId, String userId, ReminderService.Target target) {
            return visible;
        }

        @Override
        public List<ReminderOptionView> search(String workspaceId, String userId, String keyword) {
            return Collections.emptyList();
        }
    }
}
