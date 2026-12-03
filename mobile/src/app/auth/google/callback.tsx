import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Text } from '@/shared/ui/AppText';
import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';

import { useAuth } from '@/features/auth';
import { Colors } from '@/shared/theme';

WebBrowser.maybeCompleteAuthSession();

export default function GoogleOAuthCallbackScreen() {
  const router = useRouter();
  const { isGuest, isLoading } = useAuth();

  useEffect(() => {
    WebBrowser.maybeCompleteAuthSession();
  }, []);

  useEffect(() => {
    if (isLoading) return;
    const timer = setTimeout(() => {
      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace(isGuest ? '/login' : '/map');
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [isGuest, isLoading, router]);

  return (
    <View style={styles.container} accessibilityRole="progressbar">
      <ActivityIndicator size="large" color={Colors.primary} />
      <Text style={styles.label}>Đang hoàn tất đăng nhập Google...</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.background,
    gap: 12,
    padding: 24,
  },
  label: {
    color: Colors.textPrimary,
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'center',
  },
});
