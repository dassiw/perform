import { Feather, Ionicons } from '@expo/vector-icons';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import React, { useRef, useState } from 'react';
import {
  Alert,
  GestureResponderEvent,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { usePerform } from '../context/PerformContext';
import {
  CATALOG_MUSIC_TRACKS,
  DEFAULT_EDITS,
  STICKER_CATALOG,
} from '../data/seedData';
import { COLORS, FONTS } from '../theme/colors';
import {
  BlurRegion,
  DrawingStroke,
  MusicTrack,
  PlacedSticker,
  SessionEdits,
  SessionOutcome,
  SessionVisibility,
  StatOverlayPreset,
  StudySession,
  SubjectTag,
} from '../types';
import { formatDurationEditorial } from '../utils/format';
import { TimelapsePlayer } from './TimelapsePlayer';

interface TimelapseEditorModalProps {
  session: StudySession | null;
  visible: boolean;
  onClose: () => void;
  onSaved: (finalSession: StudySession, action: 'draft' | 'private' | 'post') => void;
  onOpenShareSticker: (sessionWithEdits: StudySession) => void;
}

type EditorTab = 'video' | 'blur_draw' | 'music' | 'stickers' | 'stats';

const DRAW_COLORS = ['#E2C564', '#FFFFFF', '#E26A63', '#8CB369', '#5AA4CF'];

let editorUidSeq = 0;
function nextEditorId(prefix: string): string {
  editorUidSeq += 1;
  return `${prefix}-${Date.now()}-${editorUidSeq}`;
}

const MusicPreviewRow: React.FC<{
  track: MusicTrack;
  selected: boolean;
  isFavorite: boolean;
  onSelect: () => void;
  onToggleFavorite: () => void;
}> = ({ track, selected, isFavorite, onSelect, onToggleFavorite }) => {
  const player = useAudioPlayer({ uri: track.audioUrl });
  const status = useAudioPlayerStatus(player);

  return (
    <Pressable onPress={onSelect} style={[styles.trackRow, selected && styles.trackRowSelected]}>
      <Pressable
        onPress={(e) => {
          e.stopPropagation();
          try {
            if (status.playing) {
              player.pause();
            } else {
              player.play();
            }
          } catch {
            // Audio preview unavailable offline
          }
        }}
        style={styles.trackPlayBtn}
      >
        <Ionicons
          name={status.playing ? 'pause' : 'play'}
          size={14}
          color={selected ? COLORS.textOnGold : COLORS.cream}
        />
      </Pressable>
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={styles.trackTitle}>
          {track.title}
        </Text>
        <Text numberOfLines={1} style={styles.trackArtist}>
          {track.artist}
        </Text>
      </View>
      <Pressable
        onPress={(e) => {
          e.stopPropagation();
          onToggleFavorite();
        }}
        style={{ padding: 6 }}
      >
        <Ionicons
          name={isFavorite ? 'star' : 'star-outline'}
          size={17}
          color={isFavorite ? COLORS.gold : COLORS.textMuted}
        />
      </Pressable>
    </Pressable>
  );
};

const EditorBody: React.FC<{
  session: StudySession;
  onClose: () => void;
  onSaved: (finalSession: StudySession, action: 'draft' | 'private' | 'post') => void;
  onOpenShareSticker: (sessionWithEdits: StudySession) => void;
}> = ({ session, onClose, onSaved, onOpenShareSticker }) => {
  const {
    language,
    t,
    profile,
    subjects,
    addSubjectTag,
    friends,
    groups,
    toggleFavoriteTrack,
  } = usePerform();

  const initialAudience = session.isDraft
    ? { visibility: session.visibility, groupId: session.groupId }
    : profile.lastUsedAudience ?? { visibility: 'private' as SessionVisibility };

  const [editorTab, setEditorTab] = useState<EditorTab>('video');
  const [edits, setEdits] = useState<SessionEdits>(() => ({
    ...DEFAULT_EDITS,
    ...(session.edits ?? {}),
    trimEndIdx:
      session.edits?.trimEndIdx !== undefined && session.edits.trimEndIdx >= 0
        ? session.edits.trimEndIdx
        : Math.max(0, session.frameUris.length - 1),
  }));

  const [selectedSubject, setSelectedSubject] = useState<SubjectTag>(
    () =>
      subjects.find((s) => s.id === session.subjectId) ?? {
        id: session.subjectId,
        nameEn: session.subjectNameEn,
        nameKo: session.subjectNameKo,
        color: session.subjectColor,
      }
  );
  const [newTagInput, setNewTagInput] = useState('');
  const [showInlineTagAdd, setShowInlineTagAdd] = useState(false);

  const [visibility, setVisibility] = useState<SessionVisibility>(initialAudience.visibility);
  const [selectedGroupId, setSelectedGroupId] = useState<string | undefined>(
    initialAudience.groupId ?? groups.find((g) => g.joined)?.id
  );
  const [taggedFriendIds, setTaggedFriendIds] = useState<string[]>(
    session.taggedFriendIds ?? []
  );
  const [outcome, setOutcome] = useState<SessionOutcome>(session.outcome ?? 'completed');
  const [intentionNote, setIntentionNote] = useState(session.note ?? '');
  const [caption, setCaption] = useState(session.caption ?? '');

  // Interactive Canvas State (Blur & Draw & Stickers)
  const [subTool, setSubTool] = useState<'draw' | 'blur'>('blur');
  const [drawColor, setDrawColor] = useState(DRAW_COLORS[0]);
  const [activeBlurId, setActiveBlurId] = useState<string | null>(null);
  const [activeStickerId, setActiveStickerId] = useState<string | null>(null);
  const [musicFilter, setMusicFilter] = useState<'trending' | 'recommended' | 'favorites'>(
    'trending'
  );

  const canvasBoxRef = useRef({ width: 320, height: 200 });
  const activeStrokePointsRef = useRef<string[]>([]);
  const activeStrokeIdRef = useRef<string | null>(null);

  const buildCurrentSession = (
    nextVisibility: SessionVisibility,
    isDraft: boolean
  ): StudySession => ({
    ...session,
    subjectId: selectedSubject.id,
    subjectNameEn: selectedSubject.nameEn,
    subjectNameKo: selectedSubject.nameKo,
    subjectColor: selectedSubject.color,
    note: intentionNote.trim(),
    outcome,
    edits,
    visibility: nextVisibility,
    groupId: nextVisibility === 'group' ? selectedGroupId : undefined,
    isDraft,
    taggedFriendIds,
    caption: caption.trim(),
  });

  // Direct touch responder handlers when editorTab === 'blur_draw' && subTool === 'draw'
  const handleDrawGrant = (evt: GestureResponderEvent) => {
    const { locationX, locationY } = evt.nativeEvent;
    const { width, height } = canvasBoxRef.current;
    const x = Math.max(0, Math.min(100, (locationX / Math.max(1, width)) * 100));
    const y = Math.max(0, Math.min(100, (locationY / Math.max(1, height)) * 100));
    const strokeId = nextEditorId('strk');
    activeStrokeIdRef.current = strokeId;
    const pt = `${x.toFixed(1)},${y.toFixed(1)}`;
    activeStrokePointsRef.current = [pt];
    const newStroke: DrawingStroke = {
      id: strokeId,
      color: drawColor,
      width: 1.8,
      points: pt,
    };
    setEdits((prev) => ({
      ...prev,
      drawingStrokes: [...prev.drawingStrokes, newStroke],
    }));
  };

  const handleDrawMove = (evt: GestureResponderEvent) => {
    const strokeId = activeStrokeIdRef.current;
    if (!strokeId) return;
    const { locationX, locationY } = evt.nativeEvent;
    const { width, height } = canvasBoxRef.current;
    const x = Math.max(0, Math.min(100, (locationX / Math.max(1, width)) * 100));
    const y = Math.max(0, Math.min(100, (locationY / Math.max(1, height)) * 100));
    const pt = `${x.toFixed(1)},${y.toFixed(1)}`;
    activeStrokePointsRef.current.push(pt);
    const joined = activeStrokePointsRef.current.join(' ');
    setEdits((prev) => ({
      ...prev,
      drawingStrokes: prev.drawingStrokes.map((s) =>
        s.id === strokeId ? { ...s, points: joined } : s
      ),
    }));
  };

  const handleDrawRelease = () => {
    activeStrokeIdRef.current = null;
    activeStrokePointsRef.current = [];
  };

  const handleCanvasTapPosition = (evt: { nativeEvent: { locationX: number; locationY: number } }) => {
    const { width, height } = canvasBoxRef.current;
    const xPct = Math.round(Math.max(8, Math.min(88, (evt.nativeEvent.locationX / Math.max(1, width)) * 100)));
    const yPct = Math.round(Math.max(8, Math.min(88, (evt.nativeEvent.locationY / Math.max(1, height)) * 100)));

    if (editorTab === 'blur_draw' && subTool === 'blur' && activeBlurId) {
      setEdits((prev) => ({
        ...prev,
        blurRegions: prev.blurRegions.map((b) =>
          b.id === activeBlurId
            ? {
                ...b,
                xPct: Math.max(0, Math.min(100 - b.widthPct, xPct - b.widthPct / 2)),
                yPct: Math.max(0, Math.min(100 - b.heightPct, yPct - b.heightPct / 2)),
              }
            : b
        ),
      }));
    } else if (editorTab === 'stickers' && activeStickerId) {
      setEdits((prev) => ({
        ...prev,
        stickers: prev.stickers.map((s) =>
          s.id === activeStickerId ? { ...s, xPct, yPct } : s
        ),
      }));
    }
  };

  const addBlurRegion = () => {
    const newRegion: BlurRegion = {
      id: nextEditorId('blur'),
      xPct: 28,
      yPct: 30,
      widthPct: 42,
      heightPct: 26,
      intensity: 65,
    };
    setEdits((prev) => ({ ...prev, blurRegions: [...prev.blurRegions, newRegion] }));
    setActiveBlurId(newRegion.id);
  };

  const addSticker = (emoji: string, label: string) => {
    const count = edits.stickers.length;
    const stk: PlacedSticker = {
      id: nextEditorId('stk'),
      emoji,
      label,
      xPct: 25 + ((count * 17) % 52),
      yPct: 24 + ((count * 14) % 50),
      scale: 1,
    };
    setEdits((prev) => ({ ...prev, stickers: [...prev.stickers, stk] }));
    setActiveStickerId(stk.id);
  };

  const handleDownloadLocally = async () => {
    try {
      const targetUri = session.frameUris[0];
      if (!targetUri) {
        Alert.alert('Perform', t('downloadedSuccess'));
        return;
      }
      if (Platform.OS !== 'web' && targetUri.startsWith('file://')) {
        const exportDir = new Directory(Paths.document, 'exports');
        exportDir.create({ intermediates: true, idempotent: true });
        const outFile = new File(exportDir, `perform_${session.id}.jpg`);
        const src = new File(targetUri);
        await src.copy(outFile);
        const canShare = await Sharing.isAvailableAsync();
        if (canShare) {
          await Sharing.shareAsync(outFile.uri);
          return;
        }
      }
      Alert.alert('Perform', t('downloadedSuccess'));
    } catch {
      Alert.alert('Perform', t('downloadedSuccess'));
    }
  };

  const frameCount = session.frameUris.length;
  const maxFrameIdx = Math.max(0, frameCount - 1);
  const favIds = profile.favoriteTrackIds ?? [];
  const displayedTracks = CATALOG_MUSIC_TRACKS.filter((tr) => {
    if (musicFilter === 'favorites') return favIds.includes(tr.id);
    return tr.category === musicFilter;
  });

  const joinedGroups = groups.filter((g) => g.joined);
  const statPresets: { key: StatOverlayPreset; label: string }[] = [
    { key: 'classic', label: t('overlayClassic') },
    { key: 'tag_duration', label: t('overlayTagDuration') },
    { key: 'duration_date', label: t('overlayDurationDate') },
    { key: 'duration_only', label: t('overlayDurationOnly') },
    { key: 'tag_only', label: t('overlayTagOnly') },
    { key: 'none', label: t('overlayNone') },
  ];

  const subjectLabel = language === 'ko' ? selectedSubject.nameKo : selectedSubject.nameEn;

  return (
    <View style={styles.sheet}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{t('sessionCompleteTitle')}</Text>
          <Text style={styles.subtitle}>{t('savedToCloudNote')}</Text>
        </View>
        <Pressable onPress={onClose} style={styles.closeBtn}>
          <Feather name="x" size={18} color={COLORS.textPrimary} />
        </Pressable>
      </View>

      <ScrollView showsVerticalScrollIndicator={false}>
        {/* Interactive Timelapse Preview Canvas */}
        <View
          style={styles.previewWrap}
          onLayout={(e) => {
            canvasBoxRef.current = {
              width: e.nativeEvent.layout.width,
              height: e.nativeEvent.layout.height,
            };
          }}
        >
          <TimelapsePlayer
            frameUris={session.frameUris}
            cameraOff={session.cameraOff}
            durationSec={session.durationSec}
            subjectLabel={subjectLabel}
            subjectColor={selectedSubject.color}
            startedAt={session.startedAt}
            endedAt={session.endedAt}
            edits={edits}
            aspectRatio={16 / 10}
          />

          {/* Interactive Gesture / Placement Overlay when Drawing, Blurring, or Placing Stickers */}
          {(editorTab === 'blur_draw' || editorTab === 'stickers') && (
            <View
              style={StyleSheet.absoluteFill}
              onStartShouldSetResponder={() => editorTab === 'blur_draw' && subTool === 'draw'}
              onMoveShouldSetResponder={() => editorTab === 'blur_draw' && subTool === 'draw'}
              onResponderGrant={handleDrawGrant}
              onResponderMove={handleDrawMove}
              onResponderRelease={handleDrawRelease}
            >
              {(editorTab !== 'blur_draw' || subTool === 'blur') && (
                <Pressable style={StyleSheet.absoluteFill} onPress={handleCanvasTapPosition} />
              )}
            </View>
          )}
        </View>

        {/* Quick Export & Download Row */}
        <View style={styles.quickActionRow}>
          <Text style={styles.durationHero}>
            {formatDurationEditorial(session.durationSec, language)}
          </Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable onPress={handleDownloadLocally} style={styles.outlineMiniBtn}>
              <Feather name="download" size={13} color={COLORS.cream} />
              <Text style={styles.outlineMiniText}>{t('downloadLocalBtn')}</Text>
            </Pressable>
            <Pressable
              onPress={() => onOpenShareSticker(buildCurrentSession(visibility, false))}
              style={styles.goldOutlineMiniBtn}
            >
              <Feather name="share" size={13} color={COLORS.gold} />
              <Text style={styles.goldOutlineMiniText}>{t('exportStickerBtn')}</Text>
            </Pressable>
          </View>
        </View>

        {/* 5 Editor Tabs */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.editorTabsRow}
        >
          {(
            [
              { key: 'video', label: t('tabVideo'), icon: 'film' },
              { key: 'blur_draw', label: t('tabBlurDraw'), icon: 'eye-off' },
              { key: 'music', label: t('tabMusic'), icon: 'music' },
              { key: 'stickers', label: t('tabStickers'), icon: 'smile' },
              { key: 'stats', label: t('tabStats'), icon: 'bar-chart-2' },
            ] as const
          ).map((tb) => {
            const active = editorTab === tb.key;
            return (
              <Pressable
                key={tb.key}
                onPress={() => setEditorTab(tb.key)}
                style={[styles.editorTabPill, active && styles.editorTabPillActive]}
              >
                <Feather
                  name={tb.icon}
                  size={13}
                  color={active ? COLORS.textOnCream : COLORS.textSecondary}
                />
                <Text style={[styles.editorTabText, active && styles.editorTabTextActive]}>
                  {tb.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Active Editor Tab Panel */}
        <View style={styles.editorPanel}>
          {editorTab === 'video' && (
            <>
              <Text style={styles.panelLabel}>{t('playbackSpeedLabel')}</Text>
              <View style={styles.chipsRow}>
                {([0.5, 1, 2, 4] as const).map((sp) => (
                  <Pressable
                    key={sp}
                    onPress={() => setEdits((p) => ({ ...p, speedMultiplier: sp }))}
                    style={[
                      styles.smallChip,
                      edits.speedMultiplier === sp && styles.smallChipActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.smallChipText,
                        edits.speedMultiplier === sp && styles.smallChipTextActive,
                      ]}
                    >
                      {sp}×
                    </Text>
                  </Pressable>
                ))}
              </View>

              <View style={styles.splitRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.panelLabel}>{t('rotateLabel')}</Text>
                  <Pressable
                    onPress={() =>
                      setEdits((p) => ({
                        ...p,
                        rotationDeg: ((p.rotationDeg + 90) % 360) as 0 | 90 | 180 | 270,
                      }))
                    }
                    style={styles.smallChip}
                  >
                    <Text style={styles.smallChipText}>↻ {edits.rotationDeg}°</Text>
                  </Pressable>
                </View>

                {frameCount > 2 && (
                  <View style={{ flex: 1.5 }}>
                    <Text style={styles.panelLabel}>
                      {t('trimLabel')}: {edits.trimStartIdx + 1}–
                      {(edits.trimEndIdx < 0 ? maxFrameIdx : edits.trimEndIdx) + 1}/{frameCount}
                    </Text>
                    <View style={styles.chipsRow}>
                      <Pressable
                        onPress={() =>
                          setEdits((p) => ({
                            ...p,
                            trimStartIdx: Math.min(
                              maxFrameIdx - 1,
                              (p.trimStartIdx + 1) % Math.max(1, maxFrameIdx)
                            ),
                          }))
                        }
                        style={styles.smallChip}
                      >
                        <Text style={styles.smallChipText}>Start +1</Text>
                      </Pressable>
                      <Pressable
                        onPress={() =>
                          setEdits((p) => ({
                            ...p,
                            trimEndIdx:
                              p.trimEndIdx <= p.trimStartIdx + 1
                                ? maxFrameIdx
                                : p.trimEndIdx - 1,
                          }))
                        }
                        style={styles.smallChip}
                      >
                        <Text style={styles.smallChipText}>End -1</Text>
                      </Pressable>
                    </View>
                  </View>
                )}
              </View>
            </>
          )}

          {editorTab === 'blur_draw' && (
            <>
              <View style={styles.chipsRow}>
                <Pressable
                  onPress={() => setSubTool('blur')}
                  style={[styles.smallChip, subTool === 'blur' && styles.smallChipActive]}
                >
                  <Text
                    style={[
                      styles.smallChipText,
                      subTool === 'blur' && styles.smallChipTextActive,
                    ]}
                  >
                    {t('addBlurZone')}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => setSubTool('draw')}
                  style={[styles.smallChip, subTool === 'draw' && styles.smallChipActive]}
                >
                  <Text
                    style={[
                      styles.smallChipText,
                      subTool === 'draw' && styles.smallChipTextActive,
                    ]}
                  >
                    ✏️ {t('drawColorLabel')}
                  </Text>
                </Pressable>
              </View>

              {subTool === 'blur' ? (
                <View style={{ marginTop: 10, gap: 8 }}>
                  <View style={styles.chipsRow}>
                    <Pressable onPress={addBlurRegion} style={styles.goldMiniBtn}>
                      <Text style={styles.goldMiniBtnText}>{t('addBlurZone')}</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        setEdits((p) => ({ ...p, blurRegions: [] }));
                        setActiveBlurId(null);
                      }}
                      style={styles.smallChip}
                    >
                      <Text style={styles.smallChipText}>{t('clearBlurZones')}</Text>
                    </Pressable>
                  </View>
                  {edits.blurRegions.length > 0 && (
                    <Text style={styles.hintText}>
                      {language === 'ko'
                        ? '미리보기 화면을 탭하면 블러 박스가 이동합니다'
                        : 'Tap anywhere on the preview above to reposition the active blur box.'}
                    </Text>
                  )}
                </View>
              ) : (
                <View style={{ marginTop: 10, gap: 8 }}>
                  <View style={styles.chipsRow}>
                    {DRAW_COLORS.map((c) => (
                      <Pressable
                        key={c}
                        onPress={() => setDrawColor(c)}
                        style={[
                          styles.colorDot,
                          { backgroundColor: c },
                          drawColor === c && styles.colorDotActive,
                        ]}
                      />
                    ))}
                    <Pressable
                      onPress={() =>
                        setEdits((p) => ({
                          ...p,
                          drawingStrokes: p.drawingStrokes.slice(0, -1),
                        }))
                      }
                      style={styles.smallChip}
                    >
                      <Text style={styles.smallChipText}>{t('undoStroke')}</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setEdits((p) => ({ ...p, drawingStrokes: [] }))}
                      style={styles.smallChip}
                    >
                      <Text style={styles.smallChipText}>{t('clearDrawing')}</Text>
                    </Pressable>
                  </View>
                  <Text style={styles.hintText}>
                    {language === 'ko'
                      ? '미리보기 위를 드래그하여 직접 그리세요'
                      : 'Drag directly across the preview canvas above to draw.'}
                  </Text>
                </View>
              )}
            </>
          )}

          {editorTab === 'music' && (
            <>
              <View style={styles.chipsRow}>
                {(
                  [
                    { key: 'trending', label: t('musicTrending') },
                    { key: 'recommended', label: t('musicRecommended') },
                    { key: 'favorites', label: t('musicFavorites') },
                  ] as const
                ).map((mf) => (
                  <Pressable
                    key={mf.key}
                    onPress={() => setMusicFilter(mf.key)}
                    style={[styles.smallChip, musicFilter === mf.key && styles.smallChipActive]}
                  >
                    <Text
                      style={[
                        styles.smallChipText,
                        musicFilter === mf.key && styles.smallChipTextActive,
                      ]}
                    >
                      {mf.label}
                    </Text>
                  </Pressable>
                ))}
                {edits.music && (
                  <Pressable
                    onPress={() => setEdits((p) => ({ ...p, music: undefined }))}
                    style={styles.smallChip}
                  >
                    <Text style={styles.smallChipText}>{t('noMusic')}</Text>
                  </Pressable>
                )}
              </View>

              <View style={{ marginTop: 8, gap: 6 }}>
                {displayedTracks.map((tr) => (
                  <MusicPreviewRow
                    key={tr.id}
                    track={tr}
                    selected={edits.music?.trackId === tr.id}
                    isFavorite={favIds.includes(tr.id)}
                    onSelect={() =>
                      setEdits((p) => ({
                        ...p,
                        music: {
                          trackId: tr.id,
                          title: tr.title,
                          artist: tr.artist,
                          audioUrl: tr.audioUrl,
                          snippetStartSec: p.music?.snippetStartSec ?? 0,
                        },
                      }))
                    }
                    onToggleFavorite={() => toggleFavoriteTrack(tr.id)}
                  />
                ))}
              </View>

              {edits.music && (
                <View style={{ marginTop: 10 }}>
                  <Text style={styles.panelLabel}>{t('snippetStartLabel')}</Text>
                  <View style={styles.chipsRow}>
                    {[0, 15, 30, 45].map((sec) => (
                      <Pressable
                        key={sec}
                        onPress={() =>
                          setEdits((p) =>
                            p.music
                              ? { ...p, music: { ...p.music, snippetStartSec: sec } }
                              : p
                          )
                        }
                        style={[
                          styles.smallChip,
                          edits.music?.snippetStartSec === sec && styles.smallChipActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.smallChipText,
                            edits.music?.snippetStartSec === sec && styles.smallChipTextActive,
                          ]}
                        >
                          0:{String(sec).padStart(2, '0')}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              )}
            </>
          )}

          {editorTab === 'stickers' && (
            <>
              <View style={styles.stickerGrid}>
                {STICKER_CATALOG.map((item) => (
                  <Pressable
                    key={item.label}
                    onPress={() => addSticker(item.emoji, item.label)}
                    style={styles.stickerPickChip}
                  >
                    <Text style={{ fontSize: 15 }}>{item.emoji}</Text>
                    <Text style={styles.stickerPickLabel}>{item.label}</Text>
                  </Pressable>
                ))}
              </View>
              {edits.stickers.length > 0 && (
                <View style={[styles.chipsRow, { marginTop: 10 }]}>
                  <Text style={styles.hintText}>
                    {edits.stickers.length} placed · Tap preview to move
                  </Text>
                  <Pressable
                    onPress={() =>
                      setEdits((p) => ({ ...p, stickers: p.stickers.slice(0, -1) }))
                    }
                    style={styles.smallChip}
                  >
                    <Text style={styles.smallChipText}>{t('undoStroke')}</Text>
                  </Pressable>
                </View>
              )}
            </>
          )}

          {editorTab === 'stats' && (
            <>
              <Text style={styles.panelLabel}>{t('statOverlayTitle')}</Text>
              <View style={styles.statGrid}>
                {statPresets.map((preset) => {
                  const active = edits.statOverlay === preset.key;
                  return (
                    <Pressable
                      key={preset.key}
                      onPress={() => setEdits((p) => ({ ...p, statOverlay: preset.key }))}
                      style={[styles.statPresetChip, active && styles.smallChipActive]}
                    >
                      <Text
                        style={[
                          styles.smallChipText,
                          active && styles.smallChipTextActive,
                        ]}
                      >
                        {preset.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </>
          )}
        </View>

        {/* Intention -> Outcome Check-in (centers reward loop on output, not just hours) */}
        <View style={styles.editorPanel}>
          <Text style={styles.panelLabel}>{t('outcomePromptLabel')}</Text>
          <TextInput
            value={intentionNote}
            onChangeText={setIntentionNote}
            placeholder={t('sessionNotePlaceholder')}
            placeholderTextColor={COLORS.textMuted}
            style={[styles.textInput, { marginBottom: 8 }]}
          />
          <View style={styles.chipsRow}>
            {(
              [
                { key: 'completed', label: `✅ ${t('outcomeCompleted')}` },
                { key: 'progress', label: `📈 ${t('outcomeProgress')}` },
                { key: 'blocked', label: `🚧 ${t('outcomeBlocked')}` },
              ] as const
            ).map((item) => {
              const active = outcome === item.key;
              return (
                <Pressable
                  key={item.key}
                  onPress={() => setOutcome(item.key)}
                  style={[styles.smallChip, active && styles.smallChipActive]}
                >
                  <Text
                    style={[styles.smallChipText, active && styles.smallChipTextActive]}
                  >
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Swipeable Subject Tag Row */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.swipeTagsRow}
        >
          {subjects.map((subj) => {
            const active = selectedSubject.id === subj.id;
            return (
              <Pressable
                key={subj.id}
                onPress={() => setSelectedSubject(subj)}
                style={[styles.tagPill, active && styles.tagPillActive]}
              >
                <View style={[styles.dot, { backgroundColor: subj.color }]} />
                <Text style={[styles.tagPillText, active && styles.tagPillTextActive]}>
                  {language === 'ko' ? subj.nameKo : subj.nameEn}
                </Text>
              </Pressable>
            );
          })}
          <Pressable
            onPress={() => setShowInlineTagAdd((v) => !v)}
            style={styles.tagPill}
          >
            <Feather name="plus" size={13} color={COLORS.gold} />
            <Text style={[styles.tagPillText, { color: COLORS.gold }]}>Tag</Text>
          </Pressable>
        </ScrollView>

        {showInlineTagAdd && (
          <View style={styles.inlineTagAddRow}>
            <TextInput
              value={newTagInput}
              onChangeText={setNewTagInput}
              placeholder={t('newSubjectPlaceholder')}
              placeholderTextColor={COLORS.textMuted}
              style={[styles.textInput, { flex: 1, marginBottom: 0 }]}
            />
            <Pressable
              onPress={() => {
                if (!newTagInput.trim()) return;
                const created = addSubjectTag(newTagInput, newTagInput, COLORS.gold);
                setSelectedSubject(created);
                setNewTagInput('');
                setShowInlineTagAdd(false);
              }}
              style={styles.goldMiniBtn}
            >
              <Text style={styles.goldMiniBtnText}>{t('addFriendBtn')}</Text>
            </Pressable>
          </View>
        )}

        {/* Tag Friends */}
        <Text style={styles.panelLabel}>{t('tagFriendsLabel')}</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.swipeTagsRow}
        >
          {friends
            .filter((f) => f.isFriend)
            .map((fr) => {
              const tagged = taggedFriendIds.includes(fr.id);
              return (
                <Pressable
                  key={fr.id}
                  onPress={() =>
                    setTaggedFriendIds((prev) =>
                      tagged ? prev.filter((id) => id !== fr.id) : [...prev, fr.id]
                    )
                  }
                  style={[styles.tagPill, tagged && styles.tagPillActive]}
                >
                  <Text style={[styles.tagPillText, tagged && styles.tagPillTextActive]}>
                    @{fr.username}
                  </Text>
                </Pressable>
              );
            })}
        </ScrollView>

        {/* Unified Granular Audience Picker (Remembers Last Used) */}
        <Text style={styles.panelLabel}>{t('visibilityLabel')}</Text>
        <View style={styles.audienceRow}>
          {(
            [
              { key: 'private', label: t('private') },
              { key: 'friends', label: t('friendsOnly') },
              { key: 'public', label: t('public') },
              { key: 'group', label: t('groupOnly') },
            ] as const
          ).map((aud) => {
            const active = visibility === aud.key;
            return (
              <Pressable
                key={aud.key}
                onPress={() => setVisibility(aud.key)}
                style={[styles.audienceChip, active && styles.audienceChipActive]}
              >
                <Text
                  numberOfLines={1}
                  style={[styles.audienceText, active && styles.audienceTextActive]}
                >
                  {aud.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {visibility === 'group' && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.swipeTagsRow}
          >
            {joinedGroups.map((g) => {
              const active = selectedGroupId === g.id;
              return (
                <Pressable
                  key={g.id}
                  onPress={() => setSelectedGroupId(g.id)}
                  style={[styles.tagPill, active && styles.tagPillActive]}
                >
                  <View style={[styles.dot, { backgroundColor: g.color }]} />
                  <Text style={[styles.tagPillText, active && styles.tagPillTextActive]}>
                    {language === 'ko' ? g.nameKo : g.nameEn}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}

        <TextInput
          value={caption}
          onChangeText={setCaption}
          placeholder={t('captionPlaceholder')}
          placeholderTextColor={COLORS.textMuted}
          style={styles.textInput}
        />

        {/* Footer Actions: Draft | Keep Private | Post / Save */}
        <View style={styles.footerRow}>
          <Pressable
            onPress={() => onSaved(buildCurrentSession(visibility, true), 'draft')}
            style={styles.secondaryBtn}
          >
            <Text style={styles.secondaryBtnText}>{t('saveDraft')}</Text>
          </Pressable>

          <Pressable
            onPress={() => onSaved(buildCurrentSession('private', false), 'private')}
            style={styles.secondaryBtn}
          >
            <Text style={styles.secondaryBtnText}>{t('keepPrivateBtn')}</Text>
          </Pressable>

          <Pressable
            onPress={() =>
              onSaved(
                buildCurrentSession(
                  visibility === 'private' ? 'friends' : visibility,
                  false
                ),
                'post'
              )
            }
            style={styles.primaryGoldBtn}
          >
            <Text style={styles.primaryGoldBtnText}>{t('postToFeedBtn')}</Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
};

export const TimelapseEditorModal: React.FC<TimelapseEditorModalProps> = ({
  session,
  visible,
  onClose,
  onSaved,
  onOpenShareSticker,
}) => {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        {visible && session ? (
          <EditorBody
            key={session.id}
            session={session}
            onClose={onClose}
            onSaved={onSaved}
            onOpenShareSticker={onOpenShareSticker}
          />
        ) : null}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.84)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 18,
    maxHeight: '94%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  title: {
    color: COLORS.textPrimary,
    fontSize: 17,
    fontWeight: '700',
  },
  subtitle: {
    color: COLORS.sage,
    fontSize: 11.5,
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewWrap: {
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.border,
    position: 'relative',
  },
  quickActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    marginBottom: 10,
  },
  durationHero: {
    color: COLORS.textPrimary,
    fontFamily: FONTS.serif,
    fontSize: 26,
  },
  outlineMiniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceElevated,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  outlineMiniText: {
    color: COLORS.cream,
    fontSize: 11.5,
    fontWeight: '600',
  },
  goldOutlineMiniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.gold,
    backgroundColor: COLORS.goldMuted,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  goldOutlineMiniText: {
    color: COLORS.gold,
    fontSize: 11.5,
    fontWeight: '700',
  },
  editorTabsRow: {
    gap: 7,
    paddingVertical: 6,
  },
  editorTabPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  editorTabPillActive: {
    backgroundColor: COLORS.cream,
    borderColor: COLORS.cream,
  },
  editorTabText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  editorTabTextActive: {
    color: COLORS.textOnCream,
    fontWeight: '700',
  },
  editorPanel: {
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginTop: 6,
    marginBottom: 12,
  },
  panelLabel: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
    fontWeight: '600',
    marginBottom: 7,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    alignItems: 'center',
  },
  splitRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 12,
  },
  smallChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  smallChipActive: {
    backgroundColor: COLORS.goldMuted,
    borderColor: COLORS.gold,
  },
  smallChipText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  smallChipTextActive: {
    color: COLORS.gold,
    fontWeight: '700',
  },
  goldMiniBtn: {
    backgroundColor: COLORS.gold,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  goldMiniBtnText: {
    color: COLORS.textOnGold,
    fontSize: 12,
    fontWeight: '700',
  },
  hintText: {
    color: COLORS.textMuted,
    fontSize: 11.5,
  },
  colorDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
  },
  colorDotActive: {
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
  },
  trackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.surface,
    borderRadius: 11,
    padding: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  trackRowSelected: {
    borderColor: COLORS.gold,
    backgroundColor: COLORS.goldMuted,
  },
  trackPlayBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: COLORS.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trackTitle: {
    color: COLORS.textPrimary,
    fontSize: 12.5,
    fontWeight: '700',
  },
  trackArtist: {
    color: COLORS.textSecondary,
    fontSize: 11,
  },
  stickerGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  stickerPickChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  stickerPickLabel: {
    color: COLORS.cream,
    fontSize: 10.5,
    fontWeight: '700',
  },
  statGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  statPresetChip: {
    width: '48.5%',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  swipeTagsRow: {
    gap: 7,
    paddingBottom: 10,
  },
  tagPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  tagPillActive: {
    backgroundColor: COLORS.cream,
    borderColor: COLORS.cream,
  },
  tagPillText: {
    color: COLORS.textPrimary,
    fontSize: 12,
    fontWeight: '600',
  },
  tagPillTextActive: {
    color: COLORS.textOnCream,
    fontWeight: '700',
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  inlineTagAddRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
    alignItems: 'center',
  },
  audienceRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 10,
  },
  audienceChip: {
    flex: 1,
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 8,
    paddingHorizontal: 6,
    alignItems: 'center',
  },
  audienceChipActive: {
    backgroundColor: COLORS.cream,
    borderColor: COLORS.cream,
  },
  audienceText: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  audienceTextActive: {
    color: COLORS.textOnCream,
    fontWeight: '700',
  },
  textInput: {
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    color: COLORS.textPrimary,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 13.5,
    marginBottom: 12,
  },
  footerRow: {
    flexDirection: 'row',
    gap: 8,
    paddingBottom: 8,
  },
  secondaryBtn: {
    flex: 0.9,
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    color: COLORS.textPrimary,
    fontSize: 12.5,
    fontWeight: '600',
  },
  primaryGoldBtn: {
    flex: 1.2,
    backgroundColor: COLORS.gold,
    borderRadius: 13,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryGoldBtnText: {
    color: COLORS.textOnGold,
    fontSize: 13.5,
    fontWeight: '700',
  },
});
