import { Feather, Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import React, { useMemo, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Linking,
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
import { GIF_CATALOG } from '../data/seedData';
import { COLORS } from '../theme/colors';
import { ChatMessage, ChatThread } from '../types';
import { formatDurationEditorial, formatRelativeTime } from '../utils/format';

interface MessagesInboxModalProps {
  visible: boolean;
  onClose: () => void;
  initialThreadId?: string | null;
}

const REACTION_EMOJIS = ['❤️', '🔥', '👏', '💯'];

export const MessagesInboxModal: React.FC<MessagesInboxModalProps> = ({
  visible,
  onClose,
  initialThreadId = null,
}) => {
  const {
    language,
    t,
    profile,
    friends,
    sessions,
    threads,
    sendChatMessage,
    toggleMessageReaction,
    unsendChatMessage,
    markThreadRead,
    upgradeDmToGroup,
  } = usePerform();

  const [filter, setFilter] = useState<'all' | 'unread' | 'groups'>('all');
  const [activeThreadId, setActiveThreadId] = useState<string | null>(initialThreadId);
  const [composerText, setComposerText] = useState('');
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [actionTargetMsg, setActionTargetMsg] = useState<ChatMessage | null>(null);
  const [showGifBar, setShowGifBar] = useState(false);

  // Upgrade DM -> Private Study Group modal state
  const [showUpgradeForm, setShowUpgradeForm] = useState(false);
  const [upgradeTitle, setUpgradeTitle] = useState('');
  const [selectedExtraIds, setSelectedExtraIds] = useState<string[]>([]);

  const filteredThreads = useMemo(() => {
    return threads.filter((th) => {
      if (filter === 'unread') return th.unreadCount > 0;
      if (filter === 'groups') return th.isGroup;
      return true;
    });
  }, [threads, filter]);

  const activeThread: ChatThread | null = useMemo(
    () => threads.find((th) => th.id === activeThreadId) ?? null,
    [threads, activeThreadId]
  );

  const openThread = (th: ChatThread) => {
    setActiveThreadId(th.id);
    markThreadRead(th.id);
    setReplyingTo(null);
  };

  const renderMessageTextWithLinks = (text: string, isMine: boolean) => {
    const parts = text.split(/(https?:\/\/[^\s]+)/g);
    return (
      <Text style={[styles.bubbleText, isMine && styles.bubbleTextMine]}>
        {parts.map((part, idx) => {
          if (/^https?:\/\//.test(part)) {
            return (
              <Text
                key={idx}
                onPress={() => Linking.openURL(part).catch(() => {})}
                style={[styles.linkText, isMine && styles.linkTextMine]}
              >
                {part}
              </Text>
            );
          }
          return <Text key={idx}>{part}</Text>;
        })}
      </Text>
    );
  };

  const handleSend = (gifLabel?: string) => {
    if (!activeThread) return;
    if (!composerText.trim() && !gifLabel) return;
    sendChatMessage(activeThread.id, {
      body: composerText,
      replyToMessageId: replyingTo?.id,
      replyPreviewText: replyingTo
        ? replyingTo.body || replyingTo.gifLabel || 'Post'
        : undefined,
      gifLabel,
    });
    setComposerText('');
    setReplyingTo(null);
    setShowGifBar(false);
  };

  const handleUpgradeSubmit = () => {
    if (!activeThread) return;
    const newThreadId = upgradeDmToGroup(
      activeThread.id,
      upgradeTitle,
      selectedExtraIds
    );
    setShowUpgradeForm(false);
    setUpgradeTitle('');
    setSelectedExtraIds([]);
    setActiveThreadId(newThreadId);
    Alert.alert('Perform', t('upgradedToGroupSuccess'));
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={() => {
        setActiveThreadId(null);
        onClose();
      }}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.backdrop}
      >
        <View style={styles.sheet}>
          {!activeThread ? (
            /* Inbox Thread List View */
            <>
              <View style={styles.header}>
                <Text style={styles.title}>{t('inboxTitle')}</Text>
                <Pressable onPress={onClose} style={styles.closeBtn}>
                  <Feather name="x" size={18} color={COLORS.textPrimary} />
                </Pressable>
              </View>

              <View style={styles.filterRow}>
                {(
                  [
                    { key: 'all', label: t('filterAll') },
                    { key: 'unread', label: t('filterUnread') },
                    { key: 'groups', label: t('filterGroups') },
                  ] as const
                ).map((f) => {
                  const active = filter === f.key;
                  return (
                    <Pressable
                      key={f.key}
                      onPress={() => setFilter(f.key)}
                      style={[styles.filterChip, active && styles.filterChipActive]}
                    >
                      <Text
                        style={[
                          styles.filterChipText,
                          active && styles.filterChipTextActive,
                        ]}
                      >
                        {f.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <ScrollView showsVerticalScrollIndicator={false}>
                {filteredThreads.map((th) => {
                  const lastMsg = th.messages[th.messages.length - 1];
                  const preview = lastMsg
                    ? lastMsg.unsent
                      ? t('unsentPlaceholder')
                      : lastMsg.body || lastMsg.gifLabel || 'Forwarded timelapse'
                    : '';
                  return (
                    <Pressable
                      key={th.id}
                      onPress={() => openThread(th)}
                      style={styles.threadRow}
                    >
                      <View
                        style={[
                          styles.threadAvatar,
                          th.isGroup && styles.threadAvatarGroup,
                        ]}
                      >
                        <Ionicons
                          name={th.isGroup ? 'people' : 'person'}
                          size={18}
                          color={th.isGroup ? COLORS.gold : COLORS.cream}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <View style={styles.threadTop}>
                          <Text style={styles.threadTitle}>{th.title}</Text>
                          <Text style={styles.threadTime}>
                            {formatRelativeTime(th.lastMessageAt, language)}
                          </Text>
                        </View>
                        <Text numberOfLines={1} style={styles.threadPreview}>
                          {preview}
                        </Text>
                      </View>
                      {th.unreadCount > 0 && (
                        <View style={styles.unreadBadge}>
                          <Text style={styles.unreadBadgeText}>{th.unreadCount}</Text>
                        </View>
                      )}
                    </Pressable>
                  );
                })}
              </ScrollView>
            </>
          ) : (
            /* Active Conversation Thread View */
            <>
              <View style={styles.header}>
                <Pressable
                  onPress={() => setActiveThreadId(null)}
                  style={styles.backRow}
                >
                  <Feather name="chevron-left" size={20} color={COLORS.gold} />
                  <View>
                    <Text style={styles.title}>{activeThread.title}</Text>
                    <Text style={styles.threadSub}>
                      {activeThread.isGroup
                        ? `${activeThread.participantIds.length} ${t('membersCount')}`
                        : 'Direct Accountability Chat'}
                    </Text>
                  </View>
                </Pressable>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  {!activeThread.isGroup && (
                    <Pressable
                      onPress={() => setShowUpgradeForm((v) => !v)}
                      style={styles.upgradeBtn}
                    >
                      <Ionicons name="people-outline" size={14} color={COLORS.gold} />
                      <Text style={styles.upgradeBtnText}>+ Group</Text>
                    </Pressable>
                  )}
                  <Pressable
                    onPress={() => {
                      setActiveThreadId(null);
                      onClose();
                    }}
                    style={styles.closeBtn}
                  >
                    <Feather name="x" size={18} color={COLORS.textPrimary} />
                  </Pressable>
                </View>
              </View>

              {/* Upgrade 1-on-1 DM to Private Study Group inline sheet */}
              {showUpgradeForm && (
                <View style={styles.upgradeCard}>
                  <Text style={styles.upgradeTitle}>{t('upgradeToGroup')}</Text>
                  <TextInput
                    value={upgradeTitle}
                    onChangeText={setUpgradeTitle}
                    placeholder={t('groupNamePlaceholder')}
                    placeholderTextColor={COLORS.textMuted}
                    style={styles.upgradeInput}
                  />
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 6, marginBottom: 10 }}
                  >
                    {friends
                      .filter(
                        (f) =>
                          f.isFriend && !activeThread.participantIds.includes(f.id)
                      )
                      .map((fr) => {
                        const picked = selectedExtraIds.includes(fr.id);
                        return (
                          <Pressable
                            key={fr.id}
                            onPress={() =>
                              setSelectedExtraIds((prev) =>
                                picked
                                  ? prev.filter((id) => id !== fr.id)
                                  : [...prev, fr.id]
                              )
                            }
                            style={[styles.filterChip, picked && styles.filterChipActive]}
                          >
                            <Text
                              style={[
                                styles.filterChipText,
                                picked && styles.filterChipTextActive,
                              ]}
                            >
                              +{fr.displayName}
                            </Text>
                          </Pressable>
                        );
                      })}
                  </ScrollView>
                  <Pressable onPress={handleUpgradeSubmit} style={styles.goldBtn}>
                    <Text style={styles.goldBtnText}>{t('upgradeToGroup')}</Text>
                  </Pressable>
                </View>
              )}

              <ScrollView style={styles.messagesScroll} showsVerticalScrollIndicator={false}>
                {activeThread.messages.map((msg, mIdx) => {
                  const isMine = msg.senderId === profile.id;
                  const isLast = mIdx === activeThread.messages.length - 1;
                  const seenByOther = msg.readByUserIds.some((id) => id !== profile.id);
                  const forwardedSess = msg.forwardedSessionId
                    ? sessions.find((s) => s.id === msg.forwardedSessionId)
                    : undefined;
                  const reactionEntries = Object.entries(msg.reactions ?? {});

                  return (
                    <Pressable
                      key={msg.id}
                      onLongPress={() => setActionTargetMsg(msg)}
                      style={[
                        styles.msgBlock,
                        isMine ? styles.msgBlockMine : styles.msgBlockOther,
                      ]}
                    >
                      {!isMine && activeThread.isGroup && (
                        <Text style={styles.senderCaption}>{msg.senderName}</Text>
                      )}

                      {msg.replyPreviewText && !msg.unsent && (
                        <View style={styles.replyQuoteBox}>
                          <Text numberOfLines={1} style={styles.replyQuoteText}>
                            ↩ {msg.replyPreviewText}
                          </Text>
                        </View>
                      )}

                      {forwardedSess && !msg.unsent && (
                        <View style={styles.forwardedCard}>
                          <View
                            style={[
                              styles.dot,
                              { backgroundColor: forwardedSess.subjectColor },
                            ]}
                          />
                          <View style={{ flex: 1 }}>
                            <Text style={styles.forwardedTitle}>
                              {language === 'ko'
                                ? forwardedSess.subjectNameKo
                                : forwardedSess.subjectNameEn}{' '}
                              · {formatDurationEditorial(forwardedSess.durationSec, language)}
                            </Text>
                            <Text numberOfLines={1} style={styles.forwardedSub}>
                              @{forwardedSess.username} · {forwardedSess.note || 'Timelapse'}
                            </Text>
                          </View>
                        </View>
                      )}

                      <View
                        style={[
                          styles.bubble,
                          isMine ? styles.bubbleMine : styles.bubbleOther,
                          msg.unsent && styles.bubbleUnsent,
                        ]}
                      >
                        {msg.unsent ? (
                          <Text style={styles.unsentText}>{t('unsentPlaceholder')}</Text>
                        ) : (
                          <>
                            {msg.gifLabel && (
                              <Text style={styles.gifBadgeText}>{msg.gifLabel}</Text>
                            )}
                            {msg.body ? renderMessageTextWithLinks(msg.body, isMine) : null}
                          </>
                        )}
                      </View>

                      {reactionEntries.length > 0 && (
                        <View style={styles.reactionsRow}>
                          {reactionEntries.map(([emoji, users]) => (
                            <Pressable
                              key={emoji}
                              onPress={() =>
                                toggleMessageReaction(activeThread.id, msg.id, emoji)
                              }
                              style={styles.reactionPill}
                            >
                              <Text style={styles.reactionText}>
                                {emoji} {users.length}
                              </Text>
                            </Pressable>
                          ))}
                        </View>
                      )}

                      {isLast && isMine && seenByOther && !msg.unsent && (
                        <Text style={styles.seenCaption}>{t('seenLabel')}</Text>
                      )}
                    </Pressable>
                  );
                })}
              </ScrollView>

              {/* Inline Message Long-Press Action Bar */}
              {actionTargetMsg && (
                <View style={styles.msgActionsStrip}>
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    {REACTION_EMOJIS.map((em) => (
                      <Pressable
                        key={em}
                        onPress={() => {
                          toggleMessageReaction(activeThread.id, actionTargetMsg.id, em);
                          setActionTargetMsg(null);
                        }}
                      >
                        <Text style={{ fontSize: 18 }}>{em}</Text>
                      </Pressable>
                    ))}
                  </View>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Pressable
                      onPress={() => {
                        setReplyingTo(actionTargetMsg);
                        setActionTargetMsg(null);
                      }}
                      style={styles.miniActionBtn}
                    >
                      <Text style={styles.miniActionText}>{t('replyAction')}</Text>
                    </Pressable>
                    <Pressable
                      onPress={async () => {
                        await Clipboard.setStringAsync(
                          actionTargetMsg.body || actionTargetMsg.gifLabel || ''
                        );
                        setActionTargetMsg(null);
                      }}
                      style={styles.miniActionBtn}
                    >
                      <Text style={styles.miniActionText}>{t('copyAction')}</Text>
                    </Pressable>
                    {actionTargetMsg.senderId === profile.id && !actionTargetMsg.unsent && (
                      <Pressable
                        onPress={() => {
                          unsendChatMessage(activeThread.id, actionTargetMsg.id);
                          setActionTargetMsg(null);
                        }}
                        style={styles.miniActionBtn}
                      >
                        <Text style={[styles.miniActionText, { color: COLORS.danger }]}>
                          {t('unsendAction')}
                        </Text>
                      </Pressable>
                    )}
                    <Pressable onPress={() => setActionTargetMsg(null)}>
                      <Feather name="x" size={16} color={COLORS.textMuted} />
                    </Pressable>
                  </View>
                </View>
              )}

              {/* Replying-To Banner */}
              {replyingTo && (
                <View style={styles.replyingBanner}>
                  <Text numberOfLines={1} style={styles.replyingText}>
                    {t('replyAction')}: {replyingTo.body || replyingTo.gifLabel}
                  </Text>
                  <Pressable onPress={() => setReplyingTo(null)}>
                    <Feather name="x" size={15} color={COLORS.textMuted} />
                  </Pressable>
                </View>
              )}

              {/* GIF Picker Strip */}
              {showGifBar && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 7, paddingBottom: 8 }}
                >
                  {GIF_CATALOG.map((g) => (
                    <Pressable
                      key={g.id}
                      onPress={() => handleSend(g.label)}
                      style={styles.gifChip}
                    >
                      <Text style={styles.gifChipText}>{g.label}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              )}

              {/* Composer */}
              <View style={styles.composerRow}>
                <Pressable
                  onPress={() => setShowGifBar((v) => !v)}
                  style={styles.gifBtn}
                >
                  <Text style={styles.gifBtnText}>{t('pickGifBtn')}</Text>
                </Pressable>
                <TextInput
                  value={composerText}
                  onChangeText={setComposerText}
                  placeholder={t('messagePlaceholder')}
                  placeholderTextColor={COLORS.textMuted}
                  style={styles.composerInput}
                />
                <Pressable onPress={() => handleSend()} style={styles.sendBtn}>
                  <Ionicons name="send" size={16} color={COLORS.textOnGold} />
                </Pressable>
              </View>
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.82)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 18,
    height: '86%',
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
  threadSub: {
    color: COLORS.textSecondary,
    fontSize: 11,
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  filterChip: {
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  filterChipActive: {
    backgroundColor: COLORS.cream,
    borderColor: COLORS.cream,
  },
  filterChipText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  filterChipTextActive: {
    color: COLORS.textOnCream,
    fontWeight: '700',
  },
  threadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderSubtle,
  },
  threadAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  threadAvatarGroup: {
    borderWidth: 1,
    borderColor: COLORS.gold,
  },
  threadTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  threadTitle: {
    color: COLORS.textPrimary,
    fontSize: 14.5,
    fontWeight: '700',
  },
  threadTime: {
    color: COLORS.textMuted,
    fontSize: 11,
  },
  threadPreview: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    marginTop: 2,
  },
  unreadBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: COLORS.gold,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  unreadBadgeText: {
    color: COLORS.textOnGold,
    fontSize: 11,
    fontWeight: '800',
  },
  upgradeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.goldMuted,
    borderWidth: 1,
    borderColor: COLORS.gold,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  upgradeBtnText: {
    color: COLORS.gold,
    fontSize: 11.5,
    fontWeight: '700',
  },
  upgradeCard: {
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 10,
  },
  upgradeTitle: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 8,
  },
  upgradeInput: {
    backgroundColor: COLORS.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    color: COLORS.textPrimary,
    paddingHorizontal: 11,
    paddingVertical: 8,
    fontSize: 13,
    marginBottom: 8,
  },
  goldBtn: {
    backgroundColor: COLORS.gold,
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: 'center',
  },
  goldBtnText: {
    color: COLORS.textOnGold,
    fontSize: 13,
    fontWeight: '700',
  },
  messagesScroll: {
    flex: 1,
    marginBottom: 8,
  },
  msgBlock: {
    marginBottom: 10,
    maxWidth: '82%',
  },
  msgBlockMine: {
    alignSelf: 'flex-end',
    alignItems: 'flex-end',
  },
  msgBlockOther: {
    alignSelf: 'flex-start',
    alignItems: 'flex-start',
  },
  senderCaption: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginBottom: 3,
    marginLeft: 4,
  },
  replyQuoteBox: {
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderLeftWidth: 2,
    borderLeftColor: COLORS.gold,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    marginBottom: 4,
  },
  replyQuoteText: {
    color: COLORS.textSecondary,
    fontSize: 11,
  },
  forwardedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 9,
    marginBottom: 4,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  forwardedTitle: {
    color: COLORS.textPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  forwardedSub: {
    color: COLORS.textSecondary,
    fontSize: 11,
  },
  bubble: {
    borderRadius: 16,
    paddingHorizontal: 13,
    paddingVertical: 9,
  },
  bubbleMine: {
    backgroundColor: COLORS.gold,
  },
  bubbleOther: {
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  bubbleUnsent: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  bubbleText: {
    color: COLORS.textPrimary,
    fontSize: 13.5,
    lineHeight: 19,
  },
  bubbleTextMine: {
    color: COLORS.textOnGold,
    fontWeight: '500',
  },
  linkText: {
    color: COLORS.gold,
    textDecorationLine: 'underline',
  },
  linkTextMine: {
    color: '#1A1A14',
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  unsentText: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontStyle: 'italic',
  },
  gifBadgeText: {
    color: COLORS.cream,
    fontSize: 15,
    fontWeight: '800',
    marginBottom: 2,
  },
  reactionsRow: {
    flexDirection: 'row',
    gap: 4,
    marginTop: 4,
  },
  reactionPill: {
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  reactionText: {
    color: COLORS.cream,
    fontSize: 11,
  },
  seenCaption: {
    color: COLORS.textMuted,
    fontSize: 10,
    marginTop: 3,
  },
  msgActionsStrip: {
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 14,
    padding: 10,
    borderWidth: 1,
    borderColor: COLORS.gold,
    marginBottom: 8,
    gap: 8,
  },
  miniActionBtn: {
    backgroundColor: COLORS.surface,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  miniActionText: {
    color: COLORS.cream,
    fontSize: 11.5,
    fontWeight: '600',
  },
  replyingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 6,
  },
  replyingText: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
    flex: 1,
  },
  gifChip: {
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  gifChipText: {
    color: COLORS.cream,
    fontSize: 12,
    fontWeight: '700',
  },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 4,
  },
  gifBtn: {
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  gifBtnText: {
    color: COLORS.gold,
    fontSize: 11.5,
    fontWeight: '800',
  },
  composerInput: {
    flex: 1,
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    color: COLORS.textPrimary,
    paddingHorizontal: 13,
    paddingVertical: 10,
    fontSize: 13.5,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: COLORS.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
