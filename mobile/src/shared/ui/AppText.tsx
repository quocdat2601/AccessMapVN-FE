import React, { createContext, useContext } from 'react';
import {
  Animated,
  Text as RNText,
  TextInput as RNTextInput,
  type TextInputProps,
  type TextProps,
} from 'react-native';
import {
  DEFAULT_MAX_FONT_SIZE_MULTIPLIER,
  resolveTypographyStyle,
} from '@/shared/theme/typography';

const TextAncestorContext = createContext(false);

/**
 * Drop-in Text wrapper applying static Be Vietnam Pro typography and safe
 * font-scaling defaults while preserving nested Text weight inheritance.
 */
export function AppText({
  style,
  maxFontSizeMultiplier,
  children,
  ...rest
}: React.ComponentPropsWithRef<typeof RNText>) {
  const isNested = useContext(TextAncestorContext);
  const resolvedStyle = resolveTypographyStyle(style, isNested);
  const multiplier = maxFontSizeMultiplier ?? DEFAULT_MAX_FONT_SIZE_MULTIPLIER;

  return (
    <RNText {...rest} style={resolvedStyle} maxFontSizeMultiplier={multiplier}>
      {isNested ? (
        children
      ) : (
        <TextAncestorContext.Provider value={true}>{children}</TextAncestorContext.Provider>
      )}
    </RNText>
  );
}

/**
 * Drop-in TextInput wrapper applying static Be Vietnam Pro typography and safe
 * font-scaling defaults.
 */
export function AppTextInput({
  style,
  maxFontSizeMultiplier,
  ...rest
}: React.ComponentPropsWithRef<typeof RNTextInput>) {
  const resolvedStyle = resolveTypographyStyle(style, false);
  const multiplier = maxFontSizeMultiplier ?? DEFAULT_MAX_FONT_SIZE_MULTIPLIER;

  return (
    <RNTextInput
      {...rest}
      style={resolvedStyle}
      maxFontSizeMultiplier={multiplier}
    />
  );
}

export const AnimatedAppText = Animated.createAnimatedComponent(AppText);

export const Text = AppText;
export type Text = RNText;

export const TextInput = AppTextInput;
export type TextInput = RNTextInput;

export type { TextInputProps, TextProps };
