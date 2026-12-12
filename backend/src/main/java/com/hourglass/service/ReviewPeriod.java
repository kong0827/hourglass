package com.hourglass.service;

import com.hourglass.common.AppException;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;

/**
 * 回顾周期：周 / 月 / 自定义区间，统一给出当前窗口与紧邻的上一窗口。
 *
 * <p>所有统计都按 [from, before) 取事件，start/end 是含首尾的自然日边界；
 * 上一窗口与当前窗口等长（周=7 天、月=自然月、区间=同天数），环比才有可比性。
 * 周偏移沿用 -52..0；月偏移 -24..0；区间最长 366 天，防止一次拉一年明细。
 */
public final class ReviewPeriod {

    public static final String WEEK = "week";
    public static final String MONTH = "month";
    public static final String RANGE = "range";

    private static final int WEEK_MIN_OFFSET = -52;
    private static final int MONTH_MIN_OFFSET = -24;
    private static final int RANGE_MAX_DAYS = 366;
    private static final DateTimeFormatter MM_DD = DateTimeFormatter.ofPattern("MM-dd");

    public String period;
    public int offset;
    public LocalDate start;
    public LocalDate end;
    public LocalDate beforeDate;
    public LocalDateTime from;
    public LocalDateTime before;
    public LocalDate prevStart;
    public LocalDate prevEnd;
    public LocalDateTime prevFrom;
    public LocalDateTime prevBefore;
    /** 当前周期的简短名：本周 / 上周 / 11月 / 该区间 */
    public String label;
    /** 上一周期的简短名，用于「较…」 */
    public String prevLabel;
    /** 展示用日期范围：MM-dd — MM-dd */
    public String rangeLabel;

    private ReviewPeriod() {
    }

    /** 缺省为周，且默认看上周（与历史行为一致）；不传 period 时忽略 offset。 */
    public static ReviewPeriod resolve(String period, Integer weekOffset, Integer offset,
                                       String from, String to) {
        String type = period == null ? "" : period.trim().toLowerCase();
        if (MONTH.equals(type)) {
            return month(offset);
        }
        if (RANGE.equals(type)) {
            return range(from, to);
        }
        return week(weekOffset);
    }

    private static ReviewPeriod week(Integer weekOffset) {
        LocalDate today = LocalDate.now();
        LocalDate monday = today.minusDays(today.getDayOfWeek().getValue() - 1);
        int off = weekOffset == null ? -1 : Math.max(WEEK_MIN_OFFSET, Math.min(0, weekOffset));
        ReviewPeriod p = new ReviewPeriod();
        p.period = WEEK;
        p.offset = off;
        p.start = monday.plusWeeks(off);
        p.end = p.start.plusDays(6);
        p.beforeDate = p.end.plusDays(1);
        p.from = p.start.atStartOfDay();
        p.before = p.beforeDate.atStartOfDay();
        p.prevStart = p.start.minusWeeks(1);
        p.prevEnd = p.start.minusDays(1);
        p.prevFrom = p.prevStart.atStartOfDay();
        p.prevBefore = p.start.atStartOfDay();
        p.label = off == 0 ? "本周" : (off == -1 ? "上周" : "该周期");
        p.prevLabel = off == 0 ? "上周" : (off == -1 ? "上上周" : "前一周");
        p.rangeLabel = p.start.format(MM_DD) + " — " + p.end.format(MM_DD);
        return p;
    }

    private static ReviewPeriod month(Integer offset) {
        int off = offset == null ? -1 : Math.max(MONTH_MIN_OFFSET, Math.min(0, offset));
        YearMonth ym = YearMonth.now().plusMonths(off);
        YearMonth prev = ym.minusMonths(1);
        ReviewPeriod p = new ReviewPeriod();
        p.period = MONTH;
        p.offset = off;
        p.start = ym.atDay(1);
        p.end = ym.atEndOfMonth();
        p.beforeDate = p.end.plusDays(1);
        p.from = p.start.atStartOfDay();
        p.before = p.beforeDate.atStartOfDay();
        p.prevStart = prev.atDay(1);
        p.prevEnd = prev.atEndOfMonth();
        p.prevFrom = p.prevStart.atStartOfDay();
        p.prevBefore = p.start.atStartOfDay();
        p.label = off == 0 ? "本月" : (ym.getMonthValue() + "月");
        p.prevLabel = off == 0 ? "上月" : (prev.getMonthValue() + "月");
        p.rangeLabel = p.start.format(MM_DD) + " — " + p.end.format(MM_DD);
        return p;
    }

    private static ReviewPeriod range(String from, String to) {
        LocalDate today = LocalDate.now();
        LocalDate monday = today.minusDays(today.getDayOfWeek().getValue() - 1);
        LocalDate defaultStart = monday.minusWeeks(1);
        LocalDate defaultEnd = defaultStart.plusDays(6);
        LocalDate start = parseDate(from, "开始日期格式应为 yyyy-MM-dd");
        LocalDate end = parseDate(to, "结束日期格式应为 yyyy-MM-dd");
        if (start == null) {
            start = defaultStart;
        }
        if (end == null) {
            end = start.equals(defaultStart) ? defaultEnd : start.plusDays(6);
        }
        if (start.isAfter(end)) {
            throw AppException.badRequest("开始日期不能晚于结束日期");
        }
        long days = ChronoUnit.DAYS.between(start, end) + 1;
        if (days > RANGE_MAX_DAYS) {
            throw AppException.badRequest("自定义区间最长 " + RANGE_MAX_DAYS + " 天");
        }
        ReviewPeriod p = new ReviewPeriod();
        p.period = RANGE;
        p.offset = 0;
        p.start = start;
        p.end = end;
        p.beforeDate = end.plusDays(1);
        p.from = start.atStartOfDay();
        p.before = p.beforeDate.atStartOfDay();
        p.prevEnd = start.minusDays(1);
        p.prevStart = p.prevEnd.minusDays(days - 1);
        p.prevFrom = p.prevStart.atStartOfDay();
        p.prevBefore = start.atStartOfDay();
        p.label = "该区间";
        p.prevLabel = "前一区间";
        p.rangeLabel = start.format(MM_DD) + " — " + end.format(MM_DD);
        return p;
    }

