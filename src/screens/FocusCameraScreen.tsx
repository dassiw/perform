import { Feather, Ionicons } from '@expo/vector-icons';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import * as Battery from 'expo-battery';
import * as Brightness from 'expo-brightness';
import { CameraType, CameraView, useCameraPermissions } from 'expo-camera';
import { Directory, File, Paths } from 'expo-file-system';
import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  AppStateStatus,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Line } from 'react-native-svg';
import { BatteryGuideModal } from '../components/BatteryGuideModal';
import { ShareStickerModal } from '../components/ShareStickerModal';
import { TimelapseEditorModal } from '../components/TimelapseEditorModal';
import { usePerform } from '../context/PerformContext';
import { AMBIENT_SOUNDSCAPES, DISTRACTING_APPS_CATALOG } from '../data/seedData';
import {
  cancelAllFocusNotifications,
  configureFocusNotifications,
  scheduleFocusTimerNotification,
} from '../services/focusNotifications';
import {
  activateOsScreenTimeShield,
  deactivateOsScreenTimeShield,
  endFocusLiveActivity,
  startFocusLiveActivity,
  updateFocusLiveActivity,
} from '../services/nativeCapabilitiesBridge';
import {
  ActiveSessionCheckpoint,
  clearSessionCheckpoint,
  loadSessionCheckpoint,
  saveSessionCheckpoint,
} from '../services/sessionCheckpoint';
import { COLORS, FONTS } from '../theme/colors';
import { PomodoroConfig, StudySession, SubjectTag, TimerMode } from '../types';
import { formatClock, formatDurationEditorial } from '../utils/format';

function getAdaptiveFrameIntervalSec(
  baseIntervalSec: number,
  elapsedFocusSec: number,
  adaptiveEnabled: boolean
): number {
  const safeBase = Math.max(2, baseIntervalSec);
  if (!adaptiveEnabled) return safeBase;
  if (elapsedFocusSec < 900) return Math.max(safeBase, 3);
  if (elapsedFocusSec < 2700) return Math.max(safeBase, 8);
  if (elapsedFocusSec < 7200) return Math.max(safeBase, 18);
  return Math.max(safeBase, 32);
}

function downsampleFrames(frames: string[], maxCount = 260): string[] {
  if (frames.length <= maxCount) return frames;
  const lastIdx = frames.length - 1;
  return frames.filter((_, idx) => idx % 2 === 0 || idx === lastIdx);
}

interface PomodoroAdvanceResult {
  elapsedFocusSec: number;
  phase: 'focus' | 'break';
  round: number;
  phaseElapsedSec: number;
  completedAllRounds: boolean;
}

function advancePomodoroWhileLocked(
  lockedSec: number,
  elapsedFocusSec: number,
  phase: 'focus' | 'break',
  round: number,
  phaseElapsedSec: number,
  pomodoro: PomodoroConfig
): PomodoroAdvanceResult {
  let rem = Math.max(0, lockedSec);
  let focusTotal = elapsedFocusSec;
  let curPhase: 'focus' | 'break' = phase;
  let curRound = round;
  let curPhaseElapsed = phaseElapsedSec;

  while (rem > 0) {
    const targetSec = (curPhase === 'focus' ? pomodoro.focusMinutes : pomodoro.breakMinutes) * 60;
    const leftInPhase = Math.max(1, targetSec - curPhaseElapsed);
    if (rem < leftInPhase) {
      if (curPhase === 'focus') focusTotal += rem;
      curPhaseElapsed += rem;
      rem = 0;
    } else {
      if (curPhase === 'focus') focusTotal += leftInPhase;
      rem -= leftInPhase;
      curPhaseElapsed = 0;
      if (curPhase === 'focus') {
        if (curRound >= pomodoro.totalRounds) {
          return {
            elapsedFocusSec: focusTotal,
            phase: curPhase,
            round: curRound,
            phaseElapsedSec: targetSec,
            completedAllRounds: true,
          };
        }
        curPhase = 'break';
      } else {
        curRound += 1;
        curPhase = 'focus';
      }
    }
  }

  return {
    elapsedFocusSec: focusTotal,
    phase: curPhase,
    round: curRound,
    phaseElapsedSec: curPhaseElapsed,
    completedAllRounds: false,
  };
}

const AmbientSoundPlayer: React.FC<{ audioUrl: string; active: boolean }> = ({
  audioUrl,
  active,
}) => {
  const player = useAudioPlayer({ uri: audioUrl });
  const status = useAudioPlayerStatus(player);

  useEffect(() => {
    try {
      if (active) {
        player.play();
      } else {
        player.pause();
      }
    } catch {
      // Gracefully ignore playback errors in offline environments
    }
  }, [active, player]);

  useEffect(() => {
    if (active && status.didJustFinish) {
      player
        .seekTo(0)
        .then(() => {
          player.play();
        })
        .catch(() => {});
    }
  }, [active, player, status.didJustFinish]);

  return null;
};

interface FocusCameraScreenProps {
  onBlackoutChange: (blackout: boolean) => void;
  onNavigateToFeed: () => void;
}

const KEEP_AWAKE_TAG = 'perform-focus-session';
const SUBJECT_PALETTE = [
  '#8B74D8',
  '#DFAF48',
  '#CF7B6B',
  '#7BB668',
  '#56C2A6',
  '#5AA4CF',
  '#D97BB6',
];

