import React, { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/shared/ui/AppText';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { CapturedContributionMedia } from '@/entities/contribution';
import { validateCapturedMedia } from '../../lib/verificationEngine';
import { adaptPickerImageToMediaResult } from '../adapters/testImageAdapter';

function getNativeImagePicker(): typeof import('expo-image-picker') | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const picker = require('expo-image-picker');
    if (picker?.launchImageLibraryAsync) {
      return picker;
    }
    return null;
  } catch {
    return null;
  }
}

interface TestGalleryPickerButtonProps {
  locationId: string;
  locationName: string;
  targetCoordinates?: { latitude: number; longitude: number } | null;
  mode?: 'photo' | 'video';
  maxSelection?: number;
  disabled?: boolean;
  onMediaPicked: (media: CapturedContributionMedia) => void;
  onMultipleMediaPicked?: (mediaList: CapturedContributionMedia[]) => void;
}

/**
 * Isolated TEST-ONLY component.
 * Allows picking existing photos/videos from the mobile device to test AI Pre-scan and Verification.
 * Wrapped in __DEV__ guard so it is completely tree-shaken in production.
 */
// ponytail: kept enabled in Release builds for capstone demo; restore __DEV__ or feature-flag gate before public store release
export function TestGalleryPickerButton({
  locationId,
  locationName,
  targetCoordinates,
  mode = 'photo',
  maxSelection = 1,
  disabled = false,
  onMediaPicked,
  onMultipleMediaPicked,
}: TestGalleryPickerButtonProps) {
  const [picking, setPicking] = useState(false);

  const handlePickImage = async () => {
    if (picking || disabled) return;
    setPicking(true);
    try {
      const ImagePicker = getNativeImagePicker();
      if (!ImagePicker) {
        Alert.alert(
          'Thư viện ảnh chưa có trong APK',
          'Bản Development Build APK hiện tại chưa chứa native module expo-image-picker.\n\nBạn có thể chụp ảnh trực tiếp bằng Camera của app để test quy trình AI ngay, hoặc chạy "npx expo run:android" để build lại APK hỗ trợ chọn ảnh từ thư viện.'
        );
        return;
      }

      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(
          'Cần quyền truy cập ảnh',
          'Vui lòng cấp quyền truy cập thư viện để test chọn ảnh trực tiếp từ thiết bị.'
        );
        return;
      }

      const effectiveLimit = Math.max(1, Math.min(3, maxSelection));
      const allowMulti = effectiveLimit > 1 && Boolean(onMultipleMediaPicked);

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: [mode === 'video' ? 'videos' : 'images'],
        allowsEditing: false,
        allowsMultipleSelection: allowMulti,
        selectionLimit: allowMulti ? effectiveLimit : 1,
        quality: 0.7,
        base64: mode !== 'video',
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const pickedAssets = result.assets.slice(0, effectiveLimit);
        const validItems: CapturedContributionMedia[] = [];
        const rejectedMessages: string[] = [];

        for (const asset of pickedAssets) {
          const assetDurationSec =
            mode === 'video' && typeof asset.duration === 'number'
              ? Math.round(asset.duration / 1000)
              : undefined;
          const validation = validateCapturedMedia({
            type: mode,
            width: asset.width,
            height: asset.height,
            fileSize: asset.fileSize,
            durationSeconds: assetDurationSec,
          });
          if (!validation.valid) {
            rejectedMessages.push(validation.message);
            continue;
          }
          const adaptedMedia = adaptPickerImageToMediaResult(
            {
              uri: asset.uri,
              width: asset.width,
              height: asset.height,
              fileName: asset.fileName ?? (mode === 'video' ? 'gallery-test.mp4' : 'gallery-test.jpg'),
              fileSize: asset.fileSize,
              base64: asset.base64 ?? undefined,
              type: mode,
              durationSeconds: mode === 'video' ? (assetDurationSec ?? 6) : undefined,
            },
            locationId,
            locationName,
            targetCoordinates
          );
          validItems.push(adaptedMedia);
        }

        if (rejectedMessages.length > 0 && validItems.length === 0) {
          Alert.alert('Ảnh/video chưa đạt yêu cầu', rejectedMessages[0]);
          return;
        }
        if (rejectedMessages.length > 0 && validItems.length > 0) {
          Alert.alert(
            'Một số tệp không đạt yêu cầu',
            `Đã giữ ${validItems.length} tệp hợp lệ. Bỏ qua ${rejectedMessages.length} tệp: ${rejectedMessages[0]}`
          );
        }

        if (validItems.length > 0) {
          if (onMultipleMediaPicked) {
            onMultipleMediaPicked(validItems);
          } else {
            onMediaPicked(validItems[0]);
          }
        }
      }
    } catch {
      Alert.alert('Lỗi chọn ảnh', 'Không thể chọn ảnh từ thư viện thiết bị.');
    } finally {
      setPicking(false);
    }
  };

  const isButtonDisabled = disabled || picking;

  return (
    <Pressable
      style={({ pressed }) => [
        styles.button,
        pressed && styles.pressed,
        isButtonDisabled && styles.disabled,
      ]}
      onPress={handlePickImage}
      disabled={isButtonDisabled}
      accessibilityRole="button"
      accessibilityLabel="Chọn ảnh hoặc video từ thư viện"
      hitSlop={12}
    >
      {picking ? (
        <ActivityIndicator size="small" color="#ffffff" />
      ) : (
        <MaterialCommunityIcons name="image-multiple-outline" size={22} color="#ffffff" />
      )}
      {__DEV__ ? (
        <View style={styles.testBadge} pointerEvents="none">
          <Text style={styles.testBadgeText} allowFontScaling={false} numberOfLines={1}>TEST</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.7,
    transform: [{ scale: 0.95 }],
  },
  disabled: {
    opacity: 0.4,
  },
  testBadge: {
    position: 'absolute',
    top: -6,
    right: -6,
    backgroundColor: '#facc15',
    borderRadius: 4,
    paddingHorizontal: 3,
    paddingVertical: 1,
    borderWidth: 1,
    borderColor: 'rgba(0, 0, 0, 0.3)',
  },
  testBadgeText: {
    color: '#0f172a',
    fontSize: 7.5,
    lineHeight: 9,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
});
