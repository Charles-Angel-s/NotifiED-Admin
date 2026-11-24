import React, { useCallback, useState } from 'react';
import { TouchableOpacity, View, Text, StyleSheet } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getSession } from '../utils/auth';
import { colors } from '../theme';
import Icon from './Icon';

const UNREAD_COUNT_PREFIX = 'notified:notification-unread-count:v1:';

export default function NotificationBell() {
  const navigation = useNavigation<any>();
  const [unreadCount, setUnreadCount] = useState(0);

  useFocusEffect(useCallback(() => {
    let active = true;
    const loadCount = async () => {
      const session = await getSession();
      if (!session?.userId) {
        if (active) setUnreadCount(0);
        return;
      }
      const savedCount = await AsyncStorage.getItem(`${UNREAD_COUNT_PREFIX}${session.userId}`);
      if (active) setUnreadCount(Math.max(0, Number(savedCount) || 0));
    };
    void loadCount();
    return () => { active = false; };
  }, []));

  return (
    <TouchableOpacity
      style={styles.button}
      onPress={() => navigation.navigate('Notifications')}
      accessibilityRole="button"
      accessibilityLabel={unreadCount ? `Notifications, ${unreadCount} unread` : 'Notifications'}
    >
      <Icon name="bell" size={21} color={colors.primary} />
      {unreadCount > 0 ? <View style={styles.badge}><Text style={styles.badgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text></View> : null}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: { width: 34, height: 36, alignItems: 'center', justifyContent: 'center', position: 'relative' },
  badge: { position: 'absolute', top: 0, right: 0, minWidth: 16, height: 16, paddingHorizontal: 3, borderRadius: 9, backgroundColor: colors.accent, borderColor: colors.surface, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: colors.onAccent, fontSize: 9, lineHeight: 11, fontWeight: '900' },
});
