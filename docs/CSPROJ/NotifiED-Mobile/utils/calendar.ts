// Pure date/event helpers for the calendar screen.
// No React or network code in here, so the logic is easy to test.

export type GraphEvent = {
  id: string;
  subject?: string | null;
  start: { dateTime: string };
  end: { dateTime: string };
  isAllDay?: boolean;
  isCancelled?: boolean;
  showAs?: string;
  location?: { displayName?: string } | null;
};

export type CalEvent = {
  id: string;
  subject: string;
  startDate: string; // 'YYYY-MM-DD'
  endDate: string; // last day the event touches (inclusive)
  startTime: string; // 'HH:mm'
  endTime: string;
  isAllDay: boolean;
  isCancelled: boolean;
  tentative: boolean;
  location: string;
};

const pad = (n: number) => String(n).padStart(2, '0');

// month is 0-based, like JS Date.
export const dayKey = (year: number, month: number, day: number) =>
  `${year}-${pad(month + 1)}-${pad(day)}`;

export function addDays(key: string, n: number): string {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dayKey(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate());
}

// graph.ts asks Graph for times in UTC+8, so the date/time text can be read as-is,
// e.g. '2026-11-09T08:00:00.0000000' -> date '2026-11-09', time '08:00'.
export function normalizeEvent(e: GraphEvent): CalEvent {
  const startDate = e.start.dateTime.slice(0, 10);
  const startTime = e.start.dateTime.slice(11, 16);
  let endDate = e.end.dateTime.slice(0, 10);
  const endTime = e.end.dateTime.slice(11, 16);

  // An event that ends exactly at midnight (every all-day event does) doesn't occupy that last day.
  if (endDate > startDate && endTime === '00:00') endDate = addDays(endDate, -1);

  return {
    id: e.id,
    subject: e.subject?.trim() || '(No title)',
    startDate,
    endDate,
    startTime,
    endTime,
    isAllDay: !!e.isAllDay,
    isCancelled: !!e.isCancelled,
    tentative: e.showAs === 'tentative',
    location: e.location?.displayName ?? '',
  };
}

// Puts each event on every day it covers, all-day first, then by start time.
export function groupByDay(events: CalEvent[]): Record<string, CalEvent[]> {
  const map: Record<string, CalEvent[]> = {};
  for (const ev of events) {
    for (let day = ev.startDate; day <= ev.endDate; day = addDays(day, 1)) {
      if (!map[day]) map[day] = [];
      map[day].push(ev);
    }
  }
  for (const key of Object.keys(map)) {
    map[key].sort(
      (a, b) =>
        Number(b.isAllDay) - Number(a.isAllDay) || a.startTime.localeCompare(b.startTime)
    );
  }
  return map;
}

// Cells for a Sunday-first month grid: null = blank cell, number = day of month.
// Always a multiple of 7 so it splits cleanly into week rows.
export function monthCells(year: number, month: number): (number | null)[] {
  const leading = new Date(year, month, 1).getDay();
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (number | null)[] = [];
  for (let i = 0; i < leading; i++) cells.push(null);
  for (let d = 1; d <= days; d++) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

// Local (no offset) start and end-exclusive boundaries of a month.
export function monthRange(year: number, month: number) {
  const first = dayKey(year, month, 1);
  const last = dayKey(year, month, new Date(year, month + 1, 0).getDate());
  return { start: `${first}T00:00:00`, end: `${addDays(last, 1)}T00:00:00` };
}

// '13:05' -> '1:05 PM'
export function formatTime(t: string): string {
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
}

// Fake events shaped like a typical student week, for checking the layout without Microsoft.
export function mockEvents(year: number, month: number): CalEvent[] {
  const out: CalEvent[] = [];
  const days = new Date(year, month + 1, 0).getDate();
  const mk = (
    d: number,
    subject: string,
    startTime: string,
    endTime: string,
    extra: Partial<CalEvent> = {}
  ): CalEvent => ({
    id: `mock-${d}-${subject}`,
    subject,
    startDate: dayKey(year, month, d),
    endDate: dayKey(year, month, d),
    startTime,
    endTime,
    isAllDay: false,
    isCancelled: false,
    tentative: false,
    location: '',
    ...extra,
  });

  for (let d = 1; d <= days; d++) {
    const dow = new Date(year, month, d).getDay();
    if (dow === 1) out.push(mk(d, 'Teams Sync', '10:00', '11:00'));
    if (dow === 2) {
      out.push(mk(d, 'SCSPR Lecture', '08:00', '10:00', { tentative: true }));
      out.push(mk(d, 'COMS Class', '13:00', '15:00', { tentative: true }));
    }
    if (dow === 4 && d > 8 && d < 16) {
      out.push(mk(d, 'Canceled: Org Meeting', '15:00', '16:00', { isCancelled: true }));
    }
    if (dow === 5) {
      out.push(mk(d, 'SCSPR Lecture', '08:00', '10:00', { tentative: true }));
      out.push(mk(d, 'Meeting', '11:00', '12:00', { location: 'Room 224' }));
      out.push(mk(d, 'COMS Class', '14:00', '16:00', { tentative: true }));
    }
  }
  return out;
}