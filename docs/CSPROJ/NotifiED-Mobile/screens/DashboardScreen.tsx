import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { clearSession, getSession } from '../utils/auth';
import { supabase } from '../utils/supabase';
import { fetchMonthEvents } from '../utils/graph';
import { CalEvent, formatTime } from '../utils/calendar';
import { colors, radius, shadow, spacing } from '../theme';

type Relation<T> = T | T[] | null;
type EventOrganization = {
  organization_id: string;
  organization_role: string | null;
  organization: Relation<{ name: string }>;
};
type DashboardEvent = {
  id: string;
  title: string;
  description: string | null;
  event_type: 'organization' | 'general';
  host_name: string | null;
  start_datetime: string;
  end_datetime: string;
  poster_url: string | null;
  venue: Relation<{ name: string }>;
  venue_details: string | null;
  category: Relation<{ name: string }>;
  organizers: EventOrganization[];
};
type Organization = { id: string; name: string; logo_url: string | null; category: Relation<{ name: string }> };
type Announcement = { id: string; title: string; content: string | null; created_at: string };

function one<T>(value: Relation<T>): T | null {
  return Array.isArray(value) ? value[0] ?? null : value;
}

function eventHost(event: DashboardEvent) {
  if (event.event_type === 'general') return event.host_name || 'Campus event';
  const names = (event.organizers ?? [])
    .filter((item) => (item.organization_role ?? 'host') === 'host')
    .map((item) => one(item.organization)?.name)
    .filter((name): name is string => Boolean(name));
  return names.join(', ') || 'Student organization event';
}

