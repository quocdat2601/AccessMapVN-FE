import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { Image, type ImageStyle } from 'expo-image';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

interface ZoomablePhotoViewProps {
  uri: string;
  rotation?: number;
  targetScale?: number;
  scaleNonce?: number;
  resetKey?: string | number;
  style?: StyleProp<ViewStyle>;
  imageStyle?: StyleProp<ImageStyle>;
  onZoomChange?: (zoomed: boolean) => void;
  onError?: () => void;
}

export function ZoomablePhotoView({
  uri,
  rotation = 0,
  targetScale,
  scaleNonce = 0,
  resetKey,
  style,
  imageStyle,
  onZoomChange,
  onError,
}: ZoomablePhotoViewProps) {
  const [isZoomed, setIsZoomed] = useState(false);
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const savedX = useSharedValue(0);
  const savedY = useSharedValue(0);
  const rotateDeg = useSharedValue(rotation);
  const lastResetRef = useRef(resetKey);

  const notifyZoom = (next: boolean) => {
    setIsZoomed(next);
    onZoomChange?.(next);
  };

  useEffect(() => {
    rotateDeg.value = withTiming(rotation, { duration: 180 });
  }, [rotation, rotateDeg]);

  useEffect(() => {
    if (lastResetRef.current === resetKey) return;
    lastResetRef.current = resetKey;
    scale.value = withTiming(1, { duration: 160 });
    savedScale.value = 1;
    translateX.value = withTiming(0, { duration: 160 });
    translateY.value = withTiming(0, { duration: 160 });
    savedX.value = 0;
    savedY.value = 0;
    setIsZoomed(false);
    onZoomChange?.(false);
  }, [resetKey, scale, savedScale, translateX, translateY, savedX, savedY, onZoomChange]);

  useEffect(() => {
    if (targetScale == null || scaleNonce <= 0) return;
    const clamped = Math.min(4, Math.max(1, targetScale));
    scale.value = withTiming(clamped, { duration: 180 });
    savedScale.value = clamped;
    if (clamped <= 1.04) {
      translateX.value = withTiming(0, { duration: 180 });
      translateY.value = withTiming(0, { duration: 180 });
      savedX.value = 0;
      savedY.value = 0;
      setIsZoomed(false);
      onZoomChange?.(false);
    } else {
      setIsZoomed(true);
      onZoomChange?.(true);
    }
  }, [targetScale, scaleNonce, scale, savedScale, translateX, translateY, savedX, savedY, onZoomChange]);

  const pinchGesture = Gesture.Pinch()
    .onStart(() => {
      savedScale.value = scale.value;
    })
    .onUpdate((e) => {
      const next = Math.min(4, Math.max(1, savedScale.value * e.scale));
      scale.value = next;
    })
    .onEnd(() => {
      if (scale.value <= 1.05) {
        scale.value = withTiming(1, { duration: 180 });
        translateX.value = withTiming(0, { duration: 180 });
        translateY.value = withTiming(0, { duration: 180 });
        savedScale.value = 1;
        savedX.value = 0;
        savedY.value = 0;
        runOnJS(notifyZoom)(false);
      } else {
        savedScale.value = scale.value;
        runOnJS(notifyZoom)(true);
      }
    });

  const panGesture = Gesture.Pan()
    .enabled(isZoomed)
    .onStart(() => {
      savedX.value = translateX.value;
      savedY.value = translateY.value;
    })
    .onUpdate((e) => {
      const maxOffset = (scale.value - 1) * 220;
      const nextX = savedX.value + e.translationX;
      const nextY = savedY.value + e.translationY;
      translateX.value = Math.min(maxOffset, Math.max(-maxOffset, nextX));
      translateY.value = Math.min(maxOffset, Math.max(-maxOffset, nextY));
    })
    .onEnd(() => {
      savedX.value = translateX.value;
      savedY.value = translateY.value;
    });

  const doubleTapGesture = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd(() => {
      if (scale.value > 1.05) {
        scale.value = withTiming(1, { duration: 200 });
        translateX.value = withTiming(0, { duration: 200 });
        translateY.value = withTiming(0, { duration: 200 });
        savedScale.value = 1;
        savedX.value = 0;
        savedY.value = 0;
        runOnJS(notifyZoom)(false);
      } else {
        scale.value = withTiming(2.5, { duration: 200 });
        savedScale.value = 2.5;
        runOnJS(notifyZoom)(true);
      }
    });

  const composed = Gesture.Simultaneous(doubleTapGesture, pinchGesture, panGesture);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { scale: scale.value },
      { rotate: `${rotateDeg.value}deg` },
    ],
  }));

  return (
    <GestureDetector gesture={composed}>
      <Animated.View style={[styles.container, style, animatedStyle]}>
        <Image
          source={{ uri }}
          style={[styles.image, imageStyle]}
          contentFit="contain"
          onError={onError}
        />
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  image: {
    width: '100%',
    height: '100%',
  },
});
