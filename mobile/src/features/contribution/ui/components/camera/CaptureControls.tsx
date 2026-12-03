import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Pressable, View } from 'react-native';
import { Text } from '@/shared/ui/AppText';
import type { CaptureMode } from '@/entities/contribution';
import { styles } from './CaptureControls.styles';

interface CaptureControlsProps {
  mode: CaptureMode;
  isRecording: boolean;
  recordingSeconds: number;
  disabled: boolean;
  leftAction?: React.ReactNode;
  onModeChange: (mode: CaptureMode) => void;
  onCapture: () => void;
  onFlip: () => void;
}

function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60).toString().padStart(2, '0');
  const remainder = (seconds % 60).toString().padStart(2, '0');
  return `${minutes}:${remainder}`;
}

export function CaptureControls({
  mode,
  isRecording,
  recordingSeconds,
  disabled,
  leftAction,
  onModeChange,
  onCapture,
  onFlip,
}: CaptureControlsProps) {
  const isVideo = mode === 'video';
  return (
    <View style={styles.container}>
      {/* Segment Mode Switch */}
      <View style={styles.modeSwitch}>
        {(['photo', 'video'] as const).map((option) => (
          <Pressable
            key={option}
            style={[styles.modeOption, mode === option && styles.modeOptionActive]}
            onPress={() => onModeChange(option)}
            disabled={isRecording}
            accessibilityRole="button"
            accessibilityState={{ selected: mode === option, disabled: isRecording }}
          >
            <Text style={[styles.modeText, mode === option && styles.modeTextActive]}>
              {option === 'photo' ? 'ẢNH' : 'VIDEO'}
            </Text>
          </Pressable>
        ))}
      </View>

      {/* Recording status timer banner */}
      {isRecording ? (
        <Text style={styles.recordingHint} numberOfLines={1}>
          {recordingSeconds < 5
            ? `🔴 Đang quay 00:0${recordingSeconds} / 00:10 (Tối thiểu 5s)`
            : `🟢 Đã đủ thời lượng: ${formatDuration(recordingSeconds)} / 00:10 (Chạm để lưu)`}
        </Text>
      ) : null}

      {/* Shutter & Actions Row */}
      <View style={styles.actionRow}>
        <View style={styles.sideAction}>
          {leftAction ?? <View style={styles.sideSpacer} />}
        </View>

        <Pressable
          style={({ pressed }) => [
            styles.captureOuter,
            isVideo && styles.captureOuterVideo,
            pressed && styles.pressed,
            disabled && styles.disabled,
          ]}
          onPress={onCapture}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel={isRecording ? 'Dừng quay' : isVideo ? 'Bắt đầu quay video' : 'Chụp ảnh'}
        >
          <View
            style={[
              styles.captureInner,
              isVideo && styles.captureInnerVideo,
              isRecording && styles.stopInner,
            ]}
          />
        </Pressable>

        <View style={styles.sideAction}>
          <Pressable
            style={({ pressed }) => [
              styles.flipButton,
              pressed && styles.pressed,
              isRecording && styles.disabled,
            ]}
            onPress={onFlip}
            disabled={isRecording}
            accessibilityRole="button"
            accessibilityLabel="Đổi camera"
            hitSlop={16}
          >
            <MaterialCommunityIcons name="camera-flip-outline" size={24} color="#ffffff" />
          </Pressable>
        </View>
      </View>
    </View>
  );
}
