import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { fetchMonthEvents } from '../utils/graph';
import { signOutEverywhere } from '../utils/auth';
import {
  CalEvent,
  dayKey,
  formatTime,
  groupByDay,
  mockEvents,
  monthCells,
} from '../utils/calendar';
// Same palette as the Dashboard and Events screens, so this tab matches the rest of the app.
const colors = {
  background: '#0F1729',
  surface: '#1E293B',
  border: '#374151',
  text: '#FFFFFF',
  textMuted: '#9CA3AF',
  accent: '#FFC107',
  onAccent: '#0F1729',
  primary: '#2563EB',
  onPrimary: '#FFFFFF',
};
const radius = { card: 14, button: 12 };
const spacing = { xs: 4, sm: 8, lg: 16, xl: 20 };

// Set to true to preview the layout with fake events (handy if Microsoft blocks the permission).
const USE_MOCK = false;
const MAX_CHIPS = 3;

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

type LoadError = { status?: number; message: string };

function longDate(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  const dow = new Date(y, m - 1, d).getDay();
  return `${DAY_NAMES[dow]}, ${d} ${MONTHS[m - 1]}`;
}

function Chip({ ev }: { ev: CalEvent }) {
  const box = ev.isCancelled ? styles.chipCancelled : ev.tentative ? styles.chipTentative : styles.chipSolid;
  const text = ev.isCancelled
    ? styles.chipTextCancelled
    : ev.tentative
    ? styles.chipTextTentative
    : styles.chipTextSolid;
  return (
    <View style={[styles.chip, box]}>
      <Text numberOfLines={1} style={[styles.chipText, text]}>
        {ev.subject}
      </Text>
    </View>
  );
}

function DayCell(props: {
  day: number | null;
  events: CalEvent[];
  isToday: boolean;
  isSelected: boolean;
  onPress: () => void;
}) {
  const { day, events, isToday, isSelected, onPress } = props;
  if (day === null) return <View style={styles.cell} />;

  const shown = events.slice(0, MAX_CHIPS);
  const extra = events.length - shown.length;

  return (
    <TouchableOpacity
      style={[styles.cell, isSelected && styles.cellSelected]}
      onPress={onPress}
      activeOpacity={0.7}
    >
      <View style={[styles.dayBadge, isToday && styles.dayBadgeToday]}>
        <Text style={[styles.dayNum, isToday && styles.dayNumToday]}>{day}</Text>
      </View>
      {shown.map((ev) => (
        <Chip key={ev.id} ev={ev} />
      ))}
      {extra > 0 && <Text style={styles.more}>+{extra}</Text>}
    </TouchableOpacity>
  );
}

