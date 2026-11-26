import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, Animated, Easing, Keyboard, KeyboardAvoidingView, Platform,
  ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../utils/supabase';
import { clearSession, markProfileCompleted } from '../utils/auth';
import {
  fetchOrganizations, fetchSchoolsAndPrograms, yearLevelOptionsFor,
  type Org, type Program, type School,
} from '../utils/catalog';
import AcademicFields, { type AcademicValue } from '../components/AcademicFields';
import OrgFollowPicker from '../components/OrgFollowPicker';
import { TextField } from '../components/FormFields';
import { FadeInUp, PressableScale } from '../components/motion';
import { colors, radius, shadow, spacing } from '../theme';
import Icon from '../components/Icon';
import ScreenSkeleton from '../components/ScreenSkeleton';

const STEP_LABELS = ['Your Information', 'Preferences', 'Done'];

const formatStudentId = (raw: string) => {
  const digits = raw.replace(/\D/g, '').slice(0, 10);
  if (digits.length <= 4) return digits;
  return `${digits.slice(0, 4)}-${digits.slice(4)}`;
};

const buildFullName = (first: string, middle: string, last: string) =>
  [first.trim(), middle.trim(), last.trim()].filter(Boolean).join(' ');

// ---------------------------------------------------------------------------
// Decorative / motion pieces
// ---------------------------------------------------------------------------

// A soft circle that drifts up and down forever (hero decoration).
function FloatingBlob({ size, color, style, delay = 0 }: { size: number; color: string; style: object; delay?: number }) {
  const drift = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(drift, { toValue: 1, duration: 3200, delay, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(drift, { toValue: 0, duration: 3200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [drift, delay]);

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        { position: 'absolute', width: size, height: size, borderRadius: size / 2, backgroundColor: color },
        style,
        { transform: [{ translateY: drift.interpolate({ inputRange: [0, 1], outputRange: [0, 14] }) }] },
      ]}
    />
  );
}

function StepDot({ index, step }: { index: number; step: number }) {
  const active = step >= index;
  const done = step > index;
  const scale = useRef(new Animated.Value(active ? 1 : 0.85)).current;

  useEffect(() => {
    Animated.spring(scale, { toValue: active ? 1 : 0.85, friction: 5, useNativeDriver: true }).start();
  }, [active, scale]);

  return (
    <Animated.View style={[styles.dot, active && styles.dotActive, { transform: [{ scale }] }]}>
      {done ? <Icon name="check" size={14} color={colors.primary} /> : <Text style={[styles.dotText, active && styles.dotTextActive]}>{index}</Text>}
    </Animated.View>
  );
}

function StepLine({ filled }: { filled: boolean }) {
  const fill = useRef(new Animated.Value(filled ? 1 : 0)).current;

  useEffect(() => {
    Animated.timing(fill, {
      toValue: filled ? 1 : 0,
      duration: 380,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [filled, fill]);

  return (
    <View style={styles.line}>
      <Animated.View
        style={[styles.lineFill, { width: fill.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]}
      />
    </View>
  );
}

function StepIndicator({ step }: { step: number }) {
  return (
    <View>
      <View style={styles.stepRow}>
        <StepDot index={1} step={step} />
        <StepLine filled={step >= 2} />
        <StepDot index={2} step={step} />
        <StepLine filled={step >= 3} />
        <StepDot index={3} step={step} />
      </View>
      <View style={styles.stepLabels}>
        {STEP_LABELS.map((label, i) => (
          <Text key={label} style={[styles.stepLabel, step === i + 1 && styles.stepLabelActive]}>
            {label}
          </Text>
        ))}
      </View>
    </View>
  );
}

// A sparkle that floats up and fades, looping (success screen).
function Sparkle({ left, delay }: { left: number; delay: number }) {
  const t = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(t, { toValue: 1, duration: 2200, delay, easing: Easing.out(Easing.quad), useNativeDriver: true })
    );
    loop.start();
    return () => loop.stop();
  }, [t, delay]);

  return (
    <Animated.View
      style={{
        position: 'absolute',
        left,
        bottom: 20,
        opacity: t.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 1, 0] }),
        transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [0, -70] }) }],
      }}
    >
      <Icon name="sparkle" size={18} color={colors.accent} />
    </Animated.View>
  );
}

