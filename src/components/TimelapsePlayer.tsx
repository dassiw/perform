import { Feather, Ionicons } from '@expo/vector-icons';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { BlurView } from 'expo-blur';
import React, { useEffect, useMemo, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Polyline } from 'react-native-svg';
import { usePerform } from '../context/PerformContext';
import { COLORS, FONTS } from '../theme/colors';
import { MusicTrackAttachment, SessionEdits } from '../types';
import { formatClock, formatDurationEditorial, formatTimeRange } from '../utils/format';

interface TimelapsePlayerProps {
  frameUris: string[];
  cameraOff?: boolean;
  durationSec: number;
  subjectLabel: string;
  subjectColor: string;
  startedAt?: string;
  endedAt?: string;
  edits?: SessionEdits;
  autoPlay?: boolean;
  aspectRatio?: number;
  compact?: boolean;
}

const MusicSnippetBadge: React.FC<{ music: MusicTrackAttachment }> = ({ music }) => {
  const player = useAudioPlayer({ uri: music.audioUrl });
  const status = useAudioPlayerStatus(player);

  const handleToggle = async () => {
    try {
      if (status.playing) {
        player.pause();
      } else {
        if (music.snippetStartSec > 0 && player.currentTime < music.snippetStartSec) {
          await player.seekTo(music.snippetStartSec);
        }
        player.play();
      }
    } catch {
      // Audio playback gracefully ignored if network/codec unavailable
    }
  };

  return (
    <Pressable
      onPress={(e) => {
        e.stopPropagation();
        handleToggle();
      }}
      style={styles.musicBadge}
    >
      <Ionicons
        name={status.playing ? 'pause-circle' : 'musical-notes'}
        size={13}
        color={COLORS.gold}
      />
      <Text numberOfLines={1} style={styles.musicBadgeText}>
        {music.title} · {music.artist}
      </Text>
    </Pressable>
  );
};