export const FocusCameraScreen: React.FC<FocusCameraScreenProps> = ({
  onBlackoutChange,
  onNavigateToFeed,
}) => {
  const insets = useSafeAreaInsets();
  const {
    language,
    t,
    profile,
    subjects,
    addSubjectTag,
    saveOrUpdateSession,
    mySessions,
    draftSessions,
    focusSettings,
    updateFocusSettings,
    setLiveStudyingState,
  } = usePerform();

  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);

  // Camera controls
  const [facing, setFacing] = useState<CameraType>('front');
  const [cameraOff, setCameraOff] = useState(false);
  const [zoomPreset, setZoomPreset] = useState<'1.0x' | '2' | '5'>('1.0x');

  // Timer & Subject configuration
  const [timerMode, setTimerMode] = useState<TimerMode>('goal');
  const [goalMinutes, setGoalMinutes] = useState<number>(180); // 3:00:00 matching screenshot 2!
  const [pomodoro, setPomodoro] = useState<PomodoroConfig>({
    focusMinutes: 25,
    breakMinutes: 5,
    totalRounds: 4,
  });
  const [selectedSubject, setSelectedSubject] = useState<SubjectTag>(
    () => subjects.find((s) => s.id === 'study') ?? subjects[0]
  );
  const [sessionNote, setSessionNote] = useState('');

  // Active recording state
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [autoPausedByLeave, setAutoPausedByLeave] = useState(false);
  const [graceRemainingSec, setGraceRemainingSec] = useState<number | null>(null);
  const [elapsedFocusSec, setElapsedFocusSec] = useState(0);
  const [pomodoroPhase, setPomodoroPhase] = useState<'focus' | 'break'>('focus');
  const [pomodoroRound, setPomodoroRound] = useState(1);
  const [phaseElapsedSec, setPhaseElapsedSec] = useState(0);
  const [pauseCount, setPauseCount] = useState(0);
  const [intentionalBreakCount, setIntentionalBreakCount] = useState(0);
  const [intentionalBreakSec, setIntentionalBreakSec] = useState<number | null>(null);
  const [capturedFrames, setCapturedFrames] = useState<string[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [startedAtIso, setStartedAtIso] = useState<string | null>(null);
  const [recoverableCheckpoint, setRecoverableCheckpoint] =
    useState<ActiveSessionCheckpoint | null>(null);

  // Power & OLED Blackout state
  const [isBlackout, setIsBlackout] = useState(false);
  const [batteryLowWarning, setBatteryLowWarning] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const savedBrightnessRef = useRef<number | null>(null);
  const lastTouchRef = useRef<number>(0);
  const backgroundLeftAtRef = useRef<number | null>(null);
  const microGraceTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lockTimestampRef = useRef<number | null>(null);
  const breakAwayAtRef = useRef<number | null>(null);
  const isCapturingFrameRef = useRef(false);
  const latestCheckpointRef = useRef<ActiveSessionCheckpoint | null>(null);

  // Modals
  const [showTimerModal, setShowTimerModal] = useState(false);
  const [showSubjectModal, setShowSubjectModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showShieldModal, setShowShieldModal] = useState(false);
  const [showDraftsModal, setShowDraftsModal] = useState(false);
  const [showBatteryGuide, setShowBatteryGuide] = useState(false);
  const [completedSession, setCompletedSession] = useState<StudySession | null>(null);
  const [stickerSession, setStickerSession] = useState<StudySession | null>(null);

  // Custom subject form
  const [newSubjName, setNewSubjName] = useState('');
  const [newSubjColor, setNewSubjColor] = useState<string>(SUBJECT_PALETTE[0]);

  const zoomNumeric = useMemo(() => {
    if (zoomPreset === '2') return 0.15;
    if (zoomPreset === '5') return 0.38;
    return 0;
  }, [zoomPreset]);

  const showToast = useCallback((msg: string) => {
    setStatusBanner(msg);
    setTimeout(() => {
      setStatusBanner((curr) => (curr === msg ? null : curr));
    }, 2600);
  }, []);

  // Sync OLED blackout state up to parent (hides bottom nav pill for 100% black pixels)
  const enterBlackout = useCallback(async () => {
    setIsBlackout(true);
    onBlackoutChange(true);
    if (Platform.OS !== 'web') {
      try {
        const current = await Brightness.getBrightnessAsync();
        savedBrightnessRef.current = current;
        await Brightness.setBrightnessAsync(0.02);
      } catch {
        // Brightness control optional in restricted environments
      }
    }
  }, [onBlackoutChange]);

  const wakeFromBlackout = useCallback(async () => {
    lastTouchRef.current = Date.now();
    if (!isBlackout) return;
    setIsBlackout(false);
    onBlackoutChange(false);
    if (Platform.OS !== 'web' && savedBrightnessRef.current !== null) {
      try {
        await Brightness.setBrightnessAsync(savedBrightnessRef.current);
        savedBrightnessRef.current = null;
      } catch {
        // Ignore restore failures
      }
    }
  }, [isBlackout, onBlackoutChange]);

  // Ensure brightness, audio mixing, notifications, keep-awake, and checkpoint check run cleanly
  useEffect(() => {
    configureFocusNotifications().catch(() => {});
    if (Platform.OS !== 'web') {
      setAudioModeAsync({
        playsInSilentMode: true,
        interruptionMode: 'mixWithOthers',
        allowsRecording: false,
        shouldPlayInBackground: false,
      }).catch(() => {});
    }

    let mounted = true;
    loadSessionCheckpoint().then((cp) => {
      if (mounted && cp && cp.elapsedFocusSec >= 1) {
        setRecoverableCheckpoint(cp);
      }
    });

    return () => {
      mounted = false;
      onBlackoutChange(false);
      if (microGraceTimeoutRef.current) {
        clearTimeout(microGraceTimeoutRef.current);
      }
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
      endFocusLiveActivity().catch(() => {});
      deactivateOsScreenTimeShield().catch(() => {});
      if (Platform.OS !== 'web' && savedBrightnessRef.current !== null) {
        Brightness.setBrightnessAsync(savedBrightnessRef.current).catch(() => {});
      }
    };
  }, [onBlackoutChange]);

  // Monitor battery level for 25% pre-popup alert
  useEffect(() => {
    if (Platform.OS === 'web' || !focusSettings.lowBatteryAlert25) {
      return;
    }
    let sub: Battery.Subscription | null = null;
    (async () => {
      try {
        const level = await Battery.getBatteryLevelAsync();
        const state = await Battery.getBatteryStateAsync();
        setBatteryLowWarning(
          level > 0 && level <= 0.25 && state !== Battery.BatteryState.CHARGING
        );
        sub = Battery.addBatteryLevelListener(({ batteryLevel }) => {
          setBatteryLowWarning(batteryLevel > 0 && batteryLevel <= 0.25);
        });
      } catch {
        // Battery module unavailable on simulator/web
      }
    })();
    return () => {
      sub?.remove();
    };
  }, [focusSettings.lowBatteryAlert25]);

  // Finish session helper
  const handleFinishSession = useCallback(
    async (overrideElapsed?: number) => {
      await wakeFromBlackout();
      if (microGraceTimeoutRef.current) {
        clearTimeout(microGraceTimeoutRef.current);
        microGraceTimeoutRef.current = null;
      }
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
      cancelAllFocusNotifications().catch(() => {});
      clearSessionCheckpoint().catch(() => {});
      endFocusLiveActivity().catch(() => {});
      deactivateOsScreenTimeShield().catch(() => {});
      setLiveStudyingState(false);

      const finalDuration = Math.max(1, overrideElapsed ?? elapsedFocusSec);
      const nowIso = new Date().toISOString();
      const session: StudySession = {
        id: activeSessionId ?? `sess-${Date.now()}`,
        userId: profile.id,
        username: profile.username,
        displayName: profile.displayName,
        avatarUri: profile.avatarUri,
        subjectId: selectedSubject.id,
        subjectNameEn: selectedSubject.nameEn,
        subjectNameKo: selectedSubject.nameKo,
        subjectColor: selectedSubject.color,
        note: sessionNote.trim(),
        timerMode,
        goalDurationSec:
          timerMode === 'goal'
            ? goalMinutes * 60
            : timerMode === 'pomodoro'
              ? pomodoro.focusMinutes * 60 * pomodoro.totalRounds
              : undefined,
        durationSec: finalDuration,
        startedAt: startedAtIso ?? new Date(Date.now() - finalDuration * 1000).toISOString(),
        endedAt: nowIso,
        cameraOff,
        pauseCount,
        intentionalBreakCount,
        outcome: 'completed',
        visibility: 'private', // Private by Default!
        caption: '',
        frameUris: capturedFrames,
        cloudSynced: false,
        kudosUserIds: [],
        comments: [],
      };

      setIsRecording(false);
      setIsPaused(false);
      setAutoPausedByLeave(false);
      setGraceRemainingSec(null);
      setIntentionalBreakSec(null);
      setCompletedSession(session);
    },
    [
      activeSessionId,
      cameraOff,
      capturedFrames,
      elapsedFocusSec,
      goalMinutes,
      intentionalBreakCount,
      pauseCount,
      pomodoro.focusMinutes,
      pomodoro.totalRounds,
      profile,
      selectedSubject,
      sessionNote,
      setLiveStudyingState,
      startedAtIso,
      timerMode,
      wakeFromBlackout,
    ]
  );

  // Keep latest active session snapshot in ref for 15s periodic checkpointing
  useEffect(() => {
    if (!isRecording || !activeSessionId || !startedAtIso) {
      latestCheckpointRef.current = null;
      return;
    }
    latestCheckpointRef.current = {
      sessionId: activeSessionId,
      startedAtIso,
      lastSavedAtMs: Date.now(),
      timerMode,
      goalMinutes,
      pomodoro,
      pomodoroPhase,
      pomodoroRound,
      phaseElapsedSec,
      elapsedFocusSec,
      pauseCount,
      intentionalBreakCount,
      cameraOff,
      selectedSubject,
      sessionNote,
      capturedFrames,
    };
  }, [
    activeSessionId,
    cameraOff,
    capturedFrames,
    elapsedFocusSec,
    goalMinutes,
    intentionalBreakCount,
    isRecording,
    pauseCount,
    phaseElapsedSec,
    pomodoro,
    pomodoroPhase,
    pomodoroRound,
    selectedSubject,
    sessionNote,
    startedAtIso,
    timerMode,
  ]);

  // Persist crash-safe checkpoint every 15s while recording
  useEffect(() => {
    if (!isRecording) return;
    const cpInterval = setInterval(() => {
      if (latestCheckpointRef.current) {
        saveSessionCheckpoint({
          ...latestCheckpointRef.current,
          lastSavedAtMs: Date.now(),
        }).catch(() => {});
      }
    }, 15000);
    return () => clearInterval(cpInterval);
  }, [isRecording]);

  // Start an Intentional Break (distinct from distraction pauses; leaves app freely)
  const handleStartIntentionalBreak = useCallback(
    (breakMinutes: number) => {
      const secs = Math.max(60, breakMinutes * 60);
      setIntentionalBreakSec(secs);
      setIntentionalBreakCount((c) => c + 1);
      setIsPaused(true);
      setAutoPausedByLeave(false);
      setGraceRemainingSec(null);
      updateFocusLiveActivity({ isPaused: true }).catch(() => {});
      scheduleFocusTimerNotification(
        secs,
        t('breakCompleteNotifTitle'),
        t('breakCompleteNotifBody')
      ).catch(() => {});
      if (latestCheckpointRef.current) {
        saveSessionCheckpoint({
          ...latestCheckpointRef.current,
          intentionalBreakCount: intentionalBreakCount + 1,
          lastSavedAtMs: Date.now(),
        }).catch(() => {});
      }
    },
    [intentionalBreakCount, t]
  );

  const handleEndIntentionalBreak = useCallback(() => {
    setIntentionalBreakSec(null);
    setIsPaused(false);
    setAutoPausedByLeave(false);
    setGraceRemainingSec(null);
    lastTouchRef.current = Date.now();
    breakAwayAtRef.current = null;
    cancelAllFocusNotifications().catch(() => {});
    updateFocusLiveActivity({ isPaused: false }).catch(() => {});
  }, []);

  // App-Leave Auto-Pause (ignores 'inactive' for Control Center / 2FA / system modals, adds micro-grace buffer,
  // allows leaving freely on Pomodoro/Intentional Breaks, and reconciles Goal/Pomodoro on Camera-Off Lock return!)
  useEffect(() => {
    if (!isRecording) return;

    const onAppStateChange = (nextState: AppStateStatus) => {
      // Never punish on iOS 'inactive' (Control Center, low-battery dialog, notification shade, 2FA autofill)
      if (nextState === 'inactive') return;

      if (nextState === 'background') {
        const isOnBreak =
          intentionalBreakSec !== null ||
          (timerMode === 'pomodoro' && pomodoroPhase === 'break');

        if (isOnBreak) {
          breakAwayAtRef.current = Date.now();
          const remBreakSec =
            intentionalBreakSec !== null
              ? intentionalBreakSec
              : Math.max(1, pomodoro.breakMinutes * 60 - phaseElapsedSec);
          scheduleFocusTimerNotification(
            remBreakSec,
            t('breakCompleteNotifTitle'),
            t('breakCompleteNotifBody')
          ).catch(() => {});
          return;
        }

        if (cameraOff && focusSettings.cameraOffBackgroundLockAllowed && !isPaused) {
          lockTimestampRef.current = Date.now();
          // Schedule exact local alert for Goal or Pomodoro focus completion while locked
          if (timerMode === 'goal') {
            const rem = Math.max(1, goalMinutes * 60 - elapsedFocusSec);
            scheduleFocusTimerNotification(
              rem,
              t('goalCompleteNotifTitle'),
              t('goalCompleteNotifBody')
            ).catch(() => {});
          } else if (timerMode === 'pomodoro' && pomodoroPhase === 'focus') {
            const rem = Math.max(1, pomodoro.focusMinutes * 60 - phaseElapsedSec);
            scheduleFocusTimerNotification(
              rem,
              t('pomodoroPhaseCompleteTitle'),
              t('pomodoroPhaseCompleteBody')
            ).catch(() => {});
          }
          return;
        }

        if (!isPaused) {
          backgroundLeftAtRef.current = Date.now();
          const microMs = Math.max(0, focusSettings.microGraceBufferSec) * 1000;
          if (microGraceTimeoutRef.current) {
            clearTimeout(microGraceTimeoutRef.current);
          }
          const applyLeavePause = () => {
            if (!backgroundLeftAtRef.current) return;
            setIsPaused(true);
            setAutoPausedByLeave(true);
            setPauseCount((c) => c + 1);
            setGraceRemainingSec(focusSettings.graceWindowSec);
            updateFocusLiveActivity({ isPaused: true }).catch(() => {});
            if (latestCheckpointRef.current) {
              saveSessionCheckpoint({
                ...latestCheckpointRef.current,
                pauseCount: pauseCount + 1,
                lastSavedAtMs: Date.now(),
              }).catch(() => {});
            }
          };
          if (microMs === 0) {
            applyLeavePause();
          } else {
            microGraceTimeoutRef.current = setTimeout(applyLeavePause, microMs);
          }
        }
      } else if (nextState === 'active') {
        cancelAllFocusNotifications().catch(() => {});

        if (microGraceTimeoutRef.current) {
          clearTimeout(microGraceTimeoutRef.current);
          microGraceTimeoutRef.current = null;
        }

        // 1. Return from Intentional Break or Pomodoro Break
        if (breakAwayAtRef.current) {
          const awaySec = Math.max(
            0,
            Math.floor((Date.now() - breakAwayAtRef.current) / 1000)
          );
          breakAwayAtRef.current = null;
          if (intentionalBreakSec !== null) {
            const nextBreak = intentionalBreakSec - awaySec;
            if (nextBreak <= 0) {
              setIntentionalBreakSec(null);
              setGraceRemainingSec(focusSettings.graceWindowSec);
              showToast(t('breakCompleteNotifTitle'));
            } else {
              setIntentionalBreakSec(nextBreak);
            }
          } else if (timerMode === 'pomodoro') {
            const res = advancePomodoroWhileLocked(
              awaySec,
              elapsedFocusSec,
              pomodoroPhase,
              pomodoroRound,
              phaseElapsedSec,
              pomodoro
            );
            setElapsedFocusSec(res.elapsedFocusSec);
            setPomodoroPhase(res.phase);
            setPomodoroRound(res.round);
            setPhaseElapsedSec(res.phaseElapsedSec);
            if (res.completedAllRounds) {
              handleFinishSession(res.elapsedFocusSec);
            }
          }
          return;
        }

        // 2. Return from Camera-Off Background Lock (full Goal & Pomodoro reconciliation)
        if (lockTimestampRef.current) {
          const lockedSec = Math.max(
            0,
            Math.floor((Date.now() - lockTimestampRef.current) / 1000)
          );
          lockTimestampRef.current = null;
          if (lockedSec > 0) {
            if (timerMode === 'stopwatch') {
              setElapsedFocusSec((prev) => prev + lockedSec);
            } else if (timerMode === 'goal') {
              const target = goalMinutes * 60;
              const next = elapsedFocusSec + lockedSec;
              if (next >= target) {
                handleFinishSession(target);
              } else {
                setElapsedFocusSec(next);
              }
            } else if (timerMode === 'pomodoro') {
              const res = advancePomodoroWhileLocked(
                lockedSec,
                elapsedFocusSec,
                pomodoroPhase,
                pomodoroRound,
                phaseElapsedSec,
                pomodoro
              );
              setElapsedFocusSec(res.elapsedFocusSec);
              setPomodoroPhase(res.phase);
              setPomodoroRound(res.round);
              setPhaseElapsedSec(res.phaseElapsedSec);
              if (res.completedAllRounds) {
                handleFinishSession(res.elapsedFocusSec);
              }
            }
          }
          return;
        }

        // 3. Return from Camera-On background switch (check micro-grace buffer!)
        if (backgroundLeftAtRef.current) {
          const awaySec = Math.floor((Date.now() - backgroundLeftAtRef.current) / 1000);
          backgroundLeftAtRef.current = null;
          if (!isPaused && awaySec <= focusSettings.microGraceBufferSec) {
            showToast(t('quickReturnToast'));
            return;
          }
          if (awaySec >= focusSettings.graceWindowSec) {
            handleFinishSession();
          } else {
            if (!isPaused) {
              setIsPaused(true);
              setAutoPausedByLeave(true);
              setPauseCount((c) => c + 1);
            }
            setGraceRemainingSec(Math.max(5, focusSettings.graceWindowSec - awaySec));
          }
        }
      }
    };

    const sub = AppState.addEventListener('change', onAppStateChange);
    return () => sub.remove();
  }, [
    cameraOff,
    elapsedFocusSec,
    focusSettings.cameraOffBackgroundLockAllowed,
    focusSettings.graceWindowSec,
    focusSettings.microGraceBufferSec,
    goalMinutes,
    handleFinishSession,
    intentionalBreakSec,
    isPaused,
    isRecording,
    pauseCount,
    phaseElapsedSec,
    pomodoro,
    pomodoroPhase,
    pomodoroRound,
    showToast,
    t,
    timerMode,
  ]);

  // Intentional Break countdown ticker (independent of distraction grace timer)
  useEffect(() => {
    if (!isRecording || intentionalBreakSec === null) return;
    const timer = setTimeout(() => {
      if (intentionalBreakSec <= 1) {
        setIntentionalBreakSec(null);
        setGraceRemainingSec(focusSettings.graceWindowSec);
        showToast(t('breakCompleteNotifTitle'));
        if (Platform.OS !== 'web') {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        }
      } else {
        setIntentionalBreakSec((prev) => (prev !== null ? prev - 1 : null));
      }
    }, 1000);
    return () => clearTimeout(timer);
  }, [focusSettings.graceWindowSec, intentionalBreakSec, isRecording, showToast, t]);

  // Grace window countdown for distraction/manual pause (paused during intentional break)
  useEffect(() => {
    if (
      !isRecording ||
      !isPaused ||
      intentionalBreakSec !== null ||
      graceRemainingSec === null
    ) {
      return;
    }
    const timer = setTimeout(() => {
      if (graceRemainingSec <= 1) {
        handleFinishSession();
      } else {
        setGraceRemainingSec((prev) => (prev !== null ? prev - 1 : null));
      }
    }, 1000);
    return () => clearTimeout(timer);
  }, [
    graceRemainingSec,
    handleFinishSession,
    intentionalBreakSec,
    isPaused,
    isRecording,
  ]);

  // Core 1-second timer tick + Auto-Dim OLED trigger
  useEffect(() => {
    if (!isRecording || isPaused) return;

    const ticker = setInterval(() => {
      // Auto-Dim OLED Blackout check
      if (
        !isBlackout &&
        focusSettings.autoDimDelaySec > 0 &&
        Date.now() - lastTouchRef.current >= focusSettings.autoDimDelaySec * 1000
      ) {
        enterBlackout();
      }

      if (timerMode === 'stopwatch') {
        setElapsedFocusSec((prev) => prev + 1);
      } else if (timerMode === 'goal') {
        setElapsedFocusSec((prev) => {
          const next = prev + 1;
          if (next >= goalMinutes * 60) {
            if (Platform.OS !== 'web') {
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
            }
            setTimeout(() => handleFinishSession(next), 50);
          }
          return next;
        });
      } else if (timerMode === 'pomodoro') {
        if (pomodoroPhase === 'focus') {
          setElapsedFocusSec((prev) => prev + 1);
        }
        setPhaseElapsedSec((prev) => {
          const next = prev + 1;
          const targetSec =
            (pomodoroPhase === 'focus' ? pomodoro.focusMinutes : pomodoro.breakMinutes) * 60;
          if (next >= targetSec) {
            if (Platform.OS !== 'web') {
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
            }
            if (pomodoroPhase === 'focus') {
              if (pomodoroRound >= pomodoro.totalRounds) {
                setTimeout(() => handleFinishSession(), 50);
              } else {
                setPomodoroPhase('break');
              }
            } else {
              setPomodoroRound((r) => r + 1);
              setPomodoroPhase('focus');
            }
            return 0;
          }
          return next;
        });
      }
    }, 1000);

    return () => clearInterval(ticker);
  }, [
    enterBlackout,
    focusSettings.autoDimDelaySec,
    goalMinutes,
    handleFinishSession,
    isBlackout,
    isPaused,
    isRecording,
    pomodoro.breakMinutes,
    pomodoro.focusMinutes,
    pomodoro.totalRounds,
    pomodoroPhase,
    pomodoroRound,
    timerMode,
  ]);

  // Low-frequency timelapse still-frame sampling (keeps clips in app sandbox, off Camera Roll!)
  const captureSingleFrame = useCallback(
    async (sessId: string, indexHint: number) => {
      if (cameraOff || !cameraRef.current || isCapturingFrameRef.current) return;
      if (permission && !permission.granted) return;

      isCapturingFrameRef.current = true;
      try {
        const photo = await cameraRef.current.takePictureAsync({
          quality: 0.32,
          skipProcessing: true,
          shutterSound: false,
        });
        if (!photo?.uri) return;

        let storedUri = photo.uri;
        if (Platform.OS !== 'web') {
          try {
            const dir = new Directory(Paths.document, 'timelapses', sessId);
            dir.create({ intermediates: true, idempotent: true });
            const destFile = new File(
              dir,
              `frame_${String(indexHint).padStart(4, '0')}_${Date.now()}.jpg`
            );
            const srcFile = new File(photo.uri);
            await srcFile.move(destFile);
            storedUri = srcFile.uri;
          } catch {
            storedUri = photo.uri;
          }
        }
        setCapturedFrames((prev) => downsampleFrames([...prev, storedUri], 260));
      } catch {
        // Ignore transient camera frame busy errors
      } finally {
        isCapturingFrameRef.current = false;
      }
    },
    [cameraOff, permission]
  );

  // Adaptive sampling tier widens interval on longer sessions to curb heat & storage bloat
  const effectiveFrameIntervalSec = getAdaptiveFrameIntervalSec(
    focusSettings.frameIntervalSec,
    elapsedFocusSec,
    focusSettings.adaptiveFrameSampling
  );

  useEffect(() => {
    if (!isRecording || isPaused || cameraOff || !activeSessionId) return;

    // Capture an initial frame right after session start
    const initialTimeout = setTimeout(() => {
      captureSingleFrame(activeSessionId, 0);
    }, 700);

    let counter = 1;
    const interval = setInterval(() => {
      captureSingleFrame(activeSessionId, counter++);
    }, effectiveFrameIntervalSec * 1000);

    return () => {
      clearTimeout(initialTimeout);
      clearInterval(interval);
    };
  }, [
    activeSessionId,
    cameraOff,
    captureSingleFrame,
    effectiveFrameIntervalSec,
    isPaused,
    isRecording,
  ]);

  // Start / Pause / Resume handler
  const handleShutterPress = async () => {
    lastTouchRef.current = Date.now();
    if (Platform.OS !== 'web') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    }

    if (!isRecording) {
      if (!cameraOff && (!permission || !permission.granted)) {
        const res = await requestPermission();
        if (!res.granted) {
          setCameraOff(true);
        }
      }
      const sessId = `sess-${Date.now()}`;
      setActiveSessionId(sessId);
      setStartedAtIso(new Date().toISOString());
      setElapsedFocusSec(0);
      setPhaseElapsedSec(0);
      setPomodoroPhase('focus');
      setPomodoroRound(1);
      setPauseCount(0);
      setIntentionalBreakCount(0);
      setIntentionalBreakSec(null);
      setCapturedFrames([]);
      setAutoPausedByLeave(false);
      setGraceRemainingSec(null);
      setIsPaused(false);
      setIsRecording(true);
      activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
      activateOsScreenTimeShield(focusSettings.blockedApps).catch(() => {});
      startFocusLiveActivity({
        sessionId: sessId,
        subjectLabel: language === 'ko' ? selectedSubject.nameKo : selectedSubject.nameEn,
        targetEndTimestampMs:
          timerMode === 'goal' ? Date.now() + goalMinutes * 60 * 1000 : undefined,
        mode: timerMode,
        isPaused: false,
      }).catch(() => {});
      setLiveStudyingState(true, selectedSubject);
      return;
    }

    if (intentionalBreakSec !== null) {
      handleEndIntentionalBreak();
      return;
    }

    // Toggle pause / resume when already recording (manual pause also starts 15m window)
    if (isPaused) {
      setIsPaused(false);
      setAutoPausedByLeave(false);
      setGraceRemainingSec(null);
      lastTouchRef.current = Date.now();
      updateFocusLiveActivity({ isPaused: false }).catch(() => {});
    } else {
      setIsPaused(true);
      setPauseCount((c) => c + 1);
      setGraceRemainingSec(focusSettings.graceWindowSec);
      updateFocusLiveActivity({ isPaused: true }).catch(() => {});
    }
  };

  const handleResumeFromCheckpoint = () => {
    const cp = recoverableCheckpoint;
    if (!cp) return;
    setRecoverableCheckpoint(null);
    setActiveSessionId(cp.sessionId);
    setStartedAtIso(cp.startedAtIso);
    setTimerMode(cp.timerMode);
    setGoalMinutes(cp.goalMinutes);
    setPomodoro(cp.pomodoro);
    setPomodoroPhase(cp.pomodoroPhase);
    setPomodoroRound(cp.pomodoroRound);
    setPhaseElapsedSec(cp.phaseElapsedSec);
    setElapsedFocusSec(cp.elapsedFocusSec);
    setPauseCount(cp.pauseCount);
    setIntentionalBreakCount(cp.intentionalBreakCount);
    setCameraOff(cp.cameraOff);
    setSelectedSubject(cp.selectedSubject);
    setSessionNote(cp.sessionNote);
    setCapturedFrames(cp.capturedFrames);
    setIsPaused(false);
    setAutoPausedByLeave(false);
    setGraceRemainingSec(null);
    setIsRecording(true);
    activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    setLiveStudyingState(true, cp.selectedSubject);
  };

  const handleSaveCheckpointNow = () => {
    const cp = recoverableCheckpoint;
    if (!cp) return;
    setRecoverableCheckpoint(null);
    clearSessionCheckpoint().catch(() => {});
    const recoveredSession: StudySession = {
      id: cp.sessionId,
      userId: profile.id,
      username: profile.username,
      displayName: profile.displayName,
      avatarUri: profile.avatarUri,
      subjectId: cp.selectedSubject.id,
      subjectNameEn: cp.selectedSubject.nameEn,
      subjectNameKo: cp.selectedSubject.nameKo,
      subjectColor: cp.selectedSubject.color,
      note: cp.sessionNote,
      timerMode: cp.timerMode,
      goalDurationSec: cp.timerMode === 'goal' ? cp.goalMinutes * 60 : undefined,
      durationSec: Math.max(1, cp.elapsedFocusSec),
      startedAt: cp.startedAtIso,
      endedAt: new Date(cp.lastSavedAtMs).toISOString(),
      cameraOff: cp.cameraOff,
      pauseCount: cp.pauseCount,
      intentionalBreakCount: cp.intentionalBreakCount,
      outcome: 'progress',
      visibility: 'private',
      caption: '',
      frameUris: cp.capturedFrames,
      cloudSynced: false,
      kudosUserIds: [],
      comments: [],
    };
    setCompletedSession(recoveredSession);
  };

  const selectedAmbient = useMemo(
    () =>
      AMBIENT_SOUNDSCAPES.find((s) => s.id === focusSettings.ambientSoundId) ??
      AMBIENT_SOUNDSCAPES[0],
    [focusSettings.ambientSoundId]
  );

  const handleEditorSaved = async (
    finalSession: StudySession,
    action: 'draft' | 'private' | 'post'
  ) => {
    await saveOrUpdateSession(finalSession);
    setCompletedSession(null);
    if (action === 'draft') {
      showToast(t('draftSavedNote'));
    } else if (action === 'private') {
      showToast(t('privateVaultNote'));
    } else {
      onNavigateToFeed();
    }
  };

  // Compute primary clock string & ring progress (0..1)
  const { mainClockText, subClockText, ringProgress } = useMemo(() => {
    if (timerMode === 'stopwatch') {
      return {
        mainClockText: formatClock(elapsedFocusSec, true),
        subClockText: t('modeStopwatch'),
        ringProgress: isRecording ? ((elapsedFocusSec % 60) + 1) / 60 : 1,
      };
    }

    if (timerMode === 'goal') {
      const totalGoalSec = goalMinutes * 60;
      const remaining = isRecording ? Math.max(0, totalGoalSec - elapsedFocusSec) : totalGoalSec;
      const goalFormatted = formatClock(totalGoalSec, true);
      const sub =
        language === 'ko' ? `${goalFormatted} ${t('ofGoalSuffix')}` : `${goalFormatted} ${t('ofGoalSuffix')}`;
      return {
        mainClockText: formatClock(remaining, true),
        subClockText: sub,
        ringProgress: totalGoalSec > 0 ? remaining / totalGoalSec : 1,
      };
    }

    // Pomodoro
    const phaseTotalSec =
      (pomodoroPhase === 'focus' ? pomodoro.focusMinutes : pomodoro.breakMinutes) * 60;
    const remaining = isRecording ? Math.max(0, phaseTotalSec - phaseElapsedSec) : pomodoro.focusMinutes * 60;
    const phaseLabel =
      pomodoroPhase === 'focus' ? t('pomodoroFocus') : t('pomodoroBreak');
    return {
      mainClockText: formatClock(remaining, false),
      subClockText: `${phaseLabel} ${pomodoroRound}/${pomodoro.totalRounds}`,
      ringProgress: phaseTotalSec > 0 ? remaining / phaseTotalSec : 1,
    };
  }, [
    elapsedFocusSec,
    goalMinutes,
    isRecording,
    language,
    phaseElapsedSec,
    pomodoro.breakMinutes,
    pomodoro.focusMinutes,
    pomodoro.totalRounds,
    pomodoroPhase,
    pomodoroRound,
    t,
    timerMode,
  ]);

  // Gold Ring SVG geometry
  const ringSize = 202;
  const strokeWidth = 8;
  const radius = (ringSize - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - Math.min(1, Math.max(0, ringProgress)));

  // 60 radial ticks around Shutter Button (matching Screenshot 2!)
  const tickLines = useMemo(() => {
    const size = 86;
    const c = size / 2;
    const innerR = 36;
    const outerR = 41.5;
    return Array.from({ length: 60 }).map((_, idx) => {
      const angle = (idx / 60) * Math.PI * 2;
      return {
        key: idx,
        x1: c + innerR * Math.cos(angle),
        y1: c + innerR * Math.sin(angle),
        x2: c + outerR * Math.cos(angle),
        y2: c + outerR * Math.sin(angle),
      };
    });
  }, []);

  const currentSubjectLabel =
    language === 'ko' ? selectedSubject.nameKo : selectedSubject.nameEn;

  const canRenderCamera = !cameraOff && permission?.granted;

  return (
    <View
      style={[
        styles.root,
        {
          paddingTop: Math.max(insets.top, 8),
          paddingBottom: isBlackout ? 0 : Math.max(insets.bottom + 74, 86),
        },
      ]}
      onTouchStart={() => {
        lastTouchRef.current = Date.now();
      }}
    >
      {/* Rounded Camera Viewport Card */}
      <View style={styles.cameraCard}>
        {canRenderCamera ? (
          <CameraView
            ref={cameraRef}
            style={StyleSheet.absoluteFill}
            facing={facing}
            zoom={zoomNumeric}
            animateShutter={false}
          />
        ) : (
          <View style={styles.cameraFallbackBg}>
            {!cameraOff && !permission?.granted ? (
              <Pressable onPress={requestPermission} style={styles.permissionPrompt}>
                <Ionicons name="camera-outline" size={28} color={COLORS.gold} />
                <Text style={styles.permissionText}>
                  {language === 'ko'
                    ? '타임랩스 촬영을 위해 카메라 권한을 허용하거나 우측 하단 카메라 꺼짐 모드를 사용하세요'
                    : 'Tap to allow Camera for timelapse filming, or use Camera-Off Focus Mode'}
                </Text>
              </Pressable>
            ) : (
              <View style={styles.cameraOffCenter}>
                <Ionicons name="videocam-off-outline" size={32} color={COLORS.gold} />
                <Text style={styles.cameraOffTitle}>{t('cameraOffLabel')}</Text>
                <Text style={styles.cameraOffSub}>{t('cameraOffDesc')}</Text>
              </View>
            )}
          </View>
        )}

        {/* Subtle Top/Bottom Vignette for legibility */}
        <View pointerEvents="none" style={styles.darkTintOverlay} />

        {/* Low Battery 25% Warning Banner */}
        {focusSettings.lowBatteryAlert25 && Platform.OS !== 'web' && batteryLowWarning && (
          <Pressable
            onPress={() => setShowBatteryGuide(true)}
            style={styles.lowBatteryBanner}
          >
            <Ionicons name="battery-half" size={16} color={COLORS.warning} />
            <Text style={styles.lowBatteryText}>{t('lowBattery25Banner')}</Text>
          </Pressable>
        )}

        {/* Transient Toast Status Banner */}
        {statusBanner && (
          <View style={styles.toastPill}>
            <Text style={styles.toastText}>{statusBanner}</Text>
          </View>
        )}

        {/* Top-Center Gold Timer Progress Ring */}
        <View style={styles.topTimerSection}>
          <Pressable
            disabled={isRecording}
            onPress={() => setShowTimerModal(true)}
            style={styles.ringWrapper}
          >
            <Svg width={ringSize} height={ringSize}>
              <Circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={radius}
                stroke="rgba(226, 197, 100, 0.22)"
                strokeWidth={strokeWidth}
                fill="rgba(10, 10, 10, 0.36)"
              />
              <Circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={radius}
                stroke={
                  timerMode === 'pomodoro' && pomodoroPhase === 'break'
                    ? COLORS.sage
                    : COLORS.gold
                }
                strokeWidth={strokeWidth}
                strokeLinecap="round"
                fill="none"
                strokeDasharray={`${circumference} ${circumference}`}
                strokeDashoffset={strokeDashoffset}
                transform={`rotate(-90 ${ringSize / 2} ${ringSize / 2})`}
              />
            </Svg>

            <View style={styles.ringInnerContent}>
              <Text style={styles.clockDigits}>{mainClockText}</Text>
              <Text style={styles.clockSub}>{subClockText}</Text>
              {isRecording && (
                <View style={styles.recIndicatorRow}>
                  <View
                    style={[
                      styles.recDot,
                      { backgroundColor: isPaused ? COLORS.warning : COLORS.danger },
                    ]}
                  />
                  <Text style={styles.recStatusText}>
                    {isPaused
                      ? t('recordingPaused')
                      : cameraOff
                        ? 'FOCUS'
                        : `${capturedFrames.length}f`}
                  </Text>
                </View>
              )}
            </View>
          </Pressable>

          {/* Subject & Focus Intention Pill ("지금 무엇에 집중하나요?") */}
          <Pressable
            onPress={() => setShowSubjectModal(true)}
            style={styles.focusPromptPill}
          >
            <View style={[styles.subjectDot, { backgroundColor: selectedSubject.color }]} />
            <Text numberOfLines={1} style={styles.focusPromptText}>
              {sessionNote.trim()
                ? `${currentSubjectLabel} · ${sessionNote.trim()}`
                : isRecording
                  ? currentSubjectLabel
                  : t('whatFocusingOn')}
            </Text>
          </Pressable>
        </View>

        {/* Optional Ambient Focus Soundscape (mixes safely with Spotify/Apple Music) */}
        {selectedAmbient.audioUrl && (
          <AmbientSoundPlayer
            audioUrl={selectedAmbient.audioUrl}
            active={isRecording && !isPaused}
          />
        )}

        {/* Crash-Safe Session Recovery Card */}
        {!isRecording && recoverableCheckpoint && (
          <View style={styles.recoveryCard}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <Ionicons name="refresh-circle" size={18} color={COLORS.gold} />
              <Text style={styles.autoPausedTitle}>{t('recoverSessionTitle')}</Text>
            </View>
            <Text style={styles.autoPausedSub}>
              {t('recoverSessionDesc')} (
              {formatDurationEditorial(recoverableCheckpoint.elapsedFocusSec, language)})
            </Text>
            <View style={[styles.pausedActionsRow, { marginTop: 8 }]}>
              <Pressable
                onPress={handleResumeFromCheckpoint}
                style={[styles.pausedBtn, styles.resumeBtn]}
              >
                <Text style={styles.resumeBtnText}>{t('recoverResumeBtn')}</Text>
              </Pressable>
              <Pressable
                onPress={handleSaveCheckpointNow}
                style={[styles.pausedBtn, styles.finishBtn]}
              >
                <Text style={styles.finishBtnText}>{t('recoverSaveNowBtn')}</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setRecoverableCheckpoint(null);
                  clearSessionCheckpoint().catch(() => {});
                }}
                style={[styles.pausedBtn, styles.discardMiniBtn]}
              >
                <Text style={styles.discardMiniText}>{t('recoverDiscardBtn')}</Text>
              </Pressable>
            </View>
          </View>
        )}

        {/* Right Floating Vertical Toolbar (5 icons + Shield + Ambient Sound) */}
        <View style={styles.rightToolbar}>
          <Pressable
            onPress={() => setShowSettingsModal(true)}
            style={styles.toolIconBtn}
            accessibilityLabel="Focus settings"
          >
            <Feather name="sliders" size={20} color={COLORS.cream} />
          </Pressable>

          <Pressable
            onPress={enterBlackout}
            style={styles.toolIconBtn}
            accessibilityLabel="OLED screen lock dim"
          >
            <Feather name="lock" size={20} color={COLORS.cream} />
          </Pressable>

          <Pressable
            onPress={() => setShowSubjectModal(true)}
            style={styles.toolIconBtn}
            accessibilityLabel="Edit subject tag and note"
          >
            <Feather name="edit-2" size={19} color={COLORS.cream} />
          </Pressable>

          <Pressable
            onPress={() => {
              const next = !focusSettings.broadcastLiveStatus;
              updateFocusSettings({ broadcastLiveStatus: next });
              showToast(next ? t('liveBroadcastOn') : t('liveBroadcastOff'));
            }}
            style={styles.toolIconBtn}
            accessibilityLabel="Toggle live status broadcast"
          >
            <Ionicons
              name="radio-button-on"
              size={22}
              color={focusSettings.broadcastLiveStatus ? COLORS.cream : COLORS.textMuted}
            />
          </Pressable>

          <Pressable
            onPress={() => setShowBatteryGuide(true)}
            style={styles.toolIconBtn}
            accessibilityLabel="iOS Battery optimization guide"
          >
            <Ionicons name="sparkles-outline" size={20} color={COLORS.cream} />
          </Pressable>

          <Pressable
            onPress={() => setShowShieldModal(true)}
            style={styles.toolIconBtn}
            accessibilityLabel="Distracting app blocker and shield"
          >
            <Ionicons
              name="shield-checkmark-outline"
              size={20}
              color={
                focusSettings.blockedApps.length > 0 ? COLORS.gold : COLORS.cream
              }
            />
          </Pressable>

          <Pressable
            onPress={() => {
              const ids = AMBIENT_SOUNDSCAPES.map((s) => s.id);
              const nextId = ids[(ids.indexOf(focusSettings.ambientSoundId) + 1) % ids.length];
              const nextItem = AMBIENT_SOUNDSCAPES.find((s) => s.id === nextId);
              updateFocusSettings({ ambientSoundId: nextId });
              showToast(
                `${t('ambientSoundTitle')}: ${
                  language === 'ko' ? nextItem?.nameKo : nextItem?.nameEn
                }`
              );
            }}
            style={styles.toolIconBtn}
            accessibilityLabel="Cycle ambient focus soundscape"
          >
            <Ionicons
              name="musical-notes-outline"
              size={20}
              color={
                focusSettings.ambientSoundId !== 'off' ? COLORS.gold : COLORS.cream
              }
            />
          </Pressable>
        </View>

        {/* Bottom Controls Area */}
        <View style={styles.bottomControlsArea}>
          {/* Pomodoro Break Non-Cutting Notice */}
          {isRecording && !isPaused && timerMode === 'pomodoro' && pomodoroPhase === 'break' && (
            <View style={styles.shieldStatusChip}>
              <Ionicons name="cafe-outline" size={14} color={COLORS.sage} />
              <Text style={styles.shieldStatusText}>{t('pomodoroBreakNotice')}</Text>
            </View>
          )}

          {/* Active Focus Shield + Adaptive Sampling Badge */}
          {isRecording && !isPaused && (
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
              {focusSettings.blockedApps.length > 0 && (
                <Pressable
                  onPress={() => setShowShieldModal(true)}
                  style={styles.shieldStatusChip}
                >
                  <Ionicons name="shield-checkmark" size={13} color={COLORS.gold} />
                  <Text style={styles.shieldStatusText}>
                    {t('shieldActiveBadge')} · {focusSettings.blockedApps.length}
                  </Text>
                </Pressable>
              )}
              {!cameraOff && focusSettings.adaptiveFrameSampling && (
                <View style={styles.shieldStatusChip}>
                  <Ionicons name="thermometer-outline" size={13} color={COLORS.sage} />
                  <Text style={styles.shieldStatusText}>
                    {t('adaptiveIntervalBadge')} {effectiveFrameIntervalSec}s
                  </Text>
                </View>
              )}
              {timerMode !== 'pomodoro' && (
                <Pressable
                  onPress={() => handleStartIntentionalBreak(5)}
                  style={styles.shieldStatusChip}
                >
                  <Ionicons name="cafe-outline" size={13} color={COLORS.cream} />
                  <Text style={styles.shieldStatusText}>{t('takeBreakBtn')} 5m</Text>
                </Pressable>
              )}
            </View>
          )}

          {/* Intentional Break Card (leaves app freely, separate from distraction pauses) */}
          {isRecording && intentionalBreakSec !== null && (
            <View style={styles.pausedBannerCard}>
              <View style={{ marginBottom: 8 }}>
                <Text style={[styles.autoPausedTitle, { color: COLORS.sage }]}>
                  ☕ {t('intentionalBreakActive')}
                </Text>
                <Text style={styles.breakClockBig}>{formatClock(intentionalBreakSec)}</Text>
              </View>
              <View style={styles.pausedActionsRow}>
                <Pressable
                  onPress={handleEndIntentionalBreak}
                  style={[styles.pausedBtn, styles.resumeBtn]}
                >
                  <Ionicons name="play" size={16} color={COLORS.textOnCream} />
                  <Text style={styles.resumeBtnText}>{t('endBreakResumeBtn')}</Text>
                </Pressable>
                <Pressable
                  onPress={() => handleFinishSession()}
                  style={[styles.pausedBtn, styles.finishBtn]}
                >
                  <Ionicons name="checkmark-circle" size={16} color={COLORS.textOnGold} />
                  <Text style={styles.finishBtnText}>{t('finishSession')}</Text>
                </Pressable>
              </View>
            </View>
          )}

          {/* Paused Action Strip (Resume / Finish & Edit + Quick Intentional Break buttons) */}
          {isRecording && isPaused && intentionalBreakSec === null && (
            <View style={styles.pausedBannerCard}>
              <View style={{ marginBottom: 8 }}>
                <Text style={styles.autoPausedTitle}>
                  {autoPausedByLeave ? t('appLeavePausedTitle') : t('recordingPaused')}
                </Text>
                <Text style={styles.autoPausedSub}>
                  {autoPausedByLeave ? `${t('appLeavePausedDesc')} ` : ''}
                  {graceRemainingSec !== null
                    ? `${t('graceRemaining')}: ${formatClock(graceRemainingSec)}`
                    : ''}
                </Text>
              </View>
              <View style={styles.pausedActionsRow}>
                <Pressable
                  onPress={handleShutterPress}
                  style={[styles.pausedBtn, styles.resumeBtn]}
                >
                  <Ionicons name="play" size={16} color={COLORS.textOnCream} />
                  <Text style={styles.resumeBtnText}>{t('resumeFocus')}</Text>
                </Pressable>
                <Pressable
                  onPress={() => handleFinishSession()}
                  style={[styles.pausedBtn, styles.finishBtn]}
                >
                  <Ionicons name="checkmark-circle" size={16} color={COLORS.textOnGold} />
                  <Text style={styles.finishBtnText}>{t('finishSession')}</Text>
                </Pressable>
              </View>
              <View style={[styles.pausedActionsRow, { marginTop: 8 }]}>
                {[5, 10, 15].map((mins) => (
                  <Pressable
                    key={mins}
                    onPress={() => handleStartIntentionalBreak(mins)}
                    style={[styles.pausedBtn, styles.breakMiniBtn]}
                  >
                    <Text style={styles.breakMiniText}>☕ {mins}m</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          )}

          {/* Zoom Selector Pill (1.0x / 2 / 5) */}
          {!cameraOff && (
            <View style={styles.zoomPill}>
              {(['1.0x', '2', '5'] as const).map((z) => {
                const active = zoomPreset === z;
                return (
                  <Pressable
                    key={z}
                    onPress={() => setZoomPreset(z)}
                    style={[styles.zoomChip, active && styles.zoomChipActive]}
                  >
                    <Text style={[styles.zoomText, active && styles.zoomTextActive]}>{z}</Text>
                  </Pressable>
                );
              })}
            </View>
          )}

          {/* 5-Button Shutter Bar */}
          <View style={styles.shutterRow}>
            {/* 1. Drafts / Vault Quick Finish */}
            <Pressable
              onPress={() => {
                if (isRecording) {
                  handleFinishSession();
                } else if (draftSessions.length > 0) {
                  setShowDraftsModal(true);
                } else {
                  showToast(
                    language === 'ko'
                      ? `보관함에 ${mySessions.length}개의 세션이 저장되어 있습니다`
                      : `${mySessions.length} sessions stored in your Perform vault`
                  );
                }
              }}
              style={styles.sideControlBtn}
            >
              {isRecording ? (
                <Ionicons name="stop-circle-outline" size={26} color={COLORS.danger} />
              ) : (
                <View>
                  <Ionicons name="albums-outline" size={24} color={COLORS.cream} />
                  {draftSessions.length > 0 && <View style={styles.draftBadgeDot} />}
                </View>
              )}
            </Pressable>

            {/* 2. Gold Timer Mode Picker */}
            <Pressable
              disabled={isRecording}
              onPress={() => setShowTimerModal(true)}
              style={styles.sideControlBtn}
            >
              <Ionicons
                name="stopwatch"
                size={25}
                color={isRecording ? COLORS.textMuted : COLORS.gold}
              />
            </Pressable>

            {/* 3. Perform 60-Tick Gold Shutter Dial */}
            <Pressable onPress={handleShutterPress} style={styles.shutterDialWrapper}>
              <Svg width={86} height={86} style={StyleSheet.absoluteFill}>
                {tickLines.map((ln) => (
                  <Line
                    key={ln.key}
                    x1={ln.x1}
                    y1={ln.y1}
                    x2={ln.x2}
                    y2={ln.y2}
                    stroke="rgba(255,255,255,0.78)"
                    strokeWidth={1.35}
                    strokeLinecap="round"
                  />
                ))}
              </Svg>
              <View
                style={[
                  styles.shutterInnerGold,
                  isRecording && !isPaused && styles.shutterRecordingActive,
                ]}
              >
                {isRecording && (
                  <Ionicons
                    name={isPaused ? 'play' : 'pause'}
                    size={24}
                    color={COLORS.textOnGold}
                  />
                )}
              </View>
            </Pressable>

            {/* 4. Flip Front / Back Camera */}
            <Pressable
              disabled={cameraOff}
              onPress={() => setFacing((f) => (f === 'front' ? 'back' : 'front'))}
              style={styles.sideControlBtn}
            >
              <Ionicons
                name="camera-reverse-outline"
                size={25}
                color={cameraOff ? COLORS.textMuted : COLORS.cream}
              />
            </Pressable>

            {/* 5. Camera-Off Mode Toggle */}
            <Pressable
              onPress={() => {
                const next = !cameraOff;
                setCameraOff(next);
                showToast(next ? t('cameraOffLabel') : 'Camera Timelapse Active');
              }}
              style={styles.sideControlBtn}
            >
              <Ionicons
                name={cameraOff ? 'videocam-off' : 'videocam'}
                size={25}
                color={COLORS.gold}
              />
            </Pressable>
          </View>
        </View>
      </View>

      {/* Pure #000000 Full-Screen OLED Blackout Overlay (keeps CameraView mounted behind it!) */}
      {isBlackout && (
        <Pressable onPress={wakeFromBlackout} style={styles.oledBlackoutFull}>
          <Text style={styles.oledDimClock}>{mainClockText}</Text>
          <Text style={styles.oledDimSub}>{t('oledBlackoutActive')}</Text>
          <Text style={styles.oledTapHint}>{t('tapToWake')}</Text>
        </Pressable>
      )}

      {/* Timer Mode & Duration Modal */}
      <Modal
        visible={showTimerModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowTimerModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t('timerSetupTitle')}</Text>
              <Pressable onPress={() => setShowTimerModal(false)}>
                <Feather name="x" size={20} color={COLORS.textPrimary} />
              </Pressable>
            </View>

            <View style={styles.modeTabsRow}>
              {(
                [
                  { key: 'stopwatch', label: t('modeStopwatch') },
                  { key: 'goal', label: t('modeGoal') },
                  { key: 'pomodoro', label: t('modePomodoro') },
                ] as const
              ).map((m) => {
                const active = timerMode === m.key;
                return (
                  <Pressable
                    key={m.key}
                    onPress={() => setTimerMode(m.key)}
                    style={[styles.modeTab, active && styles.modeTabActive]}
                  >
                    <Text style={[styles.modeTabText, active && styles.modeTabTextActive]}>
                      {m.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {timerMode === 'goal' && (
              <View style={styles.configBlock}>
                <Text style={styles.configLabel}>{t('goalDurationLabel')}</Text>
                <View style={styles.presetGrid}>
                  {[30, 60, 90, 120, 180, 240].map((mins) => {
                    const active = goalMinutes === mins;
                    return (
                      <Pressable
                        key={mins}
                        onPress={() => setGoalMinutes(mins)}
                        style={[styles.presetChip, active && styles.presetChipActive]}
                      >
                        <Text
                          style={[styles.presetChipText, active && styles.presetChipTextActive]}
                        >
                          {formatDurationEditorial(mins * 60, language)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            )}

            {timerMode === 'pomodoro' && (
              <View style={styles.configBlock}>
                <Text style={styles.configLabel}>{t('pomodoroFocusMin')}</Text>
                <View style={styles.presetRow}>
                  {[25, 45, 50, 60].map((m) => (
                    <Pressable
                      key={m}
                      onPress={() => setPomodoro((p) => ({ ...p, focusMinutes: m }))}
                      style={[
                        styles.smallChip,
                        pomodoro.focusMinutes === m && styles.presetChipActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.presetChipText,
                          pomodoro.focusMinutes === m && styles.presetChipTextActive,
                        ]}
                      >
                        {m}m
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <Text style={[styles.configLabel, { marginTop: 12 }]}>
                  {t('pomodoroBreakMin')}
                </Text>
                <View style={styles.presetRow}>
                  {[5, 10, 15].map((m) => (
                    <Pressable
                      key={m}
                      onPress={() => setPomodoro((p) => ({ ...p, breakMinutes: m }))}
                      style={[
                        styles.smallChip,
                        pomodoro.breakMinutes === m && styles.presetChipActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.presetChipText,
                          pomodoro.breakMinutes === m && styles.presetChipTextActive,
                        ]}
                      >
                        {m}m
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <Text style={[styles.configLabel, { marginTop: 12 }]}>{t('pomodoroRounds')}</Text>
                <View style={styles.presetRow}>
                  {[2, 3, 4, 6].map((r) => (
                    <Pressable
                      key={r}
                      onPress={() => setPomodoro((p) => ({ ...p, totalRounds: r }))}
                      style={[
                        styles.smallChip,
                        pomodoro.totalRounds === r && styles.presetChipActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.presetChipText,
                          pomodoro.totalRounds === r && styles.presetChipTextActive,
                        ]}
                      >
                        {r}×
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}

            <Pressable
              onPress={() => setShowTimerModal(false)}
              style={styles.primaryGoldBtn}
            >
              <Text style={styles.primaryGoldBtnText}>{t('done')}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Subject Tag & Note Modal */}
      <Modal
        visible={showSubjectModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowSubjectModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t('selectSubjectTitle')}</Text>
              <Pressable onPress={() => setShowSubjectModal(false)}>
                <Feather name="x" size={20} color={COLORS.textPrimary} />
              </Pressable>
            </View>

            <TextInput
              value={sessionNote}
              onChangeText={setSessionNote}
              placeholder={t('sessionNotePlaceholder')}
              placeholderTextColor={COLORS.textMuted}
              style={styles.textInput}
            />

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.subjectListRow}
            >
              {subjects.map((subj) => {
                const active = selectedSubject.id === subj.id;
                const label = language === 'ko' ? subj.nameKo : subj.nameEn;
                return (
                  <Pressable
                    key={subj.id}
                    onPress={() => setSelectedSubject(subj)}
                    style={[styles.subjChoicePill, active && styles.subjChoicePillActive]}
                  >
                    <View style={[styles.subjectDot, { backgroundColor: subj.color }]} />
                    <Text
                      style={[styles.subjChoiceText, active && styles.subjChoiceTextActive]}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <Text style={[styles.configLabel, { marginTop: 14 }]}>{t('addNewSubject')}</Text>
            <View style={styles.addSubjRow}>
              <TextInput
                value={newSubjName}
                onChangeText={setNewSubjName}
                placeholder={t('newSubjectPlaceholder')}
                placeholderTextColor={COLORS.textMuted}
                style={[styles.textInput, { flex: 1, marginBottom: 0 }]}
              />
              <Pressable
                onPress={() => {
                  if (!newSubjName.trim()) return;
                  const created = addSubjectTag(newSubjName, newSubjName, newSubjColor);
                  setSelectedSubject(created);
                  setNewSubjName('');
                }}
                style={styles.addSubjBtn}
              >
                <Feather name="plus" size={18} color={COLORS.textOnGold} />
              </Pressable>
            </View>

            <View style={styles.colorSwatchesRow}>
              {SUBJECT_PALETTE.map((c) => (
                <Pressable
                  key={c}
                  onPress={() => setNewSubjColor(c)}
                  style={[
                    styles.swatchCircle,
                    { backgroundColor: c },
                    newSubjColor === c && styles.swatchSelected,
                  ]}
                />
              ))}
            </View>

            <Pressable
              onPress={() => setShowSubjectModal(false)}
              style={styles.primaryGoldBtn}
            >
              <Text style={styles.primaryGoldBtnText}>{t('save')}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Focus & Power Optimization Settings Modal */}
      <Modal
        visible={showSettingsModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowSettingsModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t('focusSettingsTitle')}</Text>
              <Pressable onPress={() => setShowSettingsModal(false)}>
                <Feather name="x" size={20} color={COLORS.textPrimary} />
              </Pressable>
            </View>

            <Text style={styles.configLabel}>{t('autoDimDelay')}</Text>
            <View style={styles.presetRow}>
              {[0, 8, 12, 30].map((sec) => (
                <Pressable
                  key={sec}
                  onPress={() => updateFocusSettings({ autoDimDelaySec: sec })}
                  style={[
                    styles.smallChip,
                    focusSettings.autoDimDelaySec === sec && styles.presetChipActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.presetChipText,
                      focusSettings.autoDimDelaySec === sec && styles.presetChipTextActive,
                    ]}
                  >
                    {sec === 0 ? t('offLabel') : `${sec}${t('secondsUnit')}`}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Text style={[styles.configLabel, { marginTop: 14 }]}>{t('graceWindow')}</Text>
            <View style={styles.presetRow}>
              {[60, 300, 900, 1800].map((sec) => (
                <Pressable
                  key={sec}
                  onPress={() => updateFocusSettings({ graceWindowSec: sec })}
                  style={[
                    styles.smallChip,
                    focusSettings.graceWindowSec === sec && styles.presetChipActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.presetChipText,
                      focusSettings.graceWindowSec === sec && styles.presetChipTextActive,
                    ]}
                  >
                    {Math.round(sec / 60)}
                    {t('minutesUnit')}
                  </Text>
                </Pressable>
              ))}
            </View>

            <View style={styles.switchSettingRow}>
              <Text style={styles.switchSettingLabel}>{t('cameraOffBgLockLabel')}</Text>
              <Switch
                value={focusSettings.cameraOffBackgroundLockAllowed}
                onValueChange={(v) =>
                  updateFocusSettings({ cameraOffBackgroundLockAllowed: v })
                }
                trackColor={{ false: '#2A2A26', true: COLORS.goldMuted }}
                thumbColor={
                  focusSettings.cameraOffBackgroundLockAllowed
                    ? COLORS.gold
                    : COLORS.textMuted
                }
              />
            </View>

            <View style={styles.switchSettingRow}>
              <Text style={styles.switchSettingLabel}>{t('bannerSuppressionLabel')}</Text>
              <Switch
                value={focusSettings.suppressNotificationBanners}
                onValueChange={(v) =>
                  updateFocusSettings({ suppressNotificationBanners: v })
                }
                trackColor={{ false: '#2A2A26', true: COLORS.goldMuted }}
                thumbColor={
                  focusSettings.suppressNotificationBanners
                    ? COLORS.gold
                    : COLORS.textMuted
                }
              />
            </View>

            <Text style={[styles.configLabel, { marginTop: 14 }]}>{t('frameInterval')}</Text>
            <View style={styles.presetRow}>
              {[2, 3, 5, 10].map((sec) => (
                <Pressable
                  key={sec}
                  onPress={() => updateFocusSettings({ frameIntervalSec: sec })}
                  style={[
                    styles.smallChip,
                    focusSettings.frameIntervalSec === sec && styles.presetChipActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.presetChipText,
                      focusSettings.frameIntervalSec === sec && styles.presetChipTextActive,
                    ]}
                  >
                    {sec}
                    {t('secondsUnit')}
                  </Text>
                </Pressable>
              ))}
            </View>

            <View style={styles.switchSettingRow}>
              <Text style={styles.switchSettingLabel}>{t('adaptiveSamplingLabel')}</Text>
              <Switch
                value={focusSettings.adaptiveFrameSampling}
                onValueChange={(v) =>
                  updateFocusSettings({ adaptiveFrameSampling: v })
                }
                trackColor={{ false: '#2A2A26', true: COLORS.goldMuted }}
                thumbColor={
                  focusSettings.adaptiveFrameSampling ? COLORS.gold : COLORS.textMuted
                }
              />
            </View>

            <Text style={[styles.configLabel, { marginTop: 14 }]}>{t('microGraceLabel')}</Text>
            <View style={styles.presetRow}>
              {[0, 5, 6, 10].map((sec) => (
                <Pressable
                  key={sec}
                  onPress={() => updateFocusSettings({ microGraceBufferSec: sec })}
                  style={[
                    styles.smallChip,
                    focusSettings.microGraceBufferSec === sec && styles.presetChipActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.presetChipText,
                      focusSettings.microGraceBufferSec === sec && styles.presetChipTextActive,
                    ]}
                  >
                    {sec === 0 ? '0s' : `${sec}${t('secondsUnit')}`}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Text style={[styles.configLabel, { marginTop: 14 }]}>{t('ambientSoundTitle')}</Text>
            <View style={styles.presetRow}>
              {AMBIENT_SOUNDSCAPES.map((snd) => (
                <Pressable
                  key={snd.id}
                  onPress={() => updateFocusSettings({ ambientSoundId: snd.id })}
                  style={[
                    styles.smallChip,
                    focusSettings.ambientSoundId === snd.id && styles.presetChipActive,
                  ]}
                >
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.presetChipText,
                      { fontSize: 11 },
                      focusSettings.ambientSoundId === snd.id && styles.presetChipTextActive,
                    ]}
                  >
                    {language === 'ko' ? snd.nameKo : snd.nameEn}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.spotifyMixHint}>{t('spotifyMixHint')}</Text>

            <Pressable
              onPress={() => setShowSettingsModal(false)}
              style={[styles.primaryGoldBtn, { marginTop: 18 }]}
            >
              <Text style={styles.primaryGoldBtnText}>{t('done')}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Post-Session Timelapse Editor & Granular Publish Sheet */}
      <TimelapseEditorModal
        session={completedSession}
        visible={Boolean(completedSession)}
        onClose={() => {
          if (completedSession) {
            handleEditorSaved({ ...completedSession, isDraft: true }, 'draft');
          }
        }}
        onSaved={handleEditorSaved}
        onOpenShareSticker={(sess) => setStickerSession(sess)}
      />

      {/* Distracting App Blocker & Notification Shield Modal */}
      <Modal
        visible={showShieldModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowShieldModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t('focusShieldTitle')}</Text>
              <Pressable onPress={() => setShowShieldModal(false)}>
                <Feather name="x" size={20} color={COLORS.textPrimary} />
              </Pressable>
            </View>

            <View style={styles.switchSettingRow}>
              <Text style={styles.switchSettingLabel}>{t('bannerSuppressionLabel')}</Text>
              <Switch
                value={focusSettings.suppressNotificationBanners}
                onValueChange={(v) =>
                  updateFocusSettings({ suppressNotificationBanners: v })
                }
                trackColor={{ false: '#2A2A26', true: COLORS.goldMuted }}
                thumbColor={
                  focusSettings.suppressNotificationBanners
                    ? COLORS.gold
                    : COLORS.textMuted
                }
              />
            </View>

            <Text style={[styles.configLabel, { marginTop: 10 }]}>
              {t('appBlockerLabel')}
            </Text>
            <View style={styles.presetGrid}>
              {DISTRACTING_APPS_CATALOG.map((appItem) => {
                const blocked = focusSettings.blockedApps.includes(appItem.id);
                return (
                  <Pressable
                    key={appItem.id}
                    onPress={() => {
                      const next = blocked
                        ? focusSettings.blockedApps.filter((id) => id !== appItem.id)
                        : [...focusSettings.blockedApps, appItem.id];
                      updateFocusSettings({ blockedApps: next });
                    }}
                    style={[
                      styles.appBlockChip,
                      blocked && styles.presetChipActive,
                    ]}
                  >
                    <Ionicons
                      name={appItem.icon as keyof typeof Ionicons.glyphMap}
                      size={16}
                      color={blocked ? COLORS.gold : COLORS.textSecondary}
                    />
                    <Text
                      style={[
                        styles.presetChipText,
                        blocked && styles.presetChipTextActive,
                      ]}
                    >
                      {appItem.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Pressable
              onPress={() => setShowShieldModal(false)}
              style={[styles.primaryGoldBtn, { marginTop: 16 }]}
            >
              <Text style={styles.primaryGoldBtnText}>{t('done')}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Unfinished Drafts Quick-Resume Sheet */}
      <Modal
        visible={showDraftsModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowDraftsModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {t('draftsCountTitle')} ({draftSessions.length})
              </Text>
              <Pressable onPress={() => setShowDraftsModal(false)}>
                <Feather name="x" size={20} color={COLORS.textPrimary} />
              </Pressable>
            </View>
            <ScrollView style={{ maxHeight: 300 }}>
              {draftSessions.map((draft) => (
                <Pressable
                  key={draft.id}
                  onPress={() => {
                    setShowDraftsModal(false);
                    setCompletedSession(draft);
                  }}
                  style={styles.draftRowItem}
                >
                  <View style={[styles.subjectDot, { backgroundColor: draft.subjectColor }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.draftRowTitle}>
                      {language === 'ko' ? draft.subjectNameKo : draft.subjectNameEn} ·{' '}
                      {formatDurationEditorial(draft.durationSec, language)}
                    </Text>
                    <Text style={styles.draftRowSub}>
                      {draft.note || t('draftSavedNote')}
                    </Text>
                  </View>
                  <Feather name="edit-3" size={16} color={COLORS.gold} />
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <BatteryGuideModal visible={showBatteryGuide} onClose={() => setShowBatteryGuide(false)} />
      <ShareStickerModal
        session={stickerSession}
        visible={Boolean(stickerSession)}
        onClose={() => setStickerSession(null)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.pureBlack,
    paddingHorizontal: 6,
  },
  cameraCard: {
    flex: 1,
    borderRadius: 28,
    overflow: 'hidden',
    backgroundColor: '#121210',
    position: 'relative',
    justifyContent: 'space-between',
  },
  cameraFallbackBg: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#0E0E0C',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  permissionPrompt: {
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(28,28,25,0.85)',
    padding: 20,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  permissionText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  cameraOffCenter: {
    alignItems: 'center',
    gap: 8,
    marginTop: 70,
  },
  cameraOffTitle: {
    color: COLORS.textPrimary,
    fontSize: 16,
    fontWeight: '700',
  },
  cameraOffSub: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    textAlign: 'center',
    maxWidth: 250,
    lineHeight: 18,
  },
  darkTintOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.22)',
  },
  lowBatteryBanner: {
    position: 'absolute',
    top: 10,
    left: 14,
    right: 54,
    zIndex: 20,
    backgroundColor: 'rgba(32, 24, 12, 0.92)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.warning,
    paddingHorizontal: 10,
    paddingVertical: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  lowBatteryText: {
    color: '#F5D69B',
    fontSize: 11,
    flex: 1,
  },
  toastPill: {
    position: 'absolute',
    top: 12,
    alignSelf: 'center',
    zIndex: 25,
    backgroundColor: 'rgba(20, 20, 18, 0.92)',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  toastText: {
    color: COLORS.cream,
    fontSize: 12,
    fontWeight: '600',
  },
  topTimerSection: {
    alignItems: 'center',
    marginTop: 22,
    zIndex: 10,
  },
  ringWrapper: {
    width: 202,
    height: 202,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringInnerContent: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  clockDigits: {
    color: '#FFFFFF',
    fontSize: 40,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  clockSub: {
    color: 'rgba(244, 243, 237, 0.75)',
    fontFamily: FONTS.mono,
    fontSize: 12,
    marginTop: 6,
  },
  recIndicatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 8,
    backgroundColor: 'rgba(0,0,0,0.48)',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  recDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  recStatusText: {
    color: COLORS.cream,
    fontFamily: FONTS.mono,
    fontSize: 10,
    fontWeight: '700',
  },
  focusPromptPill: {
    marginTop: 14,
    width: '82%',
    maxWidth: 330,
    backgroundColor: 'rgba(32, 32, 30, 0.80)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.11)',
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  subjectDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  focusPromptText: {
    color: 'rgba(247, 246, 242, 0.86)',
    fontSize: 14,
    fontWeight: '500',
    flex: 1,
  },
  rightToolbar: {
    position: 'absolute',
    top: 24,
    right: 14,
    zIndex: 15,
    alignItems: 'center',
    gap: 18,
  },
  toolIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomControlsArea: {
    alignItems: 'center',
    paddingBottom: 18,
    paddingHorizontal: 14,
    zIndex: 12,
  },
  pausedBannerCard: {
    width: '100%',
    backgroundColor: 'rgba(20, 20, 18, 0.92)',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    marginBottom: 12,
  },
  autoPausedTitle: {
    color: COLORS.warning,
    fontSize: 13,
    fontWeight: '700',
  },
  autoPausedSub: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
    marginTop: 2,
    lineHeight: 16,
  },
  pausedActionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  pausedBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 12,
  },
  resumeBtn: {
    backgroundColor: COLORS.cream,
  },
  resumeBtnText: {
    color: COLORS.textOnCream,
    fontWeight: '700',
    fontSize: 13,
  },
  finishBtn: {
    backgroundColor: COLORS.gold,
  },
  finishBtnText: {
    color: COLORS.textOnGold,
    fontWeight: '700',
    fontSize: 13,
  },
  zoomPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(28, 28, 26, 0.72)',
    borderRadius: 999,
    padding: 4,
    marginBottom: 14,
    gap: 4,
  },
  zoomChip: {
    minWidth: 38,
    height: 30,
    borderRadius: 15,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomChipActive: {
    backgroundColor: 'rgba(12, 12, 10, 0.85)',
  },
  zoomText: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 12,
    fontWeight: '600',
  },
  zoomTextActive: {
    color: COLORS.gold,
    fontWeight: '700',
  },
  shutterRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
  },
  sideControlBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterDialWrapper: {
    width: 86,
    height: 86,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterInnerGold: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: COLORS.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterRecordingActive: {
    width: 56,
    height: 56,
    borderRadius: 20,
    backgroundColor: COLORS.goldBright,
  },
  oledBlackoutFull: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#000000',
    zIndex: 999,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  oledDimClock: {
    color: 'rgba(255, 255, 255, 0.16)',
    fontFamily: FONTS.mono,
    fontSize: 34,
    fontWeight: '600',
  },
  oledDimSub: {
    color: 'rgba(226, 197, 100, 0.22)',
    fontSize: 12,
  },
  oledTapHint: {
    color: 'rgba(255, 255, 255, 0.14)',
    fontSize: 11,
    marginTop: 16,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.78)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  modalTitle: {
    color: COLORS.textPrimary,
    fontSize: 17,
    fontWeight: '700',
  },
  modeTabsRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 14,
    padding: 4,
    marginBottom: 16,
    gap: 4,
  },
  modeTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 11,
  },
  modeTabActive: {
    backgroundColor: COLORS.cream,
  },
  modeTabText: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    fontWeight: '600',
  },
  modeTabTextActive: {
    color: COLORS.textOnCream,
    fontWeight: '700',
  },
  configBlock: {
    marginBottom: 16,
  },
  configLabel: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    fontWeight: '600',
    marginBottom: 8,
  },
  presetGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  presetRow: {
    flexDirection: 'row',
    gap: 8,
  },
  presetChip: {
    width: '31%',
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  smallChip: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  presetChipActive: {
    backgroundColor: COLORS.goldMuted,
    borderColor: COLORS.gold,
  },
  presetChipText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  presetChipTextActive: {
    color: COLORS.gold,
    fontWeight: '700',
  },
  primaryGoldBtn: {
    backgroundColor: COLORS.gold,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
  },
  primaryGoldBtnText: {
    color: COLORS.textOnGold,
    fontSize: 15,
    fontWeight: '700',
  },
  textInput: {
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: COLORS.border,
    color: COLORS.textPrimary,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    marginBottom: 14,
  },
  subjectListRow: {
    gap: 8,
    paddingVertical: 4,
  },
  subjChoicePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  subjChoicePillActive: {
    backgroundColor: COLORS.cream,
    borderColor: COLORS.cream,
  },
  subjChoiceText: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  subjChoiceTextActive: {
    color: COLORS.textOnCream,
    fontWeight: '700',
  },
  addSubjRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  addSubjBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: COLORS.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colorSwatchesRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
    marginBottom: 8,
  },
  swatchCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
  },
  swatchSelected: {
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
  },
  cloudSavedNote: {
    color: COLORS.sage,
    fontSize: 11.5,
    marginTop: 3,
    maxWidth: 260,
  },
  discardTextBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  discardText: {
    color: COLORS.danger,
    fontSize: 13,
    fontWeight: '600',
  },
  previewPlayerWrap: {
    borderRadius: 18,
    overflow: 'hidden',
    marginBottom: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  summaryStatsStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  summarySubject: {
    fontSize: 13,
    fontWeight: '700',
  },
  summaryEditorialDuration: {
    color: COLORS.textPrimary,
    fontFamily: FONTS.serif,
    fontSize: 30,
    marginTop: 2,
  },
  exportOutlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: COLORS.gold,
    backgroundColor: COLORS.goldMuted,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
  },
  exportOutlineText: {
    color: COLORS.gold,
    fontSize: 12,
    fontWeight: '700',
  },
  completeBtnsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  keepPrivateBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    paddingVertical: 14,
  },
  keepPrivateText: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '600',
  },
  shieldStatusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(18, 18, 16, 0.85)',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginBottom: 10,
  },
  shieldStatusText: {
    color: COLORS.cream,
    fontSize: 11.5,
    fontWeight: '600',
  },
  draftBadgeDot: {
    position: 'absolute',
    top: -2,
    right: -3,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.gold,
  },
  switchSettingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    gap: 10,
  },
  switchSettingLabel: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  appBlockChip: {
    width: '48%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  draftRowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 14,
    padding: 13,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  draftRowTitle: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  draftRowSub: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  recoveryCard: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    zIndex: 35,
    backgroundColor: 'rgba(18, 18, 16, 0.96)',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.gold,
    padding: 12,
  },
  discardMiniBtn: {
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  discardMiniText: {
    color: COLORS.danger,
    fontSize: 12.5,
    fontWeight: '700',
  },
  breakClockBig: {
    color: COLORS.sage,
    fontFamily: FONTS.mono,
    fontSize: 22,
    fontWeight: '700',
    marginTop: 4,
  },
  breakMiniBtn: {
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  breakMiniText: {
    color: COLORS.cream,
    fontSize: 12,
    fontWeight: '600',
  },
  spotifyMixHint: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginTop: 6,
  },
});
