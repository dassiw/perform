import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { PerformProvider } from '../context/PerformContext';
import { COLORS } from '../theme/colors';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <PerformProvider>
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: COLORS.pureBlack },
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        </Stack>
      </PerformProvider>
    </SafeAreaProvider>
  );
}
