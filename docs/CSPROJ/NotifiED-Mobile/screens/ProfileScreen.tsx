import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AcademicFields, { type AcademicValue } from '../components/AcademicFields';
import { clearSession, getSession } from '../utils/auth';
import { fetchSchoolsAndPrograms, yearLevelOptionsFor, type Program, type School } from '../utils/catalog';
import { supabase } from '../utils/supabase';
import { colors, radius, shadow, spacing } from '../theme';
import Icon from '../components/Icon';
import ScreenSkeleton from '../components/ScreenSkeleton';

type StudentRow = {
  id: string;
  email: string;
  full_name: string;
  student_number: string;
  program_code: string;
  year_level: string | null;
  section: string;
};

export default function ProfileScreen({ navigation }: any) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [student, setStudent] = useState<StudentRow | null>(null);
  const [schools, setSchools] = useState<School[]>([]);
  const [programs, setPrograms] = useState<Program[]>([]);
  const [academic, setAcademic] = useState<AcademicValue>({
    schoolId: null,
    programId: null,
    yearLevel: '',
    section: '',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const session = await getSession();
      if (!session?.userId) {
        setLoadError('Your sign-in session is missing. Sign out and sign in again.');
        return;
      }

      const [catalog, studentResult] = await Promise.all([
        fetchSchoolsAndPrograms(),
        supabase
          .from('student')
          .select('id,email,full_name,student_number,program_code,year_level,section')
          .eq('id', session.userId)
          .maybeSingle(),
      ]);

      if (studentResult.error) throw studentResult.error;
      if (!studentResult.data) {
        setLoadError('No student profile was found for this account. Try signing out and signing in again.');
        return;
      }

      const row = studentResult.data as StudentRow;
      const selectedProgram = catalog.programs.find((program) => program.code === row.program_code);
      setStudent(row);
      setSchools(catalog.schools);
      setPrograms(catalog.programs);
      setAcademic({
        schoolId: selectedProgram?.school_id ?? null,
        programId: selectedProgram?.id ?? null,
        yearLevel: row.year_level == null ? '' : String(row.year_level),
        section: row.section ?? '',
      });
    } catch (error) {
      console.error('Could not load student profile:', error);
      setLoadError('We couldn’t load your profile. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const yearOptions = yearLevelOptionsFor(programs, academic.programId);
  const hasAcademicChanges = Boolean(student && (
    programs.find((program) => program.id === academic.programId)?.code !== student.program_code ||
    (academic.yearLevel || null) !== student.year_level ||
    academic.section.trim() !== student.section
  ));
  const initials = student?.full_name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase() ?? '';

  const handleSave = async () => {
    const selectedProgram = programs.find((program) => program.id === academic.programId);
    if (!student || !selectedProgram) {
      Alert.alert('Choose a program', 'Select your school and program before saving your academic details.');
      return;
    }
    if ((yearOptions.length > 0 && !academic.yearLevel) || !academic.section.trim()) {
      Alert.alert('Complete your details', 'Choose your year level and enter your section before saving.');
      return;
    }

    setSaving(true);
    const updated = {
      program_code: selectedProgram.code,
      year_level: academic.yearLevel || null,
      section: academic.section.trim(),
    };
    const { error } = await supabase.from('student').update(updated).eq('id', student.id);
    setSaving(false);

    if (error) {
      console.error('Could not save student profile:', error);
      Alert.alert('Could not save changes', 'Please try again. Your profile has not been updated.');
      return;
    }

    setStudent({ ...student, ...updated });
    Alert.alert('Saved', 'Your academic information has been updated.');
  };

  const handleLogout = async () => {
    await clearSession();
    navigation.reset({ index: 0, routes: [{ name: 'Login' }] });
  };

  if (loading) {
    return <ScreenSkeleton variant="profile" />;
  }

  if (!student) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <View style={styles.errorState}>
          <Text style={styles.brand}>Notifi<Text style={styles.brandAccent}>ED</Text></Text>
          <Text style={styles.errorTitle}>Profile unavailable</Text>
          <Text style={styles.errorMessage}>{loadError || 'Could not load your profile.'}</Text>
          <TouchableOpacity style={styles.saveButton} onPress={() => void loadData()} accessibilityRole="button">
            <Text style={styles.saveButtonText}>Try again</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.logoutButton} onPress={handleLogout} accessibilityRole="button">
            <Text style={styles.logoutText}>Sign out</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <View style={styles.topBar}>
          <View>
            <Text style={styles.brand}>Notifi<Text style={styles.brandAccent}>ED</Text></Text>
            <Text style={styles.topBarSubtitle}>Profile Management</Text>
          </View>
          <View style={styles.headerAvatar}>
            <Text style={styles.headerAvatarText}>{initials || 'S'}</Text>
          </View>
        </View>

        <Text style={styles.heading}>Manage your profile</Text>
        <Text style={styles.headingCaption}>Keep your personal and academic information up to date.</Text>
        <Text style={styles.sectionTitle}>Personal information</Text>

        <Text style={styles.label}>Full Name</Text>
        <View style={styles.readOnlyField}>
          <Icon name="profile" size={18} color={colors.primary} /><View style={styles.fieldDivider} />
          <Text style={styles.readOnlyFieldText}>{student.full_name}</Text>
        </View>

        <Text style={styles.label}>Student ID</Text>
        <View style={styles.readOnlyField}>
          <Icon name="calendar" size={18} color={colors.primary} /><View style={styles.fieldDivider} />
          <Text style={styles.readOnlyFieldText}>{student.student_number}</Text>
        </View>

        <View style={styles.academicFields}>
          <AcademicFields schools={schools} programs={programs} value={academic} onChange={setAcademic} />
        </View>

        <TouchableOpacity
          style={styles.privacyCard}
          onPress={() => Alert.alert(
            'Privacy & security',
            'Your account uses APC Microsoft sign-in. Password and account security are managed through your APC Microsoft account.'
          )}
          accessibilityRole="button"
        >
          <View style={styles.privacyIcon}><Icon name="lock" size={19} color={colors.primary} /></View>
          <View style={styles.privacyCopy}>
            <Text style={styles.privacyTitle}>Privacy & security</Text>
            <Text style={styles.privacySubtitle}>Manage your password and account privacy.</Text>
          </View>
          <Text style={styles.privacyChevron}>›</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.saveButton, (!hasAcademicChanges || saving) && styles.saveButtonDisabled]}
          disabled={!hasAcademicChanges || saving}
          onPress={handleSave}
          accessibilityRole="button"
        >
          {saving ? <ActivityIndicator color={colors.primary} /> : <Text style={styles.saveButtonText}>Save changes</Text>}
        </TouchableOpacity>

        <TouchableOpacity style={styles.logoutButton} onPress={handleLogout} accessibilityRole="button">
          <Text style={styles.logoutText}>Sign out</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  centered: { alignItems: 'center', justifyContent: 'center' },
  scrollContent: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 40 },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 28 },
  brand: { color: colors.primary, fontSize: 22, fontWeight: '800' },
  brandAccent: { color: colors.accent },
  topBarSubtitle: { color: colors.textMuted, fontSize: 12, fontWeight: '600', marginTop: 1 },
  headerAvatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.primary, borderWidth: 3, borderColor: colors.surface, alignItems: 'center', justifyContent: 'center', ...shadow.card },
  headerAvatarText: { color: colors.onPrimary, fontSize: 15, fontWeight: '800' },
  heading: { color: colors.text, fontSize: 28, fontWeight: '800', letterSpacing: -0.4, marginBottom: 6 },
  headingCaption: { color: colors.textMuted, fontSize: 14, lineHeight: 21, marginBottom: 24 },
  sectionTitle: { color: colors.text, fontSize: 17, fontWeight: '800', marginBottom: 2 },
  label: { color: colors.text, fontSize: 12, fontWeight: '700', marginBottom: 6, marginTop: 11 },
  readOnlyField: { minHeight: 52, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.button, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center' },
  fieldIcon: { width: 28, textAlign: 'center', color: colors.primary, fontSize: 19, fontWeight: '700' },
  fieldDivider: { height: 22, width: 1, backgroundColor: colors.border, marginHorizontal: 11 },
  readOnlyFieldText: { color: colors.text, fontSize: 15, flex: 1, fontWeight: '600' },
  academicFields: { marginTop: 2 },
  privacyCard: { minHeight: 76, marginTop: 20, padding: 14, borderRadius: radius.card, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, flexDirection: 'row', alignItems: 'center', ...shadow.card },
  privacyIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primaryTint, alignItems: 'center', justifyContent: 'center', marginRight: 11 },
  privacyIconText: { color: colors.primary, fontSize: 20, fontWeight: '800' },
  privacyCopy: { flex: 1 },
  privacyTitle: { color: colors.text, fontSize: 13, fontWeight: '800' },
  privacySubtitle: { color: colors.textMuted, fontSize: 11, lineHeight: 16, marginTop: 2 },
  privacyChevron: { color: colors.primary, fontSize: 25, marginLeft: 8 },
  saveButton: { backgroundColor: colors.accent, borderRadius: radius.button, minHeight: 50, alignItems: 'center', justifyContent: 'center', marginTop: 18 },
  saveButtonDisabled: { backgroundColor: '#E8EDF3' },
  saveButtonText: { color: colors.primary, fontWeight: '800', fontSize: 15 },
  logoutButton: { alignItems: 'center', paddingVertical: 17, marginTop: 2 },
  logoutText: { color: colors.primary, fontSize: 14, fontWeight: '800' },
  errorState: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  errorTitle: { color: colors.text, fontSize: 20, fontWeight: '800', marginTop: spacing.xl },
  errorMessage: { color: colors.textMuted, fontSize: 14, lineHeight: 21, textAlign: 'center', marginTop: spacing.sm },
});
