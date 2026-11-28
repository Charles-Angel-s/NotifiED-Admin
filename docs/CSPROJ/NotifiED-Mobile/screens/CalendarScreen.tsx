import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigation } from '@react-navigation/native';
import {
  View,
  Text,
  Image,
  Linking,
  Alert,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { fetchMonthEvents } from '../utils/graph';
import { getSession, signOutEverywhere } from '../utils/auth';
import { supabase } from '../utils/supabase';
import { readPersistentCache, writePersistentCache } from '../utils/persistentCache';
import { colors, radius, shadow, spacing } from '../theme';
import Icon from '../components/Icon';
import NotificationBell from '../components/NotificationBell';
import ScreenSkeleton from '../components/ScreenSkeleton';
import {
  CalEvent,
  dayKey,
  formatTime,
  groupByDay,
  mockEvents,
  monthCells,
} from '../utils/calendar';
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
type CalendarFilter = 'schedule' | 'campus' | 'all';
type CalendarMode = 'week' | 'month';
type CalendarItem = CalEvent & { source: 'schedule' | 'campus'; eventId?: string; posterUrl?: string | null };
type ScheduleConflict = { campusEvent: CalendarItem; scheduleItem: CalendarItem; start: number; end: number };

function findScheduleConflicts(events: CalendarItem[], dateKey: string): ScheduleConflict[] {
  const getInterval = (event: CalendarItem) => {
    if (event.startDate > dateKey || event.endDate < dateKey || event.isCancelled) return null;
    const start = event.isAllDay || event.startDate < dateKey
      ? 0
      : Number(event.startTime.slice(0, 2)) * 60 + Number(event.startTime.slice(3, 5));
    const end = event.isAllDay || event.endDate > dateKey
      ? 24 * 60
      : Number(event.endTime.slice(0, 2)) * 60 + Number(event.endTime.slice(3, 5));
    return end > start ? { start, end } : null;
  };

  const campusEvents = events.filter((event) => event.source === 'campus');
  const scheduleItems = events.filter((event) => event.source === 'schedule');
  const conflicts: ScheduleConflict[] = [];
  for (const campusEvent of campusEvents) {
    const campusInterval = getInterval(campusEvent);
    if (!campusInterval) continue;
    for (const scheduleItem of scheduleItems) {
      const scheduleInterval = getInterval(scheduleItem);
      if (!scheduleInterval) continue;
      const start = Math.max(campusInterval.start, scheduleInterval.start);
      const end = Math.min(campusInterval.end, scheduleInterval.end);
      if (start < end) conflicts.push({ campusEvent, scheduleItem, start, end });
    }
  }
  return conflicts;
}

function ScheduleConflictNotice({ conflicts }: { conflicts: ScheduleConflict[] }) {
  if (!conflicts.length) return null;
  const shown = conflicts.slice(0, 2);
  return (
    <View style={styles.conflictNotice} accessibilityRole="alert">
      <View style={styles.conflictIcon}><Text style={styles.conflictIconText}>!</Text></View>
      <View style={styles.conflictCopy}>
        <Text style={styles.conflictTitle}>
          Schedule conflict{conflicts.length === 1 ? '' : 's'} detected
        </Text>
        {shown.map((conflict, index) => (
          <Text key={`${conflict.campusEvent.id}-${conflict.scheduleItem.id}-${index}`} style={styles.conflictText}>
            {conflict.campusEvent.subject} overlaps with {conflict.scheduleItem.subject} ({formatTime(`${String(Math.floor(conflict.start / 60) % 24).padStart(2, '0')}:${String(conflict.start % 60).padStart(2, '0')}`)}–{formatTime(`${String(Math.floor(conflict.end / 60) % 24).padStart(2, '0')}:${String(conflict.end % 60).padStart(2, '0')}`)})
          </Text>
        ))}
        {conflicts.length > shown.length && (
          <Text style={styles.conflictText}>And {conflicts.length - shown.length} more overlap{conflicts.length - shown.length === 1 ? '' : 's'}.</Text>
        )}
      </View>
    </View>
  );
}

function mapCampusEventRows(rows: any[] | null | undefined): CalendarItem[] {
  return (rows ?? []).map((row: any) => {
    const eventStart = new Date(row.start_datetime);
    const eventEnd = new Date(row.end_datetime);
    const localKey = (date: Date) => dayKey(date.getFullYear(), date.getMonth(), date.getDate());
    const localTime = (date: Date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
    const venue = Array.isArray(row.venue) ? row.venue[0]?.name : row.venue?.name;
    return {
      id: `campus-${row.id}`,
      eventId: row.id,
      posterUrl: row.poster_url,
      source: 'campus' as const,
      subject: row.title,
      startDate: localKey(eventStart),
      endDate: localKey(eventEnd),
      startTime: localTime(eventStart),
      endTime: localTime(eventEnd),
      isAllDay: false,
      isCancelled: false,
      tentative: false,
      location: [venue, row.venue_details].filter(Boolean).join(' · '),
    };
  });
}

function longDate(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  const dow = new Date(y, m - 1, d).getDay();
  return `${DAY_NAMES[dow]}, ${d} ${MONTHS[m - 1]}`;
}

function weekRangeLabel(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  const start = new Date(y, m - 1, d - new Date(y, m - 1, d).getDay());
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
  const startMonth = MONTHS[start.getMonth()].slice(0, 3);
  const endMonth = MONTHS[end.getMonth()].slice(0, 3);
  const range = start.getMonth() === end.getMonth()
    ? `${startMonth} ${start.getDate()}–${end.getDate()}`
    : `${startMonth} ${start.getDate()}–${endMonth} ${end.getDate()}`;
  return `${range}, ${end.getFullYear()}`;
}

function Chip({ ev }: { ev: CalendarItem }) {
  const text = ev.isCancelled
    ? styles.chipTextCancelled
    : ev.tentative
    ? styles.chipTextTentative
    : ev.source === 'campus' ? styles.chipTextCampus : styles.chipTextSolid;
  const box = ev.isCancelled ? styles.chipCancelled : ev.tentative ? styles.chipTentative : ev.source === 'campus' ? styles.chipCampus : styles.chipSolid;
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
  events: CalendarItem[];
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
  const navigation = useNavigation<any>();
  const todayKey = dayKey(now.getFullYear(), now.getMonth(), now.getDate());

  const [cursor, setCursor] = useState({ year: now.getFullYear(), month: now.getMonth() });
  const [events, setEvents] = useState<CalEvent[]>([]);
  const [campusEvents, setCampusEvents] = useState<CalendarItem[]>([]);
  const [upcomingCampusEvents, setUpcomingCampusEvents] = useState<CalendarItem[]>([]);
  const [filter, setFilter] = useState<CalendarFilter>('all');
  const [mode, setMode] = useState<CalendarMode>('month');
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<LoadError | null>(null);
  const [selected, setSelected] = useState<string>(todayKey);
  const [studentInitials, setStudentInitials] = useState('S');
  const latestRequest = useRef(0);
  const { year, month } = cursor;

  useEffect(() => {
    let cancelled = false;
    const loadStudentInitials = async () => {
      const session = await getSession();
      if (!session?.userId) return;
      const { data, error: profileError } = await supabase
        .from('student')
        .select('full_name')
        .eq('id', session.userId)
        .maybeSingle();
      if (cancelled || profileError || !data?.full_name) return;
      const nameParts = String(data.full_name).trim().split(/\s+/).filter(Boolean);
      if (nameParts.length) {
        setStudentInitials(`${nameParts[0][0]}${nameParts.length > 1 ? nameParts[nameParts.length - 1][0] : ''}`.toUpperCase());
      }
    };
    void loadStudentInitials();
    return () => { cancelled = true; };
  }, []);

  const openStudentEmail = async () => {
    try {
      // Try Outlook's app URL scheme first. Fall back to Outlook on the web when
      // Outlook isn't installed or the device can't open the scheme.
      await Linking.openURL('ms-outlook://');
    } catch {
      try {
        await Linking.openURL('https://outlook.office.com/mail/');
      } catch {
        Alert.alert('Unable to open email', 'Please open Outlook or your email app directly.');
      }
    }
  };

  const load = useCallback(async () => {
    // If the student flips months quickly, only the latest request may update the screen.
    const requestId = ++latestRequest.current;
    setLoading(true);
    setError(null);
    try {
      const start = new Date(year, month, 1).toISOString();
      const end = new Date(year, month + 1, 1).toISOString();
      const monthCacheKey = `calendar.campus.${year}-${String(month + 1).padStart(2, '0')}`;
      const campusFields = 'id,title,start_datetime,end_datetime,poster_url,venue:venues(name),venue_details,status';
      const [scheduleResult, campusResult, upcomingResult] = await Promise.allSettled([
        USE_MOCK ? Promise.resolve(mockEvents(year, month)) : fetchMonthEvents(year, month),
        supabase.from('events')
          .select(campusFields)
          .eq('status', 'active')
          .lt('start_datetime', end)
          .gte('end_datetime', start)
          .order('start_datetime'),
        supabase.from('events')
          .select(campusFields)
          .eq('status', 'active')
          .gte('start_datetime', new Date().toISOString())
          .order('start_datetime')
          .limit(8),
      ]);
      if (requestId !== latestRequest.current) return;
      let loadError: LoadError | null = null;
      if (scheduleResult.status === 'fulfilled') setEvents(scheduleResult.value);
      else {
        setEvents([]);
        loadError = { status: scheduleResult.reason?.status, message: scheduleResult.reason?.message ?? 'Could not load your Outlook schedule.' };
      }
      if (campusResult.status === 'fulfilled') {
        const { data, error: campusError } = campusResult.value;
        if (campusError) {
          const cached = await readPersistentCache<CalendarItem[]>(monthCacheKey);
          setCampusEvents(cached?.data ?? []);
          loadError ??= { message: cached ? 'Showing saved campus events; connect to refresh them.' : 'Campus events could not be loaded. You can still view your Outlook schedule.' };
        } else {
          const monthEvents = mapCampusEventRows(data);
          setCampusEvents(monthEvents);
          await writePersistentCache(monthCacheKey, monthEvents);
        }
      } else {
        const cached = await readPersistentCache<CalendarItem[]>(monthCacheKey);
        setCampusEvents(cached?.data ?? []);
        loadError ??= { message: cached ? 'Showing saved campus events; connect to refresh them.' : campusResult.reason?.message ?? 'Campus events could not be loaded.' };
      }
      if (upcomingResult.status === 'fulfilled' && !upcomingResult.value.error) {
        const upcomingEvents = mapCampusEventRows(upcomingResult.value.data);
        setUpcomingCampusEvents(upcomingEvents);
        await writePersistentCache('calendar.campus.upcoming', upcomingEvents);
      } else {
        const cached = await readPersistentCache<CalendarItem[]>('calendar.campus.upcoming');
        setUpcomingCampusEvents(cached?.data ?? []);
        console.warn('Upcoming campus events could not be loaded:', upcomingResult.status === 'rejected' ? upcomingResult.reason?.message : upcomingResult.value.error?.message);
      }
      setError(loadError);
    } catch (err: any) {
      if (requestId !== latestRequest.current) return;
      console.warn('Calendar load failed:', err?.message);
      setError({ status: err?.status, message: err?.message ?? 'Could not load your calendar.' });
    } finally {
      if (requestId === latestRequest.current) setLoading(false);
    }
  }, [year, month]);

  useEffect(() => {
    load();
  }, [load]);

  const shiftPeriod = (delta: number) => {
    const [selectedYear, selectedMonth, selectedDay] = selected.split('-').map(Number);
    const selectedDate = new Date(selectedYear, selectedMonth - 1, selectedDay);
    const nextDate = mode === 'month'
      ? new Date(selectedDate.getFullYear(), selectedDate.getMonth() + delta, Math.min(selectedDate.getDate(), new Date(selectedDate.getFullYear(), selectedDate.getMonth() + delta + 1, 0).getDate()))
      : new Date(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate() + delta * (mode === 'week' ? 7 : 1));
    setSelected(dayKey(nextDate.getFullYear(), nextDate.getMonth(), nextDate.getDate()));
    setCursor({ year: nextDate.getFullYear(), month: nextDate.getMonth() });
  };

  const goToDate = (key: string) => {
    setSelected(key);
    const [nextYear, nextMonth] = key.split('-').map(Number);
    if (nextYear !== year || nextMonth - 1 !== month) setCursor({ year: nextYear, month: nextMonth - 1 });
  };

  const visibleEvents = useMemo<CalendarItem[]>(() => {
    const scheduleEvents: CalendarItem[] = events.map((event) => ({ ...event, source: 'schedule' }));
    if (filter === 'schedule') return scheduleEvents;
    if (filter === 'campus') return campusEvents;
    return [...scheduleEvents, ...campusEvents];
  }, [events, campusEvents, filter]);
  const visibleByDay = useMemo(() => groupByDay(visibleEvents) as Record<string, CalendarItem[]>, [visibleEvents]);
  const weeks = useMemo(() => {
    const cells = monthCells(year, month);
    const rows: (number | null)[][] = [];
    for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
    return rows;
  }, [year, month]);

  const activeKey = selected;
  const activeEvents = activeKey ? visibleByDay[activeKey] ?? [] : [];
  const allCalendarEvents: CalendarItem[] = [
    ...events.map((event) => ({ ...event, source: 'schedule' as const })),
    ...campusEvents,
  ];
  const activeConflicts = findScheduleConflicts(allCalendarEvents, activeKey);
  const needsReconnect = error?.status === 401 || error?.status === 403;

  const statusText = loading
    ? 'Loading…'
    : error
    ? ''
    : USE_MOCK
    ? 'Showing sample events'
    : `${visibleEvents.length} event${visibleEvents.length === 1 ? '' : 's'}${filter === 'schedule' ? ' from Outlook' : filter === 'campus' ? ' from campus' : ' on your calendar'}`;

  const selectedDate = (() => { const [y, m, d] = selected.split('-').map(Number); return new Date(y, m - 1, d); })();
  const weekStart = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate() - selectedDate.getDay());
  const weekKeys = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + index);
    return dayKey(date.getFullYear(), date.getMonth(), date.getDate());
  });
  if (loading && events.length === 0 && campusEvents.length === 0 && upcomingCampusEvents.length === 0) {
    return <ScreenSkeleton variant="calendar" />;
  }
  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.brandBar}>
          <View style={styles.brandLeft}>
            <View><Text style={styles.brandName}>Notifi<Text style={styles.brandAccent}>ED</Text></Text><Text style={styles.brandSubtitle}>Calendar</Text></View>
          </View>
          <View style={styles.brandActions}>
            <TouchableOpacity style={styles.emailButton} onPress={() => void openStudentEmail()} accessibilityRole="button" accessibilityLabel="Open student email">
              <Icon name="mail" size={20} color={colors.primary} />
            </TouchableOpacity>
            <NotificationBell />
            <TouchableOpacity style={styles.profilePlaceholder} onPress={() => navigation.navigate('Profile')} accessibilityRole="button" accessibilityLabel="Open profile">
              <Text style={styles.profileInitials}>{studentInitials}</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.header}>
          <View style={styles.headerCopy}>
            <Text style={styles.title} numberOfLines={1}>{mode === 'month' ? `${MONTHS[month]} ${year}` : weekRangeLabel(selected)}</Text>
          </View>
          <View style={styles.nav}>
            <TouchableOpacity style={[styles.navBtn, styles.hamburgerButton]} onPress={() => setModeMenuOpen((open) => !open)} accessibilityRole="button" accessibilityLabel="Choose calendar view">
              <Text style={styles.navText}>☰</Text><Text style={styles.hamburgerLabel}>{mode}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.navBtn} onPress={() => shiftPeriod(-1)} accessibilityLabel="Previous period">
              <Text style={styles.navText}>‹</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.navBtn} onPress={() => shiftPeriod(1)} accessibilityLabel="Next period">
              <Text style={styles.navText}>›</Text>
            </TouchableOpacity>
          </View>
        </View>

        {modeMenuOpen && <View style={styles.modeMenu}>
          {([['week', 'Week view'], ['month', 'Month view']] as [CalendarMode, string][]).map(([key, label]) => (
            <TouchableOpacity key={key} style={styles.modeMenuItem} onPress={() => { setMode(key); setModeMenuOpen(false); }}>
              <Text style={[styles.modeMenuText, mode === key && styles.modeMenuTextSelected]}>{label}</Text>
              {mode === key ? <Icon name="check" size={14} color={colors.primary} /> : null}
            </TouchableOpacity>
          ))}
        </View>}

        <View style={styles.filterRow}>
          {([['schedule', 'My Schedule'], ['campus', 'Campus Events'], ['all', 'All']] as [CalendarFilter, string][]).map(([key, label]) => (
            <TouchableOpacity key={key} style={[styles.filterButton, filter === key && styles.filterButtonSelected]} onPress={() => setFilter(key)}>
              <Text style={[styles.filterText, filter === key && styles.filterTextSelected]}>{label}</Text>
            </TouchableOpacity>
          ))}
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
                <TouchableOpacity
                  style={styles.linkBtn}
                  onPress={async () => {
                    try {
                      await signOutEverywhere();
                      navigation.reset({ index: 0, routes: [{ name: 'Login' }] });
                    } catch (signOutError) {
                      console.error('Could not end the NotifiED session:', signOutError);
                      Alert.alert('Sign out failed', 'Your NotifiED session could not be ended. Please try again.');
                    }
                  }}
                >
                  <Text style={styles.linkBtnText}>Sign out</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}

        {mode === 'week' && <View style={styles.weekPicker}>
          {weekKeys.map((key) => {
            const day = Number(key.slice(-2));
            const date = new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, day);
            const count = visibleByDay[key]?.length ?? 0;
            return <TouchableOpacity key={key} style={[styles.weekDay, selected === key && styles.weekDaySelected]} onPress={() => goToDate(key)} accessibilityRole="button" accessibilityLabel={`View ${longDate(key)}`}>
              <Text style={[styles.weekDayName, selected === key && styles.weekDayNameSelected]}>{WEEKDAYS[date.getDay()]}</Text>
              <Text style={[styles.weekDayNumber, selected === key && styles.weekDayNumberSelected, key === todayKey && selected !== key && styles.todayWeekDay]}>{day}</Text>
              <View style={[styles.weekEventDot, count > 0 && (visibleByDay[key]?.some((event) => event.source === 'campus') ? styles.weekCampusDot : styles.weekScheduleDot)]} />
            </TouchableOpacity>;
          })}
        </View>}

        {mode === 'week' && <ScheduleConflictNotice conflicts={activeConflicts} />}

        {mode === 'week' && <View style={styles.dayColumns}>
          <View style={styles.timelineColumn}>
            <View style={styles.timelineGrid}>
              {Array.from({ length: 24 }, (_, hour) => <View key={hour} style={styles.hourRow}>
                <Text style={styles.hourLabel}>{hour === 0 ? '12 AM' : hour < 12 ? `${hour} AM` : hour === 12 ? '12 PM' : `${hour - 12} PM`}</Text>
                <View style={styles.hourContent} />
              </View>)}
              {activeEvents.map((event) => {
                const startMinutes = event.isAllDay || event.startDate < activeKey ? 0 : Number(event.startTime.slice(0, 2)) * 60 + Number(event.startTime.slice(3, 5));
                const endMinutes = event.isAllDay || event.endDate > activeKey ? 24 * 60 : Number(event.endTime.slice(0, 2)) * 60 + Number(event.endTime.slice(3, 5));
                const durationMinutes = Math.max(0, endMinutes - startMinutes);
                const eventHeight = Math.max(28, durationMinutes / 60 * 55);
                return <TouchableOpacity key={event.id} onPress={() => event.eventId && navigation.navigate('Events', { eventId: event.eventId })} style={[styles.timelineEvent, { top: startMinutes / 60 * 55, height: eventHeight }, event.source === 'campus' ? styles.timelineCampus : styles.timelineSchedule]}>
                  <Text style={styles.timelineTime}>{formatTime(event.startTime)} - {formatTime(event.endTime)}</Text>
                  <Text numberOfLines={2} style={[styles.timelineTitle, event.source === 'campus' && styles.timelineCampusText]}>{event.subject}</Text>
                  {!!event.location && <Text numberOfLines={1} style={[styles.timelineVenue, event.source === 'campus' && styles.timelineCampusText]}>{event.location}</Text>}
                </TouchableOpacity>;
              })}
            </View>
          </View>
          <View style={styles.dayDivider} />
          <View style={styles.upcomingColumn}>
            <Text style={styles.upcomingHeading}>Upcoming Events</Text>
            {upcomingCampusEvents.length ? upcomingCampusEvents.map((event) => <TouchableOpacity key={event.id} style={styles.upcomingCard} onPress={() => event.eventId && navigation.navigate('Events', { eventId: event.eventId })}>
              {event.posterUrl ? <Image source={{ uri: event.posterUrl }} style={styles.upcomingPoster} resizeMode="cover" /> : <View style={styles.upcomingPosterFallback}><Text style={styles.posterFallbackText}>EVENT</Text></View>}
              <Text style={styles.upcomingTitle} numberOfLines={2}>{event.subject}</Text>
              <Text style={styles.upcomingDate}>{event.startDate === todayKey ? 'Today' : event.startDate.slice(5).replace('-', '/')} · {formatTime(event.startTime)}</Text>
              {!!event.location && <View style={styles.upcomingVenueRow}><Icon name="location" size={11} color={colors.primary} /><Text style={styles.upcomingVenue} numberOfLines={2}>{event.location}</Text></View>}
              <Text style={styles.upcomingLink}>View details ›</Text>
            </TouchableOpacity>) : <Text style={styles.detailEmpty}>No upcoming campus events.</Text>}
          </View>
        </View>}

        {mode === 'month' && <>
        <View style={styles.weekdays}>
          {WEEKDAYS.map((w, i) => (
            <Text key={i} style={styles.weekday}>
              {w}
            </Text>
          ))}
        </View>

        <View style={styles.legend}>
          <View style={styles.legendItem}><View style={[styles.legendDot, styles.legendSchedule]} /><Text style={styles.legendText}>My schedule</Text></View>
          <View style={styles.legendItem}><View style={[styles.legendDot, styles.legendCampus]} /><Text style={styles.legendText}>Campus event</Text></View>
        </View>

        {weeks.map((week, wi) => (
          <View key={wi} style={styles.weekRow}>
            {week.map((day, di) => {
              const key = day === null ? '' : dayKey(year, month, day);
              return (
                <DayCell
                  key={di}
                  day={day}
                  events={day === null ? [] : visibleByDay[key] ?? []}
                  isToday={key === todayKey}
                  isSelected={key !== '' && key === selected}
                  onPress={() => { if (key) { goToDate(key); setMode('week'); } }}
                />
              );
            })}
          </View>
        ))}

        {(
          <View style={styles.detail}>
            <Text style={styles.detailTitle}>{longDate(selected)}</Text>
            {activeEvents.length === 0 ? (
              <Text style={styles.detailEmpty}>No events</Text>
            ) : (
              activeEvents.map((ev) => (
                <TouchableOpacity key={ev.id} style={styles.detailRow} activeOpacity={ev.eventId ? 0.75 : 1} onPress={() => ev.eventId && navigation.navigate('Events', { eventId: ev.eventId })}>
                  <Text style={styles.detailTime}>
                    {ev.isAllDay ? 'All day' : `${formatTime(ev.startTime)} – ${formatTime(ev.endTime)}`}
                  </Text>
                  <Text style={[styles.detailSubject, ev.isCancelled && styles.struck]}>{ev.subject}</Text>
                  {!!ev.location && <Text style={styles.detailMeta}>{ev.location}</Text>}
                  <Text style={styles.sourceBadge}>{ev.source === 'campus' ? 'Campus event · Tap for details' : 'Outlook schedule'}</Text>
                  {ev.tentative && <Text style={styles.detailMeta}>Tentative</Text>}
                </TouchableOpacity>
              ))
            )}
          </View>
        )}
        </>}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scroll: { paddingBottom: 40 },
  brandBar: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
  brandLeft: { flexDirection: 'row', alignItems: 'center' },
  brandName: { color: colors.primary, fontSize: 22, lineHeight: 25, fontWeight: '800' },
  brandAccent: { color: colors.accent },
  brandSubtitle: { color: colors.textMuted, fontSize: 12, lineHeight: 14, fontWeight: '600' },
  brandActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  emailButton: { width: 34, height: 36, alignItems: 'center', justifyContent: 'center' },
  emailGlyph: { color: colors.primary, fontSize: 22, fontWeight: '700' },
  profilePlaceholder: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  profileInitials: { color: colors.onPrimary, fontSize: 12, fontWeight: '800' },
  headerCopy: { flex: 1, minWidth: 0, paddingRight: spacing.sm },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
  },
  title: { color: colors.text, fontSize: 25, fontWeight: '800', letterSpacing: -0.4 },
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
  hamburgerButton: { width: 72, flexDirection: 'row', gap: 5, borderRadius: radius.button, backgroundColor: colors.primaryTint },
  hamburgerLabel: { color: colors.primary, fontSize: 10, fontWeight: '800', textTransform: 'capitalize' },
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
  legend: { flexDirection: 'row', gap: spacing.lg, paddingHorizontal: spacing.xl, paddingTop: spacing.sm, paddingBottom: spacing.xs },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  legendDot: { width: 9, height: 9, borderRadius: 5 },
  legendSchedule: { backgroundColor: colors.accent },
  legendCampus: { backgroundColor: colors.primary },
  legendText: { color: colors.textMuted, fontSize: 11 },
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
  chipCampus: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipTentative: { backgroundColor: 'transparent', borderColor: colors.accent, borderStyle: 'dashed' },
  chipCancelled: { backgroundColor: 'transparent', borderColor: colors.textMuted },
  chipText: { fontSize: 9, fontWeight: '600' },
  chipTextSolid: { color: colors.onAccent },
  chipTextCampus: { color: colors.onPrimary },
  chipTextTentative: { color: colors.accent },
  chipTextCancelled: { color: colors.textMuted, textDecorationLine: 'line-through' },
  more: { color: colors.primary, fontSize: 10, fontWeight: '700', textAlign: 'center' },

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
  linkBtnText: { color: colors.primary, fontWeight: '600', fontSize: 14 },

  detail: { paddingHorizontal: spacing.xl, paddingTop: spacing.xl },
  detailTitle: { color: colors.text, fontSize: 18, fontWeight: '700', marginBottom: spacing.sm },
  detailEmpty: { color: colors.textMuted, fontSize: 14 },
  conflictNotice: { flexDirection: 'row', alignItems: 'flex-start', marginHorizontal: spacing.xl, marginBottom: spacing.md, padding: spacing.md, backgroundColor: colors.accentSoft, borderColor: colors.accent, borderWidth: 1, borderRadius: radius.button },
  conflictIcon: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent, marginRight: spacing.sm, marginTop: 1 },
  conflictIconText: { color: colors.onAccent, fontSize: 13, fontWeight: '900' },
  conflictCopy: { flex: 1 },
  conflictTitle: { color: colors.text, fontSize: 12, fontWeight: '800', marginBottom: 3 },
  conflictText: { color: colors.text, fontSize: 11, lineHeight: 16, marginTop: 2 },
  detailRow: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginBottom: spacing.sm,
  },
  detailTime: { color: colors.primary, fontSize: 12, fontWeight: '700', marginBottom: 2 },
  detailSubject: { color: colors.text, fontSize: 15, fontWeight: '600' },
  detailMeta: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  struck: { textDecorationLine: 'line-through', color: colors.textMuted },
  filterRow: { flexDirection: 'row', marginHorizontal: spacing.xl, marginBottom: spacing.md, padding: 4, borderRadius: radius.card, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  filterButton: { flex: 1, paddingVertical: 9, alignItems: 'center', borderRadius: radius.button - 3 },
  filterButtonSelected: { backgroundColor: colors.primary },
  filterText: { color: colors.textMuted, fontSize: 11, fontWeight: '700' },
  filterTextSelected: { color: colors.onPrimary },
  sourceBadge: { color: colors.textMuted, fontSize: 10, fontWeight: '700', marginTop: spacing.sm },
  modeMenu: { position: 'absolute', top: 116, right: spacing.xl, width: 150, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.button, overflow: 'hidden', zIndex: 30, ...shadow.card },
  modeMenuItem: { minHeight: 39, paddingHorizontal: spacing.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  modeMenuText: { color: colors.text, fontSize: 12, fontWeight: '600' },
  modeMenuTextSelected: { color: colors.primary, fontWeight: '800' },
  modeCheck: { color: colors.primary, fontSize: 14, fontWeight: '900' },
  dayColumns: { flexDirection: 'row', alignItems: 'flex-start', marginHorizontal: spacing.md, paddingBottom: spacing.lg },
  timelineColumn: { width: '56%' },
  dayDivider: { width: 1, backgroundColor: colors.primary, alignSelf: 'stretch', marginHorizontal: spacing.xs },
  upcomingColumn: { flex: 1, minWidth: 0 },
  timelineGrid: { height: 24 * 55, position: 'relative' },
  hourRow: { height: 55, flexDirection: 'row', borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth },
  hourLabel: { width: 42, color: colors.textMuted, fontSize: 9, paddingTop: 4 },
  hourContent: { flex: 1, borderLeftColor: colors.primary, borderLeftWidth: StyleSheet.hairlineWidth },
  timelineEvent: { position: 'absolute', left: 46, right: 2, borderRadius: 6, padding: 5, borderWidth: 1, borderColor: colors.border, zIndex: 2, overflow: 'hidden' },
  timelineCampus: { backgroundColor: colors.primary, borderColor: colors.primary },
  timelineCampusText: { color: colors.onPrimary },
  timelineSchedule: { backgroundColor: colors.accentSoft, borderColor: colors.accent },
  timelineTime: { color: colors.primary, fontSize: 8, fontWeight: '800' },
  timelineTitle: { color: colors.text, fontSize: 9, fontWeight: '700', marginTop: 2 },
  timelineVenue: { color: colors.textMuted, fontSize: 8, marginTop: 2 },
  upcomingHeading: { color: colors.text, fontSize: 12, fontWeight: '800', marginBottom: spacing.xs },
  upcomingCard: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.button, padding: spacing.sm, marginBottom: spacing.sm, ...shadow.card },
  upcomingPoster: { width: '100%', height: 52, borderRadius: 6, backgroundColor: colors.primaryTint },
  upcomingPosterFallback: { width: '100%', height: 52, borderRadius: 6, backgroundColor: colors.primaryTint, alignItems: 'center', justifyContent: 'center' },
  posterFallbackText: { color: colors.primary, fontSize: 9, fontWeight: '900' },
  upcomingTitle: { color: colors.text, fontSize: 11, lineHeight: 14, fontWeight: '800', marginTop: 6 },
  upcomingDate: { color: colors.textMuted, fontSize: 9, marginTop: 4 },
  upcomingVenueRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 3 },
  upcomingVenue: { color: colors.primary, fontSize: 9, fontWeight: '700', flexShrink: 1 },
  upcomingLink: { color: colors.onAccent, textAlign: 'center', backgroundColor: colors.accent, borderRadius: 8, paddingVertical: 6, marginTop: 7, fontSize: 10, fontWeight: '800' },
  weekPicker: { flexDirection: 'row', marginHorizontal: spacing.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.button, padding: 5 },
  weekDay: { flex: 1, alignItems: 'center', paddingVertical: spacing.sm, borderRadius: radius.button - 3 },
  weekDaySelected: { backgroundColor: colors.primary },
  weekDayName: { color: colors.textMuted, fontSize: 9, fontWeight: '700' },
  weekDayNameSelected: { color: colors.onPrimary },
  weekDayNumber: { color: colors.text, fontSize: 14, fontWeight: '800', marginTop: 4 },
  weekDayNumberSelected: { color: colors.onPrimary },
  todayWeekDay: { color: colors.primary },
  weekEventDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: 'transparent', marginTop: 4 },
  weekCampusDot: { backgroundColor: colors.primary },
  weekScheduleDot: { backgroundColor: colors.accent },
});
