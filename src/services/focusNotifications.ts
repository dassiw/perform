import {
  AndroidImportance,
  SchedulableTriggerInputTypes,
  cancelAllScheduledNotificationsAsync,
  cancelScheduledNotificationAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
} from 'expo-notifications';
import { Platform } from 'react-native';

const FOCUS_CHANNEL_ID = 'focus-timers';
let configured = false;

/**
 * Configures local-only notifications (safe in Expo Go SDK 58 on iOS & Android).
 * Never calls remote push token APIs.
 */
export async function configureFocusNotifications(): Promise<void> {
  if (Platform.OS === 'web' || configured) return;
  configured = true;
  try {
    setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });

    if (Platform.OS === 'android') {
      await setNotificationChannelAsync(FOCUS_CHANNEL_ID, {
        name: 'Focus Timers',
        importance: AndroidImportance.HIGH,
        sound: 'default',
      });
    }
  } catch {
    // Ignore notification handler errors in unsupported environments
  }
}

async function ensureLocalPermission(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const existing = await getPermissionsAsync();
    if (existing.status === 'granted') return true;
    const requested = await requestPermissionsAsync();
    return requested.status === 'granted';
  } catch {
    return false;
  }
}

export async function scheduleFocusTimerNotification(
  secondsFromNow: number,
  title: string,
  body: string
): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  const clamped = Math.max(1, Math.round(secondsFromNow));
  try {
    await configureFocusNotifications();
    const granted = await ensureLocalPermission();
    if (!granted) return null;

    const identifier = await scheduleNotificationAsync({
      content: {
        title,
        body,
        sound: true,
      },
      trigger: {
        type: SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: clamped,
        repeats: false,
        ...(Platform.OS === 'android' ? { channelId: FOCUS_CHANNEL_ID } : {}),
      },
    });
    return identifier;
  } catch {
    return null;
  }
}

export async function cancelFocusNotification(id: string | null): Promise<void> {
  if (Platform.OS === 'web' || !id) return;
  try {
    await cancelScheduledNotificationAsync(id);
  } catch {
    // Ignore cancel errors
  }
}

export async function cancelAllFocusNotifications(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    await cancelAllScheduledNotificationsAsync();
  } catch {
    // Ignore cancel errors
  }
}
