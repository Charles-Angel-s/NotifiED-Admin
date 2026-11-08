import * as SecureStore from 'expo-secure-store';
import { supabase } from './supabase';

// "Who is signed in" is owned by Supabase (see supabase.ts). The Microsoft Graph
// token is kept separately here because the calendar feature will need it.
const GRAPH_KEY = 'notified_graph';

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
  await supabase.auth.signOut();
  await SecureStore.deleteItemAsync(GRAPH_KEY);
}

// True when this signed-in user has finished profile setup (a student row exists).
// Throws on a network/database error so callers never mistake an error for "no profile".
export async function studentProfileExists(userId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('student')
    .select('id')
    .eq('id', userId)
    .maybeSingle();
  if (error) throw error;
  return !!data;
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

export async function markProfileCompleted() {
  // no-op: profile completion is now "a student row exists"
}