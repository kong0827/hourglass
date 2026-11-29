package com.hourglass.common;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 容量口径的法定节假日日历。
 *
 * <p>与 {@link WorkTime#isWorkday(LocalDate)} 分开：WorkTime 管的是「计时是否计入有效工时」，
 * 周末不计、法定节假日目前仍会照常计时；容量要回答的是「到截止日前真正还能干几天」，
 * 因此需要扣除法定节假日、并把调休上班日算回来。
 *
 * <p>数据来源：国务院办公厅《关于2026年部分节假日安排的通知》（2025-11-04）、
 * 《关于2027年部分节假日安排的通知》（2026-11-05）。每年发布后补下一年；
 * 没有数据的年份不猜，自动回退到「只扣周末」。
 */
public final class WorkCalendar {

    public static final class Holiday {
        public final String name;
        public final LocalDate from;
        public final LocalDate to;

        Holiday(String name, String from, String to) {
            this.name = name;
            this.from = LocalDate.parse(from);
            this.to = LocalDate.parse(to);
        }
    }

    /** 窗口内的一处容量调整：法定节假日扣减，或调休上班日补回。 */
    public static final class Adjustment {
        public final String type;
        public final String name;
        public final LocalDate from;
        public final LocalDate to;
        public final int workdays;

        Adjustment(String type, String name, LocalDate from, LocalDate to, int workdays) {
            this.type = type;
            this.name = name;
            this.from = from;
            this.to = to;
            this.workdays = workdays;
        }
    }

    /** 一次容量窗口：基准按周一至周五，调整后按真实工作日。 */
    public static final class Window {
        public final LocalDate from;
        public final LocalDate to;
        /** 周一至周五天数（未扣节假日） */
        public final int baseWorkdays;
        /** 真实工作日：周一至周五扣除法定节假日、计入调休上班日 */
        public final int workdays;
        public final int holidayWorkdays;
        public final int makeupWorkdays;
        public final List<Adjustment> adjustments;

        Window(LocalDate from, LocalDate to, int baseWorkdays, int workdays,
               int holidayWorkdays, int makeupWorkdays, List<Adjustment> adjustments) {
            this.from = from;
            this.to = to;
            this.baseWorkdays = baseWorkdays;
            this.workdays = workdays;
            this.holidayWorkdays = holidayWorkdays;
            this.makeupWorkdays = makeupWorkdays;
            this.adjustments = adjustments;
        }
    }

    private static final List<Holiday> HOLIDAYS = Collections.unmodifiableList(Arrays.asList(
            /* 2026 */
            new Holiday("元旦", "2026-01-01", "2026-01-03"),
            new Holiday("春节", "2026-02-15", "2026-02-23"),
            new Holiday("清明", "2026-04-04", "2026-04-06"),
            new Holiday("劳动节", "2026-05-01", "2026-05-05"),
            new Holiday("端午", "2026-06-19", "2026-06-21"),
            new Holiday("中秋", "2026-09-25", "2026-09-27"),
            new Holiday("国庆", "2026-10-01", "2026-10-07"),
            /* 2027 */
            new Holiday("元旦", "2027-01-01", "2027-01-03"),
            new Holiday("春节", "2027-02-05", "2027-02-13"),
            new Holiday("清明", "2027-04-03", "2027-04-05"),
            new Holiday("劳动节", "2027-05-01", "2027-05-05"),
            new Holiday("端午", "2027-06-09", "2027-06-09"),
            new Holiday("中秋", "2027-09-15", "2027-09-15"),
            new Holiday("国庆", "2027-10-01", "2027-10-07")
    ));

    private static final Set<String> MAKEUP_WORKDAYS = Collections.unmodifiableSet(new LinkedHashSet<String>(Arrays.asList(
            /* 2026 */
            "2026-01-04", "2026-02-14", "2026-02-28", "2026-05-09", "2026-09-20", "2026-10-10",
            /* 2027 */
            "2027-01-31", "2027-02-14", "2027-05-08", "2027-09-26", "2027-10-09"
    )));

    private static final List<Integer> COVERED_YEARS = Collections.unmodifiableList(Arrays.asList(2026, 2027));

    private WorkCalendar() {
    }

    public static List<Integer> coveredYears() {
        return COVERED_YEARS;
    }

    public static Holiday holidayOn(LocalDate day) {
        if (day == null) {
            return null;
        }
        for (Holiday holiday : HOLIDAYS) {
            if (!day.isBefore(holiday.from) && !day.isAfter(holiday.to)) {
                return holiday;
            }
        }
        return null;
    }

    public static boolean isMakeupWorkday(LocalDate day) {
        return day != null && MAKEUP_WORKDAYS.contains(day.toString());
    }

    /** 容量意义上的真实工作日：调休上班日算工作日；周末与法定节假日不算。 */
    public static boolean isWorkingDay(LocalDate day) {
        if (day == null) {
            return false;
        }
        if (isMakeupWorkday(day)) {
            return true;
        }
        DayOfWeek week = day.getDayOfWeek();
        if (week == DayOfWeek.SATURDAY || week == DayOfWeek.SUNDAY) {
            return false;
        }
        return holidayOn(day) == null;
    }

    /** 区间内的真实工作日数，用于工时区间的「含 N 个工作日」提示。 */
    public static int workdaysBetween(LocalDate from, LocalDate to) {
        if (from == null || to == null || to.isBefore(from)) {
            return 0;
        }
        int days = 0;
        for (LocalDate date = from; !date.isAfter(to); date = date.plusDays(1)) {
            if (isWorkingDay(date)) {
                days++;
            }
        }
        return days;
    }

    /**
     * 解析容量窗口。
     *
     * <p>有截止日：窗口到截止日为止；真实工作日达到 {@code maxWorkdays} 时提前截断，
     * 避免长排期把负载永久摊薄。没有截止日：从今天起取 {@code defaultWorkdays} 个真实工作日。
     *
     * <p>窗口至少保留 1 个工作日：沿用旧口径的保底行为，避免全落在假期时容量为 0、
     * 负载百分比失去意义。
     */
    public static Window window(LocalDate today, LocalDate latestDue, int defaultWorkdays, int maxWorkdays) {
        LocalDate from = today == null ? LocalDate.now() : today;
        int cap = Math.max(1, maxWorkdays);
        int target = latestDue == null ? Math.max(1, defaultWorkdays) : -1;
        LocalDate end = from;
        if (latestDue == null || latestDue.isAfter(from)) {
            int counted = 0;
            for (int i = 0; i < 400; i++) {
                LocalDate day = from.plusDays(i);
                if (target < 0) {
                    if (day.isAfter(latestDue)) {
                        break;
                    }
                    end = day;
                    if (isWorkingDay(day)) {
                        counted++;
                    }
                    if (counted >= cap) {
                        break;
                    }
                } else {
                    end = day;
                    if (isWorkingDay(day)) {
                        counted++;
                    }
                    if (counted >= target) {
                        break;
                    }
                }
            }
        }

        int base = 0;
        int holidayDays = 0;
        int makeupDays = 0;
        Map<String, LocalDate[]> holidayRanges = new LinkedHashMap<String, LocalDate[]>();
        List<Adjustment> adjustments = new ArrayList<Adjustment>();
        for (LocalDate date = from; !date.isAfter(end); date = date.plusDays(1)) {
            if (WorkTime.isWorkday(date)) {
                base++;
                Holiday holiday = holidayOn(date);
                if (holiday != null) {
                    holidayDays++;
                    String key = holiday.name + "@" + holiday.from;
                    LocalDate[] range = holidayRanges.get(key);
                    if (range == null) {
                        holidayRanges.put(key, new LocalDate[]{date, date});
                    } else {
                        range[1] = date;
                    }
                }
            } else if (isMakeupWorkday(date)) {
                makeupDays++;
                adjustments.add(new Adjustment("makeup", "调休上班", date, date, 1));
            }
        }
        for (Map.Entry<String, LocalDate[]> entry : holidayRanges.entrySet()) {
            LocalDate[] range = entry.getValue();
            String name = entry.getKey().substring(0, entry.getKey().indexOf('@'));
            int lost = 0;
            for (LocalDate date = range[0]; !date.isAfter(range[1]); date = date.plusDays(1)) {
                if (WorkTime.isWorkday(date) && holidayOn(date) != null) {
                    lost++;
                }
            }
            adjustments.add(new Adjustment("holiday", name, range[0], range[1], Math.max(1, lost)));
        }
        Collections.sort(adjustments, new java.util.Comparator<Adjustment>() {
            @Override
            public int compare(Adjustment left, Adjustment right) {
                int byDate = left.from.compareTo(right.from);
                return byDate != 0 ? byDate : left.type.compareTo(right.type);
            }
        });

        int baseWorkdays = Math.max(1, base);
        int workdays = Math.max(1, base - holidayDays + makeupDays);
        return new Window(from, end, baseWorkdays, workdays, holidayDays, makeupDays, adjustments);
    }
}