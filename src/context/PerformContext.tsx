import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_FOCUS_SETTINGS,
  DEFAULT_PROFILE,
  DEFAULT_SUBJECTS,
  SEED_FRIENDS,
  SEED_GROUPS,
  SEED_NUDGES,
  SEED_SESSIONS,
  SEED_THREADS,
} from '../data/seedData';
import { TRANSLATIONS, TranslationKeys } from '../i18n/translations';
import {
  isSupabaseConfigured,
  subscribeLiveStudyPresence,
  supabase,
  syncSessionToSupabase,
} from '../services/supabase';
import {
  ChatMessage,
  ChatThread,
  FocusSettings,
  FriendUser,
  Language,
  NudgeItem,
  SessionVisibility,
  StudySession,
  SubjectGroup,
  SubjectTag,
  UserProfile,
} from '../types';

const STORAGE_KEY = '@perform/app_state_v2';

interface PersistedState {
  language: Language;
  profile: UserProfile;
  subjects: SubjectTag[];
  sessions: StudySession[];
  friends: FriendUser[];
  nudges: NudgeItem[];
  groups: SubjectGroup[];
  threads: ChatThread[];
  focusSettings: FocusSettings;
}

interface PerformContextValue {
  hydrated: boolean;
  language: Language;
  setLanguage: (lang: Language) => void;
  toggleLanguage: () => void;
  t: (key: TranslationKeys) => string;
  weekdays: readonly string[];

  profile: UserProfile;
  updateProfile: (patch: Partial<UserProfile>) => void;
  toggleFavoriteTrack: (trackId: string) => void;
  zenMode: boolean;
  toggleZenMode: () => void;

  subjects: SubjectTag[];
  addSubjectTag: (nameEn: string, nameKo: string, color: string) => SubjectTag;

  sessions: StudySession[];
  mySessions: StudySession[];
  draftSessions: StudySession[];
  feedSessions: StudySession[];
  addSession: (session: StudySession) => Promise<void>;
  saveOrUpdateSession: (session: StudySession) => Promise<void>;
  updateSessionVisibility: (
    sessionId: string,
    visibility: SessionVisibility,
    caption?: string,
    groupId?: string
  ) => void;
  deleteSession: (sessionId: string) => void;
  toggleKudos: (sessionId: string) => void;
  addComment: (sessionId: string, body: string, gifLabel?: string, mentions?: string[]) => void;

  friends: FriendUser[];
  toggleFriend: (friendId: string) => void;
  toggleFriendMute: (friendId: string) => void;
  toggleFriendLiveAlert: (friendId: string) => void;

  nudges: NudgeItem[];
  unreadNudgeCount: number;
  sendNudge: (friendId: string) => void;
  markAllNudgesRead: () => void;

  groups: SubjectGroup[];
  toggleJoinGroup: (groupId: string) => void;
  createStudyGroup: (params: {
    name: string;
    description: string;
    color: string;
    isPrivate: boolean;
    memberIds?: string[];
  }) => SubjectGroup;
  sendGroupMessage: (groupId: string, body: string) => void;
  toggleBlockGroupMember: (groupId: string, userId: string) => void;

  threads: ChatThread[];
  unreadChatCount: number;
  sendChatMessage: (
    threadId: string,
    payload: {
      body: string;
      replyToMessageId?: string;
      replyPreviewText?: string;
      gifLabel?: string;
      forwardedSessionId?: string;
    }
  ) => void;
  toggleMessageReaction: (threadId: string, messageId: string, emoji: string) => void;
  unsendChatMessage: (threadId: string, messageId: string) => void;
  markThreadRead: (threadId: string) => void;
  upgradeDmToGroup: (threadId: string, groupTitle: string, extraFriendIds: string[]) => string;
  forwardSessionToThread: (sessionId: string, threadId: string) => void;

  focusSettings: FocusSettings;
  updateFocusSettings: (patch: Partial<FocusSettings>) => void;

  isSessionActive: boolean;
  setLiveStudyingState: (active: boolean, subject?: SubjectTag) => void;
  isBlackout: boolean;
  setIsBlackout: (val: boolean) => void;

