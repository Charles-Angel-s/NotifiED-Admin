import React, { useEffect, useRef, useState } from 'react';
import { NavigationContainer, DefaultTheme, createNavigationContainerRef, type NavigatorScreenParams } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import LoginScreen from './screens/LoginScreen';
import MainTabs from './screens/MainTabs';
import AccessDeniedScreen from './screens/AccessDeniedScreen';
import ProfileSetupScreen from './screens/ProfileSetupScreen';
import NotificationScreen from './screens/NotificationScreen';
import AIAssistantScreen from './screens/AIAssistantScreen';
import { studentProfileExists } from './utils/auth';
import { supabase } from './utils/supabase';
import { colors } from './theme';
import ScreenSkeleton from './components/ScreenSkeleton';
import * as Notifications from 'expo-notifications';

type RootRoutes = {
  Login: undefined;
  Dashboard: NavigatorScreenParams<{
    Events: { eventId: string };
    Organizations: { organizationId: string };
  }> | undefined;
  ProfileSetup: { email?: string } | undefined;
  AccessDenied: undefined;
  Notifications: undefined;
  Assistant: undefined;
};

const Stack = createNativeStackNavigator<RootRoutes>();
const navigationRef = createNavigationContainerRef<RootRoutes>();
let pendingNotificationResponse: Notifications.NotificationResponse | null = null;

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

function openNotificationDestination(response: Notifications.NotificationResponse) {
  if (!navigationRef.isReady()) return false;
  const data = response.notification.request.content.data as { eventId?: string; organizationId?: string };
  if (data.eventId) {
    navigationRef.navigate('Dashboard', { screen: 'Events', params: { eventId: data.eventId } });
  } else if (data.organizationId) {
    navigationRef.navigate('Dashboard', { screen: 'Organizations', params: { organizationId: data.organizationId } });
  } else {
    navigationRef.navigate('Notifications');
  }
  return true;
}

// Campus Blue for the navigation shell (screen backgrounds, tab bar, borders).
const navTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    primary: colors.primary,
    background: colors.background,
    card: colors.surface,
    text: colors.text,
    border: colors.border,
  },
};

export default function App() {
  const [initialRoute, setInitialRoute] = useState<keyof RootRoutes | null>(null);
  const handledNotificationId = useRef<string | null>(null);

  // Decide the first screen from the saved Supabase session.
  useEffect(() => {
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const userId = data.session?.user.id;
        if (!userId) {
          setInitialRoute('Login');
          return;
        }
        try {
          const hasProfile = await studentProfileExists(userId);
          setInitialRoute(hasProfile ? 'Dashboard' : 'ProfileSetup');
        } catch (profileError) {
          // A saved Supabase session is still a signed-in session while offline.
          // Don't send the student to Login just because profile verification
          // could not reach the server; signed-in screens can show cached data.
          console.warn('Could not verify student profile during startup:', profileError);
          setInitialRoute('Dashboard');
        }
      } catch (err) {
        console.error(err);
        setInitialRoute('Login');
      }
    })();
  }, []);

  // If the session ends anywhere (logout, refresh failure), go back to Login.
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT' && navigationRef.isReady()) {
        navigationRef.reset({ index: 0, routes: [{ name: 'Login' }] });
      }
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const requestId = response.notification.request.identifier;
      if (handledNotificationId.current === requestId) return;
      pendingNotificationResponse = response;
      if (!openNotificationDestination(response)) return;
      handledNotificationId.current = requestId;
      pendingNotificationResponse = null;
      void Notifications.clearLastNotificationResponseAsync();
    });
    return () => subscription.remove();
  }, []);

  const handleInitialNotification = async () => {
    const response = pendingNotificationResponse ?? await Notifications.getLastNotificationResponseAsync();
    if (!response) return;
    const requestId = response.notification.request.identifier;
    if (handledNotificationId.current === requestId) {
      pendingNotificationResponse = null;
      await Notifications.clearLastNotificationResponseAsync();
      return;
    }
    if (!openNotificationDestination(response)) return;
    handledNotificationId.current = requestId;
    pendingNotificationResponse = null;
    await Notifications.clearLastNotificationResponseAsync();
  };

  if (!initialRoute) {
    return (
      <SafeAreaProvider><ScreenSkeleton variant="app" /></SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <NavigationContainer ref={navigationRef} theme={navTheme} onReady={() => { void handleInitialNotification(); }}>
        <Stack.Navigator screenOptions={{ headerShown: false }} initialRouteName={initialRoute}>
          <Stack.Screen name="Login" component={LoginScreen} />
          <Stack.Screen name="Dashboard" component={MainTabs} />
          <Stack.Screen name="ProfileSetup" component={ProfileSetupScreen} />
          <Stack.Screen name="AccessDenied" component={AccessDeniedScreen} />
          <Stack.Screen name="Notifications" component={NotificationScreen} />
          <Stack.Screen
            name="Assistant"
            component={AIAssistantScreen}
            options={{
              presentation: 'transparentModal',
              animation: 'none',
              contentStyle: { backgroundColor: 'transparent' },
            }}
          />
        </Stack.Navigator>
      </NavigationContainer>
    </SafeAreaProvider>
  );
}
