import { Feather, Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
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
import { MessagesInboxModal } from '../components/MessagesInboxModal';
import { ShareStickerModal } from '../components/ShareStickerModal';
import { TimelapsePlayer } from '../components/TimelapsePlayer';
import { usePerform } from '../context/PerformContext';
import { GIF_CATALOG } from '../data/seedData';
import { COLORS, FONTS } from '../theme/colors';
import { StudySession, SubjectGroup } from '../types';
import {
  formatDurationEditorial,
  formatRelativeTime,
  formatTimeRange,
} from '../utils/format';

interface FeedScreenProps {
  onStartFocusNow: () => void;
}

export const FeedScreen: React.FC<FeedScreenProps> = ({ onStartFocusNow }) => {
  const insets = useSafeAreaInsets();
  const {
    language,
    toggleLanguage,
    t,
    profile,
    mySessions,
    feedSessions,
    zenMode,
    toggleZenMode,
    toggleKudos,
    addComment,
    updateSessionVisibility,
    deleteSession,
    friends,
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
    forwardSessionToThread,
    isSessionActive,
    focusSettings,
  } = usePerform();

  const [nowTick, setNowTick] = useState(() => Date.now());
  const [commentSessionId, setCommentSessionId] = useState<string | null>(null);
  const [commentText, setCommentText] = useState('');
  const [stickerSession, setStickerSession] = useState<StudySession | null>(null);
  const [forwardSession, setForwardSession] = useState<StudySession | null>(null);
  const [showInboxModal, setShowInboxModal] = useState(false);
  const [showGroupsModal, setShowGroupsModal] = useState(false);
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupDesc, setNewGroupDesc] = useState('');
  const [newGroupPrivate, setNewGroupPrivate] = useState(true);
  const [activeChatGroupId, setActiveChatGroupId] = useState<string | null>(null);
  const [groupChatInput, setGroupChatInput] = useState('');
  const [showNudgesModal, setShowNudgesModal] = useState(false);

  const bannersSuppressed = isSessionActive && focusSettings.suppressNotificationBanners;

  // Refresh live study elapsed durations every 30s
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  const friendPeers = useMemo(
    () =>
      friends
        .filter((f) => !f.muted)
        .sort((a, b) => {
          if (a.isStudyingLive !== b.isStudyingLive) return a.isStudyingLive ? -1 : 1;
          return b.streakWeeks - a.streakWeeks;
        }),
    [friends]
  );

  const activeCommentSession = useMemo(
    () => feedSessions.find((s) => s.id === commentSessionId) ?? null,
    [feedSessions, commentSessionId]
  );

  const activeChatGroup: SubjectGroup | null = useMemo(
    () => groups.find((g) => g.id === activeChatGroupId) ?? null,
    [groups, activeChatGroupId]
  );

  const handleKudos = (sessionId: string) => {
    if (Platform.OS !== 'web') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
    toggleKudos(sessionId);
  };

  const handlePostMenu = (item: StudySession) => {
    if (item.userId !== profile.id) {
      sendNudge(item.userId);
      Alert.alert('Perform', t('nudgeSent'));
      return;
    }
    Alert.alert(
      t('feedTitle'),
      language === 'ko'
        ? '이 타임랩스 게시물을 비공개 보관함으로 이동하거나 삭제하시겠습니까?'
        : 'Move this timelapse back to your private vault or delete it?',
      [
        { text: t('cancel'), style: 'cancel' },
        {
          text: t('keepPrivateBtn'),
          onPress: () => updateSessionVisibility(item.id, 'private'),
        },
        {
          text: t('delete'),
          style: 'destructive',
          onPress: () => deleteSession(item.id),
        },
      ]
    );
  };

  const renderHeader = () => (
    <View>
      {/* Top Action Header */}
      <View style={styles.topHeader}>
        <View style={styles.brandRow}>
          <Text style={styles.brandTitle}>Perform</Text>
          <Pressable onPress={toggleLanguage} style={styles.langSwitchChip}>
            <Text style={styles.langSwitchText}>{language === 'ko' ? '한국어' : 'EN'}</Text>
          </Pressable>
        </View>

        <View style={styles.headerActions}>
          <Pressable
            onPress={toggleZenMode}
            style={[styles.headerPillBtn, zenMode && styles.zenPillActive]}
            accessibilityLabel="Toggle Zen solo focus mode"
          >
            <Ionicons
              name={zenMode ? 'leaf' : 'leaf-outline'}
              size={15}
              color={zenMode ? COLORS.textOnGold : COLORS.cream}
            />
            <Text style={[styles.headerPillText, zenMode && styles.zenPillTextActive]}>
              Zen
            </Text>
          </Pressable>

          {!zenMode && (
            <>
              <Pressable
                onPress={() => setShowGroupsModal(true)}
                style={styles.headerPillBtn}
              >
                <Ionicons name="people-outline" size={16} color={COLORS.cream} />
                <Text style={styles.headerPillText}>{t('groupsBtn')}</Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  markAllNudgesRead();
                  setShowNudgesModal(true);
                }}
                style={styles.headerIconBtn}
                accessibilityLabel="Open nudges"
              >
                <Ionicons name="hand-left-outline" size={18} color={COLORS.cream} />
                {!bannersSuppressed && unreadNudgeCount > 0 && <View style={styles.unreadDot} />}
              </Pressable>

              <Pressable
                onPress={() => setShowInboxModal(true)}
                style={styles.headerIconBtn}
                accessibilityLabel="Open messages inbox"
              >
                <Ionicons name="chatbubbles-outline" size={18} color={COLORS.cream} />
                {!bannersSuppressed && unreadChatCount > 0 && <View style={styles.unreadDot} />}
              </Pressable>
            </>
          )}
        </View>
      </View>

      {zenMode ? (
        <View style={styles.zenBanner}>
          <Ionicons name="leaf" size={15} color={COLORS.sage} />
          <Text style={styles.zenBannerText}>{t('zenBannerText')}</Text>
        </View>
      ) : (
        /* Live Studying & Friends Horizontal Bar */
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.storiesRow}
        >
        {friendPeers.map((peer) => {
          const liveElapsedSec =
            peer.isStudyingLive && peer.liveStartedAt
              ? Math.max(60, Math.floor((nowTick - new Date(peer.liveStartedAt).getTime()) / 1000))
              : 0;
          const liveSubj = language === 'ko' ? peer.liveSubjectKo : peer.liveSubjectEn;

          return (
            <Pressable
              key={peer.id}
              onPress={() => {
                if (peer.isStudyingLive) {
                  Alert.alert(
                    `${peer.displayName} · ${t('liveNow')}`,
                    `${liveSubj ?? ''} (${formatDurationEditorial(liveElapsedSec, language)})`,
                    [
                      { text: t('close'), style: 'cancel' },
                      {
                        text: language === 'ko' ? '함께 집중 시작' : 'Join & Study Now',
                        onPress: onStartFocusNow,
                      },
                    ]
                  );
                } else {
                  sendNudge(peer.id);
                  Alert.alert('Perform', t('nudgeSent'));
                }
              }}
              style={styles.storyItem}
            >
              <View
                style={[
                  styles.storyRing,
                  peer.isStudyingLive ? styles.storyRingLive : styles.storyRingIdle,
                ]}
              >
                <View style={styles.storyAvatar}>
                  <Text style={styles.storyAvatarLetter}>
                    {peer.displayName.slice(0, 1)}
                  </Text>
                </View>
                {peer.isStudyingLive && (
                  <View
                    style={[
                      styles.liveDurationPill,
                      { backgroundColor: peer.liveSubjectColor ?? COLORS.liveGreen },
                    ]}
                  >
                    <Text style={styles.liveDurationText}>
                      {Math.floor(liveElapsedSec / 60)}m
                    </Text>
                  </View>
                )}
              </View>
              <Text numberOfLines={1} style={styles.storyName}>
                {peer.displayName}
              </Text>
              {!peer.isStudyingLive && peer.studiedToday === false && (
                <Text numberOfLines={1} style={styles.nudgeHintMini}>
                  {language === 'ko' ? '미기록' : 'Nudge'}
                </Text>
              )}
            </Pressable>
          );
        })}
        </ScrollView>
      )}
    </View>
  );

  const renderPost = ({ item }: { item: StudySession }) => {
    const liked = item.kudosUserIds.includes(profile.id);
    const subjectLabel = language === 'ko' ? item.subjectNameKo : item.subjectNameEn;
    const taggedNames = (item.taggedFriendIds ?? [])
      .map((id) => friends.find((f) => f.id === id)?.username)
      .filter(Boolean);

    return (
      <View style={styles.postCard}>
        {/* Post Header (matches Screenshot 3) */}
        <View style={styles.postHeader}>
          <View style={styles.postAuthorRow}>
            <View style={styles.postAvatar}>
              <Text style={styles.postAvatarLetter}>
                {item.displayName.slice(0, 1).toUpperCase()}
              </Text>
            </View>
            <Text style={styles.postAuthorName}>{item.displayName}</Text>
            {taggedNames.length > 0 && (
              <Text style={styles.taggedInlineText}>
                {t('withFriendsPrefix')} @{taggedNames[0]}
              </Text>
            )}
            {item.isComeback && (
              <View style={styles.comebackChip}>
                <Ionicons name="flash" size={11} color={COLORS.gold} />
                <Text style={styles.comebackText}>{t('comebackBadge')}</Text>
              </View>
            )}
          </View>

          <View style={styles.postHeaderRight}>
            <Ionicons
              name={item.visibility === 'public' ? 'globe-outline' : 'people-outline'}
              size={16}
              color={COLORS.textSecondary}
            />
            <Pressable
              onPress={() => handlePostMenu(item)}
              hitSlop={10}
              style={{ padding: 4 }}
            >
              <Feather name="more-horizontal" size={18} color={COLORS.textPrimary} />
            </Pressable>
          </View>
        </View>

        {/* Timelapse Media Frame */}
        <View style={styles.mediaWrapper}>
          <TimelapsePlayer
            frameUris={item.frameUris}
            cameraOff={item.cameraOff}
            durationSec={item.durationSec}
            subjectLabel={subjectLabel}
            subjectColor={item.subjectColor}
            startedAt={item.startedAt}
            endedAt={item.endedAt}
            edits={item.edits}
            aspectRatio={4 / 3}
          />
        </View>

        {/* Editorial Duration & Monospace Time Range Block (Screenshot 3 exact match) */}
        <View style={styles.editorialBlock}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <Text style={[styles.postSubjectLabel, { color: item.subjectColor, marginBottom: 0 }]}>
              {subjectLabel}
            </Text>
            {item.outcome && (
              <View style={styles.outcomeTagPill}>
                <Text style={styles.outcomeTagText}>
                  {item.outcome === 'completed'
                    ? `✅ ${t('outcomeCompleted')}`
                    : item.outcome === 'progress'
                      ? `📈 ${t('outcomeProgress')}`
                      : `🚧 ${t('outcomeBlocked')}`}
                </Text>
              </View>
            )}
          </View>
          <Text style={styles.postEditorialDuration}>
            {formatDurationEditorial(item.durationSec, language)}
          </Text>
          <Text style={styles.postTimeRange}>
            {formatTimeRange(item.startedAt, item.endedAt, language)}
          </Text>
        </View>

        {/* Interaction Row (Heart, Comment, Nudge on Left | Share Paper Plane on Right) */}
        <View style={styles.interactionRow}>
          <View style={styles.interactionLeft}>
            <Pressable
              onPress={() => handleKudos(item.id)}
              style={styles.iconActionBtn}
            >
              <Ionicons
                name={liked ? 'heart' : 'heart-outline'}
                size={24}
                color={liked ? COLORS.danger : COLORS.textSecondary}
              />
              {item.kudosUserIds.length > 0 && (
                <Text style={styles.actionCountText}>{item.kudosUserIds.length}</Text>
              )}
            </Pressable>

            <Pressable
              onPress={() => setCommentSessionId(item.id)}
              style={styles.iconActionBtn}
            >
              <Ionicons
                name="chatbubble-outline"
                size={22}
                color={COLORS.textSecondary}
              />
              {item.comments.length > 0 && (
                <Text style={styles.actionCountText}>{item.comments.length}</Text>
              )}
            </Pressable>

            {item.userId !== profile.id && (
              <Pressable
                onPress={() => {
                  sendNudge(item.userId);
                  Alert.alert('Perform', t('nudgeSent'));
                }}
                style={styles.iconActionBtn}
              >
                <Ionicons name="hand-left-outline" size={21} color={COLORS.textSecondary} />
              </Pressable>
            )}
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <Pressable
              onPress={() => setForwardSession(item)}
              style={styles.iconActionBtn}
              accessibilityLabel="Forward timelapse to chat"
            >
              <Ionicons name="paper-plane-outline" size={21} color={COLORS.textSecondary} />
            </Pressable>
            <Pressable
              onPress={() => setStickerSession(item)}
              style={styles.iconActionBtn}
              accessibilityLabel="Share summary sticker"
            >
              <Feather name="share" size={19} color={COLORS.textSecondary} />
            </Pressable>
          </View>
        </View>

        {/* Caption & Relative Time */}
        <View style={styles.captionSection}>
          {item.caption ? (
            <Text style={styles.captionLine}>
              <Text style={styles.captionAuthor}>{item.displayName} </Text>
              {item.caption}
            </Text>
          ) : (
            <Text style={styles.captionAuthor}>{item.displayName}</Text>
          )}

          {item.comments.length > 0 && (
            <Pressable
              onPress={() => setCommentSessionId(item.id)}
              style={{ marginTop: 4 }}
            >
              <Text style={styles.previewComment}>
                <Text style={styles.captionAuthor}>
                  {item.comments[item.comments.length - 1].displayName}{' '}
                </Text>
                {item.comments[item.comments.length - 1].body}
              </Text>
            </Pressable>
          )}

          <Text style={styles.relativeTimeText}>
            {formatRelativeTime(item.endedAt, language)}
          </Text>
        </View>
      </View>
    );
  };

  return (
    <View style={[styles.root, { paddingTop: Math.max(insets.top, 8) }]}>
      <FlatList
        data={zenMode ? mySessions : feedSessions}
        keyExtractor={(item) => item.id}
        renderItem={renderPost}
        ListHeaderComponent={renderHeader}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>{t('noFeedPosts')}</Text>
          </View>
        }
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom + 94, 112),
        }}
      />

      {/* Comments Bottom Sheet */}
      <Modal
        visible={Boolean(activeCommentSession)}
        transparent
        animationType="slide"
        onRequestClose={() => setCommentSessionId(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalBackdrop}
        >
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t('commentsTitle')}</Text>
              <Pressable onPress={() => setCommentSessionId(null)}>
                <Feather name="x" size={20} color={COLORS.textPrimary} />
              </Pressable>
            </View>

            <ScrollView style={{ maxHeight: 280, marginBottom: 12 }}>
              {activeCommentSession?.comments.map((c) => (
                <View key={c.id} style={styles.commentRow}>
                  <View style={styles.commentAvatar}>
                    <Text style={styles.commentAvatarText}>
                      {c.displayName.slice(0, 1)}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={styles.commentMetaRow}>
                      <Text style={styles.commentAuthor}>{c.displayName}</Text>
                      <Text style={styles.commentTime}>
                        {formatRelativeTime(c.createdAt, language)}
                      </Text>
                    </View>
                    {c.gifLabel ? (
                      <Text style={styles.gifCommentText}>{c.gifLabel}</Text>
                    ) : null}
                    {c.body ? <Text style={styles.commentBody}>{c.body}</Text> : null}
                  </View>
                </View>
              ))}
            </ScrollView>

            {/* Quick @Mention & GIF Chips */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 6, marginBottom: 8 }}
            >
              {friends
                .filter((f) => f.isFriend)
                .map((fr) => (
                  <Pressable
                    key={fr.id}
                    onPress={() =>
                      setCommentText((prev) =>
                        prev ? `${prev} @${fr.username} ` : `@${fr.username} `
                      )
                    }
                    style={styles.mentionChip}
                  >
                    <Text style={styles.mentionChipText}>@{fr.username}</Text>
                  </Pressable>
                ))}
              {GIF_CATALOG.map((g) => (
                <Pressable
                  key={g.id}
                  onPress={() => {
                    if (!activeCommentSession) return;
                    addComment(activeCommentSession.id, '', g.label);
                  }}
                  style={styles.mentionChip}
                >
                  <Text style={styles.mentionChipText}>{g.label}</Text>
                </Pressable>
              ))}
            </ScrollView>

            <View style={styles.inputBarRow}>
              <TextInput
                value={commentText}
                onChangeText={setCommentText}
                placeholder={t('commentPlaceholder')}
                placeholderTextColor={COLORS.textMuted}
                style={styles.chatInput}
              />
              <Pressable
                onPress={() => {
                  if (!activeCommentSession || !commentText.trim()) return;
                  addComment(activeCommentSession.id, commentText);
                  setCommentText('');
                }}
                style={styles.sendBtn}
              >
                <Text style={styles.sendBtnText}>{t('send')}</Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Public Subject Groups & Live Group Chat Modal */}
      <Modal
        visible={showGroupsModal}
        transparent
        animationType="slide"
        onRequestClose={() => {
          setActiveChatGroupId(null);
          setShowGroupsModal(false);
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalBackdrop}
        >
          <View style={[styles.modalSheet, { maxHeight: '86%' }]}>
            {!activeChatGroup ? (
              <>
                <View style={styles.modalHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.modalTitle}>{t('subjectGroupsTitle')}</Text>
                    <Text style={styles.modalSub}>{t('subjectGroupsSub')}</Text>
                  </View>
                  <Pressable
                    onPress={() => setShowCreateGroup((v) => !v)}
                    style={styles.createGroupPill}
                  >
                    <Text style={styles.createGroupPillText}>{t('createGroupBtn')}</Text>
                  </Pressable>
                  <Pressable onPress={() => setShowGroupsModal(false)}>
                    <Feather name="x" size={20} color={COLORS.textPrimary} />
                  </Pressable>
                </View>

                {showCreateGroup && (
                  <View style={styles.createGroupCard}>
                    <TextInput
                      value={newGroupName}
                      onChangeText={setNewGroupName}
                      placeholder={t('groupNamePlaceholder')}
                      placeholderTextColor={COLORS.textMuted}
                      style={[styles.chatInput, { flex: 0, marginBottom: 8 }]}
                    />
                    <TextInput
                      value={newGroupDesc}
                      onChangeText={setNewGroupDesc}
                      placeholder={t('groupDescPlaceholder')}
                      placeholderTextColor={COLORS.textMuted}
                      style={[styles.chatInput, { flex: 0, marginBottom: 8 }]}
                    />
                    <View style={styles.switchRow}>
                      <Text style={styles.commentAuthor}>{t('privateGroupLabel')}</Text>
                      <Switch
                        value={newGroupPrivate}
                        onValueChange={setNewGroupPrivate}
                        trackColor={{ false: '#2A2A26', true: COLORS.goldMuted }}
                        thumbColor={newGroupPrivate ? COLORS.gold : COLORS.textMuted}
                      />
                    </View>
                    <Pressable
                      onPress={() => {
                        if (!newGroupName.trim()) return;
                        createStudyGroup({
                          name: newGroupName,
                          description: newGroupDesc,
                          color: COLORS.gold,
                          isPrivate: newGroupPrivate,
                        });
                        setNewGroupName('');
                        setNewGroupDesc('');
                        setShowCreateGroup(false);
                      }}
                      style={[styles.sendBtn, { marginTop: 8, alignItems: 'center' }]}
                    >
                      <Text style={styles.sendBtnText}>{t('save')}</Text>
                    </Pressable>
                  </View>
                )}

                <ScrollView showsVerticalScrollIndicator={false}>
                  {groups.map((grp) => {
                    const gName = language === 'ko' ? grp.nameKo : grp.nameEn;
                    const gDesc =
                      language === 'ko' ? grp.descriptionKo : grp.descriptionEn;
                    return (
                      <Pressable
                        key={grp.id}
                        onPress={() => setActiveChatGroupId(grp.id)}
                        style={styles.groupCard}
                      >
                        <View style={styles.groupTopRow}>
                          <View style={styles.groupTitleRow}>
                            <View
                              style={[styles.groupDot, { backgroundColor: grp.color }]}
                            />
                            <Text style={styles.groupName}>{gName}</Text>
                            {grp.isPrivate && (
                              <Ionicons name="lock-closed" size={12} color={COLORS.gold} />
                            )}
                          </View>

                          <Pressable
                            onPress={(e) => {
                              e.stopPropagation();
                              toggleJoinGroup(grp.id);
                            }}
                            style={[
                              styles.joinBtn,
                              grp.joined && styles.joinBtnJoined,
                            ]}
                          >
                            <Text
                              style={[
                                styles.joinBtnText,
                                grp.joined && styles.joinBtnTextJoined,
                              ]}
                            >
                              {grp.joined ? t('joinedGroup') : t('joinGroup')}
                            </Text>
                          </Pressable>
                        </View>

                        <Text style={styles.groupDesc}>{gDesc}</Text>
                        <View style={styles.groupStatsLine}>
                          <Text style={styles.groupLiveText}>
                            ● {grp.activeStudyingCount}
                            {t('studyingNowCount')} ·{' '}
                            {formatDurationEditorial(grp.combinedStudySec, language)}
                          </Text>
                          <Text style={styles.groupMemberText}>
                            {grp.memberCount}
                            {t('membersCount')} · Leaderboard →
                          </Text>
                        </View>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </>
            ) : (
              /* Group Chat View */
              <>
                <View style={styles.modalHeader}>
                  <Pressable
                    onPress={() => setActiveChatGroupId(null)}
                    style={styles.backRow}
                  >
                    <Feather name="chevron-left" size={20} color={COLORS.gold} />
                    <Text style={styles.modalTitle}>
                      {language === 'ko'
                        ? activeChatGroup.nameKo
                        : activeChatGroup.nameEn}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      setActiveChatGroupId(null);
                      setShowGroupsModal(false);
                    }}
                  >
                    <Feather name="x" size={20} color={COLORS.textPrimary} />
                  </Pressable>
                </View>

                {/* Combined Group Hours & Weekly Leaderboard (hidden in Zen Mode) */}
                {!zenMode && (
                  <View style={styles.leaderboardCard}>
                  <View style={styles.leaderboardHeader}>
                    <Text style={styles.leaderboardTitle}>{t('weeklyLeaderboardTitle')}</Text>
                    <Text style={styles.combinedHoursText}>
                      {t('combinedHoursLabel')}:{' '}
                      {formatDurationEditorial(activeChatGroup.combinedStudySec, language)}
                    </Text>
                  </View>
                  {activeChatGroup.weeklyLeaderboard.map((entry, idx) => {
                    const isBlocked = (activeChatGroup.blockedMemberIds ?? []).includes(
                      entry.userId
                    );
                    return (
                      <View key={entry.userId} style={styles.leaderboardRow}>
                        <Text style={styles.rankText}>#{idx + 1}</Text>
                        <Text style={styles.lbName}>
                          {entry.displayName}{' '}
                          <Text style={styles.commentTime}>@{entry.username}</Text>
                        </Text>
                        <Text style={styles.lbHours}>
                          {formatDurationEditorial(entry.weeklySec, language)}
                        </Text>
                        {entry.userId !== profile.id && (
                          <Pressable
                            onPress={() =>
                              toggleBlockGroupMember(activeChatGroup.id, entry.userId)
                            }
                            style={styles.blockMiniBtn}
                          >
                            <Text style={styles.blockMiniText}>
                              {isBlocked ? t('unblockMember') : t('blockMember')}
                            </Text>
                          </Pressable>
                        )}
                      </View>
                    );
                  })}
                  </View>
                )}

                <ScrollView style={{ maxHeight: 220, marginBottom: 12 }}>
                  {activeChatGroup.messages
                    .filter(
                      (m) =>
                        !(activeChatGroup.blockedMemberIds ?? []).includes(m.userId)
                    )
                    .map((m) => (
                    <View key={m.id} style={styles.commentRow}>
                      <View style={styles.commentAvatar}>
                        <Text style={styles.commentAvatarText}>
                          {m.displayName.slice(0, 1)}
                        </Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <View style={styles.commentMetaRow}>
                          <Text style={styles.commentAuthor}>{m.displayName}</Text>
                          <Text style={styles.commentTime}>
                            {formatRelativeTime(m.createdAt, language)}
                          </Text>
                        </View>
                        <Text style={styles.commentBody}>{m.body}</Text>
                      </View>
                    </View>
                  ))}
                </ScrollView>

                <View style={styles.inputBarRow}>
                  <TextInput
                    value={groupChatInput}
                    onChangeText={setGroupChatInput}
                    placeholder={t('groupChatPlaceholder')}
                    placeholderTextColor={COLORS.textMuted}
                    style={styles.chatInput}
                  />
                  <Pressable
                    onPress={() => {
                      if (!groupChatInput.trim()) return;
                      sendGroupMessage(activeChatGroup.id, groupChatInput);
                      setGroupChatInput('');
                    }}
                    style={styles.sendBtn}
                  >
                    <Text style={styles.sendBtnText}>{t('send')}</Text>
                  </Pressable>
                </View>
              </>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Accountability Nudges Modal */}
      <Modal
        visible={showNudgesModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowNudgesModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t('nudgesModalTitle')}</Text>
              <Pressable onPress={() => setShowNudgesModal(false)}>
                <Feather name="x" size={20} color={COLORS.textPrimary} />
              </Pressable>
            </View>

            <Text style={styles.sectionSmallLabel}>{t('sendNudgeToFriends')}</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8, marginBottom: 14 }}
            >
              {friends
                .filter((f) => f.isFriend)
                .sort((a, b) => Number(Boolean(a.studiedToday)) - Number(Boolean(b.studiedToday)))
                .map((fr) => (
                  <Pressable
                    key={fr.id}
                    onPress={() => {
                      sendNudge(fr.id);
                      Alert.alert('Perform', t('nudgeSent'));
                    }}
                    style={styles.quickNudgeFriendChip}
                  >
                    <Ionicons name="hand-left-outline" size={14} color={COLORS.gold} />
                    <Text style={styles.quickNudgeFriendText}>
                      {fr.displayName}
                      {fr.studiedToday === false ? ' · ⏰' : ''}
                    </Text>
                  </Pressable>
                ))}
            </ScrollView>

            <ScrollView style={{ maxHeight: 260 }}>
              {nudges.length === 0 ? (
                <Text style={styles.emptyText}>{t('nudgesEmpty')}</Text>
              ) : (
                nudges.map((n) => (
                  <View key={n.id} style={styles.nudgeRow}>
                    <Ionicons name="notifications-outline" size={18} color={COLORS.gold} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.nudgeMsg}>
                        {language === 'ko' ? n.messageKo : n.messageEn}
                      </Text>
                      <Text style={styles.commentTime}>
                        {formatRelativeTime(n.createdAt, language)}
                      </Text>
                    </View>
                  </View>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Forward Post to Chat Picker Modal */}
      <Modal
        visible={Boolean(forwardSession)}
        transparent
        animationType="slide"
        onRequestClose={() => setForwardSession(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t('forwardToChat')}</Text>
              <Pressable onPress={() => setForwardSession(null)}>
                <Feather name="x" size={20} color={COLORS.textPrimary} />
              </Pressable>
            </View>
            <ScrollView style={{ maxHeight: 280 }}>
              {threads.map((th) => (
                <Pressable
                  key={th.id}
                  onPress={() => {
                    if (!forwardSession) return;
                    forwardSessionToThread(forwardSession.id, th.id);
                    setForwardSession(null);
                    Alert.alert('Perform', t('forwardedSuccess'));
                  }}
                  style={styles.forwardThreadRow}
                >
                  <Ionicons
                    name={th.isGroup ? 'people' : 'person'}
                    size={17}
                    color={COLORS.gold}
                  />
                  <Text style={styles.commentAuthor}>{th.title}</Text>
                  <Text style={[styles.commentTime, { marginLeft: 'auto' }]}>
                    {t('send')} →
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      <MessagesInboxModal
        visible={showInboxModal}
        onClose={() => setShowInboxModal(false)}
      />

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
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  brandTitle: {
    color: COLORS.textPrimary,
    fontFamily: FONTS.serif,
    fontSize: 22,
    fontWeight: '700',
  },
  langSwitchChip: {
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  langSwitchText: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '700',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
  },
  headerPillText: {
    color: COLORS.cream,
    fontSize: 12,
    fontWeight: '600',
  },
  headerIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  unreadDot: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: COLORS.gold,
  },
  storiesRow: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 16,
  },
  storyItem: {
    alignItems: 'center',
    width: 64,
  },
  storyRing: {
    width: 58,
    height: 58,
    borderRadius: 29,
    padding: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  storyRingLive: {
    borderWidth: 2,
    borderColor: COLORS.liveGreen,
  },
  storyRingIdle: {
    borderWidth: 1.5,
    borderColor: '#2B2B26',
  },
  storyAvatar: {
    width: '100%',
    height: '100%',
    borderRadius: 26,
    backgroundColor: '#1E1E1B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  storyAvatarLetter: {
    color: COLORS.cream,
    fontSize: 18,
    fontWeight: '700',
  },
  liveDurationPill: {
    position: 'absolute',
    bottom: -4,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 999,
  },
  liveDurationText: {
    color: '#0C0C0A',
    fontSize: 9.5,
    fontWeight: '800',
  },
  storyName: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
    marginTop: 6,
  },
  postCard: {
    backgroundColor: '#050504',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#161614',
    marginBottom: 14,
    borderRadius: 20,
    overflow: 'hidden',
  },
  postHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  postAuthorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  postAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#23231F',
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  postAvatarLetter: {
    color: COLORS.gold,
    fontFamily: FONTS.serif,
    fontWeight: '700',
    fontSize: 15,
  },
  postAuthorName: {
    color: COLORS.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  comebackChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: COLORS.goldMuted,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  comebackText: {
    color: COLORS.gold,
    fontSize: 10.5,
    fontWeight: '700',
  },
  postHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  mediaWrapper: {
    width: '100%',
  },
  editorialBlock: {
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 16,
    backgroundColor: '#030303',
  },
  postSubjectLabel: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 4,
  },
  postEditorialDuration: {
    color: COLORS.textPrimary,
    fontFamily: FONTS.serif,
    fontSize: 34,
    marginBottom: 6,
  },
  postTimeRange: {
    color: COLORS.textSecondary,
    fontFamily: FONTS.mono,
    fontSize: 12.5,
    letterSpacing: 0.4,
  },
  interactionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: '#131311',
  },
  interactionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
  },
  iconActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  actionCountText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  captionSection: {
    paddingHorizontal: 16,
    paddingBottom: 14,
  },
  captionLine: {
    color: COLORS.cream,
    fontSize: 13.5,
    lineHeight: 19,
  },
  captionAuthor: {
    color: COLORS.textPrimary,
    fontWeight: '700',
    fontSize: 13.5,
  },
  previewComment: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  relativeTimeText: {
    color: COLORS.textMuted,
    fontSize: 11.5,
    marginTop: 5,
  },
  emptyBox: {
    padding: 36,
    alignItems: 'center',
  },
  emptyText: {
    color: COLORS.textSecondary,
    fontSize: 13.5,
    textAlign: 'center',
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
    gap: 10,
  },
  modalTitle: {
    color: COLORS.textPrimary,
    fontSize: 17,
    fontWeight: '700',
  },
  modalSub: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  commentRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 12,
  },
  commentAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  commentAvatarText: {
    color: COLORS.cream,
    fontWeight: '700',
    fontSize: 13,
  },
  commentMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  commentAuthor: {
    color: COLORS.textPrimary,
    fontWeight: '700',
    fontSize: 13,
  },
  commentTime: {
    color: COLORS.textMuted,
    fontSize: 11,
  },
  commentBody: {
    color: COLORS.cream,
    fontSize: 13,
    marginTop: 2,
    lineHeight: 18,
  },
  inputBarRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  chatInput: {
    flex: 1,
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    color: COLORS.textPrimary,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
  },
  sendBtn: {
    backgroundColor: COLORS.gold,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  sendBtnText: {
    color: COLORS.textOnGold,
    fontWeight: '700',
    fontSize: 13.5,
  },
  groupCard: {
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  groupTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  groupTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  groupDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  groupName: {
    color: COLORS.textPrimary,
    fontSize: 14.5,
    fontWeight: '700',
  },
  joinBtn: {
    backgroundColor: COLORS.gold,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  joinBtnJoined: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  joinBtnText: {
    color: COLORS.textOnGold,
    fontSize: 11.5,
    fontWeight: '700',
  },
  joinBtnTextJoined: {
    color: COLORS.textSecondary,
  },
  groupDesc: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    lineHeight: 17,
    marginBottom: 8,
  },
  groupStatsLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  groupLiveText: {
    color: COLORS.liveGreen,
    fontSize: 11.5,
    fontWeight: '700',
  },
  groupMemberText: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
  },
  sectionSmallLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 8,
  },
  quickNudgeFriendChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
  },
  quickNudgeFriendText: {
    color: COLORS.textPrimary,
    fontSize: 12.5,
    fontWeight: '600',
  },
  nudgeRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderSubtle,
  },
  nudgeMsg: {
    color: COLORS.textPrimary,
    fontSize: 13,
    lineHeight: 18,
  },
  nudgeHintMini: {
    color: COLORS.gold,
    fontSize: 9.5,
    fontWeight: '700',
    marginTop: 2,
  },
  taggedInlineText: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
  },
  gifCommentText: {
    color: COLORS.gold,
    fontSize: 14,
    fontWeight: '800',
    marginTop: 3,
  },
  mentionChip: {
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  mentionChipText: {
    color: COLORS.gold,
    fontSize: 11.5,
    fontWeight: '600',
  },
  createGroupPill: {
    backgroundColor: COLORS.goldMuted,
    borderWidth: 1,
    borderColor: COLORS.gold,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  createGroupPillText: {
    color: COLORS.gold,
    fontSize: 11.5,
    fontWeight: '700',
  },
  createGroupCard: {
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 12,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  leaderboardCard: {
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 12,
  },
  leaderboardHeader: {
    marginBottom: 8,
  },
  leaderboardTitle: {
    color: COLORS.textPrimary,
    fontSize: 13.5,
    fontWeight: '700',
  },
  combinedHoursText: {
    color: COLORS.sage,
    fontSize: 11.5,
    marginTop: 2,
  },
  leaderboardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 5,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderSubtle,
  },
  rankText: {
    color: COLORS.gold,
    fontSize: 12,
    fontWeight: '800',
    width: 24,
  },
  lbName: {
    color: COLORS.textPrimary,
    fontSize: 12.5,
    fontWeight: '600',
    flex: 1,
  },
  lbHours: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontFamily: FONTS.mono,
  },
  blockMiniBtn: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  blockMiniText: {
    color: COLORS.danger,
    fontSize: 10.5,
    fontWeight: '600',
  },
  forwardThreadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderSubtle,
  },
  zenPillActive: {
    backgroundColor: COLORS.gold,
    borderColor: COLORS.gold,
  },
  zenPillTextActive: {
    color: COLORS.textOnGold,
    fontWeight: '700',
  },
  zenBanner: {
    marginHorizontal: 16,
    marginVertical: 10,
    backgroundColor: 'rgba(140, 179, 105, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(140, 179, 105, 0.35)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  zenBannerText: {
    color: COLORS.cream,
    fontSize: 12,
    flex: 1,
  },
  outcomeTagPill: {
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  outcomeTagText: {
    color: COLORS.textSecondary,
    fontSize: 10.5,
    fontWeight: '600',
  },
});
