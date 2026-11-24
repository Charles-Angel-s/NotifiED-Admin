import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigation, useRoute } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { supabase } from '../utils/supabase';
import { getSession } from '../utils/auth';
import { readPersistentCache, writePersistentCache } from '../utils/persistentCache';
import { colors, radius, shadow, spacing } from '../theme';
import Icon from '../components/Icon';

type Organization = {
  id: string;
  name: string;
  description: string | null;
  goals: string | null;
  logo_url: string | null;
  category: { name: string } | { name: string }[] | null;
  school: { code: string; name: string } | { code: string; name: string }[] | null;
};

type Contact = {
  id: string;
  organization_id: string;
  name: string | null;
  email: string;
  sort_order: number;
};

type SocialLink = {
  id: string;
  organization_id: string;
  platform: string;
  url: string;
  sort_order: number;
};

type Officer = {
  id: string;
  organization_id: string;
  display_name: string;
  position: string;
};

type HostedEvent = {
  id: string;
  title: string;
  description: string | null;
  start_datetime: string;
  end_datetime: string;
  poster_url: string | null;
  venue: { name: string } | { name: string }[] | null;
  organizers: { organization_id: string; organization_role: string | null }[];
};

type DirectoryData = {
  organizations: Organization[];
  contacts: Contact[];
  socialLinks: SocialLink[];
  officers: Officer[];
  hostedEvents: HostedEvent[];
};

function one<T>(value: T | T[] | null): T | null {
  return Array.isArray(value) ? value[0] ?? null : value;
}

function organizationCategory(org: Organization) {
  return one(org.category)?.name ?? 'Uncategorized';
}

function organizationSchool(org: Organization) {
  const school = one(org.school);
  return school ? `${school.code} · ${school.name}` : 'All schools';
}

function openLink(url: string) {
  const target = /^https?:\/\//i.test(url) ? url : `https://${url}`;
  void Linking.openURL(target);
}

