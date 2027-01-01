import AsyncStorage from '@react-native-async-storage/async-storage';
import { PomodoroConfig, SubjectTag, TimerMode } from '../types';

const CHECKPOINT_STORAGE_KEY = '@perform/active_checkpoint_v1';

export interface ActiveSessionCheckpoint {
  sessionId: string;
  startedAtIso: string;
  lastSavedAtMs: number;
  timerMode: TimerMode;
  goalMinutes: number;
  pomodoro: PomodoroConfig;
  pomodoroPhase: 'focus' | 'break';
  pomodoroRound: number;
  phaseElapsedSec: number;
  elapsedFocusSec: number;
  pauseCount: number;
  intentionalBreakCount: number;
  cameraOff: boolean;
  selectedSubject: SubjectTag;
  sessionNote: string;
  capturedFrames: string[];
}

export async function saveSessionCheckpoint(
  checkpoint: ActiveSessionCheckpoint
): Promise<void> {
  try {
    await AsyncStorage.setItem(CHECKPOINT_STORAGE_KEY, JSON.stringify(checkpoint));
  } catch {
    // Non-fatal persistence failure
  }
}

export async function loadSessionCheckpoint(): Promise<ActiveSessionCheckpoint | null> {
  try {
    const raw = await AsyncStorage.getItem(CHECKPOINT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveSessionCheckpoint>;
    if (!parsed.sessionId || !parsed.startedAtIso || !parsed.selectedSubject) {
      return null;
    }
    return {
      sessionId: parsed.sessionId,
      startedAtIso: parsed.startedAtIso,
      lastSavedAtMs: parsed.lastSavedAtMs ?? Date.now(),
      timerMode: parsed.timerMode ?? 'goal',
      goalMinutes: parsed.goalMinutes ?? 180,
      pomodoro: parsed.pomodoro ?? { focusMinutes: 25, breakMinutes: 5, totalRounds: 4 },
      pomodoroPhase: parsed.pomodoroPhase ?? 'focus',
      pomodoroRound: parsed.pomodoroRound ?? 1,
      phaseElapsedSec: parsed.phaseElapsedSec ?? 0,
      elapsedFocusSec: parsed.elapsedFocusSec ?? 0,
      pauseCount: parsed.pauseCount ?? 0,
      intentionalBreakCount: parsed.intentionalBreakCount ?? 0,
      cameraOff: Boolean(parsed.cameraOff),
      selectedSubject: parsed.selectedSubject,
      sessionNote: parsed.sessionNote ?? '',
      capturedFrames: Array.isArray(parsed.capturedFrames) ? parsed.capturedFrames : [],
    };
  } catch {
    return null;
  }
}

export async function clearSessionCheckpoint(): Promise<void> {
  try {
    await AsyncStorage.removeItem(CHECKPOINT_STORAGE_KEY);
  } catch {
    // Ignore storage cleanup error
  }
}
