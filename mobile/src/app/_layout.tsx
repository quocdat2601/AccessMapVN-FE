import { Component, type ReactNode, useEffect } from 'react';
import { LogBox, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFonts } from 'expo-font';
import { router, Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { AuthProvider } from '@/features/auth';
import { AccessibilityProvider, useAccessibility } from '@/features/accessibility';
import { NotificationBootstrap } from '@/features/notifications';
import { Colors, FONT_FAMILIES } from '@/shared/theme';
import { AppText } from '@/shared/ui/AppText';
import { ToastProvider } from '@/shared/ui/ToastProvider';

void SplashScreen.preventAutoHideAsync().catch(() => {});

// ponytail: hides in-app dev LogBox banners for clean mobile UX/demo (all logs still print in Metro); switch to targeted LogBox.ignoreLogs([...]) if on-device banners are needed later
LogBox.ignoreAllLogs(true);

function ErrorFallbackView({ onRetry }: { onRetry: () => void }) {
  const handleGoMap = () => {
    try {
      router.replace('/map');
    } catch {
      // ignore navigation fallback failure
    }
    onRetry();
  };

  return (
    <View style={styles.errorContainer}>
      <View
        style={styles.errorCard}
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
      >
        <View style={styles.errorIconWrap}>
          <Ionicons name="alert-circle-outline" size={36} color={Colors.primary} />
        </View>
        <AppText style={styles.errorTitle}>Đã xảy ra sự cố tạm thời</AppText>
        <AppText style={styles.errorSubtitle}>
          Ứng dụng gặp lỗi không mong muốn. Bạn có thể thử tải lại màn hình hoặc quay về bản đồ.
        </AppText>
        <View style={styles.errorActions}>
          <Pressable
            style={({ pressed }) => [styles.primaryBtn, pressed && styles.btnPressed]}
            onPress={onRetry}
            accessibilityRole="button"
            accessibilityLabel="Thử lại"
          >
            <AppText style={styles.primaryBtnText}>Thử lại</AppText>
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.secondaryBtn, pressed && styles.btnPressed]}
            onPress={handleGoMap}
            accessibilityRole="button"
            accessibilityLabel="Về bản đồ"
          >
            <AppText style={styles.secondaryBtnText}>Về bản đồ</AppText>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

class AppErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(error: Error) {
    console.warn('[AppErrorBoundary]', error?.message ?? 'Unknown render error');
  }

  handleRetry = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (this.state.hasError) {
      return <ErrorFallbackView onRetry={this.handleRetry} />;
    }
    return this.props.children;
  }
}

export function ErrorBoundary({
  error,
  retry,
}: {
  error: Error;
  retry: () => Promise<void>;
}) {
  useEffect(() => {
    console.warn('[RouteErrorBoundary]', error?.message ?? 'Unknown route error');
  }, [error]);

  return (
    <ErrorFallbackView
      onRetry={() => {
        void retry().catch(() => {});
      }}
    />
  );
}

function RootStackNavigator() {
  const { settings } = useAccessibility();
  const reduceMotion = settings.reduceMotion;

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        headerTitleStyle: { fontFamily: FONT_FAMILIES.semiBold },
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
              <AppErrorBoundary>
                <RootStackNavigator />
              </AppErrorBoundary>
              <StatusBar style="auto" />
            </ToastProvider>
          </SafeAreaProvider>
        </AccessibilityProvider>
      </AuthProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  errorContainer: {
    flex: 1,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  errorCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.divider,
    padding: 24,
    alignItems: 'center',
  },
  errorIconWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Colors.primaryUltraLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  errorTitle: {
    fontSize: 18,
    fontFamily: FONT_FAMILIES.bold,
    color: Colors.textPrimary,
    textAlign: 'center',
    marginBottom: 8,
  },
  errorSubtitle: {
    fontSize: 14,
    fontFamily: FONT_FAMILIES.regular,
    color: Colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 24,
  },
  errorActions: {
    width: '100%',
    gap: 10,
  },
  primaryBtn: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  primaryBtnText: {
    fontSize: 15,
    fontFamily: FONT_FAMILIES.semiBold,
    color: Colors.surface,
  },
  secondaryBtn: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.divider,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  secondaryBtnText: {
    fontSize: 15,
    fontFamily: FONT_FAMILIES.semiBold,
    color: Colors.primary,
  },
  btnPressed: {
    opacity: 0.8,
  },
});