export default function OrganizationScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const [directory, setDirectory] = useState<DirectoryData>({ organizations: [], contacts: [], socialLinks: [], officers: [], hostedEvents: [] });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [schoolFilter, setSchoolFilter] = useState('All');
  const [followedOnly, setFollowedOnly] = useState(false);
  const [selectedOrganization, setSelectedOrganization] = useState<Organization | null>(null);
  const [followedOrganizationIds, setFollowedOrganizationIds] = useState<string[]>([]);
  const [savingFavoriteId, setSavingFavoriteId] = useState<string | null>(null);

  const loadDirectory = useCallback(async (refresh = false) => {
    const cached = await readPersistentCache<DirectoryData>('organizations.directory');
    if (!refresh && cached) {
      setDirectory(cached.data);
      setLoading(false);
    }
    if (refresh) setRefreshing(true);
    else if (!cached) setLoading(true);
    setError('');

    const session = await getSession();
    const followedResult = session?.userId
      ? await supabase.from('student_followed_organizations').select('organization_id').eq('student_id', session.userId)
      : { data: [], error: null };
    if (!followedResult.error) {
      setFollowedOrganizationIds((followedResult.data ?? []).map((row: any) => row.organization_id));
    } else {
      setError('Organizations are loading, but your followed organizations could not be retrieved.');
    }

    const { data: organizations, error: organizationsError } = await supabase
      .from('organizations')
      .select('id,name,description,goals,logo_url,category:organization_categories(name),school:schools(code,name)')
      .eq('status', 'active')
      .order('name');

    if (organizationsError) {
      if (cached) {
        setDirectory(cached.data);
        setError('Showing saved directory information. Refresh when you have a connection to check for updates.');
      } else {
        setError('Could not load the organization directory. Check your connection and try again.');
      }
      setLoading(false);
      setRefreshing(false);
      return;
    }

    const rows = (organizations ?? []) as unknown as Organization[];
    const organizationIds = rows.map((organization) => organization.id);
    if (organizationIds.length === 0) {
      const emptyDirectory = { organizations: [], contacts: [], socialLinks: [], officers: [], hostedEvents: [] };
      setDirectory(emptyDirectory);
      await writePersistentCache('organizations.directory', emptyDirectory);
      setLoading(false);
      setRefreshing(false);
      return;
    }

    const [contactsResult, socialResult, officersResult, eventsResult] = await Promise.all([
      supabase.from('organization_contacts').select('id,organization_id,name,email,sort_order').in('organization_id', organizationIds).order('sort_order'),
      supabase.from('organization_social_links').select('id,organization_id,platform,url,sort_order').in('organization_id', organizationIds).order('sort_order'),
      supabase.from('organization_officer_directory').select('id,organization_id,display_name,position').in('organization_id', organizationIds),
      supabase.from('events')
        .select('id,title,description,start_datetime,end_datetime,poster_url,venue:venues(name),organizers:event_organizers(organization_id,organization_role)')
        .eq('status', 'active')
        .gte('end_datetime', new Date().toISOString())
        .order('start_datetime'),
    ]);

    const detailError = contactsResult.error ?? socialResult.error ?? officersResult.error;
    if (detailError) {
      if (cached) {
        setDirectory(cached.data);
        setError('Showing saved directory information because some details could not be refreshed.');
      } else {
        setError('Organizations loaded, but some directory details could not be read. Please refresh or try again later.');
        setDirectory({ organizations: rows, contacts: [], socialLinks: [], officers: [], hostedEvents: [] });
      }
    } else {
      const nextDirectory: DirectoryData = {
        organizations: rows,
        contacts: (contactsResult.data ?? []) as Contact[],
        socialLinks: (socialResult.data ?? []) as SocialLink[],
        officers: (officersResult.data ?? []) as Officer[],
        hostedEvents: eventsResult.error ? cached?.data.hostedEvents ?? [] : (eventsResult.data ?? []) as unknown as HostedEvent[],
      };
      setDirectory(nextDirectory);
      if (!eventsResult.error) await writePersistentCache('organizations.directory', nextDirectory);
    }
    if (eventsResult.error) setError(cached ? 'Showing saved hosted-event information; pull to refresh when online.' : 'Organizations loaded, but hosted events could not be read. Pull to refresh and try again.');
    setLoading(false);
    setRefreshing(false);
  }, []);

  const toggleFavorite = async (organization: Organization) => {
    const session = await getSession();
    if (!session?.userId) {
      Alert.alert('Sign in required', 'Sign in to follow organizations and see their events in your featured list.');
      return;
    }
    if (savingFavoriteId) return;
    const isFollowing = followedOrganizationIds.includes(organization.id);
    setSavingFavoriteId(organization.id);
    const result = isFollowing
      ? await supabase.from('student_followed_organizations').delete().eq('student_id', session.userId).eq('organization_id', organization.id)
      : await supabase.from('student_followed_organizations').upsert(
          { student_id: session.userId, organization_id: organization.id },
          { onConflict: 'student_id,organization_id', ignoreDuplicates: true },
        );
    setSavingFavoriteId(null);
    if (result.error) {
      Alert.alert('Could not update favorites', 'Please try again. Your organization follow was not saved.');
      return;
    }
    setFollowedOrganizationIds((current) => isFollowing
      ? current.filter((id) => id !== organization.id)
      : current.includes(organization.id) ? current : [...current, organization.id]);
  };

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

  useEffect(() => {
    const organizationId = route.params?.organizationId as string | undefined;
    if (!organizationId || loading) return;
    const organization = directory.organizations.find((item) => item.id === organizationId);
    navigation.setParams({ organizationId: undefined });
    if (organization) setSelectedOrganization(organization);
    else Alert.alert('Organization unavailable', 'This organization is no longer in the directory.');
  }, [directory.organizations, loading, navigation, route.params?.organizationId]);

  const categories = useMemo(() => ['All', ...new Set(directory.organizations.map(organizationCategory))], [directory.organizations]);
  const schools = useMemo(() => ['All', ...new Set(directory.organizations.map((org) => one(org.school)?.code).filter((code): code is string => Boolean(code)))], [directory.organizations]);
  const filterResult = useMemo(() => {
    try {
      const query = search.trim().toLowerCase();
      const organizations = directory.organizations.filter((organization) => {
        if (followedOnly && !followedOrganizationIds.includes(organization.id)) return false;
        if (categoryFilter !== 'All' && organizationCategory(organization) !== categoryFilter) return false;
        if (schoolFilter !== 'All' && one(organization.school)?.code !== schoolFilter) return false;
        if (!query) return true;
        return [organization.name, organization.description, organization.goals, organizationCategory(organization), organizationSchool(organization)]
          .some((value) => value?.toLowerCase().includes(query));
      });
      return { organizations, warning: '' };
    } catch {
      return { organizations: directory.organizations, warning: 'Could not apply the filters. Showing the full organization directory.' };
    }
  }, [directory.organizations, search, categoryFilter, schoolFilter, followedOnly, followedOrganizationIds]);
  const filteredOrganizations = filterResult.organizations;

  const selectedContacts = selectedOrganization ? directory.contacts.filter((contact) => contact.organization_id === selectedOrganization.id) : [];
  const selectedSocialLinks = selectedOrganization ? directory.socialLinks.filter((link) => link.organization_id === selectedOrganization.id) : [];
  const selectedOfficers = selectedOrganization ? directory.officers.filter((officer) => officer.organization_id === selectedOrganization.id) : [];
  const selectedHostedEvents = selectedOrganization
    ? directory.hostedEvents.filter((event) => event.organizers?.some((organizer) => organizer.organization_id === selectedOrganization.id && (!organizer.organization_role || organizer.organization_role === 'host')))
    : [];

  const openOrganization = async (organization: Organization) => {
    const { data, error: lookupError } = await supabase.from('organizations').select('id').eq('id', organization.id).eq('status', 'active').maybeSingle();
    if (lookupError) {
      setSelectedOrganization(organization);
      Alert.alert('Showing saved information', 'The organization could not be checked for updates. Connect to the internet to verify that it is still active.');
      return;
    }
    if (!data) {
      setSelectedOrganization(null);
      Alert.alert('Organization unavailable', 'This organization is no longer available.');
      void loadDirectory(true);
      return;
    }
    setSelectedOrganization(organization);
  };

  if (loading) {
    return <SafeAreaView style={styles.centered} edges={['top']}><ActivityIndicator size="large" color={colors.primary} /><Text style={styles.loadingText}>Loading organizations…</Text></SafeAreaView>;
  }

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadDirectory(true)} tintColor={colors.primary} />}
      >
        <Text style={styles.eyebrow}>CAMPUS DIRECTORY</Text>
        <Text style={styles.heading}>Organizations</Text>
        <Text style={styles.subtitle}>Find student organizations, their contacts, and the schools they serve.</Text>

        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search organizations"
          placeholderTextColor={colors.textMuted}
          style={styles.search}
          accessibilityLabel="Search organizations"
          returnKeyType="search"
        />

        <Text style={styles.filterLabel}>Organizations</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          <FilterChip label="All" selected={!followedOnly} onPress={() => setFollowedOnly(false)} />
          <FilterChip label={`Followed${followedOrganizationIds.length ? ` (${followedOrganizationIds.length})` : ''}`} selected={followedOnly} onPress={() => setFollowedOnly(true)} />
        </ScrollView>

        <Text style={styles.filterLabel}>Category</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {categories.map((category) => <FilterChip key={category} label={category} selected={categoryFilter === category} onPress={() => setCategoryFilter(category)} />)}
        </ScrollView>

        {schools.length > 1 && <>
          <Text style={styles.filterLabel}>School</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {schools.map((school) => <FilterChip key={school} label={school} selected={schoolFilter === school} onPress={() => setSchoolFilter(school)} />)}
          </ScrollView>
        </>}

        {error ? <View style={styles.errorBox}><Text style={styles.errorText}>{error}</Text><TouchableOpacity onPress={() => void loadDirectory()}><Text style={styles.retryText}>Try again</Text></TouchableOpacity></View> : null}
        {filterResult.warning ? <View style={styles.filterWarning}><Text style={styles.filterWarningText}>{filterResult.warning}</Text></View> : null}

        <Text style={styles.resultCount}>{filteredOrganizations.length} organization{filteredOrganizations.length === 1 ? '' : 's'}</Text>
        {filteredOrganizations.length === 0 ? (
          <View style={styles.emptyCard}><Text style={styles.emptyTitle}>{followedOnly && followedOrganizationIds.length === 0 ? 'No followed organizations yet' : directory.organizations.length ? 'No matches found' : 'No organizations yet'}</Text><Text style={styles.emptyText}>{followedOnly && followedOrganizationIds.length === 0 ? 'Tap the star on an organization to follow it.' : directory.organizations.length ? 'Try a different search or filter.' : 'Approved organizations will appear here.'}</Text></View>
        ) : filteredOrganizations.map((organization) => (
          <View key={organization.id} style={styles.organizationCard}>
            <View style={styles.cardTop}>
              {organization.logo_url ? <Image source={{ uri: organization.logo_url }} style={styles.logo} /> : <View style={styles.logoPlaceholder}><Text style={styles.logoInitial}>{organization.name.slice(0, 1).toUpperCase()}</Text></View>}
              <TouchableOpacity style={styles.cardTitleGroup} onPress={() => void openOrganization(organization)} activeOpacity={0.75}>
                <Text style={styles.orgName}>{organization.name}</Text>
                <Text style={styles.orgSchool}>{organizationSchool(organization)}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.favoriteButton}
                disabled={savingFavoriteId === organization.id}
                onPress={() => void toggleFavorite(organization)}
                accessibilityRole="button"
                accessibilityLabel={followedOrganizationIds.includes(organization.id) ? `Unfollow ${organization.name}` : `Follow ${organization.name}`}
              >
                <Icon name="star" size={20} color={followedOrganizationIds.includes(organization.id) ? colors.warning : colors.textMuted} filled={followedOrganizationIds.includes(organization.id)} />
              </TouchableOpacity>
              <TouchableOpacity onPress={() => void openOrganization(organization)} accessibilityRole="button" accessibilityLabel={`View ${organization.name} details`}><Text style={styles.chevron}>›</Text></TouchableOpacity>
            </View>
            <TouchableOpacity onPress={() => void openOrganization(organization)} activeOpacity={0.75}>
              <View style={styles.categoryTag}><Text style={styles.categoryText}>{organizationCategory(organization)}</Text></View>
              {organization.description ? <Text style={styles.description} numberOfLines={3}>{organization.description}</Text> : null}
              <Text style={styles.detailsLink}>View organization details</Text>
            </TouchableOpacity>
          </View>
        ))}
      </ScrollView>

      <Modal visible={!!selectedOrganization} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setSelectedOrganization(null)}>
        {selectedOrganization && <View style={styles.modalScreen}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalHeaderTitle}>Organization details</Text>
            <Pressable onPress={() => setSelectedOrganization(null)} accessibilityRole="button" accessibilityLabel="Close organization details"><Text style={styles.closeButton}>Close</Text></Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.modalContent}>
            {selectedOrganization.logo_url ? <Image source={{ uri: selectedOrganization.logo_url }} style={styles.detailLogo} resizeMode="contain" /> : null}
            <Text style={styles.eyebrow}>{organizationCategory(selectedOrganization)}</Text>
            <Text style={styles.detailTitle}>{selectedOrganization.name}</Text>
            <Text style={styles.detailSchool}>{organizationSchool(selectedOrganization)}</Text>
            <TouchableOpacity
              style={[styles.followButton, followedOrganizationIds.includes(selectedOrganization.id) && styles.followButtonActive]}
              disabled={savingFavoriteId === selectedOrganization.id}
              onPress={() => void toggleFavorite(selectedOrganization)}
              accessibilityRole="button"
            >
              <Icon name="star" size={17} color={colors.primary} filled={followedOrganizationIds.includes(selectedOrganization.id)} />
              <Text style={[styles.followButtonText, followedOrganizationIds.includes(selectedOrganization.id) && styles.followButtonTextActive]}>
                {followedOrganizationIds.includes(selectedOrganization.id) ? 'Following organization' : 'Follow organization'}
              </Text>
            </TouchableOpacity>
            <DetailSection title="About">{selectedOrganization.description || 'No description provided.'}</DetailSection>
            <DetailSection title="Goals">{selectedOrganization.goals || 'No goals listed.'}</DetailSection>

            <Text style={styles.sectionTitle}>AI highlight</Text>
            <Text style={styles.muted}>AI highlights are optional and are not available right now.</Text>
            <TouchableOpacity style={styles.aiButton} onPress={() => Alert.alert('AI highlight unavailable', 'The AI highlight service is not configured yet. You can still browse the organization profile.') }>
              <Text style={styles.aiButtonText}>Try AI highlight</Text>
            </TouchableOpacity>

            <Text style={styles.sectionTitle}>Contacts</Text>
            {selectedContacts.length ? selectedContacts.map((contact) => <View key={contact.id} style={styles.detailRow}>
              {contact.name ? <Text style={styles.detailRowTitle}>{contact.name}</Text> : null}
              <TouchableOpacity onPress={() => void Linking.openURL(`mailto:${contact.email}`)}><Text style={styles.linkText}>{contact.email}</Text></TouchableOpacity>
            </View>) : <Text style={styles.muted}>No contacts listed.</Text>}

            <Text style={styles.sectionTitle}>Social links</Text>
            {selectedSocialLinks.length ? selectedSocialLinks.map((link) => <TouchableOpacity key={link.id} style={styles.detailRow} onPress={() => openLink(link.url)}>
              <Text style={styles.detailRowTitle}>{link.platform}</Text><Text style={styles.linkText} numberOfLines={1}>{link.url}</Text>
            </TouchableOpacity>) : <Text style={styles.muted}>No social links listed.</Text>}

            <Text style={styles.sectionTitle}>Officers</Text>
            {selectedOfficers.length ? selectedOfficers.map((officer) => <View key={officer.id} style={styles.officerRow}><Text style={styles.detailRowTitle}>{officer.display_name}</Text><Text style={styles.muted}>{officer.position}</Text></View>) : <Text style={styles.muted}>No officers listed.</Text>}

            <Text style={styles.sectionTitle}>Hosted events</Text>
            {selectedHostedEvents.length ? selectedHostedEvents.map((event) => (
              <TouchableOpacity
                key={event.id}
                style={styles.eventCard}
                activeOpacity={0.82}
                accessibilityRole="button"
                accessibilityLabel={`Open ${event.title} in Events`}
                onPress={() => {
                  setSelectedOrganization(null);
                  navigation.navigate('Events', { eventId: event.id });
                }}
              >
                <Text style={styles.eventTitle}>{event.title}</Text>
                <Text style={styles.muted}>{formatEventDate(event.start_datetime)}</Text>
                <Text style={styles.muted}>{one(event.venue)?.name ?? 'Venue to be announced'}</Text>
              </TouchableOpacity>
            )) : <Text style={styles.muted}>No upcoming events hosted by this organization.</Text>}
          </ScrollView>
        </View>}
      </Modal>
    </SafeAreaView>
  );
}

function FilterChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return <TouchableOpacity onPress={onPress} style={[styles.chip, selected && styles.chipSelected]}><Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text></TouchableOpacity>;
}

function DetailSection({ title, children }: { title: string; children: string }) {
  return <View style={styles.textSection}><Text style={styles.sectionTitle}>{title}</Text><Text style={styles.bodyText}>{children}</Text></View>;
}

function formatEventDate(value: string) {
  return new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: 20, paddingTop: spacing.md, paddingBottom: spacing.xxl },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  loadingText: { marginTop: spacing.md, color: colors.textMuted, fontSize: 14 },
  eyebrow: { color: colors.primary, fontSize: 11, fontWeight: '800', letterSpacing: 1.2, marginBottom: spacing.xs },
  heading: { color: colors.text, fontSize: 30, fontWeight: '800', letterSpacing: -0.5 },
  subtitle: { color: colors.textMuted, fontSize: 15, lineHeight: 22, marginTop: spacing.xs, marginBottom: spacing.lg },
  search: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.button, paddingHorizontal: spacing.md, paddingVertical: 13, color: colors.text, marginBottom: spacing.md },
  filterLabel: { color: colors.text, fontSize: 12, fontWeight: '700', marginBottom: spacing.xs },
  chipRow: { paddingBottom: spacing.md, paddingRight: spacing.md },
  chip: { borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, paddingVertical: 8, paddingHorizontal: 13, marginRight: spacing.sm },
  chipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  chipTextSelected: { color: colors.onPrimary },
  resultCount: { color: colors.textMuted, fontSize: 13, marginBottom: spacing.sm },
  organizationCard: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.card, padding: spacing.lg, marginBottom: spacing.md, ...shadow.card },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  logo: { width: 52, height: 52, borderRadius: 12, backgroundColor: colors.primaryTint },
  logoPlaceholder: { width: 52, height: 52, borderRadius: 12, backgroundColor: colors.primaryTint, alignItems: 'center', justifyContent: 'center' },
  logoInitial: { color: colors.primary, fontSize: 22, fontWeight: '800' },
  cardTitleGroup: { flex: 1 },
  favoriteButton: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  favoriteIcon: { color: colors.textMuted, fontSize: 24, lineHeight: 27 },
  favoriteIconActive: { color: colors.warning },
  orgName: { color: colors.text, fontSize: 17, fontWeight: '800' },
  orgSchool: { color: colors.textMuted, fontSize: 12, marginTop: 3 },
  chevron: { color: colors.textMuted, fontSize: 26, marginLeft: spacing.xs },
  categoryTag: { alignSelf: 'flex-start', backgroundColor: colors.primaryTint, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 5, marginTop: spacing.md },
  categoryText: { color: colors.primary, fontSize: 11, fontWeight: '700' },
  description: { color: colors.textMuted, fontSize: 14, lineHeight: 21, marginTop: spacing.sm },
  detailsLink: { color: colors.primary, fontSize: 12, fontWeight: '700', marginTop: spacing.md },
  emptyCard: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.card, padding: spacing.xl, alignItems: 'center' },
  emptyTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  emptyText: { color: colors.textMuted, fontSize: 13, marginTop: spacing.xs, textAlign: 'center' },
  errorBox: { backgroundColor: colors.dangerTint, borderColor: '#F2C9C5', borderWidth: 1, borderRadius: radius.button, padding: spacing.md, marginBottom: spacing.md },
  errorText: { color: colors.danger, fontSize: 13 },
  filterWarning: { backgroundColor: colors.warningTint, borderColor: '#F1D58A', borderWidth: 1, borderRadius: radius.button, padding: spacing.md, marginBottom: spacing.md },
  filterWarningText: { color: colors.warning, fontSize: 13 },
  retryText: { color: colors.primary, fontSize: 13, fontWeight: '700', marginTop: spacing.sm },
  modalScreen: { flex: 1, backgroundColor: colors.background },
  modalHeader: { minHeight: 56, paddingHorizontal: spacing.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomColor: colors.border, borderBottomWidth: 1, backgroundColor: colors.surface },
  modalHeaderTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  closeButton: { color: colors.primary, fontSize: 14, fontWeight: '700' },
  modalContent: { padding: spacing.lg, paddingBottom: spacing.xxl },
  detailLogo: { width: 104, height: 104, alignSelf: 'center', marginBottom: spacing.lg, borderRadius: radius.card, backgroundColor: colors.surface },
  detailTitle: { color: colors.text, fontSize: 25, fontWeight: '800' },
  detailSchool: { color: colors.textMuted, fontSize: 13, marginTop: spacing.xs },
  followButton: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.md, borderColor: colors.border, borderWidth: 1, borderRadius: radius.pill, paddingVertical: spacing.sm, paddingHorizontal: spacing.md },
  followButtonActive: { backgroundColor: colors.primaryTint },
  followButtonText: { color: colors.primary, fontSize: 13, fontWeight: '700' },
  followButtonTextActive: { color: colors.primary },
  textSection: { marginTop: spacing.lg },
  sectionTitle: { color: colors.text, fontSize: 17, fontWeight: '800', marginTop: spacing.xl, marginBottom: spacing.xs },
  bodyText: { color: colors.textMuted, fontSize: 14, lineHeight: 21 },
  detailRow: { paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  detailRowTitle: { color: colors.text, fontSize: 13, fontWeight: '700' },
  linkText: { color: colors.primary, fontSize: 13, marginTop: 3 },
  muted: { color: colors.textMuted, fontSize: 13, paddingVertical: spacing.xs },
  officerRow: { paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  eventCard: { backgroundColor: colors.primaryTint, borderColor: colors.primaryTint, borderWidth: 1, borderRadius: radius.button, padding: spacing.md, marginTop: spacing.sm },
  eventTitle: { color: colors.text, fontSize: 15, fontWeight: '800', marginBottom: spacing.xs },
  aiButton: { alignSelf: 'flex-start', marginTop: spacing.sm, borderColor: colors.border, borderWidth: 1, borderRadius: radius.pill, paddingVertical: spacing.sm, paddingHorizontal: spacing.md },
  aiButtonText: { color: colors.primary, fontWeight: '700', fontSize: 13 },
});
