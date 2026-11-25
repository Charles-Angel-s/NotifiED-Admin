import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { PanResponder, Pressable, useWindowDimensions, View, Image } from 'react-native';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import DashboardScreen from './DashboardScreen';
import EventsScreen from './EventsScreen';
import CalendarScreen from './CalendarScreen';
import ProfileScreen from './ProfileScreen';
import OrganizationScreen from './OrganizationScreen';
import { colors } from '../theme';
import Icon, { type IconName } from '../components/Icon';

const Tab = createBottomTabNavigator();

function AssistantHead() {
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const buttonSize = 60;
  const clampPosition = (left: number, top: number) => ({
    left: Math.max(8, Math.min(left, width - buttonSize - 8)),
    top: Math.max(insets.top + 8, Math.min(top, height - insets.bottom - 76 - buttonSize)),
  });
  const [position, setPosition] = useState(() => clampPosition(width - buttonSize - 18, height - insets.bottom - 80 - buttonSize));
  const positionRef = useRef(position);
  const dragStart = useRef(position);
  const updatePosition = (next: { left: number; top: number }) => {
    positionRef.current = next;
    setPosition(next);
  };

  useEffect(() => {
    updatePosition(clampPosition(positionRef.current.left, positionRef.current.top));
  }, [width, height, insets.top, insets.bottom]);

  const panResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dx) > 4 || Math.abs(gesture.dy) > 4,
    onPanResponderGrant: () => { dragStart.current = positionRef.current; },
    onPanResponderMove: (_, gesture) => {
      updatePosition(clampPosition(dragStart.current.left + gesture.dx, dragStart.current.top + gesture.dy));
    },
    onPanResponderRelease: () => {
      const current = positionRef.current;
      const snappedLeft = current.left + buttonSize / 2 < width / 2 ? 8 : width - buttonSize - 8;
      updatePosition(clampPosition(snappedLeft, current.top));
    },
    onPanResponderTerminate: () => {
      const current = positionRef.current;
      const snappedLeft = current.left + buttonSize / 2 < width / 2 ? 8 : width - buttonSize - 8;
      updatePosition(clampPosition(snappedLeft, current.top));
    },
  }), [width, height, insets.top, insets.bottom]);

  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: position.left, top: position.top }} {...panResponder.panHandlers}>
      <View style={{ width: buttonSize, height: buttonSize, borderRadius: buttonSize / 2, backgroundColor: colors.surface, borderWidth: 3, borderColor: colors.accent, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', elevation: 8, shadowColor: colors.primaryDeep, shadowOpacity: 0.24, shadowRadius: 9, shadowOffset: { width: 0, height: 4 } }}>
        <TouchableAssistant onPress={() => navigation.navigate('Assistant')} />
      </View>
    </View>
  );
}

function TouchableAssistant({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel="Open Ramsey, the NotifiED assistant" style={{ width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center' }}>
      <Image source={require('../assets/ramsey-mascot.png')} resizeMode="contain" style={{ width: 50, height: 50, borderRadius: 25 }} />
    </Pressable>
  );
}

function TabIcon({ name, focused }: { name: IconName; focused: boolean }) {
  return <View style={{ width: 34, height: 28, borderRadius: 14, backgroundColor: focused ? colors.primaryTint : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
    <Icon name={name} size={19} color={focused ? colors.primary : colors.textMuted} />
  </View>;
}

export default function MainTabs() {
  const isFocused = useIsFocused();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1 }}>
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.divider, borderTopWidth: 1, height: 68 + insets.bottom, paddingTop: 7, paddingBottom: Math.max(7, insets.bottom), elevation: 10, shadowColor: colors.primaryDeep, shadowOpacity: 0.06, shadowRadius: 12, shadowOffset: { width: 0, height: -4 } },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelStyle: { fontSize: 10, fontWeight: '700', marginTop: 2 },
      }}
    >
      <Tab.Screen
        name="Home"
        component={DashboardScreen}
        options={{ tabBarIcon: ({ focused }) => <TabIcon name="home" focused={focused} /> }}
      />
      <Tab.Screen
        name="Events"
        component={EventsScreen}
        options={{ tabBarIcon: ({ focused }) => <TabIcon name="event" focused={focused} /> }}
      />
      <Tab.Screen
        name="Calendar"
        component={CalendarScreen}
        options={{ tabBarIcon: ({ focused }) => <TabIcon name="calendar" focused={focused} /> }}
      />
      <Tab.Screen
        name="Organizations"
        component={OrganizationScreen}
        options={{ tabBarIcon: ({ focused }) => <TabIcon name="organizations" focused={focused} /> }}
      />
      <Tab.Screen
        name="Profile"
        component={ProfileScreen}
        options={{ tabBarIcon: ({ focused }) => <TabIcon name="profile" focused={focused} /> }}
      />
    </Tab.Navigator>
    {isFocused ? <AssistantHead /> : null}
    </View>
  );
}