  cloudConnected: boolean;
  cloudUserEmail: string | null;
  signInCloud: (email: string, password: string) => Promise<{ error?: string }>;
  signUpCloud: (email: string, password: string, username: string) => Promise<{ error?: string }>;
  signOutCloud: () => Promise<void>;
}

const PerformContext = createContext<PerformContextValue | null>(null);

export const PerformProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [hydrated, setHydrated] = useState(false);
  const [language, setLanguageState] = useState<Language>('en');
  const [profile, setProfile] = useState<UserProfile>(DEFAULT_PROFILE);
  const [subjects, setSubjects] = useState<SubjectTag[]>(DEFAULT_SUBJECTS);
  const [sessions, setSessions] = useState<StudySession[]>(SEED_SESSIONS);
  const [friends, setFriends] = useState<FriendUser[]>(SEED_FRIENDS);
  const [nudges, setNudges] = useState<NudgeItem[]>(SEED_NUDGES);
  const [groups, setGroups] = useState<SubjectGroup[]>(SEED_GROUPS);
  const [threads, setThreads] = useState<ChatThread[]>(SEED_THREADS);
  const [focusSettings, setFocusSettings] = useState<FocusSettings>(DEFAULT_FOCUS_SETTINGS);
  const [isSessionActive, setIsSessionActive] = useState(false);
  const [isBlackout, setIsBlackout] = useState(false);
  const [cloudUserEmail, setCloudUserEmail] = useState<string | null>(null);

  const presenceChannelRef = useRef<ReturnType<typeof subscribeLiveStudyPresence>>(null);

  // Hydrate from AsyncStorage on mount (with backward-compatible merging)
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const raw =
          (await AsyncStorage.getItem(STORAGE_KEY)) ??
          (await AsyncStorage.getItem('@perform/app_state_v1'));
        if (raw && mounted) {
          const parsed: Partial<PersistedState> = JSON.parse(raw);
          if (parsed.language) setLanguageState(parsed.language);
          if (parsed.profile) setProfile({ ...DEFAULT_PROFILE, ...parsed.profile });
          if (parsed.subjects?.length) setSubjects(parsed.subjects);
          if (parsed.sessions) setSessions(parsed.sessions);
          if (parsed.friends?.length) setFriends(parsed.friends);
          if (parsed.nudges) setNudges(parsed.nudges);
          if (parsed.groups?.length) {
            setGroups(
              parsed.groups.map((g, i) => ({
                ...(SEED_GROUPS[i] ?? {}),
                ...g,
                combinedStudySec: g.combinedStudySec ?? 36000,
                weeklyLeaderboard: g.weeklyLeaderboard ?? [],
              }))
            );
          }
          if (parsed.threads?.length) setThreads(parsed.threads);
          if (parsed.focusSettings) {
            setFocusSettings({ ...DEFAULT_FOCUS_SETTINGS, ...parsed.focusSettings });
          }
        }
      } catch {
        // Ignore storage read errors and fall back to defaults
      } finally {
        if (mounted) setHydrated(true);
      }
    })();

    return () => {
      mounted = false;
    };
  }, []);

  // Persist changes to AsyncStorage
  useEffect(() => {
    if (!hydrated) return;
    const stateToSave: PersistedState = {
      language,
      profile,
      subjects,
      sessions,
      friends,
      nudges,
      groups,
      threads,
      focusSettings,
    };
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(stateToSave)).catch(() => {});
  }, [
    hydrated,
    language,
    profile,
    subjects,
    sessions,
    friends,
    nudges,
    groups,
    threads,
    focusSettings,
  ]);

  // Supabase Auth & Realtime Presence subscription
  useEffect(() => {
    if (!supabase) return;

    supabase.auth.getSession().then(({ data }) => {
      setCloudUserEmail(data.session?.user?.email ?? null);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      setCloudUserEmail(session?.user?.email ?? null);
    });

    const channel = subscribeLiveStudyPresence((peers) => {
      if (peers.length === 0) return;
      setFriends((prev) => {
        const updated = [...prev];
        peers.forEach((p) => {
          if (p.userId === profile.id) return;
          const idx = updated.findIndex((f) => f.id === p.userId || f.username === p.username);
          if (idx >= 0) {
            updated[idx] = {
              ...updated[idx],
              isStudyingLive: true,
              liveSubjectEn: p.subjectEn,
              liveSubjectKo: p.subjectKo,
              liveSubjectColor: p.subjectColor,
              liveStartedAt: p.startedAt,
            };
          } else {
            updated.unshift({
              id: p.userId,
              username: p.username,
              displayName: p.displayName,
              streakWeeks: 1,
              totalStudySec: 3600,
              isFriend: true,
              isStudyingLive: true,
              liveSubjectEn: p.subjectEn,
              liveSubjectKo: p.subjectKo,
              liveSubjectColor: p.subjectColor,
              liveStartedAt: p.startedAt,
              lastActiveAt: new Date().toISOString(),
              liveNotificationEnabled: true,
              muted: false,
              studiedToday: true,
            });
          }
        });
        return updated;
      });
    });
    presenceChannelRef.current = channel;

    return () => {
      sub.subscription.unsubscribe();
      if (channel && supabase) {
        supabase.removeChannel(channel);
      }
    };
  }, [profile.id]);

  const setLanguage = useCallback((lang: Language) => {
    setLanguageState(lang);
  }, []);

  const toggleLanguage = useCallback(() => {
    setLanguageState((prev) => (prev === 'en' ? 'ko' : 'en'));
  }, []);

  const t = useCallback(
    (key: TranslationKeys): string => {
      const val = TRANSLATIONS[language][key];
      return typeof val === 'string' ? val : String(val);
    },
    [language]
  );

  const weekdays = useMemo(() => TRANSLATIONS[language].weekdays, [language]);

  const updateProfile = useCallback((patch: Partial<UserProfile>) => {
    setProfile((prev) => ({ ...prev, ...patch }));
  }, []);

  const toggleFavoriteTrack = useCallback((trackId: string) => {
    setProfile((prev) => {
      const curr = prev.favoriteTrackIds ?? [];
      const exists = curr.includes(trackId);
      return {
        ...prev,
        favoriteTrackIds: exists ? curr.filter((id) => id !== trackId) : [...curr, trackId],
      };
    });
  }, []);

  const zenMode = Boolean(profile.zenMode);
  const toggleZenMode = useCallback(() => {
    setProfile((prev) => {
      const next = !prev.zenMode;
      if (next && presenceChannelRef.current) {
        presenceChannelRef.current.untrack().catch(() => {});
      }
      return { ...prev, zenMode: next };
    });
  }, []);

  const addSubjectTag = useCallback((nameEn: string, nameKo: string, color: string): SubjectTag => {
    const cleanEn = nameEn.trim() || nameKo.trim() || 'Study';
    const cleanKo = nameKo.trim() || nameEn.trim() || '공부';
    const newTag: SubjectTag = {
      id: `subj-${Date.now()}`,
      nameEn: cleanEn,
      nameKo: cleanKo,
      color,
    };
    setSubjects((prev) => [...prev, newTag]);
    return newTag;
  }, []);

  const saveOrUpdateSession = useCallback(
    async (session: StudySession) => {
      let wasExisting = false;
      setSessions((prev) => {
        const idx = prev.findIndex((s) => s.id === session.id);
        if (idx >= 0) {
          wasExisting = true;
          const next = [...prev];
          next[idx] = session;
          return next;
        }
        return [session, ...prev];
      });

      if (!session.isDraft) {
        setProfile((prev) => ({
          ...prev,
          lastUsedAudience: {
            visibility: session.visibility,
            groupId: session.groupId,
          },
        }));

        if (session.groupId && !wasExisting) {
          setGroups((prev) =>
            prev.map((g) => {
              if (g.id !== session.groupId) return g;
              const existingIdx = g.weeklyLeaderboard.findIndex((e) => e.userId === profile.id);
              const nextLb = [...g.weeklyLeaderboard];
              if (existingIdx >= 0) {
                nextLb[existingIdx] = {
                  ...nextLb[existingIdx],
                  weeklySec: nextLb[existingIdx].weeklySec + session.durationSec,
                };
              } else {
                nextLb.push({
                  userId: profile.id,
                  displayName: profile.displayName,
                  username: profile.username,
                  weeklySec: session.durationSec,
                });
              }
              return {
                ...g,
                combinedStudySec: g.combinedStudySec + session.durationSec,
                weeklyLeaderboard: nextLb.sort((a, b) => b.weeklySec - a.weeklySec),
              };
            })
          );
        }
      }

      if (isSupabaseConfigured && !session.isDraft) {
        const ok = await syncSessionToSupabase(session);
        if (ok) {
          setSessions((prev) =>
            prev.map((s) => (s.id === session.id ? { ...s, cloudSynced: true } : s))
          );
        }
      }
    },
    [profile.displayName, profile.id, profile.username]
  );

  const addSession = useCallback(
    async (session: StudySession) => {
      await saveOrUpdateSession(session);
    },
    [saveOrUpdateSession]
  );

  const updateSessionVisibility = useCallback(
    (sessionId: string, visibility: SessionVisibility, caption?: string, groupId?: string) => {
      setSessions((prev) =>
        prev.map((s) => {
          if (s.id !== sessionId) return s;
          const updated: StudySession = {
            ...s,
            visibility,
            isDraft: false,
            groupId: groupId !== undefined ? groupId : s.groupId,
            caption: caption !== undefined ? caption : s.caption,
          };
          if (isSupabaseConfigured) {
            syncSessionToSupabase(updated).catch(() => {});
          }
          return updated;
        })
      );
    },
    []
  );

  const deleteSession = useCallback((sessionId: string) => {
    setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    if (supabase) {
      supabase.from('study_sessions').delete().eq('id', sessionId).then(() => {});
    }
  }, []);

  const toggleKudos = useCallback(
    (sessionId: string) => {
      setSessions((prev) =>
        prev.map((s) => {
          if (s.id !== sessionId) return s;
          const hasKudos = s.kudosUserIds.includes(profile.id);
          const nextIds = hasKudos
            ? s.kudosUserIds.filter((id) => id !== profile.id)
            : [...s.kudosUserIds, profile.id];
          return { ...s, kudosUserIds: nextIds };
        })
      );
    },
    [profile.id]
  );

  const addComment = useCallback(
    (sessionId: string, body: string, gifLabel?: string, mentions?: string[]) => {
      const trimmed = body.trim();
      if (!trimmed && !gifLabel) return;
      setSessions((prev) =>
        prev.map((s) => {
          if (s.id !== sessionId) return s;
          return {
            ...s,
            comments: [
              ...s.comments,
              {
                id: `cmt-${Date.now()}`,
                userId: profile.id,
                username: profile.username,
                displayName: profile.displayName,
                avatarUri: profile.avatarUri,
                body: trimmed,
                gifLabel,
                mentions,
                createdAt: new Date().toISOString(),
              },
            ],
          };
        })
      );
    },
    [profile]
  );

  const toggleFriend = useCallback((friendId: string) => {
    setFriends((prev) =>
      prev.map((f) => (f.id === friendId ? { ...f, isFriend: !f.isFriend } : f))
    );
    setProfile((prev) => {
      const exists = prev.friendIds.includes(friendId);
      return {
        ...prev,
        friendIds: exists
          ? prev.friendIds.filter((id) => id !== friendId)
          : [...prev.friendIds, friendId],
      };
    });
  }, []);

  const toggleFriendMute = useCallback((friendId: string) => {
    setFriends((prev) =>
      prev.map((f) => (f.id === friendId ? { ...f, muted: !f.muted } : f))
    );
  }, []);

  const toggleFriendLiveAlert = useCallback((friendId: string) => {
    setFriends((prev) =>
      prev.map((f) =>
        f.id === friendId
          ? { ...f, liveNotificationEnabled: !(f.liveNotificationEnabled ?? true) }
          : f
      )
    );
  }, []);

  const sendNudge = useCallback(
    (friendId: string) => {
      const target = friends.find((f) => f.id === friendId);
      if (!target) return;
      const item: NudgeItem = {
        id: `nudge-${Date.now()}`,
        senderId: profile.id,
        senderName: profile.displayName,
        senderUsername: profile.username,
        recipientId: friendId,
        messageEn: `You nudged ${target.displayName} to film a focus session!`,
        messageKo: `${target.displayName}님에게 집중 타임랩스 시작 알림을 보냈어요!`,
        createdAt: new Date().toISOString(),
        read: true,
      };
      setNudges((prev) => [item, ...prev]);
    },
    [friends, profile]
  );

  const markAllNudgesRead = useCallback(() => {
    setNudges((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  const toggleJoinGroup = useCallback((groupId: string) => {
    setGroups((prev) =>
      prev.map((g) => {
        if (g.id !== groupId) return g;
        const nextJoined = !g.joined;
        return {
          ...g,
          joined: nextJoined,
          memberCount: Math.max(1, g.memberCount + (nextJoined ? 1 : -1)),
        };
      })
    );
  }, []);

  const createStudyGroup = useCallback(
    (params: {
      name: string;
      description: string;
      color: string;
      isPrivate: boolean;
      memberIds?: string[];
    }): SubjectGroup => {
      const cleanName = params.name.trim() || 'Study Group';
      const newGroupId = `grp-${Date.now()}`;
      const newGroup: SubjectGroup = {
        id: newGroupId,
        slug: cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || newGroupId,
        nameEn: cleanName,
        nameKo: cleanName,
        descriptionEn: params.description.trim() || 'Private accountability group',
        descriptionKo: params.description.trim() || '비공개 스터디 그룹',
        color: params.color,
        isPrivate: params.isPrivate,
        activeStudyingCount: 1,
        memberCount: 1 + (params.memberIds?.length ?? 0),
        combinedStudySec: 0,
        weeklyLeaderboard: [
          {
            userId: profile.id,
            displayName: profile.displayName,
            username: profile.username,
            weeklySec: 0,
          },
        ],
        blockedMemberIds: [],
        joined: true,
        messages: [],
      };
      setGroups((prev) => [newGroup, ...prev]);

      const newThread: ChatThread = {
        id: `thr-${newGroupId}`,
        isGroup: true,
        groupId: newGroupId,
        title: cleanName,
        participantIds: [profile.id, ...(params.memberIds ?? [])],
        participantNames: [profile.displayName],
        unreadCount: 0,
        lastMessageAt: new Date().toISOString(),
        blockedUserIds: [],
        messages: [],
      };
      setThreads((prev) => [newThread, ...prev]);
      return newGroup;
    },
    [profile.displayName, profile.id, profile.username]
  );

  const sendGroupMessage = useCallback(
    (groupId: string, body: string) => {
      const trimmed = body.trim();
      if (!trimmed) return;
      const nowIso = new Date().toISOString();
      setGroups((prev) =>
        prev.map((g) => {
          if (g.id !== groupId) return g;
          return {
            ...g,
            messages: [
              ...g.messages,
              {
                id: `gm-${Date.now()}`,
                userId: profile.id,
                displayName: profile.displayName,
                username: profile.username,
                body: trimmed,
                createdAt: nowIso,
              },
            ],
          };
        })
      );
      setThreads((prev) =>
        prev.map((th) => {
          if (th.groupId !== groupId) return th;
          const msg: ChatMessage = {
            id: `msg-${Date.now()}`,
            threadId: th.id,
            senderId: profile.id,
            senderName: profile.displayName,
            senderUsername: profile.username,
            body: trimmed,
            createdAt: nowIso,
            readByUserIds: [profile.id],
            reactions: {},
          };
          return {
            ...th,
            lastMessageAt: nowIso,
            messages: [...th.messages, msg],
          };
        })
      );
    },
    [profile]
  );

  const toggleBlockGroupMember = useCallback((groupId: string, userId: string) => {
    setGroups((prev) =>
      prev.map((g) => {
        if (g.id !== groupId) return g;
        const curr = g.blockedMemberIds ?? [];
        const exists = curr.includes(userId);
        return {
          ...g,
          blockedMemberIds: exists ? curr.filter((id) => id !== userId) : [...curr, userId],
        };
      })
    );
  }, []);

  // Direct & Group Messaging Actions
  const sendChatMessage = useCallback(
    (
      threadId: string,
      payload: {
        body: string;
        replyToMessageId?: string;
        replyPreviewText?: string;
        gifLabel?: string;
        forwardedSessionId?: string;
      }
    ) => {
      const trimmed = payload.body.trim();
      if (!trimmed && !payload.gifLabel && !payload.forwardedSessionId) return;
      const nowIso = new Date().toISOString();
      const newMsg: ChatMessage = {
        id: `msg-${Date.now()}`,
        threadId,
        senderId: profile.id,
        senderName: profile.displayName,
        senderUsername: profile.username,
        body: trimmed,
        createdAt: nowIso,
        readByUserIds: [profile.id],
        reactions: {},
        replyToMessageId: payload.replyToMessageId,
        replyPreviewText: payload.replyPreviewText,
        gifLabel: payload.gifLabel,
        forwardedSessionId: payload.forwardedSessionId,
      };
      setThreads((prev) =>
        prev
          .map((th) =>
            th.id === threadId
              ? {
                  ...th,
                  lastMessageAt: nowIso,
                  unreadCount: 0,
                  messages: [...th.messages, newMsg],
                }
              : th
          )
          .sort((a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime())
      );
    },
    [profile.displayName, profile.id, profile.username]
  );

  const toggleMessageReaction = useCallback(
    (threadId: string, messageId: string, emoji: string) => {
      setThreads((prev) =>
        prev.map((th) => {
          if (th.id !== threadId) return th;
          return {
            ...th,
            messages: th.messages.map((m) => {
              if (m.id !== messageId || m.unsent) return m;
              const existing = m.reactions[emoji] ?? [];
              const hasReacted = existing.includes(profile.id);
              const nextUsers = hasReacted
                ? existing.filter((id) => id !== profile.id)
                : [...existing, profile.id];
              const nextReactions = { ...m.reactions };
              if (nextUsers.length === 0) {
                delete nextReactions[emoji];
              } else {
                nextReactions[emoji] = nextUsers;
              }
              return { ...m, reactions: nextReactions };
            }),
          };
        })
      );
    },
    [profile.id]
  );

  const unsendChatMessage = useCallback(
    (threadId: string, messageId: string) => {
      setThreads((prev) =>
        prev.map((th) => {
          if (th.id !== threadId) return th;
          return {
            ...th,
            messages: th.messages.map((m) =>
              m.id === messageId && m.senderId === profile.id
                ? {
                    ...m,
                    unsent: true,
                    body: '',
                    gifLabel: undefined,
                    forwardedSessionId: undefined,
                    reactions: {},
                  }
                : m
            ),
          };
        })
      );
    },
    [profile.id]
  );

  const markThreadRead = useCallback(
    (threadId: string) => {
      setThreads((prev) =>
        prev.map((th) => {
          if (th.id !== threadId) return th;
          return {
            ...th,
            unreadCount: 0,
            messages: th.messages.map((m) =>
              m.readByUserIds.includes(profile.id)
                ? m
                : { ...m, readByUserIds: [...m.readByUserIds, profile.id] }
            ),
          };
        })
      );
    },
    [profile.id]
  );

  const upgradeDmToGroup = useCallback(
    (threadId: string, groupTitle: string, extraFriendIds: string[]): string => {
      const sourceThread = threads.find((th) => th.id === threadId);
      const baseIds = sourceThread?.participantIds ?? [profile.id];
      const mergedIds = Array.from(new Set([...baseIds, ...extraFriendIds]));
      const names = mergedIds.map((uid) => {
        if (uid === profile.id) return profile.displayName;
        return friends.find((f) => f.id === uid)?.displayName ?? 'Friend';
      });
      const title = groupTitle.trim() || names.join(', ');
      const newGroupId = `grp-${Date.now()}`;
      const newThreadId = `thr-${newGroupId}`;

      const newGroup: SubjectGroup = {
        id: newGroupId,
        slug: title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || newGroupId,
        nameEn: title,
        nameKo: title,
        descriptionEn: 'Upgraded private study group',
        descriptionKo: '업그레이드된 비공개 스터디 그룹',
        color: '#E2C564',
        isPrivate: true,
        activeStudyingCount: 1,
        memberCount: mergedIds.length,
        combinedStudySec: 0,
        weeklyLeaderboard: mergedIds.map((uid) => {
          if (uid === profile.id) {
            return {
              userId: profile.id,
              displayName: profile.displayName,
              username: profile.username,
              weeklySec: 0,
            };
          }
          const fr = friends.find((f) => f.id === uid);
          return {
            userId: uid,
            displayName: fr?.displayName ?? 'Friend',
            username: fr?.username ?? 'friend',
            weeklySec: 0,
          };
        }),
        blockedMemberIds: [],
        joined: true,
        messages: [],
      };
      setGroups((prev) => [newGroup, ...prev]);

      const nowIso = new Date().toISOString();
      const newThread: ChatThread = {
        id: newThreadId,
        isGroup: true,
        groupId: newGroupId,
        title,
        participantIds: mergedIds,
        participantNames: names,
        unreadCount: 0,
        lastMessageAt: nowIso,
        blockedUserIds: [],
        messages: [
          ...(sourceThread?.messages ?? []),
          {
            id: `msg-upg-${Date.now()}`,
            threadId: newThreadId,
            senderId: profile.id,
            senderName: profile.displayName,
            senderUsername: profile.username,
            body: `Upgraded this chat to private study group "${title}"`,
            createdAt: nowIso,
            readByUserIds: [profile.id],
            reactions: {},
          },
        ],
      };
      setThreads((prev) => [newThread, ...prev]);
      return newThreadId;
    },
    [friends, profile.displayName, profile.id, profile.username, threads]
  );

  const forwardSessionToThread = useCallback(
    (sessionId: string, threadId: string) => {
      const target = sessions.find((s) => s.id === sessionId);
      const label = target
        ? `${target.subjectNameEn} · ${Math.max(1, Math.round(target.durationSec / 60))}m`
        : 'Study timelapse';
      sendChatMessage(threadId, {
        body: `Forwarded a session (${label})`,
        forwardedSessionId: sessionId,
      });
    },
    [sendChatMessage, sessions]
  );

  const updateFocusSettings = useCallback((patch: Partial<FocusSettings>) => {
    setFocusSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const setLiveStudyingState = useCallback(
    (active: boolean, subject?: SubjectTag) => {
      setIsSessionActive(active);
      const ch = presenceChannelRef.current;
      if (!ch) return;
      if (active && focusSettings.broadcastLiveStatus && subject) {
        ch.track({
          userId: profile.id,
          username: profile.username,
          displayName: profile.displayName,
          subjectEn: subject.nameEn,
          subjectKo: subject.nameKo,
          subjectColor: subject.color,
          startedAt: new Date().toISOString(),
        }).catch(() => {});
      } else {
        ch.untrack().catch(() => {});
      }
    },
    [focusSettings.broadcastLiveStatus, profile]
  );

  const signInCloud = useCallback(async (email: string, password: string) => {
    if (!supabase) return { error: 'Supabase .env keys are not configured yet.' };
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return error ? { error: error.message } : {};
  }, []);

  const signUpCloud = useCallback(async (email: string, password: string, username: string) => {
    if (!supabase) return { error: 'Supabase .env keys are not configured yet.' };
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) return { error: error.message };
    if (data.user) {
      const cleanUser = username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '') || 'performer';
      await supabase.from('profiles').upsert({
        id: data.user.id,
        username: cleanUser,
        display_name: username.trim() || cleanUser,
      });
      setProfile((prev) => ({
        ...prev,
        id: data.user!.id,
        username: cleanUser,
        displayName: username.trim() || prev.displayName,
      }));
    }
    return {};
  }, []);

  const signOutCloud = useCallback(async () => {
    if (supabase) {
      await supabase.auth.signOut();
    }
    setCloudUserEmail(null);
  }, []);

  const mySessions = useMemo(
    () =>
      sessions
        .filter((s) => s.userId === profile.id && !s.isDraft)
        .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()),
    [sessions, profile.id]
  );

  const draftSessions = useMemo(
    () =>
      sessions
        .filter((s) => s.userId === profile.id && Boolean(s.isDraft))
        .sort((a, b) => new Date(b.endedAt).getTime() - new Date(a.endedAt).getTime()),
    [sessions, profile.id]
  );

  const feedSessions = useMemo(() => {
    const friendSet = new Set(
      friends.filter((f) => f.isFriend && !f.muted).map((f) => f.id)
    );
    const mutedSet = new Set(friends.filter((f) => f.muted).map((f) => f.id));
    const joinedGroupIds = new Set(groups.filter((g) => g.joined).map((g) => g.id));

    return sessions
      .filter((s) => {
        if (s.isDraft) return false;
        if (mutedSet.has(s.userId)) return false;
        if (s.userId === profile.id) {
          return s.visibility !== 'private';
        }
        if (s.visibility === 'public') return true;
        if (s.visibility === 'friends' && friendSet.has(s.userId)) return true;
        if (s.visibility === 'group' && s.groupId && joinedGroupIds.has(s.groupId)) return true;
        return false;
      })
      .sort((a, b) => new Date(b.endedAt).getTime() - new Date(a.endedAt).getTime());
  }, [sessions, friends, groups, profile.id]);

  const unreadNudgeCount = useMemo(() => nudges.filter((n) => !n.read).length, [nudges]);

  const unreadChatCount = useMemo(
    () => threads.reduce((acc, th) => acc + th.unreadCount, 0),
    [threads]
  );

  const value = useMemo<PerformContextValue>(
    () => ({
      hydrated,
      language,
      setLanguage,
      toggleLanguage,
      t,
      weekdays,
      profile,
      updateProfile,
      toggleFavoriteTrack,
      zenMode,
      toggleZenMode,
      subjects,
      addSubjectTag,
      sessions,
      mySessions,
      draftSessions,
      feedSessions,
      addSession,
      saveOrUpdateSession,
      updateSessionVisibility,
      deleteSession,
      toggleKudos,
      addComment,
      friends,
      toggleFriend,
      toggleFriendMute,
      toggleFriendLiveAlert,
      nudges,
      unreadNudgeCount,
      sendNudge,
      markAllNudgesRead,
      groups,
      toggleJoinGroup,
      createStudyGroup,
      sendGroupMessage,
      toggleBlockGroupMember,
      threads,
      unreadChatCount,
      sendChatMessage,
      toggleMessageReaction,
      unsendChatMessage,
      markThreadRead,
      upgradeDmToGroup,
      forwardSessionToThread,
      focusSettings,
      updateFocusSettings,
      isSessionActive,
      setLiveStudyingState,
      isBlackout,
      setIsBlackout,
      cloudConnected: isSupabaseConfigured,
      cloudUserEmail,
      signInCloud,
      signUpCloud,
      signOutCloud,
    }),
    [
      hydrated,
      language,
      setLanguage,
      toggleLanguage,
      t,
      weekdays,
      profile,
      updateProfile,
      toggleFavoriteTrack,
      zenMode,
      toggleZenMode,
      subjects,
      addSubjectTag,
      sessions,
      mySessions,
      draftSessions,
      feedSessions,
      addSession,
      saveOrUpdateSession,
      updateSessionVisibility,
      deleteSession,
      toggleKudos,
      addComment,
      friends,
      toggleFriend,
      toggleFriendMute,
      toggleFriendLiveAlert,
      nudges,
      unreadNudgeCount,
      sendNudge,
      markAllNudgesRead,
      groups,
      toggleJoinGroup,
      createStudyGroup,
      sendGroupMessage,
      toggleBlockGroupMember,
      threads,
      unreadChatCount,
      sendChatMessage,
      toggleMessageReaction,
      unsendChatMessage,
      markThreadRead,
      upgradeDmToGroup,
      forwardSessionToThread,
      focusSettings,
      updateFocusSettings,
      isSessionActive,
      setLiveStudyingState,
      isBlackout,
      cloudUserEmail,
      signInCloud,
      signUpCloud,
      signOutCloud,
    ]
  );

  return <PerformContext.Provider value={value}>{children}</PerformContext.Provider>;
};

export function usePerform(): PerformContextValue {
  const ctx = useContext(PerformContext);
  if (!ctx) {
    throw new Error('usePerform must be used inside PerformProvider');
  }
  return ctx;
}
