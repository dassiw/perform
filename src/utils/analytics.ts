import { AnalyticsPeriod, StudySession } from '../types';
import { toLocalDateKey } from './format';

export interface DailyBucket {
  dateKey: string;
  dayOfWeek: number; // 0 (Sun) - 6 (Sat)
  totalSec: number;
  /** Individual session segments on that day for stacked rounded bar rendering */
  segmentsSec: number[];
}

export interface PeriodStats {
  totalSec: number;
  dailyAvgSec: number;
  sessionAvgSec: number;
  sessionCount: number;
  activeDaysCount: number;
  weeklyBuckets: DailyBucket[];
}

/**
 * Computes stats for a user's completed (non-draft) sessions filtered by optional subjectId and period + weekOffset.
 */
export function computePeriodStats(
  allUserSessions: StudySession[],
  period: AnalyticsPeriod,
  subjectId: string | 'all',
  weekOffset = 0
): PeriodStats {
  const publishedOrSaved = allUserSessions.filter((s) => !s.isDraft);
  const bySubject =
    subjectId === 'all'
      ? publishedOrSaved
      : publishedOrSaved.filter((s) => s.subjectId === subjectId);

  const now = new Date();
  const refDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + weekOffset * 7);

  // Sunday-to-Saturday week bounds around refDate
  const startOfWeek = new Date(refDate);
  startOfWeek.setDate(refDate.getDate() - refDate.getDay());
  startOfWeek.setHours(0, 0, 0, 0);

  const endOfWeek = new Date(startOfWeek);
  endOfWeek.setDate(startOfWeek.getDate() + 7);

  let filtered: StudySession[] = bySubject;

  if (period === 'day') {
    const todayKey = toLocalDateKey(refDate);
    filtered = bySubject.filter((s) => toLocalDateKey(new Date(s.startedAt)) === todayKey);
  } else if (period === 'week') {
    filtered = bySubject.filter((s) => {
      const t = new Date(s.startedAt).getTime();
      return t >= startOfWeek.getTime() && t < endOfWeek.getTime();
    });
  } else if (period === 'month') {
    const m = refDate.getMonth();
    const y = refDate.getFullYear();
    filtered = bySubject.filter((s) => {
      const d = new Date(s.startedAt);
      return d.getFullYear() === y && d.getMonth() === m;
    });
  }

  const totalSec = filtered.reduce((acc, s) => acc + s.durationSec, 0);
  const sessionCount = filtered.length;
  const activeDayKeys = new Set(filtered.map((s) => toLocalDateKey(new Date(s.startedAt))));
  const activeDaysCount = activeDayKeys.size;

  const dailyAvgSec = activeDaysCount > 0 ? Math.round(totalSec / activeDaysCount) : 0;
  const sessionAvgSec = sessionCount > 0 ? Math.round(totalSec / sessionCount) : 0;

  // Build 7-day weekly bar buckets (Sun..Sat) for the selected week
  const weeklyBuckets: DailyBucket[] = [];
  for (let i = 0; i < 7; i++) {
    const dayDate = new Date(startOfWeek);
    dayDate.setDate(startOfWeek.getDate() + i);
    const key = toLocalDateKey(dayDate);
    const daySessions = bySubject
      .filter((s) => toLocalDateKey(new Date(s.startedAt)) === key)
      .sort((a, b) => new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime());

    weeklyBuckets.push({
      dateKey: key,
      dayOfWeek: i,
      totalSec: daySessions.reduce((sum, s) => sum + s.durationSec, 0),
      segmentsSec: daySessions.map((s) => s.durationSec),
    });
  }

  return {
    totalSec,
    dailyAvgSec,
    sessionAvgSec,
    sessionCount,
    activeDaysCount,
    weeklyBuckets,
  };
}

/**
 * Computes weekly consistency streak requiring at least `minDailySec` (default 25 min = 1500s)
 * on `weeklyGoalDays` (default 3 days/week) to maintain/advance the streak.
 */
