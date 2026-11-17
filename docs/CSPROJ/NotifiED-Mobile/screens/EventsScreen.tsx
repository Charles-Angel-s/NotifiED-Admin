import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { getSession } from '../utils/auth';
import { supabase } from '../utils/supabase';
import { colors, radius, shadow, spacing } from '../theme';

type Relation<T> = T | T[] | null;
type EventOrganization = { organization_role: string | null; is_primary: boolean; organization: Relation<{ name: string }> };
type EventRow = {
  id: string;
  event_type: 'organization' | 'general';
  host_name: string | null;
  title: string;
  description: string | null;
  category: Relation<{ name: string }>;
  venue: Relation<{ name: string }>;
  venue_details: string | null;
  start_datetime: string;
  end_datetime: string;
  capacity: number | null;
  registration_required: boolean;
  registration_deadline: string | null;
  poster_url: string | null;
  contact_name: string | null;
  contact_email: string | null;
  organizers: EventOrganization[];
  eligible_programs: string[];
  eligible_year_levels: number[];
  registered_count: number;
};

type StudentProfile = {
  id: string;
  full_name: string;
  email: string;
  student_number: string;
  program_id: number | null;
  year_level: number | null;
  section: string | null;
  program_code: string;
  program_name: string;
};

type Registration = { event_id: string; status: 'registered' | 'cancelled' };
type RegistrationDetails = {
  attendee_name: string;
  attendee_student_number: string;
  attendee_email: string;
  attendee_program: string;
  attendee_year_level: string;
  attendee_section: string;
};

function one<T>(value: Relation<T>): T | null {
  return Array.isArray(value) ? value[0] ?? null : value;
}

function formatDateTime(value: string) {
  return new Date(value).toLocaleString(undefined, {
    weekday: 'short', month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
  });
}

function eventHosts(event: EventRow, role: 'host' | 'partner') {
  return event.organizers
    .filter((item) => (item.organization_role ?? 'host') === role)
    .map((item) => one(item.organization)?.name)
    .filter((name): name is string => Boolean(name));
}

function registrationClosed(event: EventRow) {
  const closesAt = event.registration_deadline ?? event.start_datetime;
  return Date.now() > new Date(closesAt).getTime();
}

function eligibilityMessage(event: EventRow, student: StudentProfile | null) {
  if (!student) return 'Complete your student profile before registering.';
  if (event.eligible_programs.length && !event.eligible_programs.includes(student.program_code)) {
    return 'This event is limited to selected programs, and your program is not included.';
  }
  if (event.eligible_year_levels.length && (!student.year_level || !event.eligible_year_levels.includes(student.year_level))) {
    return 'This event is limited to selected year levels, and your year level is not included.';
  }
  if (event.capacity !== null && event.registered_count >= event.capacity) return 'This event has reached its capacity.';
  if (registrationClosed(event)) return 'Registration for this event has closed.';
  return '';
}