function dateLabel(value: string) {
  return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function timeLabel(event: DashboardEvent) {
  return new Date(event.start_datetime).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

function venueLabel(event: DashboardEvent) {
  return [one(event.venue)?.name, event.venue_details].filter(Boolean).join(' · ') || 'Venue TBA';
}

function scheduleDateLabel(value: string) {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

export default function DashboardScreen() {
  const navigation = useNavigation<any>();
  const [events, setEvents] = useState<DashboardEvent[]>([]);
  const [schedule, setSchedule] = useState<CalEvent[]>([]);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [studentName, setStudentName] = useState('Student');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadMessages, setLoadMessages] = useState<string[]>([]);

  const loadData = useCallback(async () => {
    const now = new Date();
    const session = await getSession();
    const eventFields = 'id,event_type,host_name,title,description,start_datetime,end_datetime,poster_url,venue:venues(name),venue_details,category:event_categories(name),organizers:event_organizers(organization_id,organization_role,organization:organizations(name))';
    const settled = await Promise.allSettled([
      supabase.from('events').select(eventFields).eq('status', 'active').gte('end_datetime', now.toISOString()).order('start_datetime').limit(12),
      supabase.from('organizations').select('id,name,logo_url,category:organization_categories(name)').eq('status', 'active').order('name').limit(8),
      supabase.from('announcement').select('announcement_id,title,content,created_at').order('created_at', { ascending: false }).limit(3),
      fetchMonthEvents(now.getFullYear(), now.getMonth()),
      session?.email
        ? supabase.from('student').select('name').eq('ms_account_id', session.email).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);

    const messages: string[] = [];
    const [eventResult, orgResult, announcementResult, scheduleResult, studentResult] = settled;

    if (eventResult.status === 'fulfilled' && !eventResult.value.error) {
      setEvents((eventResult.value.data ?? []) as unknown as DashboardEvent[]);
    } else {
      setEvents([]);
      messages.push('Campus events could not be loaded. Pull down to try again.');
    }

    if (orgResult.status === 'fulfilled' && !orgResult.value.error) {
      setOrganizations((orgResult.value.data ?? []) as unknown as Organization[]);
    } else {
      setOrganizations([]);
      messages.push('Organizations could not be loaded.');
    }

    if (announcementResult.status === 'fulfilled' && !announcementResult.value.error) {
      setAnnouncements((announcementResult.value.data ?? []).map((item: any) => ({ ...item, id: item.announcement_id })) as Announcement[]);
    } else {
      // Announcements are supplementary to the main dashboard sections.
      setAnnouncements([]);
    }

    if (scheduleResult.status === 'fulfilled') {
      const today = new Date().toISOString().slice(0, 10);
      setSchedule(scheduleResult.value
        .filter((item) => !item.isCancelled && item.endDate >= today)
        .sort((a, b) => `${a.startDate}T${a.startTime}`.localeCompare(`${b.startDate}T${b.startTime}`))
        .slice(0, 3));
    } else {
      setSchedule([]);
      messages.push('Your Outlook schedule could not be loaded. Open Calendar to reconnect or refresh it.');
    }

    if (studentResult.status === 'fulfilled' && studentResult.value.data?.name) {
      setStudentName(String(studentResult.value.data.name).trim().split(/\s+/)[0] || 'Student');
    }

    setLoadMessages(messages);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const onRefresh = () => {
    setRefreshing(true);
    void loadData();
  };

  const featuredEvent = events[0];
  const upcomingEvents = useMemo(() => events.slice(0, 3), [events]);

  const openEvent = (event: DashboardEvent) => navigation.navigate('Events', { eventId: event.id });
  const openCalendar = () => navigation.navigate('Calendar');
  const openEvents = () => navigation.navigate('Events');
  const openOrganizations = () => navigation.navigate('Organizations');
  const openProfile = () => navigation.navigate('Profile');
  const handleLogout = async () => {
    await clearSession();
    navigation.reset({ index: 0, routes: [{ name: 'Login' }] });
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.centered} edges={['top']}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>Loading your campus dashboard…</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
      >
        <View style={styles.topBar}>
          <View style={styles.brandRow}>
            <View style={styles.brandMark}><Text style={styles.brandMarkText}>N</Text></View>
            <Text style={styles.brand}>Notifi<Text style={styles.brandAccent}>ED</Text></Text>
          </View>
          <TouchableOpacity style={styles.profileButton} onPress={openProfile} accessibilityLabel="Open profile">
            <Text style={styles.profileGlyph}>{studentName.slice(0, 1).toUpperCase()}</Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.greeting}>Good morning, {studentName}! <Text style={styles.wave}>👋</Text></Text>
        <Text style={styles.subtitle}>Here’s what’s happening on campus today.</Text>

        {loadMessages.map((message) => <Text key={message} style={styles.inlineNotice}>{message}</Text>)}

        <View style={styles.sectionHeading}>
          <View style={styles.sectionIconGold}><Text style={styles.sectionIconText}>!</Text></View>
          <Text style={styles.sectionTitle}>Important Events</Text>
          <TouchableOpacity onPress={openEvents} style={styles.seeAllButton}><Text style={styles.seeAll}>See all ›</Text></TouchableOpacity>
        </View>

        {featuredEvent ? (
          <TouchableOpacity style={styles.featureCard} onPress={() => openEvent(featuredEvent)} activeOpacity={0.85}>
            <View style={styles.featureCopy}>
              <View style={styles.importantBadge}><Text style={styles.importantBadgeText}>UP NEXT</Text></View>
              <Text style={styles.featureTitle} numberOfLines={2}>{featuredEvent.title}</Text>
              <Text style={styles.featureHost} numberOfLines={1}>{dateLabel(featuredEvent.start_datetime)}  ·  {eventHost(featuredEvent)}</Text>
              {featuredEvent.description ? <Text style={styles.featureDescription} numberOfLines={3}>{featuredEvent.description}</Text> : null}
              <Text style={styles.viewDetails}>View details ›</Text>
            </View>
            {featuredEvent.poster_url ? (
              <Image source={{ uri: featuredEvent.poster_url }} style={styles.featureImage} resizeMode="cover" />
            ) : (
              <View style={[styles.featureImage, styles.posterFallback]}><Text style={styles.posterFallbackText}>EVENT</Text></View>
            )}
          </TouchableOpacity>
        ) : (
          <View style={styles.emptyFeature}><Text style={styles.emptyText}>No upcoming campus events yet.</Text></View>
        )}

        <View style={styles.previewRow}>
          <View style={styles.previewColumn}>
            <TouchableOpacity style={styles.previewHeading} onPress={openEvents}>
              <Text style={styles.previewIcon}>▦</Text><Text style={styles.previewTitle}>Upcoming Events</Text>
            </TouchableOpacity>
            <View style={styles.previewCard}>
              {upcomingEvents.length ? upcomingEvents.map((event) => (
                <TouchableOpacity key={event.id} style={styles.compactEvent} onPress={() => openEvent(event)}>
                  <View style={styles.eventDateBox}><Text style={styles.eventTime}>{timeLabel(event)}</Text><Text style={styles.eventDate}>{dateLabel(event.start_datetime)}</Text></View>
                  <View style={styles.compactCopy}>
                    <Text style={styles.compactEventTitle} numberOfLines={2}>{event.title}</Text>
                    <Text style={styles.compactEventPlace} numberOfLines={1}>⌖ {venueLabel(event)}</Text>
                  </View>
                </TouchableOpacity>
              )) : <Text style={styles.emptyText}>No upcoming events yet.</Text>}
              <TouchableOpacity onPress={openEvents} style={styles.cardFooterLink}><Text style={styles.seeAll}>See all events ›</Text></TouchableOpacity>
            </View>
          </View>

          <View style={styles.previewColumn}>
            <TouchableOpacity style={styles.previewHeading} onPress={openCalendar}>
              <Text style={styles.previewIcon}>▦</Text><Text style={styles.previewTitle}>My Schedule</Text>
            </TouchableOpacity>
            <View style={styles.previewCard}>
              {schedule.length ? schedule.map((item) => (
                <View key={item.id} style={styles.scheduleItem}>
                  <View style={styles.timelineDot} />
                  <View style={styles.scheduleCopy}>
                    <Text style={styles.scheduleDate}>{scheduleDateLabel(item.startDate)}</Text>
                    <Text style={styles.scheduleTime}>{item.isAllDay ? 'All day' : `${formatTime(item.startTime)} – ${formatTime(item.endTime)}`}</Text>
                    <Text style={styles.scheduleEvent} numberOfLines={1}>{item.subject}</Text>
                    {item.location ? <Text style={styles.compactEventPlace} numberOfLines={1}>{item.location}</Text> : null}
                  </View>
                </View>
              )) : <Text style={styles.emptyText}>No upcoming calendar items.</Text>}
              <TouchableOpacity onPress={openCalendar} style={styles.cardFooterLink}><Text style={styles.seeAll}>Go to calendar ›</Text></TouchableOpacity>
            </View>
          </View>
        </View>

        <View style={styles.sectionHeading}>
          <View style={styles.sectionIconBlue}><Text style={styles.sectionIconText}>✣</Text></View>
          <Text style={styles.sectionTitle}>Explore Organizations</Text>
          <TouchableOpacity onPress={openOrganizations} style={styles.seeAllButton}><Text style={styles.seeAll}>See all ›</Text></TouchableOpacity>
        </View>
        {organizations.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.orgList}>
            {organizations.slice(0, 8).map((org) => (
              <TouchableOpacity key={org.id} style={styles.orgCard} onPress={openOrganizations} activeOpacity={0.82}>
                {org.logo_url ? <Image source={{ uri: org.logo_url }} style={styles.orgLogo} resizeMode="cover" /> : <View style={styles.orgLogoFallback}><Text style={styles.orgInitial}>{org.name.slice(0, 1).toUpperCase()}</Text></View>}
                <Text style={styles.orgName} numberOfLines={2}>{org.name}</Text>
                <Text style={styles.orgCategory} numberOfLines={1}>{one(org.category)?.name ?? 'Campus organization'}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        ) : (
          <View style={styles.emptyFeature}><Text style={styles.emptyText}>No organizations to show yet.</Text></View>
        )}

        {announcements.length > 0 ? (
          <>
            <View style={styles.sectionHeading}>
              <View style={styles.sectionIconBlue}><Text style={styles.sectionIconText}>i</Text></View>
              <Text style={styles.sectionTitle}>Announcements</Text>
            </View>
            <View style={styles.announcementCard}>
              {announcements.map((announcement) => (
                <View key={announcement.id} style={styles.announcementRow}>
                  <Text style={styles.announcementTitle}>{announcement.title}</Text>
                  {announcement.content ? <Text style={styles.announcementText} numberOfLines={2}>{announcement.content}</Text> : null}
                </View>
              ))}
            </View>
          </>
        ) : null}

        <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
          <Text style={styles.logoutText}>Log out</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  loadingText: { color: colors.textMuted, marginTop: spacing.md, fontSize: 13 },
  scrollContent: { paddingHorizontal: 16, paddingTop: spacing.sm, paddingBottom: spacing.xl },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.lg },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  brandMark: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  brandMarkText: { color: colors.onPrimary, fontSize: 18, fontWeight: '800' },
  brand: { color: colors.primary, fontSize: 22, fontWeight: '800', letterSpacing: -0.5 },
  brandAccent: { color: colors.accent },
  profileButton: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primaryTint, borderWidth: 1, borderColor: colors.border, justifyContent: 'center', alignItems: 'center' },
  profileGlyph: { color: colors.primary, fontSize: 16, fontWeight: '800' },
  greeting: { color: colors.text, fontSize: 20, fontWeight: '800', marginBottom: 3 },
  wave: { fontSize: 19 },
  subtitle: { color: colors.textMuted, fontSize: 13, marginBottom: spacing.lg },
  inlineNotice: { color: colors.danger, backgroundColor: '#FDECEA', borderRadius: radius.button, padding: spacing.sm, marginBottom: spacing.sm, fontSize: 12 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.md, marginBottom: spacing.sm },
  sectionIconGold: { width: 25, height: 25, borderRadius: 8, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', marginRight: spacing.sm },
  sectionIconBlue: { width: 25, height: 25, borderRadius: 8, backgroundColor: colors.primaryTint, alignItems: 'center', justifyContent: 'center', marginRight: spacing.sm },
  sectionIconText: { color: colors.primary, fontSize: 15, fontWeight: '900' },
  sectionTitle: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '800' },
  seeAllButton: { paddingVertical: 5, paddingLeft: 8 },
  seeAll: { color: colors.primary, fontWeight: '700', fontSize: 11 },
  featureCard: { flexDirection: 'row', alignItems: 'stretch', minHeight: 148, padding: spacing.md, backgroundColor: colors.surface, borderColor: colors.primary, borderWidth: 1, borderRadius: 19, marginBottom: spacing.md, ...shadow.card },
  featureCopy: { flex: 1, paddingRight: spacing.sm, justifyContent: 'center' },
  importantBadge: { alignSelf: 'flex-start', backgroundColor: colors.accent, borderRadius: 4, paddingHorizontal: 7, paddingVertical: 3, marginBottom: 5 },
  importantBadgeText: { color: colors.text, fontSize: 9, fontWeight: '900', letterSpacing: 0.4 },
  featureTitle: { color: colors.text, fontSize: 15, fontWeight: '900', marginBottom: 3 },
  featureHost: { color: colors.primary, fontSize: 10, fontWeight: '600', marginBottom: 6 },
  featureDescription: { color: colors.textMuted, fontSize: 10, lineHeight: 14 },
  viewDetails: { color: '#8A6500', fontSize: 11, fontWeight: '800', marginTop: 8 },
  featureImage: { width: 84, minHeight: 112, borderRadius: 11, backgroundColor: colors.primaryTint },
  posterFallback: { alignItems: 'center', justifyContent: 'center' },
  posterFallbackText: { color: colors.primary, fontSize: 10, fontWeight: '900' },
  emptyFeature: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 16, padding: spacing.lg, alignItems: 'center', marginBottom: spacing.md },
  emptyText: { color: colors.textMuted, fontSize: 11, textAlign: 'center', lineHeight: 16 },
  previewRow: { flexDirection: 'row', gap: 9, marginTop: 3 },
  previewColumn: { flex: 1, minWidth: 0 },
  previewHeading: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.xs, minHeight: 27 },
  previewIcon: { color: colors.primary, fontSize: 17, fontWeight: '800', marginRight: 5 },
  previewTitle: { color: colors.text, fontSize: 12, fontWeight: '800', flexShrink: 1 },
  previewCard: { backgroundColor: colors.surface, borderColor: colors.primary, borderWidth: 1, borderRadius: 16, padding: 9, minHeight: 190, ...shadow.card },
  compactEvent: { flexDirection: 'row', alignItems: 'center', marginBottom: 9 },
  eventDateBox: { width: 42, minHeight: 42, padding: 4, borderColor: '#B78A1D', borderWidth: 1, borderRadius: 8, alignItems: 'center', justifyContent: 'center', marginRight: 7 },
  eventTime: { color: colors.text, fontSize: 9, fontWeight: '800', textAlign: 'center' },
  eventDate: { color: colors.textMuted, fontSize: 8, textAlign: 'center', marginTop: 2 },
  compactCopy: { flex: 1, minWidth: 0 },
  compactEventTitle: { color: colors.text, fontSize: 10, lineHeight: 13, fontWeight: '700' },
  compactEventPlace: { color: colors.textMuted, fontSize: 8, marginTop: 3 },
  cardFooterLink: { marginTop: 'auto', paddingTop: spacing.sm },
  scheduleItem: { flexDirection: 'row', minHeight: 49 },
  timelineDot: { width: 8, height: 8, borderRadius: 4, marginTop: 5, marginRight: 8, backgroundColor: colors.primaryTint, borderWidth: 1, borderColor: colors.primary },
  scheduleCopy: { flex: 1, paddingBottom: spacing.xs },
  scheduleDate: { color: colors.primary, fontSize: 9, fontWeight: '800' },
  scheduleTime: { color: colors.text, fontSize: 9, marginTop: 3 },
  scheduleEvent: { color: colors.textMuted, fontSize: 9, marginTop: 2 },
  orgList: { paddingVertical: 2, paddingRight: 4, gap: 9 },
  orgCard: { width: 112, minHeight: 128, backgroundColor: colors.surface, borderColor: colors.primary, borderWidth: 1, borderRadius: 13, padding: 9, alignItems: 'center', justifyContent: 'flex-start' },
  orgLogo: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.primaryTint, marginBottom: 7 },
  orgLogoFallback: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.primaryTint, alignItems: 'center', justifyContent: 'center', marginBottom: 7 },
  orgInitial: { color: colors.primary, fontSize: 20, fontWeight: '900' },
  orgName: { color: colors.text, fontSize: 10, fontWeight: '700', textAlign: 'center', minHeight: 28 },
  orgCategory: { color: '#8A6500', fontSize: 8, marginTop: 5, textAlign: 'center' },
  announcementCard: { backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing.md, borderWidth: 1, borderColor: colors.border },
  announcementRow: { paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  announcementTitle: { color: colors.text, fontSize: 12, fontWeight: '700' },
  announcementText: { color: colors.textMuted, fontSize: 10, lineHeight: 14, marginTop: 4 },
  logoutButton: { marginTop: spacing.xl, borderWidth: 1, borderColor: colors.border, borderRadius: radius.button, paddingVertical: 12, alignItems: 'center', backgroundColor: colors.surface },
  logoutText: { color: colors.textMuted, fontSize: 13, fontWeight: '700' },
});
