import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase, supabaseHost } from './supabase';
import { unregisterPushNotifications } from './pushNotifications';

// "Who is signed in" is owned by Supabase (see supabase.ts). The Microsoft Graph
// token is kept separately here because the calendar feature will need it.
const GRAPH_KEY = 'notified_graph';
const PROFILE_EXISTS_PREFIX = `notified:student-profile-exists:v1:${supabaseHost}:`;

export type GraphToken = {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
};

export async function saveGraphToken(token: GraphToken) {
  await SecureStore.setItemAsync(GRAPH_KEY, JSON.stringify(token));
}

export async function getGraphToken(): Promise<GraphToken | null> {
  const raw = await SecureStore.getItemAsync(GRAPH_KEY);
  return raw ? (JSON.parse(raw) as GraphToken) : null;
}

export async function signOutEverywhere() {
  const { data } = await supabase.auth.getSession();
  if (data.session?.user.id) {
    await unregisterPushNotifications(data.session.user.id).catch((error) => {
      console.warn('Could not unregister this device for push notifications.', error);
    });
  }
  const { error } = await supabase.auth.signOut();
  if (error) {
    // Keep the local Graph token and let the caller remain on the current
    // screen so it can report that sign-out did not complete.
    throw error;
  }

  await SecureStore.deleteItemAsync(GRAPH_KEY).catch((error) => {
    console.warn('Could not remove the locally stored Microsoft Graph token.', error);
  });
}

// True when this signed-in user has finished profile setup (a student row exists).
// Throws on a network/database error so callers never mistake an error for "no profile".
export async function studentProfileExists(userId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('student')
    .select('id')
    .eq('id', userId)
    .maybeSingle();
  if (error) {
    // A cached profile result lets the app choose the right signed-in screen
    // when it starts offline. It never replaces the server result when online.
    const networkFailure =
      !error.code && /network|fetch|timeout|connection|offline/i.test(error.message ?? '');
    if (networkFailure) {
      const cached = await AsyncStorage.getItem(`${PROFILE_EXISTS_PREFIX}${userId}`);
      if (cached === 'true') return true;
      if (cached === 'false') return false;
    }
    throw error;
  }

  const exists = !!data;
  await AsyncStorage.setItem(`${PROFILE_EXISTS_PREFIX}${userId}`, String(exists)).catch(() => {});
  return exists;
}

// ---------------------------------------------------------------------------
// Temporary shims so the old screens still compile until they are ported.
// Delete these once Dashboard / Events / Profile / ProfileSetup are updated.
// ---------------------------------------------------------------------------
export const clearSession = signOutEverywhere;

export async function getSession() {
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  return user ? { email: user.email ?? '', userId: user.id } : null;
}

export async function markProfileCompleted(userId: string) {
  // Cache only the completion flag, not the student's personal profile data.
  await AsyncStorage.setItem(`${PROFILE_EXISTS_PREFIX}${userId}`, 'true').catch(() => {});
}