export default function CalendarScreen() {
  const now = new Date();
  const todayKey = dayKey(now.getFullYear(), now.getMonth(), now.getDate());

  const [cursor, setCursor] = useState({ year: now.getFullYear(), month: now.getMonth() });
  const [events, setEvents] = useState<CalEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<LoadError | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const latestRequest = useRef(0);
  const { year, month } = cursor;

  const load = useCallback(async () => {
    // If the student flips months quickly, only the latest request may update the screen.
    const requestId = ++latestRequest.current;
    setLoading(true);
    setError(null);
    try {
      const list = USE_MOCK ? mockEvents(year, month) : await fetchMonthEvents(year, month);
      if (requestId !== latestRequest.current) return;
      setEvents(list);
    } catch (err: any) {
      if (requestId !== latestRequest.current) return;
      console.warn('Calendar load failed:', err?.message);
      setEvents([]);
      setError({ status: err?.status, message: err?.message ?? 'Could not load your calendar.' });
    } finally {
      if (requestId === latestRequest.current) setLoading(false);
    }
  }, [year, month]);

  useEffect(() => {
    load();
  }, [load]);

  const shiftMonth = (delta: number) => {
    const d = new Date(year, month + delta, 1);
    setSelected(null);
    setCursor({ year: d.getFullYear(), month: d.getMonth() });
  };

  const byDay = useMemo(() => groupByDay(events), [events]);
  const weeks = useMemo(() => {
    const cells = monthCells(year, month);
    const rows: (number | null)[][] = [];
    for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
    return rows;
  }, [year, month]);

  const inCurrentMonth = year === now.getFullYear() && month === now.getMonth();
  const activeKey = selected ?? (inCurrentMonth ? todayKey : null);
  const activeEvents = activeKey ? byDay[activeKey] ?? [] : [];
  const needsReconnect = error?.status === 401 || error?.status === 403;

  const statusText = loading
    ? 'Loading…'
    : error
    ? ''
    : USE_MOCK
    ? 'Showing sample events'
    : `${events.length} event${events.length === 1 ? '' : 's'} from Outlook`;

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.header}>
          <Text style={styles.title}>
            {MONTHS[month]} {year}
          </Text>
          <View style={styles.nav}>
            <TouchableOpacity style={styles.navBtn} onPress={() => shiftMonth(-1)}>
              <Text style={styles.navText}>‹</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.navBtn} onPress={() => shiftMonth(1)}>
              <Text style={styles.navText}>›</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.statusRow}>
          {loading && <ActivityIndicator size="small" color={colors.accent} style={{ marginRight: 8 }} />}
          <Text style={styles.status}>{statusText}</Text>
        </View>

        {error && (
          <View style={styles.errorCard}>
            <Text style={styles.errorTitle}>Couldn't load your calendar</Text>
            <Text style={styles.errorText}>{error.message}</Text>
            {needsReconnect && (
              <Text style={styles.errorText}>
                Sign out and sign in again, then accept the calendar permission when Microsoft asks.
                If it says "Need admin approval", the school has to approve the app first.
              </Text>
            )}
            <View style={styles.errorActions}>
              <TouchableOpacity style={styles.primaryBtn} onPress={load}>
                <Text style={styles.primaryBtnText}>Try again</Text>
              </TouchableOpacity>
              {needsReconnect && (
                <TouchableOpacity style={styles.linkBtn} onPress={() => signOutEverywhere()}>
                  <Text style={styles.linkBtnText}>Sign out</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}

        <View style={styles.weekdays}>
          {WEEKDAYS.map((w, i) => (
            <Text key={i} style={styles.weekday}>
              {w}
            </Text>
          ))}
        </View>

        {weeks.map((week, wi) => (
          <View key={wi} style={styles.weekRow}>
            {week.map((day, di) => {
              const key = day === null ? '' : dayKey(year, month, day);
              return (
                <DayCell
                  key={di}
                  day={day}
                  events={day === null ? [] : byDay[key] ?? []}
                  isToday={key === todayKey}
                  isSelected={key !== '' && key === activeKey}
                  onPress={() => setSelected(key)}
                />
              );
            })}
          </View>
        ))}

        {activeKey && (
          <View style={styles.detail}>
            <Text style={styles.detailTitle}>{longDate(activeKey)}</Text>
            {activeEvents.length === 0 ? (
              <Text style={styles.detailEmpty}>No events</Text>
            ) : (
              activeEvents.map((ev) => (
                <View key={ev.id} style={styles.detailRow}>
                  <Text style={styles.detailTime}>
                    {ev.isAllDay ? 'All day' : `${formatTime(ev.startTime)} – ${formatTime(ev.endTime)}`}
                  </Text>
                  <Text style={[styles.detailSubject, ev.isCancelled && styles.struck]}>{ev.subject}</Text>
                  {!!ev.location && <Text style={styles.detailMeta}>{ev.location}</Text>}
                  {ev.tentative && <Text style={styles.detailMeta}>Tentative</Text>}
                </View>
              ))
            )}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scroll: { paddingBottom: 40 },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
  },
  title: { color: colors.text, fontSize: 28, fontWeight: '800' },
  nav: { flexDirection: 'row' },
  navBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    marginLeft: 8,
  },
  navText: { color: colors.text, fontSize: 22, lineHeight: 24 },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    marginBottom: spacing.sm,
    minHeight: 18,
  },
  status: { color: colors.textMuted, fontSize: 12 },

  weekdays: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  weekday: {
    flex: 1,
    textAlign: 'center',
    paddingVertical: 8,
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
  },
  weekRow: { flexDirection: 'row' },
  cell: {
    flex: 1,
    minHeight: 92,
    padding: 2,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  cellSelected: { backgroundColor: colors.surface },
  dayBadge: {
    alignSelf: 'center',
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 3,
  },
  dayBadgeToday: { backgroundColor: colors.accent },
  dayNum: { color: colors.text, fontSize: 12, fontWeight: '600' },
  dayNumToday: { color: colors.onAccent, fontWeight: '800' },

  chip: { borderRadius: 4, borderWidth: 1, paddingHorizontal: 3, paddingVertical: 2, marginBottom: 2 },
  chipSolid: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipTentative: { backgroundColor: 'transparent', borderColor: colors.accent, borderStyle: 'dashed' },
  chipCancelled: { backgroundColor: 'transparent', borderColor: colors.textMuted },
  chipText: { fontSize: 9, fontWeight: '600' },
  chipTextSolid: { color: colors.onAccent },
  chipTextTentative: { color: colors.accent },
  chipTextCancelled: { color: colors.textMuted, textDecorationLine: 'line-through' },
  more: { color: colors.accent, fontSize: 10, fontWeight: '700', textAlign: 'center' },

  errorCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    marginHorizontal: spacing.xl,
    marginBottom: spacing.lg,
    padding: spacing.xl,
  },
  errorTitle: { color: colors.text, fontSize: 16, fontWeight: '700', marginBottom: spacing.xs },
  errorText: { color: colors.textMuted, fontSize: 13, lineHeight: 19, marginBottom: spacing.sm },
  errorActions: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.xs },
  primaryBtn: {
    backgroundColor: colors.primary,
    borderRadius: radius.button,
    paddingVertical: 10,
    paddingHorizontal: spacing.xl,
  },
  primaryBtnText: { color: colors.onPrimary, fontWeight: '600', fontSize: 14 },
  linkBtn: { paddingVertical: 10, paddingHorizontal: spacing.lg },
  linkBtnText: { color: colors.accent, fontWeight: '600', fontSize: 14 },

  detail: { paddingHorizontal: spacing.xl, paddingTop: spacing.xl },
  detailTitle: { color: colors.text, fontSize: 18, fontWeight: '700', marginBottom: spacing.sm },
  detailEmpty: { color: colors.textMuted, fontSize: 14 },
  detailRow: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginBottom: spacing.sm,
  },
  detailTime: { color: colors.accent, fontSize: 12, fontWeight: '700', marginBottom: 2 },
  detailSubject: { color: colors.text, fontSize: 15, fontWeight: '600' },
  detailMeta: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  struck: { textDecorationLine: 'line-through', color: colors.textMuted },
});