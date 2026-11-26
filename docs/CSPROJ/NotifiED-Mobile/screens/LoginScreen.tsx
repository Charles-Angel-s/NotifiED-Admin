import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Alert, ActivityIndicator } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as WebBrowser from 'expo-web-browser';
import * as AuthSession from 'expo-auth-session';
import { saveGraphToken, studentProfileExists } from '../utils/auth';
import { supabase } from '../utils/supabase';
import { colors, radius, shadow, spacing } from '../theme';
import { CLIENT_ID, TENANT, discovery, SCOPES } from '../utils/msConfig';

WebBrowser.maybeCompleteAuthSession();

// Only APC student accounts can sign in.
function isAuthorizedStudent(email: string): boolean {
  return email.toLowerCase().endsWith("@student.apc.edu.ph");
}

export default function LoginScreen({ navigation }: any) {
  const microsoftConfigReady = Boolean(CLIENT_ID && TENANT);
  const expoGoRedirectUri = AuthSession.makeRedirectUri();
  const redirectUri = expoGoRedirectUri.startsWith('exp://')
    ? expoGoRedirectUri
    : AuthSession.makeRedirectUri({ scheme: 'notifiedapp', path: 'auth' });
  const IS_TESTING = true;
  const [busy, setBusy] = useState(false);

  const [request, response, promptAsync] = AuthSession.useAuthRequest(
    {
      clientId: CLIENT_ID,
      scopes: SCOPES,
      redirectUri,
      responseType: AuthSession.ResponseType.Code,
      usePKCE: true,
      extraParams: IS_TESTING ? { prompt: 'select_account' } : {},
    },
    discovery
  );

  useEffect(() => {
    const handleLogin = async () => {
      if (response?.type === 'error') {
        Alert.alert('Login failed', response.error?.message ?? 'Unknown error');
        return;
      }
      if (response?.type !== 'success' || !request) return;

      setBusy(true);
      try {
        // 1. Microsoft: exchange the code for tokens
        const tokenResult = await AuthSession.exchangeCodeAsync(
          {
            clientId: CLIENT_ID,
            code: response.params.code,
            redirectUri,
            extraParams: { code_verifier: request.codeVerifier ?? '' },
          },
          discovery
        );

        // 2. Who is this? (and is it an APC student account?)
        const res = await fetch('https://graph.microsoft.com/v1.0/me', {
          headers: { Authorization: `Bearer ${tokenResult.accessToken}` },
        });
        const profile = await res.json();
        const email: string = profile.mail ?? profile.userPrincipalName ?? '';

        if (!isAuthorizedStudent(email)) {
          // Checked before touching Supabase, so no auth user is created for outsiders.
          navigation.navigate('AccessDenied', { email });
          return;
        }

        if (!tokenResult.idToken) {
          throw new Error('Microsoft did not return an ID token.');
        }

        // 3. Supabase: sign in with the Microsoft ID token so database rules know who this is
        const { data, error } = await supabase.auth.signInWithIdToken({
          provider: 'azure',
          token: tokenResult.idToken,
          access_token: tokenResult.accessToken,
        });
        if (error || !data.user) {
          throw error ?? new Error('Supabase sign-in returned no user.');
        }

        // 4. Keep the Graph token for the calendar feature
        await saveGraphToken({
          accessToken: tokenResult.accessToken,
          refreshToken: tokenResult.refreshToken,
          expiresAt: Date.now() + (tokenResult.expiresIn ?? 3600) * 1000,
        });

        // 5. First time here? Send them to profile setup.
        const hasProfile = await studentProfileExists(data.user.id);
        navigation.reset({
          index: 0,
          routes: [{ name: hasProfile ? 'Dashboard' : 'ProfileSetup', params: { email } }],
        });
      } catch (err: any) {
        console.error(err);
        const message = String(err?.message ?? 'Could not verify account. Please try again.');
        if (message.toLowerCase().includes('unacceptable audience')) {
          Alert.alert(
            'Microsoft sign-in setup',
            'The Microsoft app ID in Supabase Auth does not match the app that issued this sign-in token. Ask the Supabase project admin to update the Azure provider client ID and tenant, then try again.'
          );
        } else {
          Alert.alert('Error', message);
        }
      } finally {
        setBusy(false);
      }
    };
    handleLogin();
  }, [response]);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar style="light" />

      <View style={styles.hero}>
        <Text style={styles.brand}>
          Notifi<Text style={styles.brandAccent}>ED</Text>
        </Text>
        <Text style={styles.tagline}>Campus events and organizations, all in one place.</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.heading}>Log in or sign up</Text>
        <Text style={styles.subheading}>Use your APC student account to continue.</Text>

        <TouchableOpacity
          style={[styles.msButton, (busy || !request || !microsoftConfigReady) && styles.msButtonDisabled]}
          disabled={!request || busy || !microsoftConfigReady}
          onPress={() => promptAsync()}
        >
          {busy ? (
            <ActivityIndicator color={colors.onPrimary} />
          ) : (
            <>
              <View style={styles.msIcon}>
                <View style={[styles.msTile, { backgroundColor: '#F35325' }]} />
                <View style={[styles.msTile, { backgroundColor: '#81BC06' }]} />
                <View style={[styles.msTile, { backgroundColor: '#05A6F0' }]} />
                <View style={[styles.msTile, { backgroundColor: '#FFBA08' }]} />
              </View>
              <Text style={styles.msButtonText}>Continue with Microsoft</Text>
            </>
          )}
        </TouchableOpacity>

        {!microsoftConfigReady && (
          <Text style={styles.configError}>
            Microsoft sign-in is not configured in this build. Add the Microsoft client ID and tenant ID to this build’s environment, then rebuild the app.
          </Text>
        )}

        <Text style={styles.terms}>By continuing, you agree to our Terms and Privacy Policy.</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  hero: {
    backgroundColor: colors.primary,
    paddingTop: spacing.xxl,
    paddingBottom: 76,
    paddingHorizontal: spacing.xl,
    borderBottomLeftRadius: 34,
    borderBottomRightRadius: 34,
  },
  brand: { color: colors.onPrimary, fontSize: 38, fontWeight: '800', letterSpacing: -1 },
  brandAccent: { color: colors.accent },
  tagline: { color: '#C9D6E8', fontSize: 14, marginTop: spacing.sm, lineHeight: 20 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    marginHorizontal: 22,
    marginTop: -42,
    padding: spacing.xl,
    ...shadow.card,
  },
  heading: { color: colors.text, fontSize: 24, fontWeight: '800', letterSpacing: -0.3, marginBottom: spacing.xs },
  subheading: { color: colors.textMuted, fontSize: 14, lineHeight: 20, marginBottom: spacing.xl },
  msButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    borderRadius: radius.button,
    paddingVertical: 15,
  },
  msButtonDisabled: { opacity: 0.6 },
  configError: { color: colors.danger, fontSize: 13, lineHeight: 19, marginTop: spacing.md },
  msIcon: { width: 20, height: 20, flexDirection: 'row', flexWrap: 'wrap', gap: 2, marginRight: 10 },
  msTile: { width: 9, height: 9 },
  msButtonText: { color: colors.onPrimary, fontSize: 15, fontWeight: '700' },
  terms: { color: colors.textMuted, fontSize: 12, textAlign: 'center', marginTop: spacing.xl },
});
