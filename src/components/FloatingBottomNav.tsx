import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS } from '../theme/colors';

export type TabKey = 'feed' | 'camera' | 'profile';

interface FloatingBottomNavProps {
  activeTab: TabKey;
  onSelectTab: (tab: TabKey) => void;
  hidden?: boolean;
}

export const FloatingBottomNav: React.FC<FloatingBottomNavProps> = ({
  activeTab,
  onSelectTab,
  hidden = false,
}) => {
  const insets = useSafeAreaInsets();
  if (hidden) return null;

  const tabs: { key: TabKey; icon: keyof typeof Ionicons.glyphMap }[] = [
    { key: 'feed', icon: 'home' },
    { key: 'camera', icon: 'camera' },
    { key: 'profile', icon: 'person' },
  ];

  const handlePress = (tab: TabKey) => {
    if (tab !== activeTab && Platform.OS !== 'web') {
      Haptics.selectionAsync().catch(() => {});
    }
    onSelectTab(tab);
  };

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.wrapper,
        {
          bottom: Math.max(insets.bottom, 12),
        },
      ]}
    >
      <View style={styles.pillContainer}>
        {tabs.map((item) => {
          const active = activeTab === item.key;
          return (
            <Pressable
              key={item.key}
              onPress={() => handlePress(item.key)}
              style={[styles.tabSlot, active && styles.tabSlotActive]}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
            >
              <Ionicons
                name={item.icon}
                size={21}
                color={active ? COLORS.textOnCream : COLORS.textSecondary}
              />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 18,
    right: 18,
    zIndex: 50,
    alignItems: 'center',
  },
  pillContainer: {
    flexDirection: 'row',
    width: '100%',
    maxWidth: 420,
    height: 58,
    borderRadius: 32,
    backgroundColor: COLORS.navGlass,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 5,
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.45,
    shadowRadius: 16,
    elevation: 12,
  },
  tabSlot: {
    flex: 1,
    height: '100%',
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabSlotActive: {
    backgroundColor: COLORS.cream,
  },
});
