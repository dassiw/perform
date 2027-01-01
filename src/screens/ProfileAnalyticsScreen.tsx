import { Feather, Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import React, { useMemo, useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BatteryGuideModal } from '../components/BatteryGuideModal';
import { ShareStickerModal } from '../components/ShareStickerModal';
import { TimelapseEditorModal } from '../components/TimelapseEditorModal';
import { TimelapsePlayer } from '../components/TimelapsePlayer';
import { usePerform } from '../context/PerformContext';
import { COLORS, FONTS } from '../theme/colors';
import { AnalyticsPeriod, StudySession } from '../types';
import {
  buildCalendarHeatmap,
  computePeriodStats,
  computeWeeklyConsistency,
} from '../utils/analytics';
import { formatDurationEditorial, formatTimeRange } from '../utils/format';

export const ProfileAnalyticsScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const {
    language,
    toggleLanguage,
    t,
    weekdays,
    profile,
    updateProfile,
    zenMode,
    toggleZenMode,
    subjects,
    mySessions,
    draftSessions,
    saveOrUpdateSession,
    updateSessionVisibility,
    deleteSession,
    friends,
    toggleFriend,
    toggleFriendMute,
    toggleFriendLiveAlert,
    groups,
    toggleBlockGroupMember,
    sendNudge,
    cloudConnected,
    cloudUserEmail,
    signInCloud,
    signUpCloud,
    signOutCloud,
  } = usePerform();

  const [subTab, setSubTab] = useState<'analytics' | 'archive'>('analytics');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string | 'all'>('all');
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [showDraftsOnly, setShowDraftsOnly] = useState(false);
  const [period, setPeriod] = useState<AnalyticsPeriod>('week');
  const [weekOffset, setWeekOffset] = useState(0);

  // Modals
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [showFriendsModal, setShowFriendsModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showBatteryGuide, setShowBatteryGuide] = useState(false);
  const [inspectedSession, setInspectedSession] = useState<StudySession | null>(null);
  const [editingSession, setEditingSession] = useState<StudySession | null>(null);
  const [stickerSession, setStickerSession] = useState<StudySession | null>(null);

  // Edit profile form
  const [draftName, setDraftName] = useState(profile.displayName);
  const [draftUsername, setDraftUsername] = useState(profile.username);
  const [draftGoalDays, setDraftGoalDays] = useState(profile.weeklyGoalDays);

  // Cloud auth form
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [authStatus, setAuthStatus] = useState<string | null>(null);

  // Top-level profile metrics
  const friendCount = useMemo(() => friends.filter((f) => f.isFriend).length, [friends]);
  const allTimeTotalSec = useMemo(
    () => mySessions.reduce((sum, s) => sum + s.durationSec, 0),
    [mySessions]
  );
  const longestSessionSec = useMemo(
    () => mySessions.reduce((max, s) => Math.max(max, s.durationSec), 0),
    [mySessions]
  );

  const outcomeCounts = useMemo(() => {
    const counts = { completed: 0, progress: 0, blocked: 0 };
    mySessions.forEach((s) => {
      if (s.outcome === 'completed') counts.completed += 1;
      else if (s.outcome === 'progress') counts.progress += 1;
      else if (s.outcome === 'blocked') counts.blocked += 1;
    });
    return counts;
  }, [mySessions]);

  const consistency = useMemo(
    () => computeWeeklyConsistency(mySessions, profile.weeklyGoalDays),
    [mySessions, profile.weeklyGoalDays]
  );

  const stats = useMemo(
    () => computePeriodStats(mySessions, period, selectedSubjectId, weekOffset),
    [mySessions, period, selectedSubjectId, weekOffset]
  );

  const heatmapColumns = useMemo(() => buildCalendarHeatmap(mySessions, 13), [mySessions]);

  const subjectBreakdown = useMemo(() => {
    const totals = new Map<string, number>();
    mySessions.forEach((s) => {
      totals.set(s.subjectId, (totals.get(s.subjectId) ?? 0) + s.durationSec);
    });
    return subjects
      .map((subj) => ({
        subject: subj,
        sec: totals.get(subj.id) ?? 0,
      }))
      .filter((item) => item.sec > 0)
      .sort((a, b) => b.sec - a.sec);
  }, [mySessions, subjects]);

  const filteredArchive = useMemo(() => {
    if (showDraftsOnly) return draftSessions;
    return mySessions.filter((s) => {
      if (selectedSubjectId !== 'all' && s.subjectId !== selectedSubjectId) return false;
      if (selectedGroupId && s.groupId !== selectedGroupId) return false;
      return true;
    });
  }, [mySessions, draftSessions, selectedSubjectId, selectedGroupId, showDraftsOnly]);

  const inviteUrl = `https://perform.app/join/@${profile.inviteCode ?? profile.username}`;

  const cyclePeriod = () => {
    const order: AnalyticsPeriod[] = ['week', 'day', 'month', 'all'];
    const next = order[(order.indexOf(period) + 1) % order.length];
    setPeriod(next);
  };

  const periodLabel = useMemo(() => {
    if (period === 'day') return t('periodDay');
    if (period === 'week') return t('periodWeek');
    if (period === 'month') return t('periodMonth');
    return t('periodAll');
  }, [period, t]);

  // Chart scale (default 3 hours = 10800s matching screenshot 1; expands if a day is higher)
  const maxDaySec = Math.max(
    3 * 3600,
    ...stats.weeklyBuckets.map((b) => b.totalSec)
  );
  const chartHeight = 148;
  const avgRatio =
    stats.dailyAvgSec > 0 ? Math.min(1, stats.dailyAvgSec / maxDaySec) : 0;

  const handleCloudAuth = async () => {
    setAuthStatus(null);
    if (!authEmail.trim() || !authPassword.trim()) {
      setAuthStatus('Please enter email and password.');
      return;
    }
    const res =
      authMode === 'signin'
        ? await signInCloud(authEmail.trim(), authPassword)
        : await signUpCloud(authEmail.trim(), authPassword, profile.username);
    if (res.error) {
      setAuthStatus(res.error);
    } else {
      setAuthStatus('Connected to Supabase Cloud!');
      setAuthPassword('');
    }
  };

  return (
    <View style={[styles.root, { paddingTop: Math.max(insets.top, 10) }]}>
      {/* Top Header */}
      <View style={styles.topBar}>
        <Pressable onPress={toggleLanguage} style={styles.langPill}>
          <Text style={styles.langPillText}>{language === 'ko' ? '한국어' : 'EN'}</Text>
        </Pressable>

        <Text style={styles.usernameTitle}>@{profile.username}</Text>

        <Pressable
          onPress={() => setShowSettingsModal(true)}
          style={styles.menuCircleBtn}
          accessibilityLabel="Open settings"
        >
          <Feather name="menu" size={19} color={COLORS.cream} />
        </Pressable>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom + 94, 110) }}
      >
        {/* Profile Header Row */}
        <View style={styles.profileSummaryRow}>
          <View style={styles.avatarLarge}>
            <Text style={styles.avatarInitials}>
              {profile.displayName.slice(0, 1).toUpperCase()}
            </Text>
          </View>

          <View style={styles.profileRightCol}>
            <View style={styles.nameAndStreakRow}>
              <Text style={styles.displayNameText}>{profile.displayName}</Text>
              <Pressable
                onPress={() => {
                  setDraftName(profile.displayName);
                  setDraftUsername(profile.username);
                  setDraftGoalDays(profile.weeklyGoalDays);
                  setShowEditProfile(true);
                }}
                style={styles.streakBadge}
              >
                <Ionicons name="flame-outline" size={13} color={COLORS.textSecondary} />
                <Text style={styles.streakCountText}>{consistency.streakWeeks}</Text>
                <Text style={styles.streakGoalText}>
                  {consistency.currentWeekDays}/{profile.weeklyGoalDays}
                </Text>
                <Feather name="chevron-right" size={13} color={COLORS.textMuted} />
              </Pressable>
            </View>

            <View style={styles.metricsThreeCol}>
              {zenMode ? (
                <View style={styles.metricCol}>
                  <Text style={styles.metricVal}>{outcomeCounts.completed}</Text>
                  <Text style={styles.metricLabel}>{t('completedOutcomesLabel')}</Text>
                </View>
              ) : (
                <Pressable onPress={() => setShowFriendsModal(true)} style={styles.metricCol}>
                  <Text style={styles.metricVal}>{friendCount}</Text>
                  <Text style={styles.metricLabel}>{t('friends')}</Text>
                </Pressable>
              )}
              <View style={styles.metricCol}>
                <Text style={styles.metricVal}>
                  {formatDurationEditorial(allTimeTotalSec, language)}
                </Text>
                <Text style={styles.metricLabel}>{t('allTime')}</Text>
              </View>
              <View style={styles.metricCol}>
                <Text style={styles.metricVal}>
                  {formatDurationEditorial(longestSessionSec, language)}
                </Text>
                <Text style={styles.metricLabel}>{t('longestRecord')}</Text>
              </View>
            </View>
          </View>
        </View>

        {/* Edit Profile + Add Friends Buttons Row */}
        <View style={styles.actionButtonsRow}>
          <Pressable
            onPress={() => {
              setDraftName(profile.displayName);
              setDraftUsername(profile.username);
              setDraftGoalDays(profile.weeklyGoalDays);
              setShowEditProfile(true);
            }}
            style={styles.editProfileBtn}
          >
            <Text style={styles.editProfileBtnText}>{t('editProfile')}</Text>
          </Pressable>

          <Pressable
            onPress={() => setShowFriendsModal(true)}
            style={styles.addFriendsBtn}
          >
            <Text style={styles.addFriendsBtnText}>{t('addFriends')}</Text>
          </Pressable>
        </View>

        {/* 2-Icon Sub-Tab Bar (Analytics Line Icon | Timelapse Grid Icon) */}
        <View style={styles.subTabsBar}>
          <Pressable
            onPress={() => setSubTab('analytics')}
            style={[styles.subTabItem, subTab === 'analytics' && styles.subTabItemActive]}
          >
            <Feather
              name="trending-up"
              size={20}
              color={subTab === 'analytics' ? COLORS.cream : COLORS.textMuted}
            />
          </Pressable>
          <Pressable
            onPress={() => setSubTab('archive')}
            style={[styles.subTabItem, subTab === 'archive' && styles.subTabItemActive]}
          >
            <Feather
              name="grid"
              size={19}
              color={subTab === 'archive' ? COLORS.cream : COLORS.textMuted}
            />
          </Pressable>
        </View>

        {/* Horizontal Subject, Group & Draft Filter Pills */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterPillsRow}
        >
          <Pressable
            onPress={() => {
              setSelectedSubjectId('all');
              setSelectedGroupId(null);
              setShowDraftsOnly(false);
            }}
            style={[
              styles.filterPill,
              selectedSubjectId === 'all' && !selectedGroupId && !showDraftsOnly && styles.filterPillActive,
            ]}
          >
            <Text
              style={[
                styles.filterPillText,
                selectedSubjectId === 'all' && !selectedGroupId && !showDraftsOnly && styles.filterPillTextActive,
              ]}
            >
              {t('all')}
            </Text>
          </Pressable>

          {subTab === 'archive' && draftSessions.length > 0 && (
            <Pressable
              onPress={() => {
                setShowDraftsOnly((v) => !v);
                setSelectedSubjectId('all');
                setSelectedGroupId(null);
              }}
              style={[styles.filterPill, showDraftsOnly && styles.filterPillActive]}
            >
              <Feather
                name="edit-3"
                size={12}
                color={showDraftsOnly ? COLORS.textOnCream : COLORS.gold}
              />
              <Text
                style={[
                  styles.filterPillText,
                  showDraftsOnly && styles.filterPillTextActive,
                ]}
              >
                {t('drafts')} ({draftSessions.length})
              </Text>
            </Pressable>
          )}

          {subjects.map((subj) => {
            const active = selectedSubjectId === subj.id && !showDraftsOnly;
            const label = language === 'ko' ? subj.nameKo : subj.nameEn;
            return (
              <Pressable
                key={subj.id}
                onPress={() => {
                  setSelectedSubjectId(subj.id);
                  setShowDraftsOnly(false);
                }}
                style={[styles.filterPill, active && styles.filterPillActive]}
              >
                <View style={[styles.pillDot, { backgroundColor: subj.color }]} />
                <Text
                  style={[styles.filterPillText, active && styles.filterPillTextActive]}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}

          {subTab === 'archive' &&
            groups
              .filter((g) => g.joined)
              .map((g) => {
                const active = selectedGroupId === g.id && !showDraftsOnly;
                return (
                  <Pressable
                    key={g.id}
                    onPress={() => {
                      setSelectedGroupId(active ? null : g.id);
                      setShowDraftsOnly(false);
                    }}
                    style={[styles.filterPill, active && styles.filterPillActive]}
                  >
                    <Ionicons
                      name="people"
                      size={12}
                      color={active ? COLORS.textOnCream : g.color}
                    />
                    <Text
                      style={[
                        styles.filterPillText,
                        active && styles.filterPillTextActive,
                      ]}
                    >
                      {language === 'ko' ? g.nameKo : g.nameEn}
                    </Text>
                  </Pressable>
                );
              })}
        </ScrollView>

        {subTab === 'analytics' ? (
          <View style={styles.analyticsSection}>
            {/* Primary Weekly / Period Analytics Card (matches Screenshot 1) */}
            <View style={styles.analyticsCard}>
              <View style={styles.periodSwitcherRow}>
                <Pressable
                  onPress={() => setWeekOffset((w) => w - 1)}
                  style={styles.chevronBtn}
                >
                  <Feather name="chevron-left" size={18} color={COLORS.textMuted} />
                </Pressable>

                <Pressable onPress={cyclePeriod} style={styles.periodPillBtn}>
                  <Text style={styles.periodPillText}>{periodLabel}</Text>
                  <Feather name="repeat" size={12} color={COLORS.textSecondary} />
                </Pressable>

                <Pressable
                  disabled={weekOffset >= 0}
                  onPress={() => setWeekOffset((w) => Math.min(0, w + 1))}
                  style={styles.chevronBtn}
                >
                  <Feather
                    name="chevron-right"
                    size={18}
                    color={weekOffset >= 0 ? '#2A2A26' : COLORS.textMuted}
                  />
                </Pressable>
              </View>

              {/* Editorial Serif Totals Grid */}
              <View style={styles.editorialStatsGrid}>
                <View style={styles.totalCol}>
                  <Text style={styles.statSmallCaption}>{t('totalTime')}</Text>
                  <Text style={styles.editorialHugeValue}>
                    {formatDurationEditorial(stats.totalSec, language)}
                  </Text>
                </View>

                <View style={styles.averagesCol}>
                  <View style={styles.avgBlock}>
                    <Text style={styles.statSmallCaption}>{t('dailyAvg')}</Text>
                    <Text style={styles.editorialMidValue}>
                      {formatDurationEditorial(stats.dailyAvgSec, language)}
                    </Text>
                  </View>
                  <View style={styles.avgBlock}>
                    <Text style={styles.statSmallCaption}>{t('sessionAvg')}</Text>
                    <Text style={styles.editorialMidValue}>
                      {formatDurationEditorial(stats.sessionAvgSec, language)}
                    </Text>
                  </View>
                </View>
              </View>

              {/* Stacked Sage-Green Weekly Bar Chart */}
              <View style={styles.chartOuter}>
                <View style={[styles.chartPlotArea, { height: chartHeight }]}>
                  {/* Horizontal Grid Lines (3h, 2h, 1h) */}
                  {[1, 2 / 3, 1 / 3].map((ratio, idx) => (
                    <View
                      key={idx}
                      style={[
                        styles.gridLine,
                        { bottom: Math.round(ratio * chartHeight) },
                      ]}
                    />
                  ))}

                  {/* Dashed Average Line */}
                  {avgRatio > 0 && (
                    <View
                      style={[
                        styles.avgDashedLine,
                        { bottom: Math.round(avgRatio * chartHeight) },
                      ]}
                    />
                  )}

                  {/* 7 Day Stacked Bar Columns */}
                  <View style={styles.barsColumnsRow}>
                    {stats.weeklyBuckets.map((bucket) => {
                      const hasStudy = bucket.totalSec > 0;
                      const segments =
                        bucket.segmentsSec.length > 0 ? bucket.segmentsSec : [];
                      return (
                        <View key={bucket.dateKey} style={styles.barColumnWrap}>
                          {hasStudy ? (
                            <View style={styles.stackedSegmentsCol}>
                              {segments.map((segSec, sIdx) => {
                                const h = Math.max(
                                  12,
                                  Math.round((segSec / maxDaySec) * (chartHeight - 10))
                                );
                                return (
                                  <View
                                    key={sIdx}
                                    style={[styles.barSegment, { height: h }]}
                                  />
                                );
                              })}
                            </View>
                          ) : (
                            <View style={styles.zeroDayDot} />
                          )}
                        </View>
                      );
                    })}
                  </View>
                </View>

                {/* Right Axis Labels */}
                <View style={[styles.rightAxisCol, { height: chartHeight }]}>
                  <Text style={styles.axisLabel}>{t('hourAxis3')}</Text>
                  {avgRatio > 0 && (
                    <Text style={[styles.axisLabel, { color: COLORS.textSecondary }]}>
                      {t('avgLine')}
                    </Text>
                  )}
                  <Text style={styles.axisLabel}>{t('hourAxis2')}</Text>
                  <Text style={styles.axisLabel}>{t('hourAxis1')}</Text>
                </View>
              </View>

              {/* Weekday Labels Row */}
              <View style={styles.weekdayLabelsRow}>
                {weekdays.map((wd, idx) => (
                  <View key={idx} style={styles.weekdayCell}>
                    <Text style={styles.weekdayText}>{wd}</Text>
                  </View>
                ))}
                <View style={{ width: 42 }} />
              </View>
            </View>

            {/* Weekly Consistency Streak Card (25+ min/day, 3 days/week) */}
            <View style={styles.secondaryCard}>
              <View style={styles.cardHeaderRow}>
                <View>
                  <Text style={styles.cardSectionTitle}>{t('weeklyStreakTitle')}</Text>
                  <Text style={styles.streakHintSub}>{t('streakRuleHint')}</Text>
                </View>
                <View style={styles.streakBadge}>
                  <Ionicons name="flame" size={14} color={COLORS.gold} />
                  <Text style={styles.streakCountText}>
                    {consistency.streakWeeks} {t('weeksStreakUnit')}
                  </Text>
                </View>
              </View>
              <View style={styles.breakdownTrack}>
                <View
                  style={[
                    styles.breakdownFill,
                    {
                      width: `${Math.min(
                        100,
                        Math.round(
                          (consistency.currentWeekDays / Math.max(1, profile.weeklyGoalDays)) *
                            100
                        )
                      )}%`,
                      backgroundColor: COLORS.gold,
                    },
                  ]}
                />
              </View>
              <Text style={styles.streakProgressFoot}>
                {consistency.currentWeekDays}/{profile.weeklyGoalDays} {t('daysUnit')} ·{' '}
                {t('periodDay')}: {formatDurationEditorial(consistency.todaySec, language)} /{' '}
                {language === 'ko' ? '25분' : '25m'}
              </Text>
            </View>

            {/* Intention -> Outcome Check-in Summary */}
            <View style={styles.secondaryCard}>
              <Text style={[styles.cardSectionTitle, { marginBottom: 10 }]}>
                {t('outcomesSummaryTitle')}
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={styles.outcomeSummaryBox}>
                  <Text style={styles.outcomeSummaryVal}>✅ {outcomeCounts.completed}</Text>
                  <Text style={styles.outcomeSummaryLabel}>{t('outcomeCompleted')}</Text>
                </View>
                <View style={styles.outcomeSummaryBox}>
                  <Text style={styles.outcomeSummaryVal}>📈 {outcomeCounts.progress}</Text>
                  <Text style={styles.outcomeSummaryLabel}>{t('outcomeProgress')}</Text>
                </View>
                <View style={styles.outcomeSummaryBox}>
                  <Text style={styles.outcomeSummaryVal}>🚧 {outcomeCounts.blocked}</Text>
                  <Text style={styles.outcomeSummaryLabel}>{t('outcomeBlocked')}</Text>
                </View>
              </View>
            </View>

            {/* Calendar Heatmap Card */}
            <View style={styles.secondaryCard}>
              <View style={styles.cardHeaderRow}>
                <Text style={styles.cardSectionTitle}>{t('heatmapTitle')}</Text>
                <View style={styles.heatmapLegend}>
                  <Text style={styles.legendText}>{t('heatmapLess')}</Text>
                  {[0, 1, 2, 3, 4].map((lvl) => (
                    <View
                      key={lvl}
                      style={[
                        styles.legendSquare,
                        { backgroundColor: HEATMAP_COLORS[lvl as 0 | 1 | 2 | 3 | 4] },
                      ]}
                    />
                  ))}
                  <Text style={styles.legendText}>{t('heatmapMore')}</Text>
                </View>
              </View>

              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={styles.heatmapGrid}>
                  {heatmapColumns.map((col, cIdx) => (
                    <View key={cIdx} style={styles.heatmapCol}>
                      {col.map((cell) => (
                        <View
                          key={cell.dateKey}
                          style={[
                            styles.heatmapCell,
                            {
                              backgroundColor: cell.isFuture
                                ? 'transparent'
                                : HEATMAP_COLORS[cell.intensity],
                              borderWidth: cell.isFuture ? 1 : 0,
                              borderColor: '#1E1E1B',
                            },
                          ]}
                        />
                      ))}
                    </View>
                  ))}
                </View>
              </ScrollView>
            </View>

            {/* Subject Breakdown Card */}
            <View style={styles.secondaryCard}>
              <Text style={[styles.cardSectionTitle, { marginBottom: 12 }]}>
                {t('subjectBreakdownTitle')}
              </Text>
              {subjectBreakdown.map(({ subject, sec }) => {
                const pct =
                  allTimeTotalSec > 0 ? Math.round((sec / allTimeTotalSec) * 100) : 0;
                const label = language === 'ko' ? subject.nameKo : subject.nameEn;
                return (
                  <View key={subject.id} style={styles.breakdownItem}>
                    <View style={styles.breakdownTopRow}>
                      <View style={styles.breakdownNameWrap}>
                        <View
                          style={[styles.pillDot, { backgroundColor: subject.color }]}
                        />
                        <Text style={styles.breakdownName}>{label}</Text>
                      </View>
                      <Text style={styles.breakdownDuration}>
                        {formatDurationEditorial(sec, language)} ({pct}%)
                      </Text>
                    </View>
                    <View style={styles.breakdownTrack}>
                      <View
                        style={[
                          styles.breakdownFill,
                          {
                            width: `${Math.max(4, pct)}%`,
                            backgroundColor: subject.color,
                          },
                        ]}
                      />
                    </View>
                  </View>
                );
              })}
            </View>
          </View>
        ) : (
          /* Timelapse Archive Grid (Private + Shared Vault) */
          <View style={styles.archiveGrid}>
            {filteredArchive.length === 0 ? (
              <Text style={styles.emptyArchiveText}>{t('archiveEmpty')}</Text>
            ) : (
              filteredArchive.map((sess) => {
                const subjLabel =
                  language === 'ko' ? sess.subjectNameKo : sess.subjectNameEn;
                return (
                  <Pressable
                    key={sess.id}
                    onPress={() =>
                      sess.isDraft ? setEditingSession(sess) : setInspectedSession(sess)
                    }
                    style={styles.archiveTile}
                  >
                    <TimelapsePlayer
                      frameUris={sess.frameUris}
                      cameraOff={sess.cameraOff}
                      durationSec={sess.durationSec}
                      subjectLabel={subjLabel}
                      subjectColor={sess.subjectColor}
                      edits={sess.edits}
                      aspectRatio={1}
                      autoPlay={false}
                      compact
                    />
                    <View style={styles.tileOverlay}>
                      <View style={styles.tileTopRow}>
                        <View
                          style={[
                            styles.tileSubjectPill,
                            { backgroundColor: 'rgba(12,12,10,0.75)' },
                          ]}
                        >
                          <View
                            style={[
                              styles.pillDot,
                              { backgroundColor: sess.subjectColor },
                            ]}
                          />
                          <Text style={styles.tileSubjectText}>{subjLabel}</Text>
                        </View>
                        <Ionicons
                          name={
                            sess.visibility === 'private'
                              ? 'lock-closed'
                              : 'globe-outline'
                          }
                          size={13}
                          color={COLORS.cream}
                        />
                      </View>

                      <Text style={styles.tileDurationText}>
                        {formatDurationEditorial(sess.durationSec, language)}
                      </Text>
                    </View>
                  </Pressable>
                );
              })
            )}
          </View>
        )}
      </ScrollView>

      {/* Edit Profile & Weekly Goal Modal */}
      <Modal
        visible={showEditProfile}
        transparent
        animationType="slide"
        onRequestClose={() => setShowEditProfile(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t('editProfile')}</Text>
              <Pressable onPress={() => setShowEditProfile(false)}>
                <Feather name="x" size={20} color={COLORS.textPrimary} />
              </Pressable>
            </View>

            <Text style={styles.fieldLabel}>{t('displayNameLabel')}</Text>
            <TextInput
              value={draftName}
              onChangeText={setDraftName}
              style={styles.textInput}
              placeholderTextColor={COLORS.textMuted}
            />

            <Text style={styles.fieldLabel}>{t('usernameLabel')}</Text>
            <TextInput
              value={draftUsername}
              onChangeText={setDraftUsername}
              autoCapitalize="none"
              style={styles.textInput}
              placeholderTextColor={COLORS.textMuted}
            />

            <Text style={styles.fieldLabel}>{t('weeklyGoalSetting')}</Text>
            <View style={styles.goalDaysRow}>
              {[2, 3, 4, 5, 6, 7].map((d) => {
                const active = draftGoalDays === d;
                return (
                  <Pressable
                    key={d}
                    onPress={() => setDraftGoalDays(d)}
                    style={[styles.goalDayChip, active && styles.goalDayChipActive]}
                  >
                    <Text
                      style={[
                        styles.goalDayChipText,
                        active && styles.goalDayChipTextActive,
                      ]}
                    >
                      {d}
                      {t('daysUnit')}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Pressable
              onPress={() => {
                updateProfile({
                  displayName: draftName.trim() || profile.displayName,
                  username:
                    draftUsername.trim().toLowerCase().replace(/[^a-z0-9_.]/g, '') ||
                    profile.username,
                  weeklyGoalDays: draftGoalDays,
                });
                setShowEditProfile(false);
              }}
              style={styles.goldPrimaryBtn}
            >
              <Text style={styles.goldPrimaryBtnText}>{t('save')}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Friends & Live Status + Nudge Modal */}
      <Modal
        visible={showFriendsModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowFriendsModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t('findFriendsTitle')}</Text>
              <Pressable onPress={() => setShowFriendsModal(false)}>
                <Feather name="x" size={20} color={COLORS.textPrimary} />
              </Pressable>
            </View>

            <View style={styles.inviteActionBar}>
              <Pressable
                onPress={async () => {
                  await Clipboard.setStringAsync(inviteUrl);
                  Alert.alert('Perform', t('inviteCopiedMsg'));
                }}
                style={styles.inviteActionBtn}
              >
                <Feather name="copy" size={14} color={COLORS.textOnGold} />
                <Text style={styles.inviteActionText}>{t('copyInviteLink')}</Text>
              </Pressable>

              <Pressable
                onPress={() =>
                  Share.share({
                    message: `Study with me on Perform: ${inviteUrl}`,
                  })
                }
                style={styles.inviteShareOutlineBtn}
              >
                <Feather name="share" size={14} color={COLORS.cream} />
                <Text style={styles.inviteShareOutlineText}>{t('shareInviteLink')}</Text>
              </Pressable>
            </View>

            <ScrollView style={{ maxHeight: 360 }}>
              {friends.map((fr) => {
                const liveSubj =
                  language === 'ko' ? fr.liveSubjectKo : fr.liveSubjectEn;
                const liveAlertOn = fr.liveNotificationEnabled ?? true;
                return (
                  <View key={fr.id} style={styles.friendRow}>
                    <View
                      style={[
                        styles.friendAvatar,
                        fr.isStudyingLive && styles.friendAvatarLive,
                      ]}
                    >
                      <Text style={styles.friendAvatarText}>
                        {fr.displayName.slice(0, 1)}
                      </Text>
                    </View>

                    <View style={{ flex: 1 }}>
                      <View style={styles.friendNameLine}>
                        <Text style={styles.friendName}>{fr.displayName}</Text>
                        {fr.isStudyingLive && (
                          <View style={styles.liveTagPill}>
                            <Text style={styles.liveTagText}>LIVE · {liveSubj}</Text>
                          </View>
                        )}
                      </View>
                      <Text style={styles.friendMeta}>
                        @{fr.username} · 🔥 {fr.streakWeeks} {t('weeksStreakUnit')}
                      </Text>
                    </View>

                    {fr.isFriend && (
                      <>
                        <Pressable
                          onPress={() => toggleFriendLiveAlert(fr.id)}
                          style={styles.nudgeIconBtn}
                          accessibilityLabel="Toggle live study notifications"
                        >
                          <Ionicons
                            name={liveAlertOn ? 'notifications' : 'notifications-off-outline'}
                            size={15}
                            color={liveAlertOn ? COLORS.gold : COLORS.textMuted}
                          />
                        </Pressable>

                        <Pressable
                          onPress={() => toggleFriendMute(fr.id)}
                          style={styles.nudgeIconBtn}
                          accessibilityLabel="Mute friend"
                        >
                          <Ionicons
                            name={fr.muted ? 'volume-mute' : 'volume-high-outline'}
                            size={15}
                            color={fr.muted ? COLORS.danger : COLORS.textSecondary}
                          />
                        </Pressable>

                        <Pressable
                          onPress={() => {
                            sendNudge(fr.id);
                            Alert.alert('Perform', t('nudgeSent'));
                          }}
                          style={styles.nudgeIconBtn}
                        >
                          <Ionicons name="hand-left-outline" size={15} color={COLORS.gold} />
                        </Pressable>
                      </>
                    )}

                    <Pressable
                      onPress={() => toggleFriend(fr.id)}
                      style={[
                        styles.friendToggleBtn,
                        fr.isFriend && styles.friendToggleBtnAdded,
                      ]}
                    >
                      <Text
                        style={[
                          styles.friendToggleText,
                          fr.isFriend && styles.friendToggleTextAdded,
                        ]}
                      >
                        {fr.isFriend ? t('friendAdded') : t('addFriendBtn')}
                      </Text>
                    </Pressable>
                  </View>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Settings, Language, Battery Guide & Supabase Cloud Auth Modal */}
      <Modal
        visible={showSettingsModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowSettingsModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t('settingsTitle')}</Text>
              <Pressable onPress={() => setShowSettingsModal(false)}>
                <Feather name="x" size={20} color={COLORS.textPrimary} />
              </Pressable>
            </View>

            <View style={styles.settingItemRow}>
              <Text style={styles.settingItemLabel}>{t('languageLabel')}</Text>
              <Pressable onPress={toggleLanguage} style={styles.settingActionPill}>
                <Text style={styles.settingActionPillText}>
                  {language === 'ko' ? '한국어 (Korean)' : 'English (영어)'}
                </Text>
              </Pressable>
            </View>

            <Pressable
              onPress={() => {
                setShowSettingsModal(false);
                setTimeout(() => setShowBatteryGuide(true), 200);
              }}
              style={styles.batteryGuideOpenRow}
            >
              <Ionicons name="sparkles" size={17} color={COLORS.gold} />
              <Text style={styles.batteryGuideOpenText}>{t('batteryGuideTitle')}</Text>
              <Feather name="chevron-right" size={16} color={COLORS.textSecondary} />
            </Pressable>

            {/* Privacy & Moderation Section */}
            <View style={[styles.cloudBox, { marginBottom: 14 }]}>
              <Text style={styles.fieldLabel}>{t('privacySectionTitle')}</Text>
              <View style={[styles.settingItemRow, { marginBottom: 10 }]}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={styles.settingItemLabel}>{t('zenModeLabel')}</Text>
                  <Text style={styles.streakHintSub}>{t('zenModeDesc')}</Text>
                </View>
                <Switch
                  value={zenMode}
                  onValueChange={toggleZenMode}
                  trackColor={{ false: '#2A2A26', true: COLORS.sageMuted }}
                  thumbColor={zenMode ? COLORS.sage : COLORS.textMuted}
                />
              </View>
              <View style={[styles.settingItemRow, { marginBottom: 8 }]}>
                <Text style={styles.settingItemLabel}>{t('shareUsageDataLabel')}</Text>
                <Switch
                  value={profile.shareUsageData !== false}
                  onValueChange={(v) => updateProfile({ shareUsageData: v })}
                  trackColor={{ false: '#2A2A26', true: COLORS.goldMuted }}
                  thumbColor={
                    profile.shareUsageData !== false ? COLORS.gold : COLORS.textMuted
                  }
                />
              </View>

              {friends.some((f) => f.muted) && (
                <View style={{ marginTop: 6, gap: 6 }}>
                  <Text style={styles.fieldLabel}>{t('mutedFriendsLabel')}</Text>
                  {friends
                    .filter((f) => f.muted)
                    .map((mf) => (
                      <View key={mf.id} style={styles.signedInRow}>
                        <Text style={styles.signedInEmail}>@{mf.username}</Text>
                        <Pressable onPress={() => toggleFriendMute(mf.id)}>
                          <Text style={styles.settingActionPillText}>
                            {t('unmuteFriend')}
                          </Text>
                        </Pressable>
                      </View>
                    ))}
                </View>
              )}

              {groups.some((g) => (g.blockedMemberIds?.length ?? 0) > 0) && (
                <View style={{ marginTop: 8, gap: 6 }}>
                  <Text style={styles.fieldLabel}>{t('blockedMembersLabel')}</Text>
                  {groups.map((g) =>
                    (g.blockedMemberIds ?? []).map((uid) => (
                      <View key={`${g.id}-${uid}`} style={styles.signedInRow}>
                        <Text style={styles.signedInEmail}>
                          {g.nameEn} · {uid}
                        </Text>
                        <Pressable onPress={() => toggleBlockGroupMember(g.id, uid)}>
                          <Text style={styles.settingActionPillText}>
                            {t('unblockMember')}
                          </Text>
                        </Pressable>
                      </View>
                    ))
                  )}
                </View>
              )}
            </View>

            <View style={styles.cloudBox}>
              <Text style={styles.fieldLabel}>{t('backendStatusLabel')}</Text>
              <Text
                style={[
                  styles.cloudStatusBadge,
                  { color: cloudConnected ? COLORS.sage : COLORS.gold },
                ]}
              >
                {cloudConnected ? t('supabaseConnected') : t('offlineDemoMode')}
              </Text>

              {cloudConnected && (
                <View style={{ marginTop: 12 }}>
                  {cloudUserEmail ? (
                    <View style={styles.signedInRow}>
                      <Text style={styles.signedInEmail}>{cloudUserEmail}</Text>
                      <Pressable onPress={signOutCloud} style={styles.signOutBtn}>
                        <Text style={styles.signOutText}>{t('signOut')}</Text>
                      </Pressable>
                    </View>
                  ) : (
                    <>
                      <TextInput
                        value={authEmail}
                        onChangeText={setAuthEmail}
                        placeholder="Email"
                        placeholderTextColor={COLORS.textMuted}
                        autoCapitalize="none"
                        keyboardType="email-address"
                        style={styles.textInput}
                      />
                      <TextInput
                        value={authPassword}
                        onChangeText={setAuthPassword}
                        placeholder="Password"
                        placeholderTextColor={COLORS.textMuted}
                        secureTextEntry
                        style={styles.textInput}
                      />
                      {authStatus ? (
                        <Text style={styles.authFeedback}>{authStatus}</Text>
                      ) : null}
                      <View style={{ flexDirection: 'row', gap: 8 }}>
                        <Pressable
                          onPress={() => {
                            setAuthMode(authMode === 'signin' ? 'signup' : 'signin');
                          }}
                          style={[styles.editProfileBtn, { flex: 0.45 }]}
                        >
                          <Text style={styles.editProfileBtnText}>
                            {authMode === 'signin' ? 'Sign Up?' : 'Sign In?'}
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={handleCloudAuth}
                          style={[styles.goldPrimaryBtn, { flex: 1, marginTop: 0 }]}
                        >
                          <Text style={styles.goldPrimaryBtnText}>
                            {authMode === 'signin' ? 'Sign In' : 'Create Account'}
                          </Text>
                        </Pressable>
                      </View>
                    </>
                  )}
                </View>
              )}
            </View>
          </View>
        </View>
      </Modal>

      {/* Vault Session Inspector Modal */}
      <Modal
        visible={Boolean(inspectedSession)}
        transparent
        animationType="slide"
        onRequestClose={() => setInspectedSession(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            {inspectedSession && (
              <>
                <View style={styles.modalHeader}>
                  <Text style={styles.modalTitle}>
                    {formatDurationEditorial(inspectedSession.durationSec, language)} ·{' '}
                    {language === 'ko'
                      ? inspectedSession.subjectNameKo
                      : inspectedSession.subjectNameEn}
                  </Text>
                  <Pressable onPress={() => setInspectedSession(null)}>
                    <Feather name="x" size={20} color={COLORS.textPrimary} />
                  </Pressable>
                </View>

                <View style={{ borderRadius: 16, overflow: 'hidden', marginBottom: 12 }}>
                  <TimelapsePlayer
                    frameUris={inspectedSession.frameUris}
                    cameraOff={inspectedSession.cameraOff}
                    durationSec={inspectedSession.durationSec}
                    subjectLabel={
                      language === 'ko'
                        ? inspectedSession.subjectNameKo
                        : inspectedSession.subjectNameEn
                    }
                    subjectColor={inspectedSession.subjectColor}
                    startedAt={inspectedSession.startedAt}
                    endedAt={inspectedSession.endedAt}
                    edits={inspectedSession.edits}
                    aspectRatio={4 / 3}
                  />
                </View>

                <Text style={styles.inspectedRange}>
                  {formatTimeRange(
                    inspectedSession.startedAt,
                    inspectedSession.endedAt,
                    language
                  )}
                </Text>

                <View style={styles.inspectorActionsRow}>
                  <Pressable
                    onPress={() => {
                      const target = inspectedSession;
                      setInspectedSession(null);
                      setTimeout(() => setEditingSession(target), 180);
                    }}
                    style={styles.editProfileBtn}
                  >
                    <Text style={styles.editProfileBtnText}>Edit</Text>
                  </Pressable>

                  <Pressable
                    onPress={() => {
                      const nextVis =
                        inspectedSession.visibility === 'private' ? 'public' : 'private';
                      updateSessionVisibility(inspectedSession.id, nextVis);
                      setInspectedSession({ ...inspectedSession, visibility: nextVis });
                    }}
                    style={styles.editProfileBtn}
                  >
                    <Text style={styles.editProfileBtnText}>
                      {inspectedSession.visibility === 'private'
                        ? t('postToFeedBtn')
                        : t('keepPrivateBtn')}
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => {
                      const target = inspectedSession;
                      setInspectedSession(null);
                      setTimeout(() => setStickerSession(target), 200);
                    }}
                    style={[styles.addFriendsBtn, { flex: 1 }]}
                  >
                    <Text style={styles.addFriendsBtnText}>{t('exportStickerBtn')}</Text>
                  </Pressable>

                  <Pressable
                    onPress={() => {
                      deleteSession(inspectedSession.id);
                      setInspectedSession(null);
                    }}
                    style={styles.deleteIconBtn}
                  >
                    <Feather name="trash-2" size={17} color={COLORS.danger} />
                  </Pressable>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>

      <BatteryGuideModal
        visible={showBatteryGuide}
        onClose={() => setShowBatteryGuide(false)}
      />
      <TimelapseEditorModal
        session={editingSession}
        visible={Boolean(editingSession)}
        onClose={() => setEditingSession(null)}
        onSaved={async (updated) => {
          await saveOrUpdateSession(updated);
          setEditingSession(null);
        }}
        onOpenShareSticker={(sess) => {
          setEditingSession(null);
          setTimeout(() => setStickerSession(sess), 180);
        }}
      />
      <ShareStickerModal
        session={stickerSession}
        visible={Boolean(stickerSession)}
        onClose={() => setStickerSession(null)}
      />
    </View>
  );
};

const HEATMAP_COLORS: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: '#1D1D1A',
  1: '#354827',
  2: '#517139',
  3: '#719A50',
  4: '#95C26E',
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  langPill: {
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
  },
  langPillText: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
    fontWeight: '700',
  },
  usernameTitle: {
    color: COLORS.textPrimary,
    fontSize: 19,
    fontWeight: '700',
  },
  menuCircleBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    marginTop: 10,
    gap: 16,
  },
  avatarLarge: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: '#252520',
    borderWidth: 1.5,
    borderColor: COLORS.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    color: COLORS.gold,
    fontFamily: FONTS.serif,
    fontSize: 30,
    fontWeight: '700',
  },
  profileRightCol: {
    flex: 1,
  },
  nameAndStreakRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  displayNameText: {
    color: COLORS.textPrimary,
    fontSize: 16,
    fontWeight: '700',
  },
  streakBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  streakCountText: {
    color: COLORS.textPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  streakGoalText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginLeft: 3,
  },
  metricsThreeCol: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  metricCol: {
    alignItems: 'center',
  },
  metricVal: {
    color: COLORS.textPrimary,
    fontSize: 15.5,
    fontWeight: '700',
  },
  metricLabel: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
    marginTop: 3,
  },
  actionButtonsRow: {
    flexDirection: 'row',
    paddingHorizontal: 18,
    marginTop: 18,
    gap: 10,
  },
  editProfileBtn: {
    flex: 1,
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  editProfileBtnText: {
    color: COLORS.textPrimary,
    fontSize: 13.5,
    fontWeight: '700',
  },
  addFriendsBtn: {
    flex: 1,
    backgroundColor: COLORS.gold,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addFriendsBtnText: {
    color: COLORS.textOnGold,
    fontSize: 13.5,
    fontWeight: '700',
  },
  subTabsBar: {
    flexDirection: 'row',
    marginTop: 18,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderSubtle,
    marginHorizontal: 18,
  },
  subTabItem: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  subTabItemActive: {
    borderBottomColor: COLORS.cream,
  },
  filterPillsRow: {
    paddingHorizontal: 18,
    paddingVertical: 14,
    gap: 8,
  },
  filterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#1A1A17',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  filterPillActive: {
    backgroundColor: COLORS.cream,
  },
  filterPillText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  filterPillTextActive: {
    color: COLORS.textOnCream,
    fontWeight: '700',
  },
  pillDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  analyticsSection: {
    paddingHorizontal: 18,
    gap: 14,
  },
  analyticsCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 24,
    padding: 18,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  periodSwitcherRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  chevronBtn: {
    padding: 6,
  },
  periodPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.surfaceElevated,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  periodPillText: {
    color: COLORS.textPrimary,
    fontSize: 12.5,
    fontWeight: '600',
  },
  editorialStatsGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  totalCol: {
    flex: 1.15,
    justifyContent: 'flex-start',
  },
  averagesCol: {
    flex: 0.85,
    gap: 12,
  },
  avgBlock: {},
  statSmallCaption: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
    marginBottom: 4,
  },
  editorialHugeValue: {
    color: COLORS.textPrimary,
    fontFamily: FONTS.serif,
    fontSize: 33,
  },
  editorialMidValue: {
    color: COLORS.textPrimary,
    fontFamily: FONTS.serif,
    fontSize: 21,
  },
  chartOuter: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  chartPlotArea: {
    flex: 1,
    position: 'relative',
    justifyContent: 'flex-end',
  },
  gridLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: '#22221E',
  },
  avgDashedLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderBottomWidth: 1,
    borderStyle: 'dashed',
    borderBottomColor: '#66655D',
  },
  barsColumnsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-around',
    height: '100%',
  },
  barColumnWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    height: '100%',
  },
  stackedSegmentsCol: {
    width: 22,
    gap: 3,
    justifyContent: 'flex-end',
  },
  barSegment: {
    width: '100%',
    backgroundColor: COLORS.sage,
    borderRadius: 6,
  },
  zeroDayDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#56554E',
    marginBottom: 4,
  },
  rightAxisCol: {
    width: 42,
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    paddingVertical: 2,
  },
  axisLabel: {
    color: COLORS.textMuted,
    fontSize: 10.5,
  },
  weekdayLabelsRow: {
    flexDirection: 'row',
    marginTop: 10,
  },
  weekdayCell: {
    flex: 1,
    alignItems: 'center',
  },
  weekdayText: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
  },
  secondaryCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 22,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.borderSubtle,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  cardSectionTitle: {
    color: COLORS.textPrimary,
    fontSize: 14.5,
    fontWeight: '700',
  },
  heatmapLegend: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  legendText: {
    color: COLORS.textMuted,
    fontSize: 10.5,
  },
  legendSquare: {
    width: 10,
    height: 10,
    borderRadius: 2.5,
  },
  heatmapGrid: {
    flexDirection: 'row',
    gap: 5,
  },
  heatmapCol: {
    gap: 5,
  },
  heatmapCell: {
    width: 16,
    height: 16,
    borderRadius: 4,
  },
  breakdownItem: {
    marginBottom: 11,
  },
  breakdownTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 5,
  },
  breakdownNameWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  breakdownName: {
    color: COLORS.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  breakdownDuration: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontFamily: FONTS.mono,
  },
  breakdownTrack: {
    height: 7,
    borderRadius: 4,
    backgroundColor: '#22221E',
    overflow: 'hidden',
  },
  breakdownFill: {
    height: '100%',
    borderRadius: 4,
  },
  archiveGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 18,
    gap: 10,
  },
  emptyArchiveText: {
    color: COLORS.textSecondary,
    fontSize: 13.5,
    textAlign: 'center',
    width: '100%',
    marginTop: 32,
  },
  archiveTile: {
    width: '48.3%',
    aspectRatio: 1,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    position: 'relative',
  },
  tileOverlay: {
    ...StyleSheet.absoluteFill,
    padding: 10,
    justifyContent: 'space-between',
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  tileTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  tileSubjectPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  tileSubjectText: {
    color: COLORS.cream,
    fontSize: 10.5,
    fontWeight: '700',
  },
  tileDurationText: {
    color: '#FFFFFF',
    fontFamily: FONTS.serif,
    fontSize: 19,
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
  fieldLabel: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    fontWeight: '600',
    marginBottom: 6,
  },
  textInput: {
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    color: COLORS.textPrimary,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    marginBottom: 12,
  },
  goalDaysRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 16,
  },
  goalDayChip: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  goalDayChipActive: {
    backgroundColor: COLORS.goldMuted,
    borderColor: COLORS.gold,
  },
  goalDayChipText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  goalDayChipTextActive: {
    color: COLORS.gold,
    fontWeight: '700',
  },
  goldPrimaryBtn: {
    backgroundColor: COLORS.gold,
    borderRadius: 13,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 6,
  },
  goldPrimaryBtnText: {
    color: COLORS.textOnGold,
    fontSize: 14.5,
    fontWeight: '700',
  },
  friendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderSubtle,
  },
  friendAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  friendAvatarLive: {
    borderWidth: 2,
    borderColor: COLORS.liveGreen,
  },
  friendAvatarText: {
    color: COLORS.cream,
    fontWeight: '700',
    fontSize: 16,
  },
  friendNameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  friendName: {
    color: COLORS.textPrimary,
    fontSize: 14.5,
    fontWeight: '700',
  },
  liveTagPill: {
    backgroundColor: 'rgba(82, 209, 114, 0.16)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  liveTagText: {
    color: COLORS.liveGreen,
    fontSize: 10,
    fontWeight: '700',
  },
  friendMeta: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  nudgeIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.goldMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  friendToggleBtn: {
    backgroundColor: COLORS.gold,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 10,
  },
  friendToggleBtnAdded: {
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  friendToggleText: {
    color: COLORS.textOnGold,
    fontSize: 12,
    fontWeight: '700',
  },
  friendToggleTextAdded: {
    color: COLORS.textSecondary,
  },
  settingItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  settingItemLabel: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '600',
  },
  settingActionPill: {
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 10,
  },
  settingActionPillText: {
    color: COLORS.gold,
    fontSize: 13,
    fontWeight: '700',
  },
  batteryGuideOpenRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 13,
    padding: 13,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 14,
  },
  batteryGuideOpenText: {
    color: COLORS.textPrimary,
    fontSize: 13.5,
    fontWeight: '600',
    flex: 1,
  },
  cloudBox: {
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cloudStatusBadge: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  signedInRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  signedInEmail: {
    color: COLORS.textPrimary,
    fontSize: 13,
  },
  signOutBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  signOutText: {
    color: COLORS.danger,
    fontSize: 13,
    fontWeight: '600',
  },
  authFeedback: {
    color: COLORS.gold,
    fontSize: 12,
    marginBottom: 8,
  },
  inspectedRange: {
    color: COLORS.textSecondary,
    fontFamily: FONTS.mono,
    fontSize: 12,
    marginBottom: 14,
  },
  inspectorActionsRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  deleteIconBtn: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  streakHintSub: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
    marginTop: 2,
  },
  streakProgressFoot: {
    color: COLORS.textSecondary,
    fontSize: 11.5,
    marginTop: 8,
  },
  inviteActionBar: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  inviteActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.gold,
    borderRadius: 11,
    paddingVertical: 10,
  },
  inviteActionText: {
    color: COLORS.textOnGold,
    fontSize: 12.5,
    fontWeight: '700',
  },
  inviteShareOutlineBtn: {
    flex: 0.9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.surfaceElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 11,
    paddingVertical: 10,
  },
  inviteShareOutlineText: {
    color: COLORS.cream,
    fontSize: 12.5,
    fontWeight: '600',
  },
  outcomeSummaryBox: {
    flex: 1,
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 10,
    alignItems: 'center',
  },
  outcomeSummaryVal: {
    color: COLORS.textPrimary,
    fontSize: 16,
    fontWeight: '700',
  },
  outcomeSummaryLabel: {
    color: COLORS.textSecondary,
    fontSize: 10.5,
    marginTop: 2,
  },
});
