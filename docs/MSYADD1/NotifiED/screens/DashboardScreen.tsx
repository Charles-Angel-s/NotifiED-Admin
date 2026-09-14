import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator, RefreshControl } from 'react-native';
import { clearSession } from '../utils/auth';
import { supabase } from '../utils/supabase';

type EventRow = {
  event_id: string;
  organization_name: string | null;
  title: string;
  description: string | null;
  event_date: string | null;
  start_time: string | null;
  location: string | null;
  priority: string | null;
};

type AnnouncementRow = {
  announcement_id: string;
  organization_name: string | null;
  title: string;
  content: string | null;
  priority: string | null;
  created_at: string;
};

function formatTime(time: string | null): string {
  if (!time) return '';
  const [h, m] = time.split(':');
  const hour = parseInt(h, 10);
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
  return `${displayHour}:${m} ${suffix}`;
}

export default function DashboardScreen({ navigation }: any) {
  const [events, setEvents] = useState<EventRow[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = useCallback(async () => {
    const [eventsResult, announcementsResult] = await Promise.all([
      supabase
        .from('event')
        .select('*')
        .order('event_date', { ascending: true })
        .limit(10),
      supabase
        .from('announcement')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(5),
    ]);

    if (eventsResult.data) setEvents(eventsResult.data as EventRow[]);
    if (announcementsResult.data) setAnnouncements(announcementsResult.data as AnnouncementRow[]);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const onRefresh = () => {
    setRefreshing(true);
    loadData();
  };

  const handleLogout = async () => {
    await clearSession();
    navigation.reset({ index: 0, routes: [{ name: 'Login' }] });
  };

  const importantEvent = events.find((e) => e.priority === 'high') ?? events[0];
  const upcomingEvents = events.filter((e) => e.event_id !== importantEvent?.event_id).slice(0, 5);

  if (loading) {
    return (
      <View style={[styles.container, styles.centered]}>
        <ActivityIndicator size="large" color="#FFC107" />
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#FFC107" />}
    >
      <View style={styles.header}>
        <Text style={styles.brand}>Notifi<Text style={styles.brandAccent}>ED</Text></Text>
        <TouchableOpacity onPress={handleLogout} style={styles.profileIcon}>
          <Text style={styles.profileIconText}>👤</Text>
        </TouchableOpacity>
      </View>

      <Text style={styles.greeting}>Good morning, Student! 👋</Text>
      <Text style={styles.subGreeting}>Here's what's happening on campus today.</Text>

      {importantEvent && (
        <>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>📣 Important Events</Text>
          </View>
          <View style={styles.importantCard}>
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{importantEvent.priority ?? 'Event'}</Text>
            </View>
            <Text style={styles.importantTitle}>{importantEvent.title}</Text>
            <Text style={styles.importantMeta}>
              {importantEvent.event_date ?? ''} {importantEvent.location ? `· ${importantEvent.location}` : ''}
            </Text>
            {importantEvent.description ? (
              <Text style={styles.importantDesc}>{importantEvent.description}</Text>
            ) : null}
          </View>
        </>
      )}

      <View style={styles.sectionHeaderRow}>
        <Text style={styles.sectionTitle}>📅 Upcoming Events</Text>
      </View>
      <View style={styles.card}>
        {upcomingEvents.length === 0 ? (
          <Text style={styles.emptyText}>No upcoming events yet.</Text>
        ) : (
          upcomingEvents.map((event) => (
            <View key={event.event_id} style={styles.eventRow}>
              <View style={styles.timeBox}>
                <Text style={styles.timeText}>{formatTime(event.start_time) || '—'}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.eventTitle}>{event.title}</Text>
                <Text style={styles.eventLocation}>
                  📍 {event.location ?? 'TBA'} {event.organization_name ? `· ${event.organization_name}` : ''}
                </Text>
              </View>
            </View>
          ))
        )}
      </View>

      <View style={styles.sectionHeaderRow}>
        <Text style={styles.sectionTitle}>📰 Announcements</Text>
      </View>
      <View style={styles.card}>
        {announcements.length === 0 ? (
          <Text style={styles.emptyText}>No announcements yet.</Text>
        ) : (
          announcements.map((a) => (
            <View key={a.announcement_id} style={styles.announcementRow}>
              <Text style={styles.eventTitle}>{a.title}</Text>
              {a.organization_name ? <Text style={styles.eventLocation}>{a.organization_name}</Text> : null}
              {a.content ? <Text style={styles.announcementContent} numberOfLines={2}>{a.content}</Text> : null}
            </View>
          ))
        )}
      </View>

      <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
        <Text style={styles.logoutText}>Log out</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0F1729' },
  centered: { justifyContent: 'center', alignItems: 'center' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  brand: { color: '#fff', fontSize: 20, fontWeight: '700' },
  brandAccent: { color: '#FFC107' },
  profileIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#2563EB', justifyContent: 'center', alignItems: 'center' },
  profileIconText: { fontSize: 16 },
  greeting: { color: '#fff', fontSize: 20, fontWeight: '700', marginBottom: 4 },
  subGreeting: { color: '#9CA3AF', fontSize: 13, marginBottom: 20 },
  sectionHeaderRow: { marginBottom: 10, marginTop: 8 },
  sectionTitle: { color: '#fff', fontSize: 15, fontWeight: '600' },
  importantCard: { backgroundColor: '#1E293B', borderRadius: 14, padding: 16, marginBottom: 20 },
  badge: { backgroundColor: '#FFC107', alignSelf: 'flex-start', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2, marginBottom: 8 },
  badgeText: { fontSize: 11, fontWeight: '700', color: '#0F1729', textTransform: 'capitalize' },
  importantTitle: { color: '#fff', fontSize: 17, fontWeight: '700', marginBottom: 4 },
  importantMeta: { color: '#FFC107', fontSize: 12, marginBottom: 8 },
  importantDesc: { color: '#9CA3AF', fontSize: 13, lineHeight: 18 },
  card: { backgroundColor: '#1E293B', borderRadius: 14, padding: 16, marginBottom: 20 },
  emptyText: { color: '#6B7280', fontSize: 13, textAlign: 'center', paddingVertical: 8 },
  eventRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 14 },
  timeBox: { backgroundColor: '#0F1729', borderRadius: 8, paddingVertical: 6, paddingHorizontal: 10, marginRight: 12, minWidth: 76, alignItems: 'center' },
  timeText: { color: '#FFC107', fontSize: 12, fontWeight: '600', textAlign: 'center' },
  eventTitle: { color: '#fff', fontSize: 14, fontWeight: '600' },
  eventLocation: { color: '#9CA3AF', fontSize: 12, marginTop: 2 },
  announcementRow: { marginBottom: 14 },
  announcementContent: { color: '#9CA3AF', fontSize: 12, marginTop: 4 },
  logoutButton: { marginTop: 12, borderWidth: 1, borderColor: '#374151', borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  logoutText: { color: '#9CA3AF', fontSize: 14, fontWeight: '600' },
});