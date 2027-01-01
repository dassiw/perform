import { Feather, Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import * as Clipboard from 'expo-clipboard';
import * as Sharing from 'expo-sharing';
import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import Svg, { Polyline } from 'react-native-svg';
import { captureRef } from 'react-native-view-shot';
import { usePerform } from '../context/PerformContext';
import { COLORS, FONTS } from '../theme/colors';
import { StudySession } from '../types';
import { formatDurationEditorial, formatTimeRange } from '../utils/format';

interface ShareStickerModalProps {
  session: StudySession | null;
  visible: boolean;
  onClose: () => void;
}

export const ShareStickerModal: React.FC<ShareStickerModalProps> = ({
  session,
  visible,
  onClose,
}) => {
  const { language, t, profile } = usePerform();
  const stickerRef = useRef<React.ComponentRef<typeof View>>(null);
  const [sharing, setSharing] = useState(false);
  const [includeInviteLink, setIncludeInviteLink] = useState(true);

  if (!session) return null;

  const subjectLabel = language === 'ko' ? session.subjectNameKo : session.subjectNameEn;
  const durationLabel = formatDurationEditorial(session.durationSec, language);
  const timeRangeLabel = formatTimeRange(session.startedAt, session.endedAt, language);
  const heroFrame = !session.cameraOff ? session.frameUris[0] : undefined;
  const inviteUrl = `https://perform.app/join/@${profile.inviteCode ?? profile.username}`;
  const statOverlay = session.edits?.statOverlay ?? 'classic';

  const handleShareSticker = async (targetLabel?: string) => {
    setSharing(true);
    try {
      if (Platform.OS !== 'web' && stickerRef.current) {
        const uri = await captureRef(stickerRef, {
          format: 'png',
          quality: 1,
        });
        const available = await Sharing.isAvailableAsync();
        if (available) {
          await Sharing.shareAsync(uri, {
            mimeType: 'image/png',
            dialogTitle: targetLabel ? `Share to ${targetLabel}` : 'Perform Focus Sticker',
          });
          setSharing(false);
          return;
        }
      }
      await Share.share({
        message: `Perform Focus Timelapse · ${subjectLabel} (${durationLabel}) — @${session.username}${
          includeInviteLink ? `\nJoin me on Perform: ${inviteUrl}` : ''
        }`,
      });
    } catch (err) {
      Alert.alert('Share', err instanceof Error ? err.message : 'Unable to share sticker.');
    } finally {
      setSharing(false);
    }
  };

  const handleCopyInvite = async () => {
    await Clipboard.setStringAsync(inviteUrl);
    Alert.alert('Perform', t('inviteCopiedMsg'));
  };

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.modalCard}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{t('stickerModalTitle')}</Text>
              <Text style={styles.subtitle}>{t('stickerModalSub')}</Text>
            </View>
            <Pressable onPress={onClose} style={styles.closeBtn}>
              <Feather name="x" size={18} color={COLORS.textPrimary} />
            </Pressable>
          </View>

          {/* Capturable Perform Summary Sticker (mirrors edits, blurs, strokes, stickers, invite link) */}
          <View ref={stickerRef} collapsable={false} style={styles.stickerCanvas}>
            <View style={styles.heroWrap}>
              {heroFrame ? (
                <Image
                  source={{ uri: heroFrame }}
                  style={[
                    styles.stickerHero,
                    session.edits?.rotationDeg
                      ? { transform: [{ rotate: `${session.edits.rotationDeg}deg` }] }
                      : undefined,
                  ]}
                  resizeMode="cover"
                />
              ) : (
                <View style={styles.stickerHeroPlaceholder}>
                  <Feather name="clock" size={34} color={session.subjectColor} />
                  <Text style={styles.placeholderModeText}>{t('cameraOffSession')}</Text>
                </View>
              )}

              {session.edits?.blurRegions.map((region) => (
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

              {session.edits && session.edits.drawingStrokes.length > 0 && (
                <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                  <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
                    {session.edits.drawingStrokes.map((stroke) => (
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

              {session.edits?.stickers.map((stk) => (
                <View
                  key={stk.id}
                  style={[
                    styles.stickerBadge,
                    {
                      left: `${stk.xPct}%`,
                      top: `${stk.yPct}%`,
                      transform: [{ translateX: -24 }, { translateY: -12 }, { scale: stk.scale }],
                    },
                  ]}
                >
                  <Text style={{ fontSize: 13 }}>{stk.emoji}</Text>
                  {stk.label ? <Text style={styles.stickerChipText}>{stk.label}</Text> : null}
                </View>
              ))}
            </View>

            <View style={styles.stickerContent}>
              {statOverlay !== 'none' && (
                <>
                  {(statOverlay === 'classic' ||
                    statOverlay === 'tag_duration' ||
                    statOverlay === 'tag_only') && (
                    <View style={styles.subjectRow}>
                      <View
                        style={[styles.subjectDot, { backgroundColor: session.subjectColor }]}
                      />
                      <Text style={[styles.subjectText, { color: session.subjectColor }]}>
                        {subjectLabel}
                      </Text>
                    </View>
                  )}

                  {(statOverlay === 'classic' ||
                    statOverlay === 'tag_duration' ||
                    statOverlay === 'duration_date' ||
                    statOverlay === 'duration_only') && (
                    <Text style={styles.durationText}>{durationLabel}</Text>
                  )}

                  {(statOverlay === 'classic' || statOverlay === 'duration_date') && (
                    <Text style={styles.timeRangeText}>{timeRangeLabel}</Text>
                  )}
                </>
              )}

              {session.edits?.music && (
                <View style={styles.musicRow}>
                  <Ionicons name="musical-notes" size={12} color={COLORS.gold} />
                  <Text style={styles.musicLabel}>
                    {session.edits.music.title} · {session.edits.music.artist}
                  </Text>
                </View>
              )}

              {session.note ? <Text style={styles.noteText}>{session.note}</Text> : null}

              {session.outcome && (
                <Text style={styles.outcomeBadgeText}>
                  {session.outcome === 'completed'
                    ? `✅ ${t('outcomeCompleted')}`
                    : session.outcome === 'progress'
                      ? `📈 ${t('outcomeProgress')}`
                      : `🚧 ${t('outcomeBlocked')}`}
                </Text>
              )}

              <View style={styles.stickerFooter}>
                <View>
                  <Text style={styles.handleText}>@{session.username}</Text>
                  {includeInviteLink && (
                    <Text style={styles.inviteUrlText}>{inviteUrl}</Text>
                  )}
                </View>
                <Text style={styles.brandMark}>PERFORM · TIMELAPSE</Text>
              </View>
            </View>
          </View>

          <View style={styles.inviteToggleRow}>
            <Text style={styles.inviteToggleLabel}>{t('includeInviteLinkLabel')}</Text>
            <Switch
              value={includeInviteLink}
              onValueChange={setIncludeInviteLink}
              trackColor={{ false: '#2A2A26', true: COLORS.goldMuted }}
              thumbColor={includeInviteLink ? COLORS.gold : COLORS.textMuted}
            />
          </View>

          <View style={styles.exportBtnsRow}>
            <Pressable
              onPress={() => handleShareSticker('Instagram / TikTok')}
              disabled={sharing}
              style={[styles.shareButton, { flex: 1.2 }]}
            >
              {sharing ? (
                <ActivityIndicator color={COLORS.textOnGold} />
              ) : (
                <>
                  <Feather name="share" size={15} color={COLORS.textOnGold} />
                  <Text style={styles.shareButtonText}>{t('shareIgTikTok')}</Text>
                </>
              )}
            </Pressable>

            <Pressable onPress={handleCopyInvite} style={styles.copyInviteBtn}>
              <Feather name="link" size={15} color={COLORS.cream} />
              <Text style={styles.copyInviteText}>{t('copyLinkBtn')}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.82)',
    justifyContent: 'center',
    padding: 18,
  },
  modalCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 18,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 14,
    gap: 10,
  },
  title: {
    color: COLORS.textPrimary,
    fontSize: 17,
    fontWeight: '700',
  },
  subtitle: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 3,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stickerCanvas: {
    backgroundColor: COLORS.pureBlack,
    borderRadius: 22,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#2B2B26',
    marginBottom: 12,
  },
  heroWrap: {
    position: 'relative',
    overflow: 'hidden',
  },
  stickerHero: {
    width: '100%',
    height: 190,
  },
  stickerHeroPlaceholder: {
    width: '100%',
    height: 145,
    backgroundColor: '#10100E',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  placeholderModeText: {
    color: COLORS.textSecondary,
    fontSize: 12,
  },
  blurBox: {
    position: 'absolute',
    borderRadius: 8,
    overflow: 'hidden',
  },
  stickerBadge: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(12,12,10,0.78)',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(226,197,100,0.45)',
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  stickerChipText: {
    color: COLORS.cream,
    fontSize: 9.5,
    fontWeight: '800',
  },
  stickerContent: {
    padding: 16,
  },
  subjectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 5,
  },
  subjectDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  subjectText: {
    fontSize: 13,
    fontWeight: '700',
  },
  durationText: {
    color: COLORS.textPrimary,
    fontFamily: FONTS.serif,
    fontSize: 34,
    marginBottom: 4,
  },
  timeRangeText: {
    color: COLORS.textSecondary,
    fontFamily: FONTS.mono,
    fontSize: 12,
    letterSpacing: 0.5,
  },
  musicRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 7,
  },
  musicLabel: {
    color: COLORS.gold,
    fontSize: 11.5,
    fontWeight: '600',
  },
  noteText: {
    color: COLORS.cream,
    fontSize: 12.5,
    marginTop: 8,
    opacity: 0.9,
  },
  outcomeBadgeText: {
    color: COLORS.gold,
    fontSize: 11.5,
    fontWeight: '700',
    marginTop: 6,
  },
  stickerFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    marginTop: 14,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#1E1E1A',
  },
  handleText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  inviteUrlText: {
    color: COLORS.textMuted,
    fontSize: 10,
    marginTop: 2,
  },
  brandMark: {
    color: COLORS.gold,
    fontSize: 10,
    fontFamily: FONTS.mono,
    fontWeight: '700',
    letterSpacing: 1.1,
  },
  inviteToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  inviteToggleLabel: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    fontWeight: '600',
  },
  exportBtnsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  shareButton: {
    backgroundColor: COLORS.gold,
    borderRadius: 13,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  shareButtonText: {
    color: COLORS.textOnGold,
    fontWeight: '700',
    fontSize: 13.5,
  },
  copyInviteBtn: {
    flex: 0.9,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 13,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  copyInviteText: {
    color: COLORS.cream,
    fontWeight: '600',
    fontSize: 12.5,
  },
});
