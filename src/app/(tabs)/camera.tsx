import { router } from 'expo-router';
import React from 'react';
import { usePerform } from '../../context/PerformContext';
import { FocusCameraScreen } from '../../screens/FocusCameraScreen';

export default function FocusCameraRoute() {
  const { setIsBlackout } = usePerform();

  return (
    <FocusCameraScreen
      onBlackoutChange={setIsBlackout}
      onNavigateToFeed={() => router.navigate('/')}
    />
  );
}
