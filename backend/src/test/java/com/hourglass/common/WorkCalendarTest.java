package com.hourglass.common;

import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 容量日历：法定节假日扣除、调休上班日补回，没有数据的年份回退到周末口径 */
class WorkCalendarTest {

    private static LocalDate d(String value) {
        return LocalDate.parse(value);
    }

    @Test
    void holidayAndMakeupWorkdayData() {
        assertEquals("国庆", WorkCalendar.holidayOn(d("2026-10-01")).name);
        assertNull(WorkCalendar.holidayOn(d("2026-10-08")));
        assertTrue(WorkCalendar.holidayOn(d("2026-10-01")).from.equals(d("2026-10-01")));

        assertTrue(WorkCalendar.isWorkingDay(d("2026-09-30")));
        assertFalse(WorkCalendar.isWorkingDay(d("2026-10-01")));
        assertTrue(WorkCalendar.isWorkingDay(d("2026-10-10")), "周六调休上班算工作日");
        assertFalse(WorkCalendar.isWorkingDay(d("2026-10-11")));
        assertTrue(WorkCalendar.isWorkingDay(d("2027-02-14")), "2027 春节调休周日上班");
        assertFalse(WorkCalendar.isWorkingDay(d("2027-02-08")));
    }

    @Test
    void unknownYearFallsBackToWeekdays() {
        assertTrue(WorkCalendar.isWorkingDay(d("2028-10-02")), "没有假期数据时周一照常算工作日");
        assertFalse(WorkCalendar.isWorkingDay(d("2028-10-07")), "周末仍不算工作日");
        assertNull(WorkCalendar.holidayOn(d("2028-10-01")));
    }

    @Test
    void workdaysBetweenUsesRealCalendar() {
        assertEquals(3, WorkCalendar.workdaysBetween(d("2026-09-28"), d("2026-10-02")),
                "周一到周五里 10/1、10/2 是国庆假期，只剩 9/28-9/30");
        assertEquals(3, WorkCalendar.workdaysBetween(d("2026-10-05"), d("2026-10-11")),
                "国庆整周只剩 10/8、10/9 与 10/10 调休上班");
    }

    @Test
    void windowSubstitutesHolidaysAndMakeupDays() {
        WorkCalendar.Window window = WorkCalendar.window(d("2026-09-28"), d("2026-10-10"), 5, 22);
        assertEquals(d("2026-10-10"), window.to);
        assertEquals(10, window.baseWorkdays, "基准仍按周一至周五计 10 天");
        assertEquals(6, window.workdays, "扣 5 天国庆、加 1 天调休");
        assertEquals(5, window.holidayWorkdays);
        assertEquals(1, window.makeupWorkdays);
        assertEquals(2, window.adjustments.size());

        WorkCalendar.Adjustment holiday = window.adjustments.get(0);
        assertEquals("holiday", holiday.type);
        assertEquals("国庆", holiday.name);
        assertEquals(5, holiday.workdays);
        assertEquals(d("2026-10-01"), holiday.from);
        assertEquals(d("2026-10-07"), holiday.to);

        WorkCalendar.Adjustment makeup = window.adjustments.get(1);
        assertEquals("makeup", makeup.type);
        assertEquals(d("2026-10-10"), makeup.from);
    }

    @Test
    void windowWithoutDueDateUsesRealWorkdays() {
        WorkCalendar.Window window = WorkCalendar.window(d("2026-09-28"), null, 5, 22);
        assertEquals(d("2026-10-09"), window.to, "无截止日时取 5 个真实工作日，会跨过国庆");
        assertEquals(10, window.baseWorkdays);
        assertEquals(5, window.workdays);
    }

    @Test
    void windowCapCountsRealWorkdays() {
        WorkCalendar.Window window = WorkCalendar.window(d("2026-09-28"), d("2027-12-31"), 5, 22);
        assertEquals(22, window.workdays, "窗口上限按真实工作日截断");
        assertNotNull(window.to);
        assertTrue(window.to.isBefore(d("2027-12-31")));
    }
}