export const TimelapsePlayer: React.FC<TimelapsePlayerProps> = ({
  frameUris,
  cameraOff = false,
  durationSec,
  subjectLabel,
  subjectColor,
  startedAt,
  endedAt,
  edits,
  autoPlay = true,
  aspectRatio = 4 / 3,
  compact = false,
}) => {
  const { language, t } = usePerform();
  const [playing, setPlaying] = useState(autoPlay);
  const [frameIndex, setFrameIndex] = useState(0);
  const [fastSpeed, setFastSpeed] = useState(false);

  const trimmedFrames = useMemo(() => {
    if (frameUris.length === 0) return [];
    if (!edits) return frameUris;
    const start = Math.max(0, Math.min(edits.trimStartIdx, frameUris.length - 1));
    const rawEnd = edits.trimEndIdx < 0 ? frameUris.length - 1 : edits.trimEndIdx;
    const end = Math.max(start, Math.min(rawEnd, frameUris.length - 1));
    return frameUris.slice(start, end + 1);
  }, [frameUris, edits]);

  const hasFrames = !cameraOff && trimmedFrames.length > 0;
  const speedMult = edits?.speedMultiplier ?? (fastSpeed ? 2 : 1);

  useEffect(() => {
    if (!playing || !hasFrames || trimmedFrames.length <= 1) return;
    // Condense multi-frame sessions into ~10s timelapse playback, scaled by speedMultiplier
    const baseMs =
      trimmedFrames.length >= 12
        ? Math.min(450, Math.max(45, Math.round(10000 / trimmedFrames.length)))
        : 550;
    const intervalMs = Math.max(35, Math.round(baseMs / speedMult));

    const timer = setInterval(() => {
      setFrameIndex((prev) => (prev + 1) % trimmedFrames.length);
    }, intervalMs);

    return () => clearInterval(timer);
  }, [playing, hasFrames, trimmedFrames.length, speedMult]);

  const safeIndex = trimmedFrames.length > 0 ? frameIndex % trimmedFrames.length : 0;
  const currentUri = trimmedFrames[safeIndex] ?? trimmedFrames[0];
  const progress = trimmedFrames.length > 1 ? (safeIndex + 1) / trimmedFrames.length : 1;

  const statOverlay = edits?.statOverlay ?? 'none';
  const durationText = formatDurationEditorial(durationSec, language);
  const dateText =
    startedAt && endedAt ? formatTimeRange(startedAt, endedAt, language) : '';

  const renderOverlays = () => {
    if (compact) return null;
    return (
      <>
        {/* Privacy Blur Regions */}
        {edits?.blurRegions.map((region) => (
          <BlurView
            key={region.id}
            intensity={region.intensity}
            tint="dark"
            style={[
              styles.blurBox,
              {
                left: `${region.xPct}%`,
                top: `${region.yPct}%`,
                width: `${region.widthPct}%`,
                height: `${region.heightPct}%`,
              },
            ]}
          />
        ))}

        {/* Drawing Markup Strokes */}
        {edits && edits.drawingStrokes.length > 0 && (
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
              {edits.drawingStrokes.map((stroke) => (
                <Polyline
                  key={stroke.id}
                  points={stroke.points}
                  fill="none"
                  stroke={stroke.color}
                  strokeWidth={stroke.width}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}
            </Svg>
          </View>
        )}

        {/* Placed Stickers */}
        {edits?.stickers.map((stk) => (
          <View
            key={stk.id}
            pointerEvents="none"
            style={[
              styles.stickerBadge,
              {
                left: `${stk.xPct}%`,
                top: `${stk.yPct}%`,
                transform: [{ translateX: -28 }, { translateY: -16 }, { scale: stk.scale }],
              },
            ]}
          >
            <Text style={styles.stickerEmoji}>{stk.emoji}</Text>
            {stk.label ? <Text style={styles.stickerText}>{stk.label}</Text> : null}
          </View>
        ))}

        {/* Stat Telemetry Overlay Presets */}
        {statOverlay !== 'none' && (
          <View pointerEvents="none" style={styles.statOverlayCard}>
            {(statOverlay === 'classic' ||
              statOverlay === 'tag_duration' ||
              statOverlay === 'tag_only') && (
              <View style={styles.overlayTagRow}>
                <View style={[styles.dot, { backgroundColor: subjectColor }]} />
                <Text style={[styles.overlayTagText, { color: subjectColor }]}>
                  {subjectLabel}
                </Text>
              </View>
            )}

            {(statOverlay === 'classic' ||
              statOverlay === 'tag_duration' ||
              statOverlay === 'duration_date' ||
              statOverlay === 'duration_only') && (
              <Text style={styles.overlayDurationText}>{durationText}</Text>
            )}

            {(statOverlay === 'classic' || statOverlay === 'duration_date') &&
              dateText !== '' && <Text style={styles.overlayDateText}>{dateText}</Text>}
          </View>
        )}

        {/* Attached Music Snippet Pill */}
        {edits?.music && <MusicSnippetBadge music={edits.music} />}
      </>
    );
  };

  if (!hasFrames) {
    return (
      <View style={[styles.container, { aspectRatio }, styles.cameraOffContainer]}>
        <View style={[styles.cameraOffOrb, { borderColor: subjectColor }]}>
          <Ionicons name="videocam-off-outline" size={compact ? 20 : 28} color={subjectColor} />
          {!compact && (
            <Text style={styles.cameraOffClock}>{formatClock(durationSec, true)}</Text>
          )}
        </View>
        {!compact && (
          <View style={styles.cameraOffTagRow}>
            <View style={[styles.dot, { backgroundColor: subjectColor }]} />
            <Text style={styles.cameraOffLabel}>
              {t('cameraOffSession')} · {subjectLabel}
            </Text>
          </View>
        )}
        {renderOverlays()}
      </View>
    );
  }

  const rotation = edits?.rotationDeg ?? 0;

  return (
    <Pressable
      onPress={() => setPlaying((p) => !p)}
      style={[styles.container, { aspectRatio }]}
    >
      <Image
        source={{ uri: currentUri }}
        style={[
          styles.image,
          rotation !== 0 ? { transform: [{ rotate: `${rotation}deg` }] } : undefined,
        ]}
        resizeMode="cover"
      />

      {renderOverlays()}

      {!compact && (
        <>
          <View style={styles.topOverlay}>
            <View style={styles.timelapseBadge}>
              <View style={[styles.liveDot, { backgroundColor: COLORS.gold }]} />
              <Text style={styles.timelapseBadgeText}>
                TIMELAPSE · {trimmedFrames.length}f · {speedMult}×
              </Text>
            </View>

            {trimmedFrames.length > 1 && !edits && (
              <Pressable
                onPress={(e) => {
                  e.stopPropagation();
                  setFastSpeed((s) => !s);
                }}
                style={styles.speedPill}
              >
                <Text style={styles.speedText}>{fastSpeed ? '2×' : '1×'}</Text>
              </Pressable>
            )}
          </View>

          {!playing && (
            <View style={styles.centerPlayBadge}>
              <Feather name="play" size={24} color={COLORS.cream} />
            </View>
          )}

          {trimmedFrames.length > 1 && (
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${Math.round(progress * 100)}%` }]} />
            </View>
          )}
        </>
      )}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    backgroundColor: '#111110',
    overflow: 'hidden',
    position: 'relative',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  blurBox: {
    position: 'absolute',
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  stickerBadge: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(12, 12, 10, 0.78)',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(226, 197, 100, 0.5)',
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  stickerEmoji: {
    fontSize: 14,
  },
  stickerText: {
    color: COLORS.cream,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  statOverlayCard: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    backgroundColor: 'rgba(10, 10, 8, 0.74)',
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  overlayTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  overlayTagText: {
    fontSize: 11,
    fontWeight: '700',
  },
  overlayDurationText: {
    color: '#FFFFFF',
    fontFamily: FONTS.serif,
    fontSize: 18,
    marginTop: 1,
  },
  overlayDateText: {
    color: COLORS.textSecondary,
    fontFamily: FONTS.mono,
    fontSize: 9.5,
    marginTop: 1,
  },
  musicBadge: {
    position: 'absolute',
    bottom: 12,
    right: 12,
    maxWidth: '52%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(12, 12, 10, 0.82)',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(226, 197, 100, 0.4)',
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  musicBadgeText: {
    color: COLORS.cream,
    fontSize: 10.5,
    fontWeight: '600',
    flexShrink: 1,
  },
  cameraOffContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0E0E0C',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: COLORS.borderSubtle,
    gap: 12,
  },
  cameraOffOrb: {
    paddingHorizontal: 24,
    paddingVertical: 18,
    borderRadius: 999,
    borderWidth: 1.5,
    backgroundColor: 'rgba(255,255,255,0.02)',
    alignItems: 'center',
    gap: 6,
  },
  cameraOffClock: {
    color: COLORS.textPrimary,
    fontFamily: FONTS.mono,
    fontSize: 20,
    fontWeight: '700',
  },
  cameraOffTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  cameraOffLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
  },
  topOverlay: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  timelapseBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(12, 12, 10, 0.68)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  timelapseBadgeText: {
    color: COLORS.textPrimary,
    fontSize: 10,
    fontFamily: FONTS.mono,
    fontWeight: '600',
    letterSpacing: 0.6,
  },
  speedPill: {
    backgroundColor: 'rgba(12, 12, 10, 0.72)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  speedText: {
    color: COLORS.gold,
    fontSize: 11,
    fontWeight: '700',
  },
  centerPlayBadge: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    marginLeft: -26,
    marginTop: -26,
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: 'rgba(12,12,10,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressTrack: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 2.5,
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  progressFill: {
    height: '100%',
    backgroundColor: COLORS.gold,
  },
});
