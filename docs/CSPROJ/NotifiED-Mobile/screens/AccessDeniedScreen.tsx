import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, shadow, spacing } from '../theme';
import Icon from '../components/Icon';

export default function AccessDeniedScreen({ navigation, route }: any) {
  const email = route?.params?.email ?? 'This account';

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar style="dark" />
      <View style={styles.card}>
        <View style={styles.iconBadge}><Icon name="profile" size={30} color={colors.danger} /></View>
        <Text style={styles.title}>Access Restricted</Text>
        <Text style={styles.subtitle}>
          {email} is not a registered APC student account. Notified is only available to
          APC students signing in with their official school email.
        </Text>
        <TouchableOpacity style={styles.button} onPress={() => navigation.replace('Login')}>
          <Text style={styles.buttonText}>Try a different account</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    padding: spacing.xl,
    backgroundColor: colors.background,
  },
  card: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xl,
    ...shadow.card,
  },
  iconBadge: { width: 68, height: 68, borderRadius: 24, backgroundColor: colors.dangerTint, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.lg },
  title: { color: colors.text, fontSize: 23, fontWeight: '800', marginBottom: spacing.sm },
  subtitle: {
    color: colors.textMuted,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: spacing.xl,
  },
  button: {
    backgroundColor: colors.primary,
    borderRadius: radius.button,
    paddingVertical: 13,
    paddingHorizontal: spacing.xl,
  },
  buttonText: { color: colors.onPrimary, fontSize: 15, fontWeight: '600' },
});
