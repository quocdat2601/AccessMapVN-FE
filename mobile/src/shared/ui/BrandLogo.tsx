import { Image, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { branding } from '@/shared/config/branding';

interface BrandLogoProps {
  size?: number;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

/**
 * Single consistent AccessMapVN brand mark used across Intro, Login, and Map HeaderBar.
 * Crops the ~5% transparent outer margin of accessmapvn-logo.png so the #0C756E icon fills
 * the rounded-square badge edge-to-edge on every screen.
 */
export function BrandLogo({ size = 44, style, accessibilityLabel }: BrandLogoProps) {
  const borderRadius = Math.round(size * 0.27);
  const innerSize = Math.round(size * 1.14);

  return (
    <View
      accessible={Boolean(accessibilityLabel)}
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.badge,
        { borderRadius, height: size, width: size },
        style,
      ]}
    >
      <Image
        accessibilityIgnoresInvertColors
        source={branding.logo}
        resizeMode="cover"
        style={{ height: innerSize, width: innerSize }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignItems: 'center',
    backgroundColor: '#0C756E',
    elevation: 4,
    justifyContent: 'center',
    overflow: 'hidden',
    shadowColor: branding.colors.primaryDark,
    shadowOffset: { height: 3, width: 0 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
  },
});
