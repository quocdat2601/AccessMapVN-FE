import { useEffect } from 'react';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { AuthProvider } from '@/features/auth';
import { AccessibilityProvider, useAccessibility } from '@/features/accessibility';
import { NotificationBootstrap } from '@/features/notifications';
import { applyGlobalTypographyDefaults, FONT_FAMILIES } from '@/shared/theme';
import { ToastProvider } from '@/shared/ui/ToastProvider';

void SplashScreen.preventAutoHideAsync().catch(() => {});

function RootStackNavigator() {
  const { settings } = useAccessibility();
  const reduceMotion = settings.reduceMotion;

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: reduceMotion ? 'none' : 'slide_from_right',
        animationDuration: reduceMotion ? 0 : 240,
      }}
    >
      <Stack.Screen name="index" options={{ animation: reduceMotion ? 'none' : 'fade' }} />
      <Stack.Screen
        name="map"
        options={{
          animation: reduceMotion ? 'none' : 'fade',
          animationDuration: reduceMotion ? 0 : 220,
        }}
      />
      <Stack.Screen
        name="community"
        options={{
          animation: reduceMotion ? 'none' : 'fade',
          animationDuration: reduceMotion ? 0 : 140,
        }}
      />
      <Stack.Screen
        name="profile"
        options={{
          animation: reduceMotion ? 'none' : 'fade',
          animationDuration: reduceMotion ? 0 : 140,
        }}
      />
      <Stack.Screen
        name="contribute"
        options={{ animation: reduceMotion ? 'none' : 'slide_from_bottom' }}
      />
      <Stack.Screen
        name="reports"
        options={{ animation: reduceMotion ? 'none' : 'slide_from_right' }}
      />
      <Stack.Screen
        name="login"
        options={{ animation: reduceMotion ? 'none' : 'slide_from_bottom' }}
      />
      <Stack.Screen
        name="auth/google/callback"
        options={{ animation: 'none' }}
      />
    </Stack>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    [FONT_FAMILIES.regular]: require('../../assets/fonts/BeVietnamPro-Regular.ttf'),
    [FONT_FAMILIES.medium]: require('../../assets/fonts/BeVietnamPro-Medium.ttf'),
    [FONT_FAMILIES.semiBold]: require('../../assets/fonts/BeVietnamPro-SemiBold.ttf'),
    [FONT_FAMILIES.bold]: require('../../assets/fonts/BeVietnamPro-Bold.ttf'),
  });

  useEffect(() => {
    if (fontsLoaded) {
      applyGlobalTypographyDefaults();
    }
    if (fontsLoaded || fontError) {
      void SplashScreen.hideAsync().catch(() => {});
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AuthProvider>
        <AccessibilityProvider>
          <SafeAreaProvider>
            <ToastProvider>
              <NotificationBootstrap />
              <RootStackNavigator />
              <StatusBar style="auto" />
            </ToastProvider>
          </SafeAreaProvider>
        </AccessibilityProvider>
      </AuthProvider>
    </GestureHandlerRootView>
  );
}
