export type Language = 'ko' | 'en';

export type TimerMode = 'stopwatch' | 'goal' | 'pomodoro';

export type SessionVisibility = 'private' | 'friends' | 'public' | 'group';

export type AnalyticsPeriod = 'day' | 'week' | 'month' | 'all';

export type SessionOutcome = 'completed' | 'progress' | 'blocked';

export type AmbientSoundId = 'off' | 'rain' | 'brown_noise' | 'cafe';

export type StatOverlayPreset =
  | 'classic'
  | 'tag_duration'
  | 'duration_date'
  | 'duration_only'
  | 'tag_only'
  | 'none';

export interface BlurRegion {
  id: string;
  xPct: number;
  yPct: number;
  widthPct: number;
  heightPct: number;
  intensity: number;
}

export interface DrawingStroke {
  id: string;
  color: string;
  width: number;
  /** SVG polyline points normalized to 0..100 viewBox: "x1,y1 x2,y2 ..." */
  points: string;
}

export interface PlacedSticker {
  id: string;
  emoji: string;
  label?: string;
  xPct: number;
  yPct: number;
  scale: number;
}

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  category: 'trending' | 'recommended';
  audioUrl: string;
  durationSec: number;
}

export interface MusicTrackAttachment {
  trackId: string;
  title: string;
  artist: string;
  audioUrl: string;
  snippetStartSec: number;
}

export interface SessionEdits {
  speedMultiplier: 0.5 | 1 | 2 | 4;
  trimStartIdx: number;
  trimEndIdx: number; // -1 means through last frame
  rotationDeg: 0 | 90 | 180 | 270;
  blurRegions: BlurRegion[];
  drawingStrokes: DrawingStroke[];
  stickers: PlacedSticker[];
  music?: MusicTrackAttachment;
  statOverlay: StatOverlayPreset;
}

export interface SubjectTag {
  id: string;
  nameEn: string;
  nameKo: string;
  color: string;
}

export interface PomodoroConfig {
  focusMinutes: number;
  breakMinutes: number;
  totalRounds: number;
}

export interface UserProfile {
  id: string;
  username: string;
  displayName: string;
  avatarUri?: string;
  bio?: string;
  weeklyGoalDays: number;
  friendIds: string[];
  lastUsedAudience?: {
    visibility: SessionVisibility;
    groupId?: string;
  };
  favoriteTrackIds?: string[];
  shareUsageData?: boolean;
  inviteCode?: string;
  /** Solo / Zen focus mode: hides friend hours, live badges, and leaderboards */
  zenMode?: boolean;
}

export interface SessionComment {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  avatarUri?: string;
  body: string;
  gifLabel?: string;
  mentions?: string[];
  createdAt: string;
}

export interface StudySession {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  avatarUri?: string;
  subjectId: string;
  subjectNameEn: string;
  subjectNameKo: string;
  subjectColor: string;
  note: string;
  timerMode: TimerMode;
  goalDurationSec?: number;
  durationSec: number;
  startedAt: string; // ISO
  endedAt: string; // ISO
  cameraOff: boolean;
  pauseCount: number;
  intentionalBreakCount?: number;
  outcome?: SessionOutcome;
  visibility: SessionVisibility;
  groupId?: string;
  isDraft?: boolean;
  taggedFriendIds?: string[];
  edits?: SessionEdits;
  caption: string;
  /** Local file:// or cloud https:// JPEG frame URIs for timelapse playback */
  frameUris: string[];
  /** Optional stitched video URI if exported/uploaded */
  videoUri?: string;
  /** Cloud storage synced flag */
  cloudSynced: boolean;
  kudosUserIds: string[];
  comments: SessionComment[];
  isComeback?: boolean;
}

export interface FriendUser {
  id: string;
  username: string;
  displayName: string;
  avatarUri?: string;
  streakWeeks: number;
  totalStudySec: number;
  isFriend: boolean;
  isStudyingLive: boolean;
  liveSubjectEn?: string;
  liveSubjectKo?: string;
  liveSubjectColor?: string;
  liveStartedAt?: string;
  lastActiveAt: string;
  liveNotificationEnabled?: boolean;
  muted?: boolean;
  studiedToday?: boolean;
}

export interface NudgeItem {
  id: string;
  senderId: string;
  senderName: string;
  senderUsername: string;
  recipientId: string;
  messageEn: string;
  messageKo: string;
  createdAt: string;
  read: boolean;
}

export interface GroupChatMessage {
  id: string;
  userId: string;
  displayName: string;
  username: string;
  body: string;
  createdAt: string;
}

export interface GroupLeaderboardEntry {
  userId: string;
  displayName: string;
  username: string;
  weeklySec: number;
}

export interface SubjectGroup {
  id: string;
  slug: string;
  nameEn: string;
  nameKo: string;
  descriptionEn: string;
  descriptionKo: string;
  color: string;
  isPrivate?: boolean;
  activeStudyingCount: number;
  memberCount: number;
  combinedStudySec: number;
  weeklyLeaderboard: GroupLeaderboardEntry[];
  blockedMemberIds?: string[];
  joined: boolean;
  messages: GroupChatMessage[];
}

export interface ChatMessage {
  id: string;
  threadId: string;
  senderId: string;
  senderName: string;
  senderUsername: string;
  body: string;
  createdAt: string;
  readByUserIds: string[];
  reactions: Record<string, string[]>;
  replyToMessageId?: string;
  replyPreviewText?: string;
  gifLabel?: string;
  forwardedSessionId?: string;
  unsent?: boolean;
}

export interface ChatThread {
  id: string;
  isGroup: boolean;
  groupId?: string;
  title: string;
  participantIds: string[];
  participantNames: string[];
  unreadCount: number;
  lastMessageAt: string;
  messages: ChatMessage[];
  blockedUserIds?: string[];
}

export interface FocusSettings {
  /** Seconds of inactivity during recording before OLED blackout activates (0 = manual only) */
  autoDimDelaySec: number;
  /** Seconds allowed outside the app before session auto-ends (default 900 = 15 minutes) */
  graceWindowSec: number;
  /** Interval between captured timelapse frames in seconds */
  frameIntervalSec: number;
  /** Broadcast live status to friends while recording */
  broadcastLiveStatus: boolean;
  /** Warn at 25% battery before iOS 20% modal popup */
  lowBatteryAlert25: boolean;
  /** Allow Camera-Off focus sessions to continue counting while device screen is locked */
  cameraOffBackgroundLockAllowed: boolean;
  /** Suppress incoming social/DM banners while recording */
  suppressNotificationBanners: boolean;
  /** Selected distracting apps to block during focus sessions */
  blockedApps: string[];
  /** Automatically widen frame capture interval on longer sessions to prevent heat/bloat */
  adaptiveFrameSampling: boolean;
  /** Micro-grace buffer (seconds) before 'background' triggers Leave-to-Pause */
  microGraceBufferSec: number;
  /** Optional ambient soundscape played alongside background music during focus */
  ambientSoundId: AmbientSoundId;
}
