import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { getSession } from '../utils/auth';
import { supabase } from '../utils/supabase';
import { fetchMonthEvents } from '../utils/graph';
import { CalEvent, formatTime } from '../utils/calendar';
import { colors, radius, shadow, spacing, typography } from '../theme';
import Icon from '../components/Icon';
import NotificationBell from '../components/NotificationBell';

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
  const [followedOrganizationIds, setFollowedOrganizationIds] = useState<string[]>([]);
  const [schedule, setSchedule] = useState<CalEvent[]>([]);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [studentName, setStudentName] = useState('Student');
  const [studentInitials, setStudentInitials] = useState('S');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadMessages, setLoadMessages] = useState<string[]>([]);

  const loadData = useCallback(async () => {
    const now = new Date();
    const session = await getSession();
    const eventFields = 'id,event_type,host_name,title,description,start_datetime,end_datetime,poster_url,venue:venues(name),venue_details,category:event_categories(name),organizers:event_organizers(organization_id,organization_role,organization:organizations(name))';
    const settled = await Promise.allSettled([
      supabase.from('events').select(eventFields).eq('status', 'active').gte('end_datetime', now.toISOString()).order('start_datetime').limit(50),
      supabase.from('organizations').select('id,name,logo_url,category:organization_categories(name)').eq('status', 'active').order('name').limit(8),
      supabase.from('announcement').select('announcement_id,title,content,created_at').order('created_at', { ascending: false }).limit(3),
      fetchMonthEvents(now.getFullYear(), now.getMonth()),
      session?.userId
        ? supabase.from('student').select('full_name').eq('id', session.userId).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      session?.userId
        ? supabase.from('student_followed_organizations').select('organization_id').eq('student_id', session.userId)
        : Promise.resolve({ data: [], error: null }),
    ]);

    const messages: string[] = [];
    const [eventResult, orgResult, announcementResult, scheduleResult, studentResult, followedResult] = settled;

    if (eventResult.status === 'fulfilled' && !eventResult.value.error) {
      setEvents((eventResult.value.data ?? []) as unknown as DashboardEvent[]);
    } else {
      setEvents([]);
      messages.push('Campus events could not be loaded. Pull down to try again.');
    }

    if (followedResult.status === 'fulfilled' && !followedResult.value.error) {
      setFollowedOrganizationIds((followedResult.value.data ?? []).map((row: any) => row.organization_id));
    } else {
      setFollowedOrganizationIds([]);
      messages.push('Your followed organizations could not be loaded.');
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

    if (studentResult.status === 'fulfilled' && studentResult.value.data?.full_name) {
      const nameParts = String(studentResult.value.data.full_name).trim().split(/\s+/).filter(Boolean);
      setStudentName(nameParts[0] || 'Student');
      setStudentInitials(nameParts.length
        ? `${nameParts[0][0]}${nameParts.length > 1 ? nameParts[nameParts.length - 1][0] : ''}`.toUpperCase()
        : 'S');
    }

    setLoadMessages(messages);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useFocusEffect(useCallback(() => {
    void loadData();
  }, [loadData]));

  const onRefresh = () => {
    setRefreshing(true);
    void loadData();
  };

  const recommendedEvents = useMemo(() => events.filter((event) =>
    event.organizers?.some((organizer) =>
      (organizer.organization_role ?? 'host') === 'host' && followedOrganizationIds.includes(organizer.organization_id))), [events, followedOrganizationIds]);
  const featuredEvent = recommendedEvents[0];
  const upcomingEvents = useMemo(() => events.slice(0, 3), [events]);

  const openEvent = (event: DashboardEvent) => navigation.navigate('Events', { eventId: event.id });
  const openCalendar = () => navigation.navigate('Calendar');
  const openEvents = () => navigation.navigate('Events');
  const openOrganizations = () => navigation.navigate('Organizations');
  const openProfile = () => navigation.navigate('Profile');
  const openStudentEmail = async () => {
    try {
      await Linking.openURL('ms-outlook://');
    } catch {
      try {
        await Linking.openURL('https://outlook.office.com/mail/');
      } catch {
        Alert.alert('Unable to open email', 'Please open Outlook or your email app directly.');
      }
    }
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
        <View style={styles.brandBar}>
          <View style={styles.brandLeft}>
            <View><Text style={styles.brandName}>Notifi<Text style={styles.brandAccent}>ED</Text></Text><Text style={styles.brandSubtitle}>Campus Hub</Text></View>
          </View>
          <View style={styles.brandActions}>
            <TouchableOpacity style={styles.emailButton} onPress={() => void openStudentEmail()} accessibilityRole="button" accessibilityLabel="Open student email">
              <Icon name="mail" size={20} color={colors.primary} />
            </TouchableOpacity>
            <NotificationBell />
            <TouchableOpacity style={styles.profileButton} onPress={openProfile} accessibilityLabel="Open profile">
              <Text style={styles.profileGlyph}>{studentInitials || 'S'}</Text>
            </TouchableOpacity>
          </View>
        </View>

        <Text style={styles.greeting}>Good morning, {studentName}</Text>
        <Text style={styles.subtitle}>Here’s what’s happening on campus today.</Text>

        {loadMessages.map((message) => <Text key={message} style={styles.inlineNotice}>{message}</Text>)}

        <View style={styles.sectionHeading}>
          <View style={styles.sectionIconGold}><Icon name="sparkle" size={15} color={colors.primary} /></View>
          <Text style={styles.sectionTitle}>Recommended for you</Text>
          <TouchableOpacity onPress={openEvents} style={styles.seeAllButton}><Text style={styles.seeAll}>See all ›</Text></TouchableOpacity>
        </View>

        {featuredEvent ? (
          <TouchableOpacity style={styles.featureCard} onPress={() => openEvent(featuredEvent)} activeOpacity={0.85}>
            <View style={styles.featureCopy}>
              <View style={styles.importantBadge}><Text style={styles.importantBadgeText}>FOR YOU</Text></View>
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
          <View style={styles.emptyFeature}><Text style={styles.emptyText}>{followedOrganizationIds.length ? 'No upcoming events from organizations you follow yet.' : 'Follow organizations in the directory to get event recommendations here.'}</Text></View>
        )}

        <View style={styles.previewRow}>
          <View style={styles.previewColumn}>
            <TouchableOpacity style={styles.previewHeading} onPress={openEvents}>
              <Icon name="event" size={17} color={colors.primary} /><Text style={styles.previewTitle}>Upcoming Events</Text>
            </TouchableOpacity>
            <View style={styles.previewCard}>
              {upcomingEvents.length ? upcomingEvents.map((event) => (
                <TouchableOpacity key={event.id} style={styles.compactEvent} onPress={() => openEvent(event)}>
                  <View style={styles.eventDateBox}><Text style={styles.eventTime}>{timeLabel(event)}</Text><Text style={styles.eventDate}>{dateLabel(event.start_datetime)}</Text></View>
                  <View style={styles.compactCopy}>
                    <Text style={styles.compactEventTitle} numberOfLines={2}>{event.title}</Text>
                    <View style={styles.inlineMeta}><Icon name="location" size={11} color={colors.textMuted} /><Text style={styles.compactEventPlace} numberOfLines={1}>{venueLabel(event)}</Text></View>
                  </View>
                </TouchableOpacity>
              )) : <Text style={styles.emptyText}>No upcoming events yet.</Text>}
              <TouchableOpacity onPress={openEvents} style={styles.cardFooterLink}><Text style={styles.seeAll}>See all events ›</Text></TouchableOpacity>
            </View>
          </View>

          <View style={styles.previewColumn}>
            <TouchableOpacity style={styles.previewHeading} onPress={openCalendar}>
              <Icon name="calendar" size={17} color={colors.primary} /><Text style={styles.previewTitle}>My Schedule</Text>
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
          <View style={styles.sectionIconBlue}><Icon name="organizations" size={15} color={colors.primary} /></View>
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

      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  loadingText: { color: colors.textMuted, marginTop: spacing.md, fontSize: 13 },
  scrollContent: { paddingHorizontal: 20, paddingTop: 0, paddingBottom: spacing.xxl },
  brandBar: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, marginHorizontal: -20, marginBottom: spacing.lg, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
  brandLeft: { flexDirection: 'row', alignItems: 'center' },
  brandName: { color: colors.primary, fontSize: 22, lineHeight: 25, fontWeight: '800' },
  brandAccent: { color: colors.accent },
  brandSubtitle: { color: colors.textMuted, fontSize: 12, lineHeight: 14, fontWeight: '600' },
  brandActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  emailButton: { width: 34, height: 36, alignItems: 'center', justifyContent: 'center' },
  profileButton: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.primary, borderWidth: 1, borderColor: colors.primary, justifyContent: 'center', alignItems: 'center' },
  profileGlyph: { color: colors.onPrimary, fontSize: 12, fontWeight: '800', textAlign: 'center' },
  greeting: { color: colors.text, fontSize: typography.heading, fontWeight: '800', letterSpacing: -0.5, marginBottom: 5 },
  wave: { fontSize: 19 },
  subtitle: { color: colors.textMuted, fontSize: 14, lineHeight: 21, marginBottom: spacing.xl },
  inlineNotice: { color: colors.danger, backgroundColor: colors.dangerTint, borderRadius: radius.button, padding: spacing.md, marginBottom: spacing.sm, fontSize: 12 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.lg, marginBottom: spacing.md },
  sectionIconGold: { width: 30, height: 30, borderRadius: 10, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center', marginRight: spacing.sm },
  sectionIconBlue: { width: 30, height: 30, borderRadius: 10, backgroundColor: colors.primaryTint, alignItems: 'center', justifyContent: 'center', marginRight: spacing.sm },
  sectionIconText: { color: colors.primary, fontSize: 15, fontWeight: '900' },
  sectionTitle: { flex: 1, color: colors.text, fontSize: typography.section, fontWeight: '800' },
  seeAllButton: { paddingVertical: 5, paddingLeft: 8 },
  seeAll: { color: colors.primary, fontWeight: '700', fontSize: 11 },
  featureCard: { flexDirection: 'row', alignItems: 'stretch', minHeight: 164, padding: spacing.md, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.card, marginBottom: spacing.lg, ...shadow.card },
  featureCopy: { flex: 1, paddingRight: spacing.sm, justifyContent: 'center' },
  importantBadge: { alignSelf: 'flex-start', backgroundColor: colors.accentSoft, borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 4, marginBottom: 7 },
  importantBadgeText: { color: colors.primary, fontSize: 10, fontWeight: '900', letterSpacing: 0.5 },
  featureTitle: { color: colors.text, fontSize: 17, lineHeight: 21, fontWeight: '900', marginBottom: 4 },
  featureHost: { color: colors.primary, fontSize: 12, fontWeight: '700', marginBottom: 7 },
  featureDescription: { color: colors.textMuted, fontSize: 12, lineHeight: 17 },
  viewDetails: { color: colors.primary, fontSize: 12, fontWeight: '800', marginTop: 9 },
  featureImage: { width: 98, minHeight: 124, borderRadius: 14, backgroundColor: colors.primaryTint },
  posterFallback: { alignItems: 'center', justifyContent: 'center' },
  posterFallbackText: { color: colors.primary, fontSize: 10, fontWeight: '900' },
  emptyFeature: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 16, padding: spacing.lg, alignItems: 'center', marginBottom: spacing.md },
  emptyText: { color: colors.textMuted, fontSize: 11, textAlign: 'center', lineHeight: 16 },
  previewRow: { flexDirection: 'row', gap: 12, marginTop: spacing.xs },
  previewColumn: { flex: 1, minWidth: 0 },
  previewHeading: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.xs, minHeight: 27 },
  previewIcon: { color: colors.primary, fontSize: 17, fontWeight: '800', marginRight: 5 },
  previewTitle: { color: colors.text, fontSize: 13, fontWeight: '800', flexShrink: 1, marginLeft: 5 },
  previewCard: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.card, padding: spacing.sm, minHeight: 205, ...shadow.card },
  compactEvent: { flexDirection: 'row', alignItems: 'center', marginBottom: 9 },
  eventDateBox: { width: 44, minHeight: 44, padding: 4, borderColor: colors.accent, borderWidth: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginRight: 8, backgroundColor: colors.accentSoft },
  eventTime: { color: colors.text, fontSize: 10, fontWeight: '800', textAlign: 'center' },
  eventDate: { color: colors.textMuted, fontSize: 9, textAlign: 'center', marginTop: 2 },
  compactCopy: { flex: 1, minWidth: 0 },
  compactEventTitle: { color: colors.text, fontSize: 11, lineHeight: 15, fontWeight: '700' },
  compactEventPlace: { color: colors.textMuted, fontSize: 9, marginTop: 3, flexShrink: 1 },
  inlineMeta: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  cardFooterLink: { marginTop: 'auto', paddingTop: spacing.sm },
  scheduleItem: { flexDirection: 'row', minHeight: 49 },
  timelineDot: { width: 8, height: 8, borderRadius: 4, marginTop: 5, marginRight: 8, backgroundColor: colors.primaryTint, borderWidth: 1, borderColor: colors.primary },
  scheduleCopy: { flex: 1, paddingBottom: spacing.xs },
  scheduleDate: { color: colors.primary, fontSize: 10, fontWeight: '800' },
  scheduleTime: { color: colors.text, fontSize: 10, marginTop: 3 },
  scheduleEvent: { color: colors.textMuted, fontSize: 10, marginTop: 2 },
  orgList: { paddingVertical: 2, paddingRight: 4, gap: 9 },
  orgCard: { width: 128, minHeight: 146, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 16, padding: spacing.md, alignItems: 'center', justifyContent: 'flex-start', ...shadow.card },
  orgLogo: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.primaryTint, marginBottom: 7 },
  orgLogoFallback: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.primaryTint, alignItems: 'center', justifyContent: 'center', marginBottom: 7 },
  orgInitial: { color: colors.primary, fontSize: 20, fontWeight: '900' },
  orgName: { color: colors.text, fontSize: 11, lineHeight: 15, fontWeight: '700', textAlign: 'center', minHeight: 30 },
  orgCategory: { color: colors.warning, fontSize: 9, marginTop: 5, textAlign: 'center' },
  announcementCard: { backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing.md, borderWidth: 1, borderColor: colors.border },
  announcementRow: { paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  announcementTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  announcementText: { color: colors.textMuted, fontSize: 12, lineHeight: 17, marginTop: 4 },
});