export default function EventsScreen() {
  const [events, setEvents] = useState<EventRow[]>([]);
  const [registrations, setRegistrations] = useState<Record<string, Registration['status']>>({});
  const [student, setStudent] = useState<StudentProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [selectedEvent, setSelectedEvent] = useState<EventRow | null>(null);
  const [showRegistrationReview, setShowRegistrationReview] = useState(false);
  const [registrationDetails, setRegistrationDetails] = useState<RegistrationDetails | null>(null);
  const [savingRegistration, setSavingRegistration] = useState(false);

  const loadEvents = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    setError('');

    const session = await getSession();
    const [eventResult, studentResult, registrationResult] = await Promise.all([
      supabase.from('events')
        .select('id,event_type,host_name,title,description,category:event_categories(name),venue:venues(name),venue_details,start_datetime,end_datetime,capacity,registration_required,registration_deadline,poster_url,contact_name,contact_email,organizers:event_organizers(organization_role,is_primary,organization:organizations(name))')
        .eq('status', 'active')
        .gte('end_datetime', new Date().toISOString())
        .order('start_datetime'),
      session?.userId
        ? supabase.from('student').select('id,full_name,email,student_number,program_id,year_level,section,program:programs(code,name)').eq('id', session.userId).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      session?.userId
        ? supabase.from('event_registrations').select('event_id,status').eq('student_id', session.userId)
        : Promise.resolve({ data: [], error: null }),
    ]);

    if (eventResult.error) {
      setError('Could not load campus events. Check your connection and try again.');
      setEvents([]);
      setStudent(null);
      setRegistrations({});
      setLoading(false);
      setRefreshing(false);
      return;
    }

    const eventRows = (eventResult.data ?? []) as unknown as Array<Omit<EventRow, 'eligible_programs' | 'eligible_year_levels' | 'registered_count'>>;
    const ids = eventRows.map((event) => event.id);
    const [programRestrictions, yearRestrictions, countResult] = ids.length ? await Promise.all([
      supabase.from('event_eligible_programs').select('event_id,program:programs(code)').in('event_id', ids),
      supabase.from('event_eligible_year_levels').select('event_id,year_level').in('event_id', ids),
      supabase.from('event_registration_counts').select('event_id,registered_count').in('event_id', ids),
    ]) : [{ data: [], error: null }, { data: [], error: null }, { data: [], error: null }];

    const extraError = programRestrictions.error ?? yearRestrictions.error ?? countResult.error ?? studentResult.error ?? registrationResult.error;
    if (extraError) setError('Events loaded, but some registration or profile details could not be retrieved. Refresh and try again.');

    const programsByEvent = new Map<string, string[]>();
    for (const row of programRestrictions.data ?? []) {
      const eventId = (row as { event_id: string }).event_id;
      const code = one((row as { program: Relation<{ code: string }> }).program)?.code;
      if (code) programsByEvent.set(eventId, [...(programsByEvent.get(eventId) ?? []), code]);
    }
    const yearsByEvent = new Map<string, number[]>();
    for (const row of yearRestrictions.data ?? []) {
      const typedRow = row as { event_id: string; year_level: number };
      yearsByEvent.set(typedRow.event_id, [...(yearsByEvent.get(typedRow.event_id) ?? []), typedRow.year_level]);
    }
    const countsByEvent = new Map<string, number>();
    for (const row of countResult.data ?? []) {
      countsByEvent.set(String((row as any).event_id), Number((row as any).registered_count ?? 0));
    }
    setEvents(eventRows.map((event) => ({
      ...event,
      organizers: event.organizers ?? [],
      eligible_programs: programsByEvent.get(event.id) ?? [],
      eligible_year_levels: yearsByEvent.get(event.id) ?? [],
      registered_count: countsByEvent.get(event.id) ?? 0,
    })));

    if (studentResult.data) {
      const profile = studentResult.data as any;
      const program = one(profile.program);
      setStudent({
        id: profile.id,
        full_name: profile.full_name,
        email: profile.email,
        student_number: profile.student_number,
        program_id: profile.program_id,
        year_level: profile.year_level,
        section: profile.section,
        program_code: program?.code ?? '',
        program_name: program?.name ?? 'Program not set',
      });
    } else {
      setStudent(null);
    }

    setRegistrations(Object.fromEntries((registrationResult.data ?? []).map((row: any) => [row.event_id, row.status])));
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => { void loadEvents(); }, [loadEvents]);

  const categories = useMemo(() => ['All', ...new Set(events.map((event) => one(event.category)?.name).filter((name): name is string => Boolean(name)))], [events]);
  const filteredEvents = useMemo(() => {
    const query = search.trim().toLowerCase();
    return events.filter((event) => {
      if (categoryFilter !== 'All' && one(event.category)?.name !== categoryFilter) return false;
      if (!query) return true;
      return [event.title, event.description, one(event.category)?.name, one(event.venue)?.name, event.host_name, ...eventHosts(event, 'host'), ...eventHosts(event, 'partner')]
        .some((value) => value?.toLowerCase().includes(query));
    });
  }, [events, search, categoryFilter]);

  const selectedRegistrationError = selectedEvent ? eligibilityMessage(selectedEvent, student) : '';

  function beginRegistrationReview() {
    if (!student) return;
    setRegistrationDetails({
      attendee_name: student.full_name,
      attendee_student_number: student.student_number,
      attendee_email: student.email,
      attendee_program: student.program_name,
      attendee_year_level: student.year_level ? String(student.year_level) : '',
      attendee_section: student.section ?? '',
    });
    setShowRegistrationReview(true);
  }

  async function confirmRegistration() {
    if (!selectedEvent || !student || !registrationDetails || savingRegistration) return;
    if (!registrationDetails.attendee_name.trim()
      || !registrationDetails.attendee_student_number.trim()
      || !registrationDetails.attendee_email.trim()
      || !registrationDetails.attendee_program.trim()
      || !registrationDetails.attendee_section.trim()) {
      Alert.alert('Complete your details', 'Name, student number, email, program, and section are required.');
      return;
    }
    if (!/^\S+@\S+\.\S+$/.test(registrationDetails.attendee_email.trim())) {
      Alert.alert('Check your email', 'Enter a valid email address before registering.');
      return;
    }
    setSavingRegistration(true);
    const existingStatus = registrations[selectedEvent.id];
    const registrationPayload = {
      ...registrationDetails,
      attendee_name: registrationDetails.attendee_name.trim(),
      attendee_student_number: registrationDetails.attendee_student_number.trim(),
      attendee_email: registrationDetails.attendee_email.trim(),
      attendee_program: registrationDetails.attendee_program.trim(),
      attendee_year_level: registrationDetails.attendee_year_level.trim() || null,
      attendee_section: registrationDetails.attendee_section.trim(),
    };
    const result = existingStatus === 'cancelled'
      ? await supabase.from('event_registrations').update({ ...registrationPayload, status: 'registered' }).eq('event_id', selectedEvent.id).eq('student_id', student.id)
      : await supabase.from('event_registrations').insert({ event_id: selectedEvent.id, student_id: student.id, status: 'registered', ...registrationPayload });
    setSavingRegistration(false);
    if (result.error) {
      Alert.alert('Registration not completed', result.error.message || 'The event could not be registered. Please try again.');
      return;
    }
    setRegistrations((current) => ({ ...current, [selectedEvent.id]: 'registered' }));
    setEvents((current) => current.map((event) => event.id === selectedEvent.id ? { ...event, registered_count: event.registered_count + (existingStatus === 'registered' ? 0 : 1) } : event));
    setSelectedEvent((current) => current?.id === selectedEvent.id ? { ...current, registered_count: current.registered_count + (existingStatus === 'registered' ? 0 : 1) } : current);
    setShowRegistrationReview(false);
    Alert.alert('You’re registered', `Your registration for ${selectedEvent.title} is confirmed.`);
  }

  if (loading) return <View style={styles.centered}><ActivityIndicator size="large" color={colors.primary} /><Text style={styles.loadingText}>Loading campus events…</Text></View>;

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadEvents(true)} tintColor={colors.primary} />}
      >
        <Text style={styles.eyebrow}>CAMPUS CALENDAR</Text>
        <Text style={styles.heading}>Events</Text>
        <Text style={styles.subtitle}>Discover approved campus events and register in a few steps.</Text>
        <TextInput value={search} onChangeText={setSearch} placeholder="Search events, hosts, or venues" placeholderTextColor={colors.textMuted} style={styles.search} accessibilityLabel="Search events" returnKeyType="search" />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {categories.map((category) => <TouchableOpacity key={category} style={[styles.chip, categoryFilter === category && styles.chipSelected]} onPress={() => setCategoryFilter(category)}><Text style={[styles.chipText, categoryFilter === category && styles.chipTextSelected]}>{category}</Text></TouchableOpacity>)}
        </ScrollView>

        {error ? <View style={styles.errorBox}><Text style={styles.errorText}>{error}</Text><TouchableOpacity onPress={() => void loadEvents()}><Text style={styles.retryText}>Refresh data</Text></TouchableOpacity></View> : null}
        <Text style={styles.resultCount}>{filteredEvents.length} event{filteredEvents.length === 1 ? '' : 's'}</Text>

        {filteredEvents.length === 0 ? (
          <View style={styles.emptyCard}><Text style={styles.emptyTitle}>{events.length ? 'No matching events' : 'No upcoming events yet'}</Text><Text style={styles.emptyText}>{events.length ? 'Try a different search or category.' : 'Approved campus events will appear here.'}</Text></View>
        ) : filteredEvents.map((event) => {
          const registered = registrations[event.id] === 'registered';
          const closed = registrationClosed(event);
          return <TouchableOpacity key={event.id} activeOpacity={0.85} style={styles.eventCard} onPress={() => { setSelectedEvent(event); setShowRegistrationReview(false); }}>
            {event.poster_url ? <Image source={{ uri: event.poster_url }} style={styles.poster} resizeMode="cover" /> : null}
            <View style={styles.eventCardBody}>
              <View style={styles.cardMetaRow}><Text style={styles.categoryLabel}>{one(event.category)?.name ?? 'Campus event'}</Text>{registered ? <Text style={styles.registeredBadge}>Registered</Text> : null}</View>
              <Text style={styles.eventTitle}>{event.title}</Text>
              <Text style={styles.eventMeta}>{formatDateTime(event.start_datetime)}</Text>
              <Text style={styles.eventMeta}>{one(event.venue)?.name ?? 'Venue to be announced'}{event.venue_details ? ` · ${event.venue_details}` : ''}</Text>
              <Text style={styles.hostText}>{event.event_type === 'general' ? event.host_name : eventHosts(event, 'host').join(', ') || 'Student organization event'}</Text>
              <Text style={styles.openDetails}>View details  ›</Text>
              {event.registration_required ? <Text style={[styles.registrationNote, closed && !registered && styles.closedNote]}>{registered ? 'Your place is reserved' : closed ? 'Registration closed' : 'Registration required'}</Text> : <Text style={styles.registrationNote}>No registration required</Text>}
            </View>
          </TouchableOpacity>;
        })}
      </ScrollView>

      <Modal visible={!!selectedEvent} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => { setSelectedEvent(null); setShowRegistrationReview(false); }}>
        {selectedEvent && <View style={styles.modalScreen}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalHeaderTitle}>{showRegistrationReview ? 'Review registration' : 'Event details'}</Text>
            <TouchableOpacity onPress={() => { setSelectedEvent(null); setShowRegistrationReview(false); }}><Text style={styles.closeButton}>Close</Text></TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={styles.modalContent}>
            {!showRegistrationReview ? <>
              {selectedEvent.poster_url ? <Image source={{ uri: selectedEvent.poster_url }} style={styles.detailPoster} resizeMode="cover" /> : null}
              <Text style={styles.eyebrow}>{one(selectedEvent.category)?.name ?? 'Campus event'}</Text>
              <Text style={styles.detailTitle}>{selectedEvent.title}</Text>
              <Text style={styles.bodyText}>{selectedEvent.description || 'No event description provided.'}</Text>
              <Text style={styles.sectionTitle}>Date and time</Text><Text style={styles.bodyText}>{formatDateTime(selectedEvent.start_datetime)} - {formatDateTime(selectedEvent.end_datetime)}</Text>
              <Text style={styles.sectionTitle}>Venue</Text><Text style={styles.bodyText}>{one(selectedEvent.venue)?.name ?? 'To be announced'}{selectedEvent.venue_details ? ` · ${selectedEvent.venue_details}` : ''}</Text>
              <Text style={styles.sectionTitle}>{selectedEvent.event_type === 'general' ? 'Host' : 'Hosting organizations'}</Text><Text style={styles.bodyText}>{selectedEvent.event_type === 'general' ? selectedEvent.host_name : eventHosts(selectedEvent, 'host').join(', ') || 'Not specified'}</Text>
              {eventHosts(selectedEvent, 'partner').length ? <><Text style={styles.sectionTitle}>Partner organizations</Text><Text style={styles.bodyText}>{eventHosts(selectedEvent, 'partner').join(', ')}</Text></> : null}
              <Text style={styles.sectionTitle}>Registration</Text>
              <Text style={styles.bodyText}>{selectedEvent.registration_required ? `Required${selectedEvent.registration_deadline ? ` · closes ${formatDateTime(selectedEvent.registration_deadline)}` : ''}` : 'Not required'}</Text>
              {selectedEvent.capacity !== null ? <Text style={styles.bodyText}>{Math.max(0, selectedEvent.capacity - selectedEvent.registered_count)} of {selectedEvent.capacity} places remaining</Text> : null}
              {selectedEvent.eligible_programs.length ? <Text style={styles.bodyText}>Programs: {selectedEvent.eligible_programs.join(', ')}</Text> : null}
              {selectedEvent.eligible_year_levels.length ? <Text style={styles.bodyText}>Year levels: {selectedEvent.eligible_year_levels.map((year) => year <= 4 ? `Year ${year}` : `Grade ${year}`).join(', ')}</Text> : null}
              {selectedEvent.contact_name || selectedEvent.contact_email ? <><Text style={styles.sectionTitle}>Event contact</Text>{selectedEvent.contact_name ? <Text style={styles.bodyText}>{selectedEvent.contact_name}</Text> : null}{selectedEvent.contact_email ? <TouchableOpacity onPress={() => void Linking.openURL(`mailto:${selectedEvent.contact_email}`)}><Text style={styles.linkText}>{selectedEvent.contact_email}</Text></TouchableOpacity> : null}</> : null}
              {selectedEvent.registration_required && registrations[selectedEvent.id] === 'registered' ? <View style={styles.successBox}><Text style={styles.successText}>You’re registered for this event.</Text></View> : null}
              {selectedEvent.registration_required && registrations[selectedEvent.id] !== 'registered' ? <>
                {selectedRegistrationError ? <Text style={styles.blockedText}>{selectedRegistrationError}</Text> : null}
                <TouchableOpacity disabled={!!selectedRegistrationError} style={[styles.primaryButton, !!selectedRegistrationError && styles.disabledButton]} onPress={beginRegistrationReview}><Text style={styles.primaryButtonText}>Register for this event</Text></TouchableOpacity>
              </> : null}
            </> : <>
              <Text style={styles.detailTitle}>{selectedEvent.title}</Text>
              <Text style={styles.bodyText}>Your saved details are filled in below. Review and edit your registration details before confirming.</Text>
              <View style={styles.profileReviewCard}>
                {registrationDetails ? <>
                  <EditableRegistrationField label="Name" value={registrationDetails.attendee_name} onChangeText={(value) => setRegistrationDetails((current) => current ? { ...current, attendee_name: value } : current)} />
                  <EditableRegistrationField label="Student number" value={registrationDetails.attendee_student_number} onChangeText={(value) => setRegistrationDetails((current) => current ? { ...current, attendee_student_number: value } : current)} />
                  <EditableRegistrationField label="Email" value={registrationDetails.attendee_email} keyboardType="email-address" autoCapitalize="none" onChangeText={(value) => setRegistrationDetails((current) => current ? { ...current, attendee_email: value } : current)} />
                  <EditableRegistrationField label="Program" value={registrationDetails.attendee_program} onChangeText={(value) => setRegistrationDetails((current) => current ? { ...current, attendee_program: value } : current)} />
                  <EditableRegistrationField label="Year level" value={registrationDetails.attendee_year_level} placeholder="Optional" onChangeText={(value) => setRegistrationDetails((current) => current ? { ...current, attendee_year_level: value } : current)} />
                  <EditableRegistrationField label="Section" value={registrationDetails.attendee_section} onChangeText={(value) => setRegistrationDetails((current) => current ? { ...current, attendee_section: value } : current)} last />
                </> : null}
              </View>
              <Text style={styles.bodyText}>These edits are saved with this event registration. Your student profile and event eligibility details are unchanged.</Text>
              <TouchableOpacity disabled={savingRegistration} style={[styles.primaryButton, savingRegistration && styles.disabledButton]} onPress={() => void confirmRegistration()}>
                {savingRegistration ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={styles.primaryButtonText}>Confirm registration</Text>}
              </TouchableOpacity>
              <TouchableOpacity style={styles.secondaryButton} onPress={() => setShowRegistrationReview(false)}><Text style={styles.secondaryButtonText}>Back to event</Text></TouchableOpacity>
            </>}
          </ScrollView>
        </View>}
      </Modal>
    </View>
  );
}