    private static LocalDate parseDate(String value, String message) {
        if (value == null || value.trim().isEmpty()) {
            return null;
        }
        try {
            return LocalDate.parse(value.trim());
        } catch (RuntimeException e) {
            throw AppException.badRequest(message);
        }
    }

    /** 趋势轴：月看近 6 个月，周看近 4 周，区间按等长切 6 段。 */
    public boolean weekTrend() {
        return WEEK.equals(period);
    }

    public int trendPoints() {
        return WEEK.equals(period) ? 4 : 6;
    }

    public ReviewPeriod previous() {
        ReviewPeriod p = new ReviewPeriod();
        p.period = period;
        p.offset = offset - 1;
        p.start = prevStart;
        p.end = prevEnd;
        p.beforeDate = end.plusDays(1);
        p.from = prevFrom;
        p.before = prevBefore;
        p.prevEnd = prevStart.minusDays(1);
        p.prevStart = p.prevEnd.minusDays(ChronoUnit.DAYS.between(prevStart, prevEnd));
        p.prevFrom = p.prevStart.atStartOfDay();
        p.prevBefore = prevStart.atStartOfDay();
        p.label = prevLabel;
        p.prevLabel = "";
        p.rangeLabel = prevStart.format(MM_DD) + " — " + prevEnd.format(MM_DD);
        return p;
    }

    /** 周趋势可以便宜地按周回退；月按自然月；区间按同长度回退。 */
    public ReviewPeriod shift(int back) {
        if (back == 0) {
            return cloneSelf();
        }
        if (WEEK.equals(period)) {
            ReviewPeriod p = cloneSelf();
            p.offset = Math.max(WEEK_MIN_OFFSET, offset - back);
            int off = p.offset;
            LocalDate monday = start.plusWeeks(-offset);
            p.start = monday.plusWeeks(off);
            p.end = p.start.plusDays(6);
            finish(p);
            p.label = off == 0 ? "本周" : (off == -1 ? "上周" : "该周期");
            p.prevLabel = off == 0 ? "上周" : (off == -1 ? "上上周" : "前一周");
            return p;
        }
        if (MONTH.equals(period)) {
            ReviewPeriod p = cloneSelf();
            YearMonth ym = YearMonth.from(start).minusMonths(back);
            p.offset = Math.max(MONTH_MIN_OFFSET, offset - back);
            p.start = ym.atDay(1);
            p.end = ym.atEndOfMonth();
            finish(p);
            p.label = ym.getMonthValue() + "月";
            p.prevLabel = ym.minusMonths(1).getMonthValue() + "月";
            return p;
        }
        long len = ChronoUnit.DAYS.between(start, end) + 1;
        ReviewPeriod p = cloneSelf();
        p.start = start.minusDays(len * back);
        p.end = p.start.plusDays(len - 1);
        finish(p);
        p.label = "该区间";
        p.prevLabel = "前一区间";
        return p;
    }

    private static void finish(ReviewPeriod p) {
        p.beforeDate = p.end.plusDays(1);
        p.from = p.start.atStartOfDay();
        p.before = p.beforeDate.atStartOfDay();
        long len = ChronoUnit.DAYS.between(p.start, p.end) + 1;
        p.prevEnd = p.start.minusDays(1);
        p.prevStart = p.prevEnd.minusDays(len - 1);
        p.prevFrom = p.prevStart.atStartOfDay();
        p.prevBefore = p.start.atStartOfDay();
        p.rangeLabel = p.start.format(MM_DD) + " — " + p.end.format(MM_DD);
    }

    private ReviewPeriod cloneSelf() {
        ReviewPeriod p = new ReviewPeriod();
        p.period = period;
        p.offset = offset;
        p.start = start;
        p.end = end;
        p.beforeDate = beforeDate;
        p.from = from;
        p.before = before;
        p.prevStart = prevStart;
        p.prevEnd = prevEnd;
        p.prevFrom = prevFrom;
        p.prevBefore = prevBefore;
        p.label = label;
        p.prevLabel = prevLabel;
        p.rangeLabel = rangeLabel;
        return p;
    }

    /** 当前窗口是否已经结束（用于区分「已发生」与「进行中」）。 */
    public boolean endedBeforeToday() {
        return end.isBefore(LocalDate.now());
    }

    public boolean startsThisWeek() {
        LocalDate today = LocalDate.now();
        LocalDate monday = today.minusDays(today.getDayOfWeek().getValue() - 1);
        return WEEK.equals(period) && start.equals(monday);
    }

    /** 供旧代码判断「未来窗口」用：周模式下 next 不能超过本周。 */
    public boolean canGoNext() {
        return offset < 0;
    }

    public static LocalDate mondayOf(LocalDate date) {
        return date.minusDays(date.getDayOfWeek().getValue() - DayOfWeek.MONDAY.getValue());
    }
}
