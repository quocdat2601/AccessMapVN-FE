import { Colors } from '@/shared/theme';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/shared/ui/AppText';

interface LocationHeaderProps {
  name: string;
  category?: string;
  brand?: string | null;
  distanceStr?: string | null;
  address?: string | null;
  isAddressLoading?: boolean;
  standardLabel?: string;
  openingHours?: string | null;
  phone?: string | null;
  website?: string | null;
  isFavorite?: boolean;
  onToggleFavorite?: () => void;
  onOpenDirections?: () => void;
  onClose?: () => void;
}

export function LocationHeader({
  name,
  category,
  brand,
  distanceStr,
  address,
  isAddressLoading,
  standardLabel,
  openingHours,
  phone,
  website,
  isFavorite = false,
  onToggleFavorite,
  onOpenDirections,
  onClose,
}: LocationHeaderProps) {
  const hasCustomName = name && name.trim().length > 0 && name.trim().toLowerCase() !== address?.trim().toLowerCase();
  const displayName = hasCustomName
    ? name.trim()
    : (address?.split(',').slice(0, 2).join(',').trim() || address || 'Vị trí khảo sát thực địa');

  return (
    <View style={styles.container}>
      {/* Title & Action Buttons Row */}
      <View style={styles.titleRow}>
        <Text style={styles.name} numberOfLines={2}>{displayName}</Text>
        {(onOpenDirections || onToggleFavorite || onClose) ? (
          <View style={styles.headerActions}>
            {onOpenDirections ? (
              <Pressable
                style={({ pressed }) => [
                  styles.directionsButton,
                  pressed && styles.actionPressed,
                ]}
                onPress={onOpenDirections}
                accessibilityRole="button"
                accessibilityLabel="Chỉ đường đến địa điểm này"
                hitSlop={4}
              >
                <MaterialCommunityIcons
                  name="directions"
                  size={20}
                  color="#0284C7"
                />
              </Pressable>
            ) : null}
            {onToggleFavorite ? (
              <Pressable
                style={({ pressed }) => [
                  styles.bookmarkButton,
                  isFavorite && styles.bookmarkButtonActive,
                  pressed && styles.actionPressed,
                ]}
                onPress={onToggleFavorite}
                accessibilityRole="button"
                accessibilityLabel={isFavorite ? 'Đã lưu yêu thích' : 'Lưu vào yêu thích'}
                hitSlop={4}
              >
                <Ionicons
                  name={isFavorite ? 'bookmark' : 'bookmark-outline'}
                  size={20}
                  color={isFavorite ? '#004F58' : '#475569'}
                />
              </Pressable>
            ) : null}
            {onClose ? (
              <Pressable
                style={({ pressed }) => [styles.closeButton, pressed && styles.actionPressed]}
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel="Đóng thông tin địa điểm"
                hitSlop={4}
              >
                <MaterialCommunityIcons name="close" size={20} color="#475569" />
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>

      {/* Meta Pills Row */}
      <View style={styles.metaRow}>
        {category ? (
          <View style={styles.categoryPill}>
            <Text style={styles.categoryText}>{category}</Text>
          </View>
        ) : null}
        {brand && brand.toLowerCase() !== name.toLowerCase() ? (
          <View style={styles.brandPill}>
            <Text style={styles.brandText}>{brand}</Text>
          </View>
        ) : null}
        {distanceStr ? (
          <View style={styles.distancePill}>
            <MaterialCommunityIcons name="navigation-variant-outline" size={12} color="#0284c7" />
            <Text style={styles.distanceText}>{distanceStr}</Text>
          </View>
        ) : null}
        {standardLabel ? (
          <View
            style={[
              styles.standardBadge,
              standardLabel !== 'Đối chiếu QCVN 10:2024' && styles.communityBadge,
            ]}
          >
            <MaterialCommunityIcons
              name={standardLabel === 'Đối chiếu QCVN 10:2024' ? 'check-decagram' : 'clipboard-text-outline'}
              size={13}
              color={standardLabel === 'Đối chiếu QCVN 10:2024' ? Colors.primary : '#B45309'}
            />
            <Text
              style={[
                styles.standardText,
                standardLabel !== 'Đối chiếu QCVN 10:2024' && styles.communityText,
              ]}
            >
              {standardLabel}
            </Text>
          </View>
        ) : null}
      </View>

      {/* Address Row */}
      {address ? (
        <View style={styles.addressRow}>
          <MaterialCommunityIcons name="map-marker" size={17} color={Colors.primaryContainer} style={styles.addressIcon} />
          <Text style={styles.address} numberOfLines={2}>{address}</Text>
        </View>
      ) : isAddressLoading ? (
        <View style={styles.addressRow}>
          <MaterialCommunityIcons name="map-marker-outline" size={17} color={Colors.textMuted} style={styles.addressIcon} />
          <View style={styles.skeletonBox}>
            <View style={styles.skeletonDot} />
            <Text style={styles.skeletonText}>Đang xác định địa chỉ chính xác...</Text>
          </View>
        </View>
      ) : null}

      {/* Contact & Hours Row (if present) */}
      {(openingHours || phone || website) && (
        <View style={styles.contactRow}>
          {openingHours ? (
            <View style={styles.contactItem}>
              <MaterialCommunityIcons name="clock-outline" size={13} color={Colors.textSecondary} />
              <Text style={styles.contactText} numberOfLines={1}>{openingHours}</Text>
            </View>
          ) : null}
          {phone ? (
            <View style={styles.contactItem}>
              <MaterialCommunityIcons name="phone-outline" size={13} color={Colors.textSecondary} />
              <Text style={styles.contactText}>{phone}</Text>
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 18,
    paddingBottom: 14,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  name: {
    flex: 1,
    color: Colors.textPrimary,
    fontSize: 21,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },
  actionPressed: {
    opacity: 0.78,
  },
  directionsButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#E0F2FE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bookmarkButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bookmarkButtonActive: {
    backgroundColor: '#CCFBF1',
  },
  closeButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaRow: {
    marginTop: 8,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  categoryPill: {
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 7,
  },
  categoryText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#475569',
  },
  brandPill: {
    backgroundColor: '#fef3c7',
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 7,
  },
  brandText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#92400e',
  },
  distancePill: {
    backgroundColor: '#f0f9ff',
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: '#e0f2fe',
  },
  distanceText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#0284c7',
  },
  standardBadge: {
    paddingHorizontal: 8,
    height: 24,
    borderRadius: 12,
    backgroundColor: Colors.primaryLight,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  communityBadge: {
    backgroundColor: '#FEF3C7',
  },
  standardText: {
    color: Colors.primary,
    fontSize: 11.5,
    fontWeight: '700',
  },
  communityText: {
    color: '#B45309',
  },
  addressRow: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  addressIcon: {
    marginTop: 1,
  },
  address: {
    flex: 1,
    color: Colors.textSecondary,
    fontSize: 13.5,
    lineHeight: 19,
  },
  skeletonBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  skeletonDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.primary,
  },
  skeletonText: {
    fontSize: 12.5,
    color: Colors.textMuted,
    fontStyle: 'italic',
  },
  contactRow: {
    marginTop: 8,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  contactItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  contactText: {
    fontSize: 12,
    color: Colors.textSecondary,
  },
});
