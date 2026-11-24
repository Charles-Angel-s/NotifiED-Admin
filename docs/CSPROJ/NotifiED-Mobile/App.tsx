import React, { useEffect, useState } from 'react';
import { NavigationContainer, DefaultTheme, createNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { View, ActivityIndicator } from 'react-native';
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

const Stack = createNativeStackNavigator();
const navigationRef = createNavigationContainerRef();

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
  const [initialRoute, setInitialRoute] = useState<string | null>(null);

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
        const hasProfile = await studentProfileExists(userId);
        setInitialRoute(hasProfile ? 'Dashboard' : 'ProfileSetup');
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

  if (!initialRoute) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.background }}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <NavigationContainer ref={navigationRef} theme={navTheme}>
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