function EditableRegistrationField({ label, value, onChangeText, keyboardType = 'default', autoCapitalize = 'words', placeholder, last = false }: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  keyboardType?: 'default' | 'email-address';
  autoCapitalize?: 'none' | 'words';
  placeholder?: string;
  last?: boolean;
}) {
  return <View style={[styles.profileLine, last && styles.profileLineLast]}>
    <Text style={styles.profileLabel}>{label}</Text>
    <TextInput value={value} onChangeText={onChangeText} keyboardType={keyboardType} autoCapitalize={autoCapitalize} placeholder={placeholder} placeholderTextColor={colors.textMuted} style={styles.profileInput} />
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, paddingBottom: spacing.xxl },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  loadingText: { marginTop: spacing.md, color: colors.textMuted, fontSize: 14 },
  eyebrow: { color: colors.primary, fontSize: 11, fontWeight: '800', letterSpacing: 1.2, marginBottom: spacing.xs },
  heading: { color: colors.text, fontSize: 28, fontWeight: '800' },
  subtitle: { color: colors.textMuted, fontSize: 14, lineHeight: 20, marginTop: spacing.xs, marginBottom: spacing.lg },
  search: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.button, paddingHorizontal: spacing.md, paddingVertical: 13, color: colors.text, marginBottom: spacing.md },
  chipRow: { paddingBottom: spacing.md, paddingRight: spacing.md },
  chip: { borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, paddingVertical: 8, paddingHorizontal: 13, marginRight: spacing.sm },
  chipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  chipTextSelected: { color: colors.onPrimary },
  resultCount: { color: colors.textMuted, fontSize: 12, marginBottom: spacing.sm },
  eventCard: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.card, overflow: 'hidden', marginBottom: spacing.md, ...shadow.card },
  poster: { width: '100%', height: 176, backgroundColor: colors.primaryTint },
  eventCardBody: { padding: spacing.md },
  cardMetaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  categoryLabel: { color: colors.primary, fontSize: 11, fontWeight: '800', textTransform: 'uppercase', flexShrink: 1 },
  registeredBadge: { color: colors.success, fontSize: 11, fontWeight: '800' },
  eventTitle: { color: colors.text, fontSize: 18, fontWeight: '800', marginTop: spacing.sm },
  eventMeta: { color: colors.textMuted, fontSize: 13, lineHeight: 19, marginTop: spacing.xs },
  hostText: { color: colors.text, fontSize: 13, fontWeight: '600', marginTop: spacing.sm },
  openDetails: { color: colors.primary, fontSize: 12, fontWeight: '800', marginTop: spacing.md },
  registrationNote: { color: colors.success, fontSize: 12, fontWeight: '700', marginTop: spacing.sm },
  closedNote: { color: colors.danger },
  emptyCard: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.card, padding: spacing.xl, alignItems: 'center' },
  emptyTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  emptyText: { color: colors.textMuted, fontSize: 13, marginTop: spacing.xs, textAlign: 'center' },
  errorBox: { backgroundColor: '#FDEDEC', borderColor: '#F5C6C2', borderWidth: 1, borderRadius: radius.button, padding: spacing.md, marginBottom: spacing.md },
  errorText: { color: colors.danger, fontSize: 13 },
  retryText: { color: colors.primary, fontSize: 13, fontWeight: '700', marginTop: spacing.sm },
  modalScreen: { flex: 1, backgroundColor: colors.background },
  modalHeader: { minHeight: 56, paddingHorizontal: spacing.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomColor: colors.border, borderBottomWidth: 1, backgroundColor: colors.surface },
  modalHeaderTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  closeButton: { color: colors.primary, fontSize: 14, fontWeight: '700' },
  modalContent: { padding: spacing.lg, paddingBottom: spacing.xxl },
  detailPoster: { width: '100%', height: 220, borderRadius: radius.card, backgroundColor: colors.primaryTint, marginBottom: spacing.lg },
  detailTitle: { color: colors.text, fontSize: 25, fontWeight: '800', marginBottom: spacing.sm },
  sectionTitle: { color: colors.text, fontSize: 15, fontWeight: '800', marginTop: spacing.lg, marginBottom: spacing.xs },
  bodyText: { color: colors.textMuted, fontSize: 14, lineHeight: 21, marginTop: spacing.xs },
  linkText: { color: colors.primary, fontSize: 14, marginTop: spacing.xs },
  blockedText: { color: colors.danger, fontSize: 13, lineHeight: 19, marginTop: spacing.lg },
  primaryButton: { minHeight: 48, borderRadius: radius.button, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.lg, marginTop: spacing.xl },
  primaryButtonText: { color: colors.onPrimary, fontSize: 14, fontWeight: '800' },
  disabledButton: { opacity: 0.45 },
  secondaryButton: { minHeight: 46, borderRadius: radius.button, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', marginTop: spacing.sm },
  secondaryButtonText: { color: colors.primary, fontSize: 14, fontWeight: '700' },
  successBox: { backgroundColor: '#E8F5E9', borderRadius: radius.button, padding: spacing.md, marginTop: spacing.lg },
  successText: { color: colors.success, fontSize: 14, fontWeight: '700' },
  profileReviewCard: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.card, paddingHorizontal: spacing.md, marginVertical: spacing.lg },
  profileLine: { paddingVertical: spacing.sm, borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth },
  profileLabel: { color: colors.textMuted, fontSize: 11, fontWeight: '600' },
  profileInput: { color: colors.text, fontSize: 14, fontWeight: '700', marginTop: 2, paddingVertical: 5, paddingHorizontal: 7, borderWidth: 1, borderColor: colors.border, borderRadius: 7, backgroundColor: colors.background },
  profileLineLast: { borderBottomWidth: 0 },
});
