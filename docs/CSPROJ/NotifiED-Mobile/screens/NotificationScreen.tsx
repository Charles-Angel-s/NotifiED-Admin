import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getSession } from '../utils/auth';
import { supabase } from '../utils/supabase';
import { colors, radius, shadow, spacing } from '../theme';
import Icon from '../components/Icon';
import ScreenSkeleton from '../components/ScreenSkeleton';
import * as Notifications from 'expo-notifications';
import { isPushNotificationsRegistered, registerPushNotifications, unregisterPushNotifications } from '../utils/pushNotifications';

type NoticeKind = 'event' | 'followed-event' | 'organization' | 'organization-update' | 'event-reminder' | 'registration-deadline' | 'event-change' | 'registration-confirmed';
type Notice = {
  id: string;
  kind: NoticeKind;
  title: string;
  message: string;
  createdAt: string;
  eventId?: string;
  organizationId?: string;
};
type Relation<T> = T | T[] | null;
type EventNoticeRow = {
  id: string;
  title: string;
  start_datetime: string;
  end_datetime: string;
  approved_at: string;
  venue: Relation<{ name: string }>;
  organizers: { organization_id: string; organization_role: string | null; organization: Relation<{ name: string }> }[];
};

const STORAGE_PREFIX = 'notified:notification-read:v1:';
const DISMISSED_PREFIX = 'notified:notification-dismissed:v1:';
const UNREAD_COUNT_PREFIX = 'notified:notification-unread-count:v1:';
const NOTICE_WINDOW_DAYS = 7;
const EVENT_REMINDER_MS = 30 * 60 * 1000;
const DEADLINE_REMINDER_MS = 3 * 24 * 60 * 60 * 1000;

function one<T>(value: Relation<T>): T | null {
  return Array.isArray(value) ? value[0] ?? null : value;
}

function formatDate(value: string) {
  return new Date(value).toLocaleString(undefined, {
    weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  });
}

