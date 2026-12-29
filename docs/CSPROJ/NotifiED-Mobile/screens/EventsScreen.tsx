import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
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
import { readPersistentCache, writePersistentCache } from '../utils/persistentCache';
import { colors, radius, shadow, spacing } from '../theme';
import Icon from '../components/Icon';
import ScreenSkeleton from '../components/ScreenSkeleton';

type Relation<T> = T | T[] | null;
type EventOrganization = { organization_id: string; organization_role: string | null; is_primary: boolean; organization: Relation<{ name: string }> };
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
  status: string;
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
  year_level: number | null;
  section: string | null;
  program_code: string;
  program_name: string;
};

type Registration = {
  event_id: string;
  status: 'registered' | 'cancelled';
  registered_at?: string;
  cancelled_at?: string | null;
  cancellation_reason?: string | null;
};
type EventSection = 'all' | 'registrations' | 'saved';
type RegistrationFilter = 'registered' | 'cancelled' | 'all';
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
  if (event.status === 'cancelled') return 'This event was cancelled.';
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
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const [events, setEvents] = useState<EventRow[]>([]);
  const [registrations, setRegistrations] = useState<Record<string, Registration>>({});
  const [savedEventIds, setSavedEventIds] = useState<string[]>([]);
  const [followedOrganizationIds, setFollowedOrganizationIds] = useState<string[]>([]);
  const [section, setSection] = useState<EventSection>('all');
  const [registrationFilter, setRegistrationFilter] = useState<RegistrationFilter>('registered');
  const [student, setStudent] = useState<StudentProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [cachedEventsOnly, setCachedEventsOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [selectedEvent, setSelectedEvent] = useState<EventRow | null>(null);
  const [showRegistrationReview, setShowRegistrationReview] = useState(false);
  const [registrationDetails, setRegistrationDetails] = useState<RegistrationDetails | null>(null);
  const [savingRegistration, setSavingRegistration] = useState(false);
  const [showCancellationForm, setShowCancellationForm] = useState(false);
  const [cancellationReason, setCancellationReason] = useState('');
  const [cancellingRegistration, setCancellingRegistration] = useState(false);
  const [savingSavedEventId, setSavingSavedEventId] = useState<string | null>(null);
  const [showScanner, setShowScanner] = useState(false);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const scannedRef = useRef(false);
  const requestedEventId = route.params?.eventId as string | undefined;

  useEffect(() => {
    if (!requestedEventId || loading || error) return;
    const event = events.find((item) => item.id === requestedEventId);
    const openRegistration = route.params?.openRegistration === true;
    navigation.setParams({ eventId: undefined, openRegistration: undefined });
    if (event) {
      setSelectedEvent(event);
      if (openRegistration && event.registration_required && registrations[event.id]?.status !== 'registered' && !eligibilityMessage(event, student)) {
        setRegistrationDetails(student ? {
          attendee_name: student.full_name,
          attendee_student_number: student.student_number,
          attendee_email: student.email,
          attendee_program: student.program_name,
          attendee_year_level: student.year_level ? String(student.year_level) : '',
          attendee_section: student.section ?? '',
        } : null);
        setShowRegistrationReview(true);
      } else {
        setShowRegistrationReview(false);
        if (openRegistration && registrations[event.id]?.status === 'registered') Alert.alert('Already registered', 'You already have a registration for this event.');
        else if (openRegistration && event.registration_required) Alert.alert('Registration unavailable', eligibilityMessage(event, student) || 'Registration is not available for this event.');
      }
    } else {
      Alert.alert('Event unavailable', 'This event is no longer available.');
    }
  }, [requestedEventId, route.params?.openRegistration, events, registrations, student, loading, error, navigation]);

  const loadEvents = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    setError('');

    const session = await getSession();
    const [eventResult, studentResult, registrationResult, followedResult, savedResult] = await Promise.all([
      supabase.from('events')
        .select('id,event_type,host_name,title,description,category,venue,venue_details,start_datetime,end_datetime,capacity,registration_required,registration_deadline,poster_url,contact_name,contact_email,status,organizers')
        .eq('status', 'active')
        .order('start_datetime'),
      session?.userId
        ? supabase.from('student').select('id,full_name,email,student_number,program_code,program_name,year_level,section').eq('id', session.userId).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      session?.userId
        ? supabase.from('event_registration').select('event_id,status,registered_at,cancelled_at,cancellation_reason').eq('student_id', session.userId)
        : Promise.resolve({ data: [], error: null }),
      session?.userId
        ? supabase.from('student_followed_organizations').select('organization_id').eq('student_id', session.userId)
        : Promise.resolve({ data: [], error: null }),
      session?.userId
        ? supabase.from('student_saved_events').select('event_id').eq('student_id', session.userId)
        : Promise.resolve({ data: [], error: null }),
    ]);

    if (eventResult.error) {
      const cached = await readPersistentCache<EventRow[]>('events.active');
      setEvents(cached?.data ?? []);
      setCachedEventsOnly(Boolean(cached));
      setError(cached
        ? 'Showing saved campus events. Event details may be out of date; connect to refresh registrations and saved-event status.'
        : 'Could not load campus events. Check your connection and try again.');
      setStudent(null);
      setRegistrations({});
      setSavedEventIds([]);
      setFollowedOrganizationIds([]);
      setLoading(false);
      setRefreshing(false);
      return;
    }

    const activeEventRows = (eventResult.data ?? []) as unknown as Array<Omit<EventRow, 'eligible_programs' | 'eligible_year_levels' | 'registered_count'>>;
    const registrationsData = registrationResult.data ?? [];
    const savedData = savedResult.data ?? [];
    const activeIds = new Set(activeEventRows.map((event) => event.id));
    const relatedIds = [...new Set([
      ...registrationsData.map((row: any) => row.event_id as string),
      ...savedData.map((row: any) => row.event_id as string),
    ])].filter((id) => !activeIds.has(id));
    const historicalResult = relatedIds.length ? await supabase.from('events')
      .select('id,event_type,host_name,title,description,category,venue,venue_details,start_datetime,end_datetime,capacity,registration_required,registration_deadline,poster_url,contact_name,contact_email,status,organizers')
      .in('id', relatedIds) : { data: [], error: null };
    const eventRows = [...activeEventRows, ...((historicalResult.data ?? []) as unknown as typeof activeEventRows)];
    const ids = eventRows.map((event) => event.id);
    const [eligibilityResult, countResult] = ids.length ? await Promise.all([
      supabase.from('event_eligibility').select('event_id,programs,years').in('event_id', ids),
      supabase.from('event_registration_counts').select('event_id,registered_count').in('event_id', ids),
    ]) : [{ data: [], error: null }, { data: [], error: null }];

    const extraError = eligibilityResult.error ?? countResult.error ?? studentResult.error ?? registrationResult.error ?? followedResult.error ?? savedResult.error ?? historicalResult.error;
    if (extraError) setError('Events loaded, but some registration or profile details could not be retrieved. Refresh and try again.');

    const eligibilityByEvent = new Map((eligibilityResult.data ?? []).map((row) => {
      const restriction = row as { event_id: string; programs: string[]; years: string[] };
      return [restriction.event_id, restriction] as const;
    }));
    const countsByEvent = new Map<string, number>();
    for (const row of countResult.data ?? []) {
      countsByEvent.set(String((row as any).event_id), Number((row as any).registered_count ?? 0));
    }
    const hydratedEvents = eventRows.map((event) => ({
      ...event,
      organizers: event.organizers ?? [],
      eligible_programs: eligibilityByEvent.get(event.id)?.programs ?? [],
      eligible_year_levels: eligibilityByEvent.get(event.id)?.years.map(Number) ?? [],
      registered_count: countsByEvent.get(event.id) ?? 0,
    }));
    setEvents(hydratedEvents);
    setCachedEventsOnly(false);
    await writePersistentCache('events.active', hydratedEvents.filter((event) => event.status === 'active'));

    if (studentResult.data) {
      const profile = studentResult.data as any;
      setStudent({
        id: profile.id,
        full_name: profile.full_name,
        email: profile.email,
        student_number: profile.student_number,
        year_level: profile.year_level == null ? null : Number(profile.year_level),
        section: profile.section,
        program_code: profile.program_code ?? '',
        program_name: profile.program_name ?? 'Program not set',
      });
    } else {
      setStudent(null);
    }

    setSelectedEvent(current => current ? hydratedEvents.find(event => event.id === current.id) ?? null : null);
    setRegistrations(Object.fromEntries(registrationsData.map((row: any) => [row.event_id, row as Registration])));
    setFollowedOrganizationIds((followedResult.data ?? []).map((row: any) => row.organization_id));
    setSavedEventIds(savedData.map((row: any) => row.event_id));
    setLoading(false);
    setRefreshing(false);
  }, []);

  useFocusEffect(useCallback(() => {
    void loadEvents();
  }, [loadEvents]));

  async function handleScannedQr(data: string) {
    if (scannedRef.current) return;
    scannedRef.current = true;
    setShowScanner(false);

    const qrValue = data.trim();
    let token = qrValue;
    let eventId: string | null = null;
    try {
      const parsed = new URL(qrValue);
      token = parsed.searchParams.get('qr_token') ?? parsed.searchParams.get('token') ?? qrValue;
      eventId = parsed.searchParams.get('eventId') ?? parsed.searchParams.get('event_id');
      const pathId = parsed.pathname.match(/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i)?.[0];
      eventId ??= pathId ?? null;
    } catch {
      // Admin QR codes currently contain the raw event qr_token.
    }

    try {
      let matchedEventId = eventId;
      if (!matchedEventId) {
        const { data: tokenMatch, error: tokenError } = await supabase.from('events')
          .select('id').eq('qr_token', token).eq('status', 'active').maybeSingle();
        if (tokenError) throw tokenError;
        matchedEventId = tokenMatch?.id ?? null;
      }

      if (!matchedEventId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(qrValue)) {
        const { data: idMatch, error: idError } = await supabase.from('events')
          .select('id').eq('id', qrValue).eq('status', 'active').maybeSingle();
        if (idError) throw idError;
        matchedEventId = idMatch?.id ?? null;
      }

      if (!matchedEventId) {
        Alert.alert('Event QR not recognized', 'This code does not match an active NotifiED event.');
        return;
      }
      navigation.navigate('Events', { eventId: matchedEventId, openRegistration: true });
    } catch (scanError) {
      console.error('Could not look up scanned event QR:', scanError);
      Alert.alert('Could not open event', 'Check your connection and try scanning the event QR again.');
    }
  }

  const categories = useMemo(() => ['All', ...new Set(events.filter((event) => event.status === 'active' && new Date(event.end_datetime).getTime() >= Date.now()).map((event) => one(event.category)?.name).filter((name): name is string => Boolean(name)))], [events]);
  const upcomingEvents = useMemo(() => events.filter((event) => event.status === 'active' && new Date(event.end_datetime).getTime() >= Date.now()), [events]);
  const followedEvents = useMemo(() => upcomingEvents.filter((event) => event.organizers.some((host) => (host.organization_role ?? 'host') === 'host' && followedOrganizationIds.includes(host.organization_id))), [upcomingEvents, followedOrganizationIds]);
  const filteredEvents = useMemo(() => {
    const query = search.trim().toLowerCase();
    const source = section === 'all'
      ? upcomingEvents
      : section === 'registrations'
        ? events.filter((event) => registrationFilter === 'all'
          ? Boolean(registrations[event.id])
          : registrations[event.id]?.status === registrationFilter)
        : events.filter((event) => savedEventIds.includes(event.id));
    return source.filter((event) => {
      if (categoryFilter !== 'All' && one(event.category)?.name !== categoryFilter) return false;
      if (!query) return true;
      return [event.title, event.description, one(event.category)?.name, one(event.venue)?.name, event.host_name, ...eventHosts(event, 'host'), ...eventHosts(event, 'partner')]
        .some((value) => value?.toLowerCase().includes(query));
    }).sort((left, right) => new Date(left.start_datetime).getTime() - new Date(right.start_datetime).getTime());
  }, [events, upcomingEvents, registrations, registrationFilter, savedEventIds, section, search, categoryFilter]);

  const selectedRegistrationError = cachedEventsOnly
    ? 'Connect to the internet to check eligibility and register for this event.'
    : selectedEvent ? eligibilityMessage(selectedEvent, student) : '';
  const selectedRegistration = selectedEvent ? registrations[selectedEvent.id] : undefined;
  const featuredEvents = section === 'all'
    ? followedEvents.filter((event) => filteredEvents.some((filtered) => filtered.id === event.id))
    : [];
  const featuredEventIds = new Set(featuredEvents.map((event) => event.id));
  const listedEvents = section === 'all' && featuredEvents.length
    ? filteredEvents.filter((event) => !featuredEventIds.has(event.id))
    : filteredEvents;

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
    const existingStatus = registrations[selectedEvent.id]?.status;
    const registrationPayload = {
      ...registrationDetails,
      attendee_name: registrationDetails.attendee_name.trim(),
      attendee_student_number: registrationDetails.attendee_student_number.trim(),
      attendee_email: registrationDetails.attendee_email.trim(),
      attendee_program: registrationDetails.attendee_program.trim(),
      attendee_year_level: registrationDetails.attendee_year_level.trim() || null,
      attendee_section: registrationDetails.attendee_section.trim(),
    };
    const result = await supabase.rpc('register_mobile_event', {
      p_event_id: selectedEvent.id,
      p_attendee: registrationPayload,
    });
    setSavingRegistration(false);
    if (result.error) {
      Alert.alert('Registration not completed', result.error.message || 'The event could not be registered. Please try again.');
      return;
    }
    setRegistrations((current) => ({ ...current, [selectedEvent.id]: {
      event_id: selectedEvent.id,
      status: 'registered',
      registered_at: (result.data as any)?.registered_at ?? new Date().toISOString(),
      cancelled_at: null,
      cancellation_reason: null,
    } }));
    setEvents((current) => current.map((event) => event.id === selectedEvent.id ? { ...event, registered_count: event.registered_count + (existingStatus === 'registered' ? 0 : 1) } : event));
    setSelectedEvent((current) => current?.id === selectedEvent.id ? { ...current, registered_count: current.registered_count + (existingStatus === 'registered' ? 0 : 1) } : current);
    setShowRegistrationReview(false);
    Alert.alert('You’re registered', `Your registration for ${selectedEvent.title} is confirmed.`);
  }

  async function cancelRegistration() {
    if (!selectedEvent || registrations[selectedEvent.id]?.status !== 'registered' || cancellingRegistration) return;
    const reason = cancellationReason.trim();
    if (!reason) {
      Alert.alert('Reason required', 'Please tell us why you are cancelling this registration.');
      return;
    }
    setCancellingRegistration(true);
    try {
      const result = await supabase.rpc('cancel_mobile_event', {
        p_event_id: selectedEvent.id,
        p_reason: reason,
      });
      if (result.error) {
        Alert.alert('Could not cancel registration', result.error.message || 'Please try again. Your registration is unchanged.');
        return;
      }
      const cancelledAt = (result.data as any)?.cancelled_at ?? new Date().toISOString();
      setRegistrations((current) => ({ ...current, [selectedEvent.id]: {
        ...current[selectedEvent.id],
        status: 'cancelled',
        cancelled_at: cancelledAt,
        cancellation_reason: reason,
      } }));
      setEvents((current) => current.map((event) => event.id === selectedEvent.id
        ? { ...event, registered_count: Math.max(0, event.registered_count - 1) }
        : event));
      setSelectedEvent((current) => current?.id === selectedEvent.id
        ? { ...current, registered_count: Math.max(0, current.registered_count - 1) }
        : current);
      setShowCancellationForm(false);
      setCancellationReason('');
      Alert.alert('Registration cancelled', `Your registration for ${selectedEvent.title} was cancelled.`);
    } catch (error) {
      Alert.alert('Could not cancel registration', error instanceof Error ? error.message : 'Please try again. Your registration is unchanged.');
    } finally {
      setCancellingRegistration(false);
    }
  }

  async function toggleSavedEvent(event: EventRow) {
    if (!student || savingSavedEventId) return;
    setSavingSavedEventId(event.id);
    const alreadySaved = savedEventIds.includes(event.id);
    const result = alreadySaved
      ? await supabase.from('student_saved_events').delete().eq('student_id', student.id).eq('event_id', event.id)
      : await supabase.from('student_saved_events').insert({ student_id: student.id, event_id: event.id });
    setSavingSavedEventId(null);
    if (result.error) {
      Alert.alert('Could not update saved events', 'Please try again. If this is the first time saving an event, apply the student saved events SQL migration in Supabase.');
      return;
    }
    setSavedEventIds((current) => alreadySaved ? current.filter((id) => id !== event.id) : [...current, event.id]);
  }

  function renderEventCard(event: EventRow, featured = false) {
    const registrationStatus = registrations[event.id]?.status;
    const registered = registrationStatus === 'registered';
    const closed = registrationClosed(event);
    const saved = savedEventIds.includes(event.id);
    const isPast = new Date(event.end_datetime).getTime() < Date.now();
    const followingOrganization = event.organizers.some((host) =>
      (host.organization_role ?? 'host') === 'host' && followedOrganizationIds.includes(host.organization_id));
    return <View key={`${featured ? 'featured-' : ''}${event.id}`} style={[styles.eventCard, featured && styles.featuredCard]}>
      {event.poster_url ? <Image source={{ uri: event.poster_url }} style={styles.poster} resizeMode="cover" /> : null}
      <View style={styles.eventCardBody}>
        <View style={styles.cardMetaRow}>
          <View style={styles.categoryLabelRow}>{featured ? <><Icon name="sparkle" size={13} color={colors.warning} /><Text style={styles.featuredLabel}>Featured · </Text></> : null}<Text style={styles.categoryLabel}>{one(event.category)?.name ?? 'Campus event'}</Text></View>
          <View style={styles.cardActions}>
            {event.status === 'cancelled' ? <Text style={styles.pastBadge}>Event cancelled</Text> : registered ? <Text style={styles.registeredBadge}>Registered</Text> : registrationStatus === 'cancelled' ? <Text style={styles.pastBadge}>Registration cancelled</Text> : null}
            <TouchableOpacity style={styles.saveButton} disabled={savingSavedEventId === event.id} onPress={() => void toggleSavedEvent(event)} accessibilityRole="button" accessibilityLabel={saved ? `Remove ${event.title} from saved events` : `Save ${event.title}`}>
              <Icon name="star" size={19} color={saved ? colors.warning : colors.textMuted} filled={saved} />
            </TouchableOpacity>
          </View>
        </View>
        <Text style={styles.eventTitle}>{event.title}</Text>
        <Text style={styles.eventMeta}>{formatDateTime(event.start_datetime)}</Text>
        <Text style={styles.eventMeta}>{one(event.venue)?.name ?? 'Venue to be announced'}{event.venue_details ? ` · ${event.venue_details}` : ''}</Text>
        <Text style={styles.hostText}>{event.event_type === 'general' ? event.host_name : eventHosts(event, 'host').join(', ') || 'Student organization event'}</Text>
        {followingOrganization ? <Text style={styles.followingOrganization}>Following this organization</Text> : null}
        <TouchableOpacity onPress={() => { setSelectedEvent(event); setShowRegistrationReview(false); }} accessibilityRole="button">
          <Text style={styles.openDetails}>View details  ›</Text>
        </TouchableOpacity>
        {isPast ? <Text style={styles.pastBadge}>Past event</Text> : null}
        {event.status === 'cancelled' ? null : registered ? <Text style={styles.registrationNote}>Your place is reserved</Text> : !isPast && event.registration_required ? <Text style={[styles.registrationNote, closed && styles.closedNote]}>{closed ? 'Registration closed' : 'Registration required'}</Text> : !isPast ? <Text style={styles.registrationNote}>No registration required</Text> : null}
      </View>
    </View>;
  }

  if (loading) return <ScreenSkeleton variant="feed" />;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadEvents(true)} tintColor={colors.primary} />}
      >
        <Text style={styles.eyebrow}>CAMPUS CALENDAR</Text>
        <Text style={styles.heading}>Events</Text>
        <Text style={styles.subtitle}>Discover approved campus events and register in a few steps.</Text>
        <TouchableOpacity style={styles.scanButton} onPress={() => { scannedRef.current = false; setShowScanner(true); }} accessibilityRole="button">
          <View style={styles.scanButtonInner}><Icon name="qrScan" size={18} color={colors.onPrimary} /><Text style={styles.scanButtonText}>Scan event QR</Text></View>
        </TouchableOpacity>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.sectionTabs}>
          {([
            ['all', 'All events'],
            ['registrations', 'My registrations'],
            ['saved', 'Saved events'],
          ] as [EventSection, string][]).map(([key, label]) => <TouchableOpacity key={key} style={[styles.sectionTab, section === key && styles.sectionTabSelected]} onPress={() => setSection(key)}>
            <Text style={[styles.sectionTabText, section === key && styles.sectionTabTextSelected]}>{label}</Text>
          </TouchableOpacity>)}
        </ScrollView>
        <TextInput value={search} onChangeText={setSearch} placeholder="Search events, hosts, or venues" placeholderTextColor={colors.textMuted} style={styles.search} accessibilityLabel="Search events" returnKeyType="search" />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {categories.map((category) => <TouchableOpacity key={category} style={[styles.chip, categoryFilter === category && styles.chipSelected]} onPress={() => setCategoryFilter(category)}><Text style={[styles.chipText, categoryFilter === category && styles.chipTextSelected]}>{category}</Text></TouchableOpacity>)}
        </ScrollView>

        {section === 'registrations' ? <>
          <Text style={styles.registrationFilterLabel}>Registration status</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {([
              ['registered', 'Registered'],
              ['cancelled', 'Cancelled'],
              ['all', 'All statuses'],
            ] as [RegistrationFilter, string][]).map(([key, label]) => <TouchableOpacity key={key} style={[styles.chip, registrationFilter === key && styles.chipSelected]} onPress={() => setRegistrationFilter(key)}>
              <Text style={[styles.chipText, registrationFilter === key && styles.chipTextSelected]}>{label}</Text>
            </TouchableOpacity>)}
          </ScrollView>
        </> : null}

        {error ? <View style={styles.errorBox}><Text style={styles.errorText}>{error}</Text><TouchableOpacity onPress={() => void loadEvents()}><Text style={styles.retryText}>Refresh data</Text></TouchableOpacity></View> : null}
        {featuredEvents.length ? <>
          <View style={styles.listHeadingRow}><Text style={styles.listHeading}>Featured for you</Text><Text style={styles.featureCount}>{featuredEvents.length}</Text></View>
          <Text style={styles.listSubheading}>Upcoming events from organizations you follow</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.featuredCarousel}>
            {featuredEvents.map((event) => renderEventCard(event, true))}
          </ScrollView>
        </> : null}
        <View style={styles.listHeadingRow}><Text style={styles.listHeading}>{section === 'all' ? 'Upcoming events' : section === 'registrations' ? 'My registrations' : 'Saved events'}</Text><Text style={styles.resultCount}>{filteredEvents.length} event{filteredEvents.length === 1 ? '' : 's'}</Text></View>

        {listedEvents.length === 0 && featuredEvents.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>{section === 'registrations' && registrationFilter === 'cancelled' ? 'No cancelled registrations' : section === 'registrations' ? 'No registrations yet' : section === 'saved' ? 'No saved events yet' : events.length ? 'No matching events' : 'No upcoming events yet'}</Text>
            <Text style={styles.emptyText}>{section === 'registrations' && registrationFilter === 'cancelled' ? 'Cancelled event registrations will appear here with their status.' : section === 'registrations' ? 'Events you register for will stay here, including after they end.' : section === 'saved' ? 'Tap the star on an event to save it for later.' : events.length ? 'Try a different search or category.' : 'Approved campus events will appear here.'}</Text>
          </View>
        ) : listedEvents.map((event) => renderEventCard(event))}
      </ScrollView>

      <Modal visible={!!selectedEvent} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => { setSelectedEvent(null); setShowRegistrationReview(false); setShowCancellationForm(false); }}>
        {selectedEvent && <View style={styles.modalScreen}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalHeaderTitle}>{showCancellationForm ? 'Cancel registration' : showRegistrationReview ? 'Review registration' : 'Event details'}</Text>
            <TouchableOpacity onPress={() => { setSelectedEvent(null); setShowRegistrationReview(false); setShowCancellationForm(false); }}><Text style={styles.closeButton}>Close</Text></TouchableOpacity>
          </View>
          <View style={styles.modalBody}>
          <ScrollView contentContainerStyle={styles.modalContent}>
            {!showRegistrationReview && !showCancellationForm ? <>
              <View style={styles.detailHero}>
                {selectedEvent.poster_url ? <Image source={{ uri: selectedEvent.poster_url }} style={styles.detailHeroImage} resizeMode="cover" /> : null}
                <View style={styles.heroShade} />
                <View style={styles.heroText}>
                  <View style={styles.heroBadgeRow}><Icon name="sparkle" size={15} color={colors.accent} /><Text style={styles.heroBadge}>{one(selectedEvent.category)?.name ?? 'Campus event'}</Text></View>
                  <Text style={styles.heroTitle}>{selectedEvent.title}</Text>
                  <Text style={styles.heroHost}>{selectedEvent.event_type === 'general' ? selectedEvent.host_name || 'Campus event' : eventHosts(selectedEvent, 'host').join(', ') || 'Student organization event'}</Text>
                </View>
              </View>

              <View style={styles.eventFacts}>
                <View style={styles.eventFact}><Text style={styles.factLabel}>DATE</Text><Text style={styles.factValue}>{formatShortDate(selectedEvent.start_datetime)}</Text></View>
                <View style={styles.eventFact}><Text style={styles.factLabel}>TIME</Text><Text style={styles.factValue}>{formatShortTime(selectedEvent.start_datetime)}</Text><Text style={styles.factValue}>{formatShortTime(selectedEvent.end_datetime)}</Text></View>
                <View style={styles.eventFact}><Text style={styles.factLabel}>VENUE</Text><Text style={styles.factValue} numberOfLines={2}>{one(selectedEvent.venue)?.name ?? 'To be announced'}</Text></View>
              </View>

              <View style={styles.detailPanel}>
                <Text style={styles.sectionTitle}>About this event</Text>
                <Text style={styles.bodyText}>{selectedEvent.description || 'No event description provided.'}</Text>
              </View>

              <View style={styles.detailPanel}>
                <Text style={styles.sectionTitle}>Event requirements</Text>
                {selectedEvent.eligible_programs.length || selectedEvent.eligible_year_levels.length ? <>
                  {selectedEvent.eligible_programs.length ? <RequirementRow text={`Programs: ${selectedEvent.eligible_programs.join(', ')}`} /> : null}
                  {selectedEvent.eligible_year_levels.length ? <RequirementRow text={`Year levels: ${selectedEvent.eligible_year_levels.map((year) => year <= 4 ? `Year ${year}` : `Grade ${year}`).join(', ')}`} /> : null}
                </> : <RequirementRow text="Open to all APC students" />}
                {selectedEvent.registration_required ? <RequirementRow text="Registration is required" /> : <RequirementRow text="No registration required" />}
                {selectedEvent.venue_details ? <RequirementRow text={`Venue details: ${selectedEvent.venue_details}`} /> : null}
                {eventHosts(selectedEvent, 'partner').length ? <RequirementRow text={`In partnership with ${eventHosts(selectedEvent, 'partner').join(', ')}`} /> : null}
              </View>

              <View style={styles.registrationStatus}>
                <View style={styles.statusCheck}>{selectedRegistration?.status === 'registered' ? <Icon name="check" size={18} color={colors.success} /> : <View style={styles.statusOpenMark} />}</View>
                <View style={styles.statusCopy}>
                  <Text style={styles.statusLabel}>Registration status</Text>
                  <Text style={[styles.statusValue, selectedRegistration?.status === 'registered' && styles.statusRegistered, selectedRegistration?.status === 'cancelled' && styles.statusCancelled]}>{selectedRegistration?.status === 'cancelled' ? 'Registration cancelled' : selectedEvent.status === 'cancelled' ? 'Event cancelled' : selectedRegistration?.status === 'registered' ? 'Registered' : selectedEvent.registration_required ? (cachedEventsOnly ? 'Unavailable offline' : selectedRegistrationError ? 'Closed' : 'Open') : 'Not required'}</Text>
                  <Text style={styles.statusHint}>{selectedRegistration?.status === 'cancelled'
                    ? `Cancelled ${selectedRegistration.cancelled_at ? formatDateTime(selectedRegistration.cancelled_at) : ''}`.trim()
                    : selectedEvent.status === 'cancelled' ? 'Booking history is retained.' : selectedEvent.registration_deadline ? `Closes ${formatDateTime(selectedEvent.registration_deadline)}` : selectedEvent.registration_required ? 'Register before the event starts' : 'You can attend without registering'}</Text>
                </View>
                {selectedEvent.status !== 'cancelled' && selectedEvent.capacity !== null ? <View style={styles.slotsCopy}><Text style={styles.statusLabel}>Slots available</Text><Text style={styles.slotsValue}>{Math.max(0, selectedEvent.capacity - selectedEvent.registered_count)} / {selectedEvent.capacity}</Text></View> : null}
              </View>

              {selectedRegistration?.status === 'cancelled' && selectedRegistration.cancellation_reason ? <View style={styles.detailPanel}><Text style={styles.sectionTitle}>Your cancellation reason</Text><Text style={styles.bodyText}>{selectedRegistration.cancellation_reason}</Text></View> : null}
              {selectedEvent.contact_name || selectedEvent.contact_email ? <View style={styles.detailPanel}><Text style={styles.sectionTitle}>Event contact</Text>{selectedEvent.contact_name ? <Text style={styles.bodyText}>{selectedEvent.contact_name}</Text> : null}{selectedEvent.contact_email ? <TouchableOpacity onPress={() => void Linking.openURL(`mailto:${selectedEvent.contact_email}`)}><Text style={styles.linkText}>{selectedEvent.contact_email}</Text></TouchableOpacity> : null}</View> : null}
              {selectedEvent.status !== 'cancelled' && selectedRegistration?.status === 'registered' ? <>
                <View style={styles.successBox}><Text style={styles.successText}>You are registered for this event.</Text></View>
                <TouchableOpacity style={styles.cancelRegistrationButton} onPress={() => { setCancellationReason(''); setShowCancellationForm(true); }} accessibilityRole="button"><Text style={styles.cancelRegistrationText}>Cancel registration</Text></TouchableOpacity>
              </> : null}
            </> : showCancellationForm ? <>
              <Text style={styles.detailTitle}>{selectedEvent.title}</Text>
              <Text style={styles.bodyText}>Tell us why you are cancelling. Your place will be released and your registration status will stay in your history.</Text>
              <Text style={styles.cancellationLabel}>Cancellation reason (required)</Text>
              <TextInput value={cancellationReason} onChangeText={setCancellationReason} placeholder="Enter your reason" placeholderTextColor={colors.textMuted} style={styles.cancellationInput} multiline maxLength={500} textAlignVertical="top" accessibilityLabel="Required reason for cancelling registration" />
              <Text style={styles.cancellationCount}>{cancellationReason.length}/500</Text>
              <TouchableOpacity disabled={cancellingRegistration || !cancellationReason.trim()} style={[styles.primaryButton, styles.cancelSubmitButton, (cancellingRegistration || !cancellationReason.trim()) && styles.disabledButton]} onPress={() => void cancelRegistration()}>
                {cancellingRegistration ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={styles.primaryButtonText}>Submit reason and cancel</Text>}
              </TouchableOpacity>
              <TouchableOpacity style={styles.secondaryButton} onPress={() => setShowCancellationForm(false)}><Text style={styles.secondaryButtonText}>Keep my registration</Text></TouchableOpacity>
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
          {!showRegistrationReview && !showCancellationForm && selectedEvent.status !== 'cancelled' && selectedEvent.registration_required && selectedRegistration?.status !== 'registered' ? <View style={styles.modalFooter}>
            {selectedRegistrationError ? <Text style={styles.footerError}>{selectedRegistrationError}</Text> : null}
            <TouchableOpacity disabled={!!selectedRegistrationError} style={[styles.primaryButton, styles.footerButton, !!selectedRegistrationError && styles.disabledButton]} onPress={beginRegistrationReview}><Text style={styles.primaryButtonText}>Register for Event</Text></TouchableOpacity>
          </View> : null}
          </View>
        </View>}
      </Modal>

      <Modal visible={showScanner} animationType="slide" onRequestClose={() => setShowScanner(false)}>
        <SafeAreaView style={styles.scannerScreen} edges={['top', 'bottom']}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalHeaderTitle}>Scan event QR</Text>
            <TouchableOpacity onPress={() => setShowScanner(false)}><Text style={styles.closeButton}>Close</Text></TouchableOpacity>
          </View>
          {!cameraPermission ? <View style={styles.scannerMessage}><ActivityIndicator size="large" color={colors.primary} /></View> : !cameraPermission.granted ? (
            <View style={styles.scannerMessage}>
              <Text style={styles.scannerMessageText}>NotifiED needs camera access to scan event QR codes.</Text>
              <TouchableOpacity style={styles.primaryButton} onPress={() => void requestCameraPermission()}><Text style={styles.primaryButtonText}>Allow camera</Text></TouchableOpacity>
            </View>
          ) : <View style={styles.cameraContainer}>
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={({ data }) => void handleScannedQr(data)}
            />
            <View pointerEvents="none" style={styles.scanOverlay}>
              <View style={styles.scanFrame} />
              <Text style={styles.scanHint}>Point your camera at the event QR code</Text>
            </View>
          </View>}
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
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