export function computeWeeklyConsistency(
  allUserSessions: StudySession[],
  weeklyGoalDays = 3,
  minDailySec = 1500
): { currentWeekDays: number; streakWeeks: number; todaySec: number; minDailySec: number } {
  const goal = Math.max(1, weeklyGoalDays);
  const completed = allUserSessions.filter((s) => !s.isDraft);
  const now = new Date();
  const todayKey = toLocalDateKey(now);
  const currentSunday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay());
  currentSunday.setHours(0, 0, 0, 0);

  // Sum seconds per local day
  const dailyTotals = new Map<string, number>();
  completed.forEach((s) => {
    const k = toLocalDateKey(new Date(s.startedAt));
    dailyTotals.set(k, (dailyTotals.get(k) ?? 0) + s.durationSec);
  });

  const countQualifiedDaysInWeek = (weekStart: Date): number => {
    let qualified = 0;
    for (let d = 0; d < 7; d++) {
      const dayDate = new Date(weekStart);
      dayDate.setDate(weekStart.getDate() + d);
      const sec = dailyTotals.get(toLocalDateKey(dayDate)) ?? 0;
      if (sec >= minDailySec) {
        qualified += 1;
      }
    }
    return qualified;
  };

  const currentWeekDays = countQualifiedDaysInWeek(currentSunday);
  let streakWeeks = currentWeekDays >= goal ? 1 : 0;

  // Walk backwards week by week
  for (let w = 1; w <= 52; w++) {
    const ws = new Date(currentSunday);
    ws.setDate(currentSunday.getDate() - w * 7);
    const activeDays = countQualifiedDaysInWeek(ws);
    if (activeDays >= goal) {
      streakWeeks += 1;
    } else {
      break;
    }
  }

  return {
    currentWeekDays,
    streakWeeks,
    todaySec: dailyTotals.get(todayKey) ?? 0,
    minDailySec,
  };
}

/**
 * Generates an N-week calendar heatmap matrix (columns = weeks, rows = Sun..Sat)
 */
export interface HeatmapCell {
  dateKey: string;
  totalSec: number;
  intensity: 0 | 1 | 2 | 3 | 4;
  isFuture: boolean;
}

export function buildCalendarHeatmap(
  allUserSessions: StudySession[],
  weeksCount = 13
): HeatmapCell[][] {
  const totalsByDay = new Map<string, number>();
  allUserSessions
    .filter((s) => !s.isDraft)
    .forEach((s) => {
      const k = toLocalDateKey(new Date(s.startedAt));
      totalsByDay.set(k, (totalsByDay.get(k) ?? 0) + s.durationSec);
    });

  const now = new Date();
  const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
  const currentSunday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay());
  currentSunday.setHours(0, 0, 0, 0);

  const columns: HeatmapCell[][] = [];
  for (let w = weeksCount - 1; w >= 0; w--) {
    const weekStart = new Date(currentSunday);
    weekStart.setDate(currentSunday.getDate() - w * 7);
    const col: HeatmapCell[] = [];
    for (let d = 0; d < 7; d++) {
      const cellDate = new Date(weekStart);
      cellDate.setDate(weekStart.getDate() + d);
      const key = toLocalDateKey(cellDate);
      const sec = totalsByDay.get(key) ?? 0;
      let intensity: 0 | 1 | 2 | 3 | 4 = 0;
      if (sec > 0 && sec < 1500) intensity = 1;
      else if (sec >= 1500 && sec < 3600) intensity = 2;
      else if (sec >= 3600 && sec < 7200) intensity = 3;
      else if (sec >= 7200) intensity = 4;

      col.push({
        dateKey: key,
        totalSec: sec,
        intensity,
        isFuture: cellDate.getTime() > todayEnd.getTime(),
      });
    }
    columns.push(col);
  }

  return columns;
}
