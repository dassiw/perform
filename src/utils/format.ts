import { Language } from '../types';

/**
 * Formats seconds as editorial duration string matching Perform screenshots:
 * ko: "2시간 39분", "45분", "32초"
 * en: "2h 39m", "45m", "32s"
 */
export function formatDurationEditorial(totalSec: number, lang: Language): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;

  if (lang === 'ko') {
    if (hours > 0 && mins > 0) return `${hours}시간 ${mins}분`;
    if (hours > 0) return `${hours}시간 0분`;
    if (mins > 0) return `${mins}분`;
    return `${secs}초`;
  }

  if (hours > 0 && mins > 0) return `${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h 0m`;
  if (mins > 0) return `${mins}m`;
  return `${secs}s`;
}

/**
 * Formats seconds as digital clock display: "3:00:00" or "25:00"
 */
export function formatClock(totalSec: number, forceHours = false): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;

  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);

  if (hours > 0 || forceHours) {
    return `${hours}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

/**
 * Formats start & end ISO timestamps as monospace session time range:
 * ko: "3:56 오후 - 5:04 오후"
 * en: "3:56 PM - 5:04 PM"
 */
export function formatTimeRange(startIso: string, endIso: string, lang: Language): string {
  const fmt = (iso: string) => {
    const d = new Date(iso);
    const h24 = d.getHours();
    const m = d.getMinutes();
    const padM = m < 10 ? `0${m}` : `${m}`;
    const isPm = h24 >= 12;
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    if (lang === 'ko') {
      return `${h12}:${padM} ${isPm ? '오후' : '오전'}`;
    }
    return `${h12}:${padM} ${isPm ? 'PM' : 'AM'}`;
  };
  return `${fmt(startIso)} - ${fmt(endIso)}`;
}

/**
 * Relative timestamp for feed posts & comments ("방금 전" / "Just now", "2시간 전" / "2h ago")
 */
export function formatRelativeTime(iso: string, lang: Language): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return lang === 'ko' ? '방금 전' : 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return lang === 'ko' ? `${mins}분 전` : `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return lang === 'ko' ? `${hours}시간 전` : `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return lang === 'ko' ? `${days}일 전` : `${days}d ago`;
}

/**
 * Date key YYYY-MM-DD in local timezone
 */
export function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = `${date.getMonth() + 1}`.padStart(2, '0');
  const d = `${date.getDate()}`.padStart(2, '0');
  return `${y}-${m}-${d}`;
}
