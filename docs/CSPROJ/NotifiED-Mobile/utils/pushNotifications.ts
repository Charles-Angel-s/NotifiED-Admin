import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { supabase } from './supabase';

const INSTALLATION_KEY = 'notified:push-installation:v1';

export type PushRegistrationResult = 'enabled' | 'permission-denied' | 'unavailable';

async function getInstallationId() {
  let installationId = await AsyncStorage.getItem(INSTALLATION_KEY);
  if (!installationId) {
    installationId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    await AsyncStorage.setItem(INSTALLATION_KEY, installationId);
  }
  return installationId;
}

export async function registerPushNotifications(
  studentId: string,
  requestPermission = true,
): Promise<PushRegistrationResult> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('campus-updates', {
      name: 'Campus updates',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 150, 250],
      lightColor: '#F2C94C',
    });
  }

  let permission = await Notifications.getPermissionsAsync();
  if (permission.status !== 'granted' && requestPermission) {
    permission = await Notifications.requestPermissionsAsync();
  }
  if (permission.status !== 'granted') return 'permission-denied';

  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) throw new Error('Expo project ID is missing from the app configuration.');

  const expoPushToken = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  const installationId = await getInstallationId();
  const { error } = await supabase.from('student_push_tokens').upsert({
    student_id: studentId,
    installation_id: installationId,
    expo_push_token: expoPushToken,
    platform: Platform.OS,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'student_id,installation_id' });

  if (error) throw error;
  return 'enabled';
}

export async function unregisterPushNotifications(studentId: string) {
  const installationId = await AsyncStorage.getItem(INSTALLATION_KEY);
  if (!installationId) return;
  const { error } = await supabase.from('student_push_tokens').delete()
    .eq('student_id', studentId)
    .eq('installation_id', installationId);
  if (error) throw error;
}

export async function isPushNotificationsRegistered(studentId: string) {
  const installationId = await AsyncStorage.getItem(INSTALLATION_KEY);
  if (!installationId) return false;
  const { data, error } = await supabase.from('student_push_tokens')
    .select('id')
    .eq('student_id', studentId)
    .eq('installation_id', installationId)
    .maybeSingle();
  if (error) throw error;
  return !!data;
}
