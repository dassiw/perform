import { Tabs, router, usePathname } from 'expo-router';
import React from 'react';
import { FloatingBottomNav, TabKey } from '../../components/FloatingBottomNav';
import { usePerform } from '../../context/PerformContext';
import { COLORS } from '../../theme/colors';

export default function TabsLayout() {
  const pathname = usePathname();
  const { isBlackout } = usePerform();

  const activeTab: TabKey = pathname.includes('/camera')
    ? 'camera'
    : pathname.includes('/profile')
      ? 'profile'
      : 'feed';

  const handleSelectTab = (tab: TabKey) => {
    if (tab === 'feed') {
      router.navigate('/');
    } else if (tab === 'camera') {
      router.navigate('/camera');
    } else {
      router.navigate('/profile');
    }
  };

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: COLORS.pureBlack },
      }}
      tabBar={() => (
        <FloatingBottomNav
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          hidden={isBlackout}
        />
      )}
    >
      <Tabs.Screen name="index" options={{ title: 'Feed' }} />
      <Tabs.Screen name="camera" options={{ title: 'Focus' }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile' }} />
    </Tabs>
  );
}
