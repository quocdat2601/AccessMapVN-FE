import { Platform, StyleSheet, type StyleProp, type TextStyle } from 'react-native';

export const FONT_FAMILIES = {
  regular: 'BeVietnamPro-Regular',
  medium: 'BeVietnamPro-Medium',
  semiBold: 'BeVietnamPro-SemiBold',
  bold: 'BeVietnamPro-Bold',
} as const;

export const DEFAULT_MAX_FONT_SIZE_MULTIPLIER = 1.25;

/**
 * Maps numeric/keyword React Native fontWeight values to the corresponding
 * static Be Vietnam Pro font face so Android renders weights consistently.
 */
export function resolveFontFamilyForWeight(weight?: string | number): string {
  const normalized =
    typeof weight === 'number' ? String(weight) : String(weight ?? '').trim().toLowerCase();
  if (normalized === '700' || normalized === '800' || normalized === '900' || normalized === 'bold') {
    return FONT_FAMILIES.bold;
  }
  if (normalized === '600') {
    return FONT_FAMILIES.semiBold;
  }
  if (normalized === '500') {
    return FONT_FAMILIES.medium;
  }
  return FONT_FAMILIES.regular;
}

/**
 * Resolves static Be Vietnam Pro fontFamily from fontWeight while preserving
 * explicit fontFamily overrides (e.g. monospace/icon fonts) and parent weight
 * on nested <Text> spans that omit their own fontWeight.
 */
export function resolveTypographyStyle(
  style: StyleProp<TextStyle>,
  isNested = false
): StyleProp<TextStyle> {
  const flat = StyleSheet.flatten(style) as TextStyle | undefined;
  if (flat?.fontFamily) {
    return style;
  }
  if (isNested && flat?.fontWeight == null) {
    return style;
  }

  const mappedFontFamily = resolveFontFamilyForWeight(flat?.fontWeight);
  return [
    style,
    {
      fontFamily: mappedFontFamily,
      ...(Platform.OS === 'android' ? { fontWeight: 'normal' as const } : {}),
    },
  ];
}
