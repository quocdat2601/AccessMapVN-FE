import { Platform, StyleSheet, Text, TextInput } from 'react-native';

export const FONT_FAMILIES = {
  regular: 'BeVietnamPro-Regular',
  medium: 'BeVietnamPro-Medium',
  semiBold: 'BeVietnamPro-SemiBold',
  bold: 'BeVietnamPro-Bold',
} as const;

export const DEFAULT_MAX_FONT_SIZE_MULTIPLIER = 1.25;

let defaultsApplied = false;

/**
 * Maps numeric/keyword React Native fontWeight values to the corresponding
 * static Be Vietnam Pro font face so Android renders weights consistently.
 */
export function resolveFontFamilyForWeight(weight?: string | number): string {
  const normalized = typeof weight === 'number' ? String(weight) : String(weight ?? '').trim().toLowerCase();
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

function patchTextComponentRender(Component: any) {
  if (!Component || typeof Component.render !== 'function') return;
  const originalRender = Component.render;

  Component.render = function patchedRender(props: any, ref: any) {
    const flat = StyleSheet.flatten(props?.style);
    if (flat?.fontFamily) {
      // Preserve explicit custom fontFamily (e.g. @expo/vector-icons glyph fonts)
      return originalRender.call(
        this,
        {
          ...props,
          maxFontSizeMultiplier: props?.maxFontSizeMultiplier ?? DEFAULT_MAX_FONT_SIZE_MULTIPLIER,
        },
        ref
      );
    }

    const mappedFontFamily = resolveFontFamilyForWeight(flat?.fontWeight);
    const patchedStyle = [
      props?.style,
      {
        fontFamily: mappedFontFamily,
        ...(Platform.OS === 'android' ? { fontWeight: undefined } : {}),
      },
    ];

    return originalRender.call(
      this,
      {
        ...props,
        style: patchedStyle,
        maxFontSizeMultiplier: props?.maxFontSizeMultiplier ?? DEFAULT_MAX_FONT_SIZE_MULTIPLIER,
      },
      ref
    );
  };
}

/**
 * Applies Be Vietnam Pro typography and safe maxFontSizeMultiplier globally
 * across Text and TextInput once fonts are loaded. Safe under Fast Refresh.
 */
export function applyGlobalTypographyDefaults(): void {
  if (defaultsApplied) return;
  defaultsApplied = true;

  patchTextComponentRender(Text);
  patchTextComponentRender(TextInput);
}