function relativeDate(value: string) {
  const elapsed = Math.max(0, Date.now() - new Date(value).getTime());
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function notificationIcon(kind: NoticeKind) {
  if (kind === 'organization' || kind === 'organization-update') return 'organizations' as const;
  if (kind === 'event-reminder' || kind === 'registration-deadline' || kind === 'registration-confirmed') return 'calendar' as const;
  return 'event' as const;
}

export default function NotificationScreen() {
  const navigation = useNavigation<any>();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [notices, setNotices] = useState<Notice[]>([]);
  const [readIds, setReadIds] = useState<string[]>([]);
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [studentId, setStudentId] = useState<string | null>(null);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);

  const loadNotifications = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const session = await getSession();
      if (!session?.userId) {
        setStudentId(null);
        setNotices([]);
        setReadIds([]);
        setError('Sign in to see notifications for your account.');
        return;
      }
      setStudentId(session.userId);
      const permission = await Notifications.getPermissionsAsync();
      let registered = false;
      if (permission.status === 'granted') {
        try {
          registered = await isPushNotificationsRegistered(session.userId);
        } catch (pushError) {
          // Push setup is optional: keep the in-app notification center usable
          // if its migration has not been applied or token lookup is offline.
          console.warn('Could not check this device push registration.', pushError);
        }
      }
      setPushEnabled(registered);
      if (registered) {
        void registerPushNotifications(session.userId, false).catch((pushError) => {
          console.warn('Could not refresh this device push token.', pushError);
        });
      }

      const now = new Date();
      const since = new Date(now.getTime() - NOTICE_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();
      const deadlineUntil = new Date(now.getTime() + DEADLINE_REMINDER_MS).toISOString();
      const storageKey = `${STORAGE_PREFIX}${session.userId}`;
      const dismissedStorageKey = `${DISMISSED_PREFIX}${session.userId}`;
      const [storedReadIds, storedDismissedIds, followedResult, recentEventsResult, recentOrganizationsResult, registrationResult, savedResult, eventChangesResult] = await Promise.all([
        AsyncStorage.getItem(storageKey),
        AsyncStorage.getItem(dismissedStorageKey),
        supabase.from('student_followed_organizations').select('organization_id').eq('student_id', session.userId),
        supabase.from('events')
          .select('id,title,start_datetime,end_datetime,approved_at,venue,organizers')
          .eq('status', 'active').gte('approved_at', since).order('approved_at', { ascending: false }).limit(40),
        supabase.from('organizations').select('id,name,approved_at,updated_at').eq('status', 'active').gte('approved_at', since).order('approved_at', { ascending: false }).limit(30),
        supabase.from('event_registration').select('event_id,registered_at').eq('student_id', session.userId).eq('status', 'registered'),
        supabase.from('student_saved_events').select('event_id').eq('student_id', session.userId),
        supabase.rpc('my_event_change_notices'),
      ]);

      const failures = [followedResult.error, recentEventsResult.error, recentOrganizationsResult.error, registrationResult.error, savedResult.error].filter(Boolean);
      if (failures.length) throw failures[0];
      if (eventChangesResult.error && eventChangesResult.error.code !== 'PGRST202') {
        console.warn('Could not load event change notifications.', eventChangesResult.error);
        setError('Some event change notifications could not be loaded.');
      }

      let previouslyRead: string[] = [];
      try {
        const parsed = storedReadIds ? JSON.parse(storedReadIds) : [];
        if (Array.isArray(parsed)) previouslyRead = parsed.filter((id): id is string => typeof id === 'string');
      } catch {
        previouslyRead = [];
      }
      let previouslyDismissed: string[] = [];
      try {
        const parsed = storedDismissedIds ? JSON.parse(storedDismissedIds) : [];
        if (Array.isArray(parsed)) previouslyDismissed = parsed.filter((id): id is string => typeof id === 'string');
      } catch {
        previouslyDismissed = [];
      }

      const followedIds = new Set((followedResult.data ?? []).map((row: any) => String(row.organization_id)));
      const recentEvents = (recentEventsResult.data ?? []) as unknown as EventNoticeRow[];
      const recentOrganizations = (recentOrganizationsResult.data ?? []) as Array<{ id: string; name: string; approved_at: string; updated_at: string }>;
      const generated: Notice[] = ((eventChangesResult.data ?? []) as Array<{
        id: string; event_id: string; title: string; message: string; changed_at: string;
      }>).map(change => ({
        id: `event-change:${change.id}`,
        kind: 'event-change',
        title: change.title,
        message: change.message,
        createdAt: change.changed_at,
        eventId: change.event_id,
      }));

      for (const event of recentEvents) {
        const hostingOrganizations = (event.organizers ?? []).filter((row) =>
          (row.organization_role ?? 'host') === 'host' && followedIds.has(row.organization_id));
        const followedHost = hostingOrganizations[0];
        const venueName = one(event.venue)?.name;
        if (followedHost) {
          const orgName = one(followedHost.organization)?.name ?? 'An organization you follow';
          generated.push({
            id: `followed-event:${event.id}`,
            kind: 'followed-event',
            title: `${orgName} posted an event`,
            message: `${event.title} · ${formatDate(event.start_datetime)}${venueName ? ` · ${venueName}` : ''}`,
            createdAt: event.approved_at,
            eventId: event.id,
            organizationId: followedHost.organization_id,
          });
        } else {
          generated.push({
            id: `new-event:${event.id}`,
            kind: 'event',
            title: 'New campus event',
            message: `${event.title} · ${formatDate(event.start_datetime)}${venueName ? ` · ${venueName}` : ''}`,
            createdAt: event.approved_at,
            eventId: event.id,
          });
        }
      }

      for (const organization of recentOrganizations) {
        generated.push({
          id: `new-organization:${organization.id}`,
          kind: 'organization',
          title: 'New organization in the directory',
          message: organization.name,
          createdAt: organization.approved_at,
          organizationId: organization.id,
        });
      }

      const followedOrgIds = [...followedIds];
      if (followedOrgIds.length) {
        const { data: followedOrganizations, error: followedOrganizationsError } = await supabase
          .from('organizations').select('id,name,approved_at,updated_at').eq('status', 'active').in('id', followedOrgIds);
        if (followedOrganizationsError) throw followedOrganizationsError;
        for (const organization of (followedOrganizations ?? []) as typeof recentOrganizations) {
          const updatedAt = new Date(organization.updated_at).getTime();
          const approvedAt = new Date(organization.approved_at).getTime();
          if (updatedAt > approvedAt + 60_000 && updatedAt >= new Date(since).getTime()) {
            generated.push({
              id: `organization-update:${organization.id}:${organization.updated_at}`,
              kind: 'organization-update',
              title: 'An organization you follow updated its profile',
              message: organization.name,
              createdAt: organization.updated_at,
              organizationId: organization.id,
            });
          }
        }
      }

      const registrationByEvent = new Map((registrationResult.data ?? []).map(row => [String(row.event_id), String(row.registered_at)]));
      const registeredIds = [...registrationByEvent.keys()];
      if (registeredIds.length) {
        const { data: registeredEvents, error: registeredEventsError } = await supabase.from('events')
          .select('id,title,start_datetime,venue').eq('status', 'active').in('id', registeredIds);
        if (registeredEventsError) throw registeredEventsError;
        for (const event of (registeredEvents ?? []) as Array<{ id: string; title: string; start_datetime: string; venue: Relation<{ name: string }> }>) {
          const registeredAt = registrationByEvent.get(event.id);
          if (registeredAt && Date.parse(registeredAt) >= Date.parse(since)) {
            generated.push({
              id: `registration-confirmed:${event.id}:${registeredAt}`,
              kind: 'registration-confirmed',
              title: 'Registration confirmed',
              message: `You are registered for ${event.title}.`,
              createdAt: registeredAt,
              eventId: event.id,
            });
          }
          const start = Date.parse(event.start_datetime);
          if (start <= now.getTime() || start > now.getTime() + EVENT_REMINDER_MS) continue;
          generated.push({
            id: `event-starting:${event.id}:${event.start_datetime}`,
            kind: 'event-reminder',
            title: 'Your event starts soon',
            message: `${event.title} · ${formatDate(event.start_datetime)}${one(event.venue)?.name ? ` · ${one(event.venue)?.name}` : ''}`,
            createdAt: new Date(start - EVENT_REMINDER_MS).toISOString(),
            eventId: event.id,
          });
        }
      }

      const savedIds = (savedResult.data ?? []).map(row => String(row.event_id)).filter(id => !registrationByEvent.has(id));
      if (savedIds.length) {
        const { data: savedEvents, error: savedEventsError } = await supabase.from('events')
          .select('id,title,registration_deadline').eq('status', 'active').eq('registration_required', true).in('id', savedIds)
          .gt('registration_deadline', now.toISOString()).lte('registration_deadline', deadlineUntil);
        if (savedEventsError) throw savedEventsError;
        for (const event of (savedEvents ?? []) as Array<{ id: string; title: string; registration_deadline: string }>) {
          generated.push({
            id: `registration-deadline:${event.id}:${event.registration_deadline}`,
            kind: 'registration-deadline',
            title: 'Registration closes soon for a saved event',
            message: `${event.title} · deadline ${formatDate(event.registration_deadline)}`,
            createdAt: new Date(Date.parse(event.registration_deadline) - DEADLINE_REMINDER_MS).toISOString(),
            eventId: event.id,
          });
        }
      }

      generated.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      setDismissedIds(previouslyDismissed);
      setNotices(generated.filter((notice) => !previouslyDismissed.includes(notice.id)));
      setReadIds(previouslyRead);
    } catch (loadError) {
      console.warn('Could not load notifications.', loadError);
      setError('Notifications could not be loaded. Check your connection and try again.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void loadNotifications();
  }, [loadNotifications]));

  const unreadCount = useMemo(() => notices.filter((notice) => !readIds.includes(notice.id)).length, [notices, readIds]);

  useEffect(() => {
    if (!studentId) return;
    void AsyncStorage.setItem(`${UNREAD_COUNT_PREFIX}${studentId}`, String(unreadCount))
      .catch((storageError) => console.warn('Could not save notification badge count.', storageError));
  }, [studentId, unreadCount]);

  const saveReadIds = async (next: string[]) => {
    setReadIds(next);
    const session = await getSession();
    if (session?.userId) {
      try { await AsyncStorage.setItem(`${STORAGE_PREFIX}${session.userId}`, JSON.stringify(next)); }
      catch (storageError) { console.warn('Could not save notification read state.', storageError); }
    }
  };

  const markRead = async (id: string) => {
    if (!readIds.includes(id)) await saveReadIds([...readIds, id]);
  };

  const markAllRead = () => { void saveReadIds([...new Set([...readIds, ...notices.map((notice) => notice.id)])]); };

  const deleteNotice = async (id: string) => {
    const next = [...new Set([...dismissedIds, id])];
    setDismissedIds(next);
    setNotices((current) => current.filter((notice) => notice.id !== id));
    const session = await getSession();
    if (!session?.userId) return;
    try { await AsyncStorage.setItem(`${DISMISSED_PREFIX}${session.userId}`, JSON.stringify(next)); }
    catch (storageError) { console.warn('Could not save deleted notification.', storageError); }
  };

  const updatePushPreference = async () => {
    if (!studentId || pushBusy) return;
    setPushBusy(true);
    try {
      if (pushEnabled) {
        await unregisterPushNotifications(studentId);
        setPushEnabled(false);
      } else {
        const result = await registerPushNotifications(studentId, true);
        setPushEnabled(result === 'enabled');
        if (result === 'permission-denied') {
          Alert.alert('Notifications are off', 'Allow notifications for NotifiED in your phone settings to receive campus alerts.');
        }
      }
    } catch (pushError) {
      console.warn('Could not update push notification settings.', pushError);
      Alert.alert('Could not update notifications', 'Please check your connection and try again.');
    } finally {
      setPushBusy(false);
    }
  };

  const openNotice = async (notice: Notice) => {
    await markRead(notice.id);
    if (notice.eventId) navigation.navigate('Dashboard', { screen: 'Events', params: { eventId: notice.eventId } });
    else if (notice.organizationId) navigation.navigate('Dashboard', { screen: 'Organizations', params: { organizationId: notice.organizationId } });
  };

  if (loading && notices.length === 0) return <ScreenSkeleton variant="notifications" />;

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <View style={styles.header}>
            <View>
              <Text style={styles.headerTitle}>Notifications</Text>
              <Text style={styles.headerSubtitle}>{unreadCount ? `${unreadCount} unread` : 'You’re all caught up'}</Text>
            </View>
            <TouchableOpacity onPress={() => navigation.goBack()} style={styles.closeButton} accessibilityRole="button">
              <Text style={styles.closeText}>Back</Text>
            </TouchableOpacity>
      </View>
      <View style={styles.pushBanner}>
        <View style={styles.pushCopy}>
          <Text style={styles.pushTitle}>{pushEnabled ? 'Push alerts are on' : 'Get campus alerts'}</Text>
          <Text style={styles.pushMessage}>{pushEnabled
            ? 'This device can receive event and organization updates.'
            : 'Receive alerts for new campus events, followed organizations, and upcoming registrations.'}</Text>
        </View>
        <TouchableOpacity
          onPress={() => void updatePushPreference()}
          disabled={!studentId || pushBusy}
          style={[styles.pushButton, (!studentId || pushBusy) && styles.pushButtonDisabled]}
          accessibilityRole="button"
        >
          <Text style={styles.pushButtonText}>{pushBusy ? 'Please wait' : pushEnabled ? 'Turn off' : 'Enable'}</Text>
        </TouchableOpacity>
      </View>
      {notices.length > 0 ? (
            <View style={styles.actionsRow}>
              <Text style={styles.feedLabel}>RECENT ACTIVITY</Text>
              {unreadCount > 0 ? <TouchableOpacity onPress={markAllRead}><Text style={styles.actionText}>Mark all read</Text></TouchableOpacity> : null}
            </View>
      ) : null}
      <ScrollView
            contentContainerStyle={styles.listContent}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadNotifications(true)} tintColor={colors.primary} />}
      >
            {error ? (
              <View style={styles.emptyState}>
                <Text style={styles.emptyTitle}>Can’t load notifications</Text>
                <Text style={styles.emptyMessage}>{error}</Text>
                <TouchableOpacity style={styles.retryButton} onPress={() => void loadNotifications(true)}><Text style={styles.retryText}>Try again</Text></TouchableOpacity>
              </View>
            ) : null}
            {!loading && !error && notices.length === 0 ? (
              <View style={styles.emptyState}>
                <View style={styles.emptyIcon}><Icon name="bell" size={23} color={colors.primary} /></View>
                <Text style={styles.emptyTitle}>No new notifications</Text>
                <Text style={styles.emptyMessage}>New campus events, updates from organizations you follow, and registration reminders will show up here.</Text>
              </View>
            ) : null}
            {notices.map((notice) => {
              const unread = !readIds.includes(notice.id);
              return (
                <Pressable key={notice.id} onPress={() => void openNotice(notice)} style={({ pressed }) => [styles.noticeCard, unread && styles.noticeUnread, pressed && styles.noticePressed]}>
                  <View style={[styles.noticeIcon, notice.kind === 'event-reminder' ? styles.reminderIcon : notice.kind === 'organization' ? styles.orgIcon : styles.eventIcon]}>
                    <Icon name={notificationIcon(notice.kind)} size={17} color={colors.primary} />
                  </View>
                  <View style={styles.noticeCopy}>
                    <View style={styles.noticeTitleRow}>
                      <Text style={styles.noticeTitle} numberOfLines={2}>{notice.title}</Text>
                      {unread ? <View style={styles.unreadDot} /> : null}
                    </View>
                    <Text style={styles.noticeMessage} numberOfLines={3}>{notice.message}</Text>
                    <Text style={styles.noticeTime}>{relativeDate(notice.createdAt)}</Text>
                    <TouchableOpacity
                      onPress={(event) => { event.stopPropagation(); void deleteNotice(notice.id); }}
                      style={styles.deleteButton}
                      accessibilityRole="button"
                      accessibilityLabel={`Delete notification: ${notice.title}`}
                    >
                      <Text style={styles.deleteGlyph}>Delete</Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={styles.chevron}>›</Text>
                </Pressable>
              );
            })}
            <Text style={styles.refreshNote}>Pull down to check for updates.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: { minHeight: 68, paddingHorizontal: spacing.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
  headerTitle: { color: colors.text, fontSize: 21, fontWeight: '800' },
  headerSubtitle: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  pushBanner: { marginHorizontal: spacing.lg, marginTop: spacing.md, padding: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderRadius: radius.button, backgroundColor: colors.primaryTint },
  pushCopy: { flex: 1, gap: 4 },
  pushTitle: { color: colors.primary, fontSize: 13, fontWeight: '800' },
  pushMessage: { color: colors.textMuted, fontSize: 11, lineHeight: 16 },
  pushButton: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, backgroundColor: colors.primary, borderRadius: radius.pill },
  pushButtonDisabled: { opacity: 0.55 },
  pushButtonText: { color: colors.onPrimary, fontSize: 12, fontWeight: '800' },
  closeButton: { paddingVertical: spacing.sm, paddingLeft: spacing.md },
  closeText: { color: colors.primary, fontSize: 14, fontWeight: '700' },
  actionsRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.sm },
  feedLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '800', letterSpacing: 1.1 },
  actionText: { color: colors.primary, fontSize: 12, fontWeight: '700' },
  listContent: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl },
  loader: { marginTop: 50 },
  noticeCard: { flexDirection: 'row', alignItems: 'flex-start', padding: spacing.md, marginTop: spacing.sm, borderRadius: radius.button, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, ...shadow.card },
  noticeUnread: { backgroundColor: colors.primaryTint, borderColor: '#C9D9EC' },
  noticePressed: { opacity: 0.78 },
  deleteButton: { alignSelf: 'flex-end', paddingHorizontal: spacing.md, paddingVertical: spacing.xs, marginTop: spacing.xs },
  deleteGlyph: { color: colors.danger, fontSize: 11, fontWeight: '700' },
  noticeIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginRight: spacing.md },
  eventIcon: { backgroundColor: colors.accentSoft },
  orgIcon: { backgroundColor: colors.primaryTint },
  reminderIcon: { backgroundColor: colors.successTint },
  noticeCopy: { flex: 1 },
  noticeTitleRow: { flexDirection: 'row', alignItems: 'flex-start' },
  noticeTitle: { flex: 1, color: colors.text, fontSize: 14, lineHeight: 19, fontWeight: '800' },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary, marginTop: 5, marginLeft: spacing.sm },
  noticeMessage: { color: colors.textMuted, fontSize: 12, lineHeight: 17, marginTop: 4 },
  noticeTime: { color: colors.textMuted, fontSize: 10, marginTop: 7 },
  chevron: { color: colors.primary, fontSize: 25, lineHeight: 27, marginLeft: spacing.xs },
  emptyState: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xl, paddingVertical: 52 },
  emptyIcon: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.primaryTint, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.md },
  emptyTitle: { color: colors.text, fontSize: 16, fontWeight: '800', textAlign: 'center' },
  emptyMessage: { color: colors.textMuted, fontSize: 13, lineHeight: 19, textAlign: 'center', marginTop: spacing.sm },
  retryButton: { marginTop: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.pill, backgroundColor: colors.primary },
  retryText: { color: colors.onPrimary, fontSize: 12, fontWeight: '700' },
  refreshNote: { color: colors.textMuted, fontSize: 10, textAlign: 'center', marginTop: spacing.lg },
});