function RequirementRow({ text }: { text: string }) {
  return <View style={styles.requirementRow}><Icon name="star" size={17} color={colors.warning} /><Text style={styles.requirementText}>{text}</Text></View>;
}

function formatShortDate(value: string) {
  return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatShortTime(value: string) {
  return new Date(value).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: 20, paddingTop: spacing.md, paddingBottom: spacing.xxl },
  sectionTabs: { paddingBottom: spacing.md, paddingRight: spacing.md, gap: spacing.sm },
  sectionTab: { borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, paddingVertical: 9, paddingHorizontal: 15 },
  sectionTabSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  sectionTabText: { color: colors.textMuted, fontSize: 12, fontWeight: '700' },
  sectionTabTextSelected: { color: colors.onPrimary },
  scanButton: { alignSelf: 'flex-start', backgroundColor: colors.primary, borderRadius: radius.pill, paddingVertical: 11, paddingHorizontal: spacing.md, marginBottom: spacing.md },
  scanButtonInner: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  scanButtonText: { color: colors.onPrimary, fontSize: 13, fontWeight: '800' },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  loadingText: { marginTop: spacing.md, color: colors.textMuted, fontSize: 14 },
  eyebrow: { color: colors.primary, fontSize: 11, fontWeight: '800', letterSpacing: 1.2, marginBottom: spacing.xs },
  heading: { color: colors.text, fontSize: 28, fontWeight: '800' },
  subtitle: { color: colors.textMuted, fontSize: 15, lineHeight: 22, marginTop: spacing.xs, marginBottom: spacing.lg },
  search: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.button, paddingHorizontal: spacing.lg, paddingVertical: 14, color: colors.text, marginBottom: spacing.md },
  chipRow: { paddingBottom: spacing.md, paddingRight: spacing.md },
  chip: { borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, paddingVertical: 8, paddingHorizontal: 13, marginRight: spacing.sm },
  chipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  chipTextSelected: { color: colors.onPrimary },
  registrationFilterLabel: { color: colors.text, fontSize: 13, fontWeight: '700', marginBottom: spacing.xs },
  resultCount: { color: colors.textMuted, fontSize: 12, marginBottom: spacing.sm },
  eventCard: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.card, overflow: 'hidden', marginBottom: spacing.lg, ...shadow.card },
  poster: { width: '100%', height: 190, backgroundColor: colors.primaryTint },
  eventCardBody: { padding: spacing.lg },
  cardMetaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  categoryLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  categoryLabel: { color: colors.primary, fontSize: 11, fontWeight: '800', textTransform: 'uppercase', flexShrink: 1 },
  featuredLabel: { color: colors.warning, fontSize: 11, fontWeight: '900', textTransform: 'uppercase' },
  registeredBadge: { color: colors.success, fontSize: 11, fontWeight: '800' },
  eventTitle: { color: colors.text, fontSize: 20, lineHeight: 25, fontWeight: '800', marginTop: spacing.sm },
  eventMeta: { color: colors.textMuted, fontSize: 14, lineHeight: 20, marginTop: spacing.xs },
  hostText: { color: colors.text, fontSize: 13, fontWeight: '600', marginTop: spacing.sm },
  followingOrganization: { color: colors.success, fontSize: 12, fontWeight: '700', marginTop: spacing.xs },
  openDetails: { color: colors.primary, fontSize: 12, fontWeight: '800', marginTop: spacing.md },
  registrationNote: { color: colors.success, fontSize: 12, fontWeight: '700', marginTop: spacing.sm },
  closedNote: { color: colors.danger },
  cardActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  saveButton: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  saveIcon: { color: colors.textMuted, fontSize: 23, lineHeight: 26 },
  saveIconActive: { color: colors.warning },
  featuredCard: { borderColor: colors.accent, borderWidth: 2, width: 310, marginRight: spacing.md },
  featuredCarousel: { paddingBottom: spacing.sm, paddingRight: spacing.md },
  listHeadingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.md, marginBottom: spacing.xs },
  listHeading: { color: colors.text, fontSize: 18, fontWeight: '800' },
  listSubheading: { color: colors.textMuted, fontSize: 12, marginBottom: spacing.sm },
  featureCount: { color: colors.primary, fontSize: 12, fontWeight: '800', backgroundColor: colors.primaryTint, borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 4 },
  pastBadge: { alignSelf: 'flex-start', color: colors.textMuted, backgroundColor: colors.background, borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: 4, marginTop: spacing.sm, fontSize: 11, fontWeight: '700' },
  emptyCard: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.card, padding: spacing.xl, alignItems: 'center' },
  emptyTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  emptyText: { color: colors.textMuted, fontSize: 13, marginTop: spacing.xs, textAlign: 'center' },
  errorBox: { backgroundColor: colors.dangerTint, borderColor: '#F2C9C5', borderWidth: 1, borderRadius: radius.button, padding: spacing.md, marginBottom: spacing.md },
  errorText: { color: colors.danger, fontSize: 13 },
  retryText: { color: colors.primary, fontSize: 13, fontWeight: '700', marginTop: spacing.sm },
  modalScreen: { flex: 1, backgroundColor: colors.background },
  modalBody: { flex: 1 },
  modalHeader: { minHeight: 56, paddingHorizontal: spacing.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomColor: colors.border, borderBottomWidth: 1, backgroundColor: colors.surface },
  modalHeaderTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  closeButton: { color: colors.primary, fontSize: 14, fontWeight: '700' },
  modalContent: { padding: spacing.lg, paddingBottom: spacing.xxl },
  detailPoster: { width: '100%', height: 220, borderRadius: radius.card, backgroundColor: colors.primaryTint, marginBottom: spacing.lg },
  detailHero: { minHeight: 210, borderRadius: radius.card, overflow: 'hidden', backgroundColor: colors.primary, justifyContent: 'flex-end', marginBottom: spacing.md },
  detailHeroImage: StyleSheet.absoluteFill,
  heroShade: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(8, 26, 48, 0.56)' },
  heroText: { padding: spacing.lg },
  heroBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: spacing.sm },
  heroBadge: { color: colors.accent, fontSize: 12, fontWeight: '800', textTransform: 'uppercase' },
  heroTitle: { color: colors.onPrimary, fontSize: 27, lineHeight: 33, fontWeight: '900' },
  heroHost: { color: '#E5EDF7', fontSize: 14, fontWeight: '600', marginTop: spacing.sm },
  eventFacts: { flexDirection: 'row', backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.button, paddingVertical: spacing.md, marginBottom: spacing.md },
  eventFact: { flex: 1, alignItems: 'center', paddingHorizontal: spacing.xs, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: colors.border },
  factIcon: { color: colors.primary, fontSize: 20, fontWeight: '800', marginBottom: 2 },
  factLabel: { color: colors.textMuted, fontSize: 9, fontWeight: '800', letterSpacing: 0.7, marginBottom: 4 },
  factValue: { color: colors.text, fontSize: 11, lineHeight: 15, fontWeight: '700', textAlign: 'center' },
  detailPanel: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.button, padding: spacing.md, marginBottom: spacing.md },
  requirementRow: { flexDirection: 'row', alignItems: 'flex-start', marginTop: spacing.sm, gap: spacing.sm },
  requirementIcon: { color: '#E4AA16', fontSize: 17, fontWeight: '800', lineHeight: 20 },
  requirementText: { color: colors.textMuted, fontSize: 13, lineHeight: 19, flex: 1 },
  registrationStatus: { flexDirection: 'row', alignItems: 'center', padding: spacing.md, backgroundColor: colors.successTint, borderColor: '#B9DEC6', borderWidth: 1, borderRadius: radius.button, marginBottom: spacing.md },
  statusCheck: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#D9F5E9', alignItems: 'center', justifyContent: 'center', marginRight: spacing.sm },
  statusCheckText: { color: '#139B6B', fontSize: 20, fontWeight: '800' },
  statusOpenMark: { width: 13, height: 13, borderWidth: 2, borderColor: colors.success, borderRadius: 8 },
  statusCopy: { flex: 1 },
  statusLabel: { color: colors.textMuted, fontSize: 10 },
  statusValue: { color: colors.success, fontSize: 16, fontWeight: '800', marginTop: 2 },
  statusRegistered: { color: colors.primary },
  statusCancelled: { color: colors.danger },
  statusHint: { color: colors.textMuted, fontSize: 10, marginTop: 2 },
  slotsCopy: { borderLeftColor: '#B6DCCB', borderLeftWidth: 1, paddingLeft: spacing.sm, alignItems: 'flex-start' },
  slotsValue: { color: colors.success, fontSize: 14, fontWeight: '900', marginTop: 3 },
  modalFooter: { padding: spacing.md, backgroundColor: colors.surface, borderTopColor: colors.border, borderTopWidth: 1 },
  footerError: { color: colors.danger, fontSize: 12, marginBottom: spacing.sm },
  footerButton: { marginTop: 0 },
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
  successBox: { backgroundColor: colors.successTint, borderRadius: radius.button, padding: spacing.md, marginTop: spacing.lg },
  successText: { color: colors.success, fontSize: 14, fontWeight: '700' },
  cancelRegistrationButton: { minHeight: 46, borderRadius: radius.button, borderWidth: 1, borderColor: colors.danger, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', marginTop: spacing.md },
  cancelRegistrationText: { color: colors.danger, fontSize: 14, fontWeight: '800' },
  cancellationLabel: { color: colors.text, fontSize: 13, fontWeight: '700', marginTop: spacing.xl, marginBottom: spacing.xs },
  cancellationInput: { minHeight: 130, borderColor: colors.border, borderWidth: 1, borderRadius: radius.button, backgroundColor: colors.surface, color: colors.text, fontSize: 15, lineHeight: 22, padding: spacing.md },
  cancellationCount: { color: colors.textMuted, fontSize: 11, textAlign: 'right', marginTop: spacing.xs },
  cancelSubmitButton: { backgroundColor: colors.danger },
  profileReviewCard: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.card, paddingHorizontal: spacing.md, marginVertical: spacing.lg },
  profileLine: { paddingVertical: spacing.sm, borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth },
  profileLabel: { color: colors.textMuted, fontSize: 11, fontWeight: '600' },
  profileInput: { color: colors.text, fontSize: 14, fontWeight: '700', marginTop: 2, paddingVertical: 5, paddingHorizontal: 7, borderWidth: 1, borderColor: colors.border, borderRadius: 7, backgroundColor: colors.background },
  profileLineLast: { borderBottomWidth: 0 },
  scannerScreen: { flex: 1, backgroundColor: '#07182B' },
  cameraContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  scannerMessage: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: spacing.xl },
  scannerMessageText: { color: colors.text, fontSize: 16, textAlign: 'center', lineHeight: 24 },
  scanOverlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  scanFrame: { width: 250, height: 250, borderWidth: 3, borderColor: '#FFFFFF', borderRadius: 22, backgroundColor: 'transparent' },
  scanHint: { color: '#FFFFFF', fontSize: 14, fontWeight: '700', marginTop: spacing.xl, textAlign: 'center', paddingHorizontal: spacing.xl },
});
