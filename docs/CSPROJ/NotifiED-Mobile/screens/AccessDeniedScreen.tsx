import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, shadow, spacing } from '../theme';

export default function AccessDeniedScreen({ navigation, route }: any) {
  const email = route?.params?.email ?? 'This account';

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar style="dark" />
      <View style={styles.card}>
        <Text style={styles.emoji}>🚫</Text>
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
  emoji: { fontSize: 48, marginBottom: spacing.lg },
  title: { color: colors.primary, fontSize: 22, fontWeight: '700', marginBottom: spacing.sm },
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
