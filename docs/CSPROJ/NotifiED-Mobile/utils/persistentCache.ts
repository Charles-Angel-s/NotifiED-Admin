import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabaseHost } from './supabase';

const CACHE_PREFIX = `notified:public-cache:v1:${supabaseHost}:`;

type CacheEntry<T> = {
  savedAt: number;
  data: T;
};

/** Read a saved public-data snapshot. Stale entries are returned for offline use. */
export async function readPersistentCache<T>(key: string): Promise<CacheEntry<T> | null> {
  try {
    const raw = await AsyncStorage.getItem(`${CACHE_PREFIX}${key}`);
    if (!raw) return null;
    const entry = JSON.parse(raw) as CacheEntry<T>;
    return entry && typeof entry.savedAt === 'number' && 'data' in entry ? entry : null;
  } catch {
    return null;
  }
}

/** Save a snapshot of public campus data for quick loading and offline fallback. */
export async function writePersistentCache<T>(key: string, data: T): Promise<void> {
  try {
    const entry: CacheEntry<T> = { savedAt: Date.now(), data };
    await AsyncStorage.setItem(`${CACHE_PREFIX}${key}`, JSON.stringify(entry));
  } catch (error) {
    console.warn(`Could not save cache entry "${key}".`, error);
  }
}
