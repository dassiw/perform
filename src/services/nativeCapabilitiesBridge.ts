/**
 * Native Build Capabilities Bridge (Expo Go Safe Stubs)
 *
 * When running in stock Expo Go, iOS Live Activities (ActivityKit / Dynamic Island)
 * and OS-level App Shielding (FamilyControls / ManagedSettings) are unavailable.
 * FocusCameraScreen invokes these lifecycle hooks so an EAS Development Build
 * config plugin can attach real native implementations without changing UI code.
 */

export const isNativeBuildCapabilitiesAvailable = false;

export interface LiveActivityPayload {
  sessionId: string;
  subjectLabel: string;
  targetEndTimestampMs?: number;
  mode: 'stopwatch' | 'goal' | 'pomodoro';
  isPaused: boolean;
}

export async function startFocusLiveActivity(_payload: LiveActivityPayload): Promise<void> {
  // Attach iOS ActivityKit / Dynamic Island bridge in custom dev builds
}

export async function updateFocusLiveActivity(_payload: Partial<LiveActivityPayload>): Promise<void> {
  // Attach iOS ActivityKit update bridge in custom dev builds
}

export async function endFocusLiveActivity(): Promise<void> {
  // Attach iOS ActivityKit end bridge in custom dev builds
}

export async function activateOsScreenTimeShield(_blockedAppIds: string[]): Promise<void> {
  // Attach Apple FamilyControls / ManagedSettings shield in custom dev builds
}

export async function deactivateOsScreenTimeShield(): Promise<void> {
  // Release OS-level shield in custom dev builds
}