function SuccessBadge() {
  const scale = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.spring(scale, { toValue: 1, friction: 4, tension: 60, useNativeDriver: true }).start();
  }, [scale]);

  return (
    <View style={styles.successWrap}>
      <Sparkle left={30} delay={0} />
      <Sparkle left={120} delay={500} />
      <Sparkle left={210} delay={1000} />
      <Animated.View style={[styles.successCircle, { transform: [{ scale }] }]}>
        <Icon name="check" size={44} color={colors.onPrimary} />
      </Animated.View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------

export default function ProfileSetupScreen({ navigation, route }: any) {
  const insets = useSafeAreaInsets();
  const emailParam: string = route?.params?.email ?? '';
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [saving, setSaving] = useState(false);

  // Data from the database
  const [catalogState, setCatalogState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [schools, setSchools] = useState<School[]>([]);
  const [programs, setPrograms] = useState<Program[]>([]);
  const [organizations, setOrganizations] = useState<Org[]>([]);

  // Step 1
  const [firstName, setFirstName] = useState('');
  const [middleName, setMiddleName] = useState('');
  const [lastName, setLastName] = useState('');
  const [studentId, setStudentId] = useState('');
  const [academic, setAcademic] = useState<AcademicValue>({
    schoolId: null,
    programId: null,
    yearLevel: '',
    section: '',
  });

  // Step 2
  const [selectedOrgIds, setSelectedOrgIds] = useState<string[]>([]);

  const loadCatalog = useCallback(async () => {
    setCatalogState('loading');
    try {
      const [catalog, orgs] = await Promise.all([
        fetchSchoolsAndPrograms(),
        fetchOrganizations().catch(() => [] as Org[]), // no organizations is fine
      ]);
      setSchools(catalog.schools);
      setPrograms(catalog.programs);
      setOrganizations(orgs);
      setCatalogState('ready');
    } catch (err) {
      console.error(err);
      setCatalogState('error');
    }
  }, []);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  }, [step]);

  const yearOptions = yearLevelOptionsFor(programs, academic.programId);
  const canContinue = Boolean(
    firstName.trim() &&
      lastName.trim() &&
      studentId &&
      academic.schoolId !== null &&
      academic.programId !== null &&
      (yearOptions.length === 0 || academic.yearLevel) &&
      academic.section.trim()
  );

  const toggleOrg = (id: string) =>
    setSelectedOrgIds((prev) => (prev.includes(id) ? prev.filter((o) => o !== id) : [...prev, id]));

  const handleFinish = async () => {
    if (saving || academic.programId === null) return;
    Keyboard.dismiss();
    setSaving(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      const user = userData.user;
      if (!user) {
        Alert.alert('Session expired', 'Please log in again.');
        return;
      }
      const accountEmail = user.email ?? emailParam;
      if (!accountEmail) {
        Alert.alert('Could not read your email address', 'Please log out and sign in again.');
        return;
      }

      const { error } = await supabase.from('student').insert({
        id: user.id,
        email: accountEmail,
        full_name: buildFullName(firstName, middleName, lastName),
        student_number: studentId,
        program_id: academic.programId,
        year_level: academic.yearLevel ? Number(academic.yearLevel) : null,
        section: academic.section.trim(),
      });

      if (error) {
        console.error('Supabase insert error:', error);
        if (error.code === '23505' && error.message.includes('student_number')) {
          Alert.alert(
            'Student ID already registered',
            'This Student ID is already linked to another account. Double-check your ID or contact the SAO if you believe this is an error.'
          );
          return;
        }
        // A profile for this account already exists: carry on as if it just saved.
        if (!(error.code === '23505' && error.message.includes('student_pkey'))) {
          Alert.alert('Error', 'Could not save your profile. Please try again.');
          return;
        }
      }

      await markProfileCompleted(user.id);

      if (selectedOrgIds.length > 0) {
        const { error: followError } = await supabase.from('student_followed_organizations').upsert(
          selectedOrgIds.map((organization_id) => ({ student_id: user.id, organization_id })),
          { onConflict: 'student_id,organization_id', ignoreDuplicates: true }
        );
        if (followError) console.warn('Could not save followed organizations:', followError);
      }

      setStep(3);
    } catch (err) {
      console.error(err);
      Alert.alert('Error', 'Could not save your profile. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const goHome = () => navigation.reset({ index: 0, routes: [{ name: 'Dashboard' }] });

  const handleTemporarySignOut = () => {
    Alert.alert('Sign out?', 'You can sign in again with your Microsoft account.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: async () => {
          try {
            await clearSession();
            navigation.reset({ index: 0, routes: [{ name: 'Login' }] });
          } catch (error) {
            console.error('Could not sign out:', error);
            Alert.alert('Sign out failed', 'Please try again.');
          }
        },
      },
    ]);
  };

  const heading =
    step === 1 ? "Let's set up your profile!" : step === 2 ? 'What are you into?' : "You're all set!";
  const subheading =
    step === 1
      ? 'Tell us a little about yourself so we can personalize your NotifiED experience.'
      : step === 2
      ? 'Pick a few categories, then tap the organizations you want to hear from.'
      : `Welcome to NotifiED, ${firstName.trim() || 'student'}!`;

  if (catalogState === 'loading') return <ScreenSkeleton variant="setup" />;

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <StatusBar style="light" />
      <ScrollView
        ref={scrollRef}
        style={styles.flex}
        contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + spacing.xxl }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Hero */}
        <View style={[styles.hero, { paddingTop: insets.top + spacing.lg }]}>
          <FloatingBlob size={170} color="rgba(242,201,76,0.14)" style={{ top: -50, right: -40 }} />
          <FloatingBlob size={110} color="rgba(255,255,255,0.07)" style={{ bottom: 40, left: -30 }} delay={900} />

          <FadeInUp distance={8}>
            <Text style={styles.brand}>
              Notifi<Text style={styles.brandAccent}>ED</Text>
            </Text>
          </FadeInUp>

          <FadeInUp key={`hero-${step}`} delay={80} style={styles.heroText}>
            <Text style={styles.heading}>{heading}</Text>
            <Text style={styles.subheading}>{subheading}</Text>
          </FadeInUp>

          <StepIndicator step={step} />
        </View>

        {/* Card */}
        <View style={styles.card}>
          {catalogState === 'error' && (
            <View style={styles.stateBox}>
              <Icon name="search" size={32} color={colors.primary} />
              <Text style={styles.stateTitle}>Couldn't load the form</Text>
              <Text style={styles.stateText}>Check your connection and try again.</Text>
              <PressableScale onPress={loadCatalog} style={[styles.primaryButton, styles.retryButton]}>
                <Text style={styles.primaryText}>Try again</Text>
              </PressableScale>
            </View>
          )}

          {catalogState === 'ready' && step === 1 && (
            <View key="step-1">
              <FadeInUp delay={0}>
                <TextField label="First Name" placeholder="Enter your first name" value={firstName}
                  onChangeText={setFirstName} autoCapitalize="words" />
              </FadeInUp>
              <FadeInUp delay={60} style={styles.group}>
                <TextField label="Middle Name" optional placeholder="Enter your middle name" value={middleName}
                  onChangeText={setMiddleName} autoCapitalize="words" />
              </FadeInUp>
              <FadeInUp delay={120} style={styles.group}>
                <TextField label="Last Name" placeholder="Enter your last name" value={lastName}
                  onChangeText={setLastName} autoCapitalize="words" />
              </FadeInUp>
              <FadeInUp delay={180} style={styles.group}>
                <TextField label="Student ID" placeholder="e.g. 2020-100000" value={studentId}
                  onChangeText={(text) => setStudentId(formatStudentId(text))}
                  keyboardType="number-pad" maxLength={11} />
              </FadeInUp>
              <FadeInUp delay={240}>
                <AcademicFields schools={schools} programs={programs} value={academic} onChange={setAcademic} />
              </FadeInUp>

              <FadeInUp delay={300} style={styles.infoBox}>
                <View style={styles.infoTitleRow}><Icon name="lock" size={15} color={colors.primary} /><Text style={styles.infoTitle}>Your information is safe</Text></View>
                <Text style={styles.infoText}>
                  We only use your information to personalize your experience and will never share it.
                </Text>
              </FadeInUp>

              <FadeInUp delay={360}>
                <PressableScale
                  disabled={!canContinue}
                  onPress={() => setStep(2)}
                  style={[styles.primaryButton, !canContinue && styles.buttonDisabled]}
                >
                  <Text style={styles.primaryText}>Continue →</Text>
                </PressableScale>
              </FadeInUp>
            </View>
          )}

          {catalogState === 'ready' && step === 2 && (
            <View key="step-2">
              <FadeInUp>
                <Text style={styles.cardTitle}>Follow organizations</Text>
                <Text style={styles.cardHint}>Optional. You can change this later from your profile.</Text>
              </FadeInUp>

              <FadeInUp delay={80} style={styles.group}>
                <OrgFollowPicker
                  organizations={organizations}
                  selectedIds={selectedOrgIds}
                  onToggle={toggleOrg}
                  suggestedSchoolId={academic.schoolId}
                />
              </FadeInUp>

              <FadeInUp delay={160} style={styles.group}>
                <PressableScale
                  disabled={saving}
                  onPress={handleFinish}
                  style={[styles.primaryButton, saving && styles.buttonDisabled]}
                >
                  {saving ? <ActivityIndicator color={colors.onAccent} /> : <Text style={styles.primaryText}>Finish →</Text>}
                </PressableScale>
                <PressableScale disabled={saving} onPress={() => setStep(1)} style={styles.backButton}>
                  <Text style={styles.backText}>← Back</Text>
                </PressableScale>
              </FadeInUp>
            </View>
          )}

          {step === 3 && (
            <View key="step-3" style={styles.doneBox}>
              <SuccessBadge />
              <FadeInUp delay={300}>
                <Text style={styles.doneTitle}>Profile saved</Text>
                <Text style={styles.doneText}>
                  Your campus events and organizations are ready for you.
                </Text>
              </FadeInUp>
              <FadeInUp delay={450} style={styles.doneButtonWrap}>
                <PressableScale onPress={goHome} style={styles.primaryButton}>
                  <Text style={styles.primaryText}>Let's go →</Text>
                </PressableScale>
              </FadeInUp>
            </View>
          )}
        </View>

        <PressableScale
          disabled={saving}
          onPress={handleTemporarySignOut}
          style={[styles.temporarySignOutButton, saving && styles.buttonDisabled]}
        >
          <Text style={styles.temporarySignOutText}>Temporary sign out</Text>
        </PressableScale>

      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  scroll: { paddingBottom: spacing.xxl },

  hero: {
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: 68,
    borderBottomLeftRadius: 34,
    borderBottomRightRadius: 34,
    overflow: 'hidden',
  },
  brand: { color: colors.onPrimary, fontSize: 20, fontWeight: '800', marginBottom: spacing.lg },
  brandAccent: { color: colors.accent },
  heroText: { marginBottom: spacing.xl },
  heading: { color: colors.onPrimary, fontSize: 28, fontWeight: '800', letterSpacing: -0.4, marginBottom: spacing.sm },
  subheading: { color: '#D6E2F0', fontSize: 15, lineHeight: 22 },

  stepRow: { flexDirection: 'row', alignItems: 'center' },
  dot: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotActive: { backgroundColor: colors.accent },
  dotText: { color: '#C9D6E8', fontSize: 13, fontWeight: '700' },
  dotTextActive: { color: colors.onAccent },
  line: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.18)',
    marginHorizontal: 6,
    overflow: 'hidden',
  },
  lineFill: { height: 3, backgroundColor: colors.accent },
  stepLabels: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.sm },
  stepLabel: { color: '#9FB4D1', fontSize: 11 },
  stepLabelActive: { color: colors.onPrimary, fontWeight: '700' },

  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card + 4,
    borderWidth: 1,
    borderColor: colors.border,
    marginHorizontal: spacing.lg,
    marginTop: -36,
    padding: spacing.xl,
    ...shadow.card,
  },
  group: { marginTop: spacing.md },
  cardTitle: { color: colors.text, fontSize: 19, fontWeight: '800', marginBottom: 5 },
  cardHint: { color: colors.textMuted, fontSize: 14, lineHeight: 20 },

  infoBox: {
    backgroundColor: colors.primaryTint,
    borderRadius: radius.card,
    padding: spacing.lg,
    marginTop: spacing.xl,
    marginBottom: spacing.lg,
  },
  infoTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: 4 },
  infoTitle: { color: colors.primary, fontWeight: '700', fontSize: 13 },
  infoText: { color: colors.textMuted, fontSize: 12, lineHeight: 17 },

  primaryButton: {
    backgroundColor: colors.accent,
    borderRadius: radius.button,
    paddingVertical: 15,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 52,
    ...shadow.card,
  },
  primaryText: { color: colors.onAccent, fontWeight: '800', fontSize: 16 },
  buttonDisabled: { opacity: 0.45 },
  backButton: { alignItems: 'center', paddingVertical: spacing.md, marginTop: spacing.xs },
  backText: { color: colors.textMuted, fontSize: 14, fontWeight: '600' },
  temporarySignOutButton: { alignSelf: 'center', paddingVertical: spacing.lg, paddingHorizontal: spacing.xl, marginTop: spacing.sm },
  temporarySignOutText: { color: colors.textMuted, fontSize: 14, fontWeight: '700' },
  retryButton: { alignSelf: 'stretch', marginTop: spacing.lg },

  stateBox: { alignItems: 'center', paddingVertical: spacing.xl },
  stateTitle: { color: colors.text, fontSize: 16, fontWeight: '700', marginBottom: 4 },
  stateText: { color: colors.textMuted, fontSize: 13, marginTop: spacing.sm, textAlign: 'center' },

  doneBox: { alignItems: 'center', paddingVertical: spacing.md },
  successWrap: { width: 260, height: 150, alignItems: 'center', justifyContent: 'center' },
  successCircle: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: colors.success,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.card,
  },
  successCheck: { color: colors.onPrimary, fontSize: 48, fontWeight: '800' },
  doneTitle: { color: colors.text, fontSize: 22, fontWeight: '800', textAlign: 'center', marginTop: spacing.sm },
  doneText: { color: colors.textMuted, fontSize: 14, textAlign: 'center', marginTop: spacing.sm, lineHeight: 20 },
  doneButtonWrap: { alignSelf: 'stretch', marginTop: spacing.xl },

});
