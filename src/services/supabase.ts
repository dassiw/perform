import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';
import { StudySession } from '../types';

const rawUrl = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() ?? '';
const rawKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? '';

export const isSupabaseConfigured =
  Boolean(rawUrl && rawKey) &&
  rawUrl.startsWith('https://') &&
  !rawUrl.includes('your-project-ref.supabase.co') &&
  rawKey !== 'your-anon-public-key';

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(rawUrl, rawKey, {
      auth: {
        storage: AsyncStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: Platform.OS === 'web',
      },
    })
  : null;

/**
 * Uploads captured local JPEG frames to Supabase Storage `timelapses` bucket
 * so sessions stay in cloud storage instead of cluttering the phone's Camera Roll.
 */
export async function uploadTimelapseFramesToCloud(
  userId: string,
  sessionId: string,
  localFrameUris: string[]
): Promise<string[]> {
  if (!supabase || localFrameUris.length === 0) {
    return localFrameUris;
  }

  const uploadedUrls: string[] = [];
  // Cap cloud upload sample to max 60 evenly spaced frames for fast mobile sync
  const step = Math.max(1, Math.ceil(localFrameUris.length / 60));
  const sampled = localFrameUris.filter((_, idx) => idx % step === 0);

  for (let i = 0; i < sampled.length; i++) {
    const uri = sampled[i];
    if (uri.startsWith('http://') || uri.startsWith('https://')) {
      uploadedUrls.push(uri);
      continue;
    }
    try {
      const response = await fetch(uri);
      const arrayBuffer = await response.arrayBuffer();
      const objectPath = `${userId}/${sessionId}/frame_${String(i).padStart(4, '0')}.jpg`;
      const { error } = await supabase.storage
        .from('timelapses')
        .upload(objectPath, arrayBuffer, {
          contentType: 'image/jpeg',
          upsert: true,
        });
      if (!error) {
        const { data } = supabase.storage.from('timelapses').getPublicUrl(objectPath);
        uploadedUrls.push(data.publicUrl);
      } else {
        uploadedUrls.push(uri);
      }
    } catch {
      uploadedUrls.push(uri);
    }
  }

  return uploadedUrls;
}

/**
 * Persists a finished study session row to Supabase Postgres `study_sessions`.
 */
export async function syncSessionToSupabase(session: StudySession): Promise<boolean> {
  if (!supabase) return false;
  try {
    const { data: authData } = await supabase.auth.getUser();
    if (!authData?.user) return false;

    const cloudFrames = await uploadTimelapseFramesToCloud(
      authData.user.id,
      session.id,
      session.frameUris
    );

    const { error } = await supabase.from('study_sessions').upsert({
      id: session.id,
      user_id: authData.user.id,
      subject_id: session.subjectId,
      subject_name_en: session.subjectNameEn,
      subject_name_ko: session.subjectNameKo,
      subject_color: session.subjectColor,
      note: session.note,
      timer_mode: session.timerMode,
      goal_duration_sec: session.goalDurationSec ?? null,
      duration_sec: session.durationSec,
      started_at: session.startedAt,
      ended_at: session.endedAt,
      camera_off: session.cameraOff,
      pause_count: session.pauseCount,
      outcome: session.outcome ?? null,
      visibility: session.visibility,
      group_id: session.groupId ?? null,
      is_draft: Boolean(session.isDraft),
      tagged_friend_ids: session.taggedFriendIds ?? [],
      edits: session.edits ?? {},
      caption: session.caption,
      frame_urls: cloudFrames,
      thumbnail_url: cloudFrames[0] ?? null,
    });

    return !error;
  } catch {
    return false;
  }
}

export interface LivePresencePayload {
  userId: string;
  username: string;
  displayName: string;
  subjectEn: string;
  subjectKo: string;
  subjectColor: string;
  startedAt: string;
}

/**
 * Subscribes to Supabase Realtime Presence channel for live studying status.
 */
export function subscribeLiveStudyPresence(
  onSync: (activePeers: LivePresencePayload[]) => void
): RealtimeChannel | null {
  if (!supabase) return null;

  const channel = supabase.channel('perform:live_study', {
    config: { presence: { key: 'studying' } },
  });

  channel
    .on('presence', { event: 'sync' }, () => {
      const state = channel.presenceState<LivePresencePayload>();
      const peers: LivePresencePayload[] = [];
      Object.values(state).forEach((entries) => {
        entries.forEach((entry) => {
          if (entry && entry.userId) {
            peers.push(entry);
          }
        });
      });
      onSync(peers);
    })
    .subscribe();

  return channel;
}
