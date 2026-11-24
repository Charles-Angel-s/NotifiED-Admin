import React from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { View } from 'react-native';
import DashboardScreen from './DashboardScreen';
import EventsScreen from './EventsScreen';
import CalendarScreen from './CalendarScreen';
import ProfileScreen from './ProfileScreen';
import OrganizationScreen from './OrganizationScreen';
import { colors } from '../theme';
import Icon, { type IconName } from '../components/Icon';

const Tab = createBottomTabNavigator();

function TabIcon({ name, focused }: { name: IconName; focused: boolean }) {
  return <View style={{ width: 34, height: 28, borderRadius: 14, backgroundColor: focused ? colors.primaryTint : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
    <Icon name={name} size={19} color={focused ? colors.primary : colors.textMuted} />
  </View>;
}

export default function MainTabs() {
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.divider, borderTopWidth: 1, height: 68, paddingTop: 7, paddingBottom: 7, elevation: 10, shadowColor: colors.primaryDeep, shadowOpacity: 0.06, shadowRadius: 12, shadowOffset: { width: 0, height: -4 } },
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
  );
}
