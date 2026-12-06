import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  StyleSheet,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useAccessibility } from '@/features/accessibility';
import { DiscoveryScreen } from '@/features/discovery';
import { startContributionFlow } from '@/features/contribution';
import { CommunityScreen } from '@/features/community';
import { ProfileScreen, useAuth } from '@/features/auth';
import { fetchUserAccessibilityPreferences } from '@/features/auth/model/AuthProvider';
import { loadSavedFavorites, requestFavoriteMapFocus, type SavedFavoritePlace } from '@/features/auth/model/favoritesStorage';
import { prefetchReputationData } from '@/features/auth/model/useReputationRead';
import { BottomNavBar, type BottomNavTab } from './BottomNavBar';

export type MainNavTab = 'map' | 'community' | 'profile';

interface MainTabContainerProps {
  initialTab?: MainNavTab;
}

export function MainTabContainer({ initialTab = 'map' }: MainTabContainerProps) {
  const router = useRouter();
  const { settings } = useAccessibility();
  const { user, isGuest } = useAuth();

  const [activeTab, setActiveTab] = useState<MainNavTab>(initialTab);
  const [prevTab, setPrevTab] = useState<MainNavTab | null>(null);
  const [isPlaceSelected, setIsPlaceSelected] = useState(false);

  // Prefetch Community & Profile data in the background as soon as app opens or session changes
  useEffect(() => {
    const activeUserId = !isGuest ? user?.id : undefined;
    void prefetchReputationData(activeUserId);
    if (activeUserId) {
      void loadSavedFavorites(true).catch(() => {});
      void fetchUserAccessibilityPreferences().catch(() => {});
    }
  }, [isGuest, user?.id]);

  const fadeAnim = useRef(new Animated.Value(1)).current;
  const isAnimatingRef = useRef(false);

  const handleTabPress = useCallback(
    (tab: BottomNavTab) => {
      if (tab === 'contribute') {
        startContributionFlow(router, {
          id: 's9.01',
          name: 'Tòa S9.01 - The Origami',
          latitude: 10.8454,
          longitude: 106.8373,
        });
        return;
      }

      const targetTab = tab as MainNavTab;
      if (targetTab === activeTab || isAnimatingRef.current) return;

      if (settings.reduceMotion) {
        setPrevTab(null);
        setActiveTab(targetTab);
        fadeAnim.setValue(1);
        return;
      }

      isAnimatingRef.current = true;
      setPrevTab(activeTab);
      setActiveTab(targetTab);

      fadeAnim.setValue(0);
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 140,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start(() => {
        setPrevTab(null);
        isAnimatingRef.current = false;
      });
    },
    [activeTab, fadeAnim, router, settings.reduceMotion]
  );

  const handleContributePress = useCallback(() => {
    startContributionFlow(router, {
      id: 's9.01',
      name: 'Tòa S9.01 - The Origami',
      latitude: 10.8454,
      longitude: 106.8373,
    });
  }, [router]);

  const getTabOpacity = (tab: MainNavTab) => {
    if (prevTab === null) {
      return activeTab === tab ? 1 : 0;
    }
    if (activeTab === tab) {
      return fadeAnim;
    }
    if (prevTab === tab) {
      return 1;
    }
    return 0;
  };

  const showNonMapOverlay = activeTab !== 'map' || (prevTab !== null && prevTab !== 'map');

  return (
    <View style={styles.rootContainer}>
      {/* 1. Map Tab (permanently full-screen inside rootContainer so MapLibre never resizes on sheet open/close or tab switch) */}
      <Animated.View
        style={[
          styles.mapLayer,
          activeTab !== 'map' && prevTab !== 'map'
            ? styles.layerHidden
            : { opacity: getTabOpacity('map') },
        ]}
        pointerEvents={activeTab === 'map' && !prevTab ? 'auto' : 'none'}
      >
        <DiscoveryScreen
          hideBottomNav={true}
          onActivePlaceChange={setIsPlaceSelected}
          onNavigateToContribute={(place) => {
            startContributionFlow(router, {
              id: place.id,
              name: place.name,
              latitude: place.latitude,
              longitude: place.longitude,
            });
          }}
        />
      </Animated.View>

      {/* 2. Non-map Tabs (Community / Profile) sit above an in-flow BottomNavBar */}
      <View
        style={[styles.nonMapShell, !showNonMapOverlay && styles.layerHidden]}
        pointerEvents={showNonMapOverlay ? 'auto' : 'none'}
      >
        <View style={styles.nonMapViewport}>
          <Animated.View
            style={[
              styles.screenSlide,
              activeTab !== 'community' && prevTab !== 'community'
                ? styles.layerHidden
                : activeTab === 'community' && prevTab !== null
                  ? styles.screenIncoming
                  : styles.screenElevated,
              activeTab !== 'community' && prevTab !== 'community'
                ? undefined
                : { opacity: getTabOpacity('community') },
            ]}
            pointerEvents={activeTab === 'community' && !prevTab ? 'auto' : 'none'}
          >
            <CommunityScreen
              hideBottomNav={true}
              onSelectContributionPlace={(place) => {
                handleTabPress('map');
                requestFavoriteMapFocus(place);
              }}
            />
          </Animated.View>

          <Animated.View
            style={[
              styles.screenSlide,
              activeTab !== 'profile' && prevTab !== 'profile'
                ? styles.layerHidden
                : activeTab === 'profile' && prevTab !== null
                  ? styles.screenIncoming
                  : styles.screenElevated,
              activeTab !== 'profile' && prevTab !== 'profile'
                ? undefined
                : { opacity: getTabOpacity('profile') },
            ]}
            pointerEvents={activeTab === 'profile' && !prevTab ? 'auto' : 'none'}
          >
            <ProfileScreen
              hideBottomNav={true}
              onSelectFavoritePlace={(place: SavedFavoritePlace) => {
                handleTabPress('map');
                requestFavoriteMapFocus(place);
              }}
            />
          </Animated.View>
        </View>

        {activeTab !== 'map' && (
          <View style={styles.flowBottomNav}>
            <BottomNavBar
              activeTab={activeTab}
              onTabPress={handleTabPress}
              onContributePress={handleContributePress}
            />
          </View>
        )}
      </View>

      {/* 3. Map Bottom Navigation Bar overlaid cleanly without resizing the MapLibre surface */}
      {activeTab === 'map' && !isPlaceSelected && (
        <View style={styles.floatingBottomNav}>
          <BottomNavBar
            activeTab="map"
            onTabPress={handleTabPress}
            onContributePress={handleContributePress}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  rootContainer: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  mapLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 1,
  },
  nonMapShell: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 2,
    backgroundColor: '#F8FAFC',
  },
  nonMapViewport: {
    flex: 1,
    position: 'relative',
    overflow: 'hidden',
  },
  screenSlide: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#FFFFFF',
  },
  screenElevated: {
    zIndex: 5,
  },
  screenIncoming: {
    zIndex: 6,
  },
  layerHidden: {
    opacity: 0,
    zIndex: -10,
  },
  flowBottomNav: {
    zIndex: 20,
  },
  floatingBottomNav: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 20,
  },
});
