import { Feather, Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { usePerform } from '../context/PerformContext';
import { COLORS } from '../theme/colors';

interface BatteryGuideModalProps {
  visible: boolean;
  onClose: () => void;
}

export const BatteryGuideModal: React.FC<BatteryGuideModalProps> = ({ visible, onClose }) => {
  const { t } = usePerform();
  const [checkedSteps, setCheckedSteps] = useState<Record<number, boolean>>({
    1: false,
    2: false,
    3: false,
    4: false,
    5: false,
  });

  const steps = [
    { id: 1, icon: 'battery-charging' as const, title: t('guideStep1Title'), body: t('guideStep1Body') },
    { id: 2, icon: 'sun' as const, title: t('guideStep2Title'), body: t('guideStep2Body') },
    { id: 3, icon: 'sliders' as const, title: t('guideStep3Title'), body: t('guideStep3Body') },
    { id: 4, icon: 'moon' as const, title: t('guideStep4Title'), body: t('guideStep4Body') },
    { id: 5, icon: 'zap' as const, title: t('guideStep5Title'), body: t('guideStep5Body') },
  ];

  const toggleStep = (id: number) => {
    setCheckedSteps((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <Ionicons name="sparkles" size={18} color={COLORS.gold} />
              <Text style={styles.title}>{t('batteryGuideTitle')}</Text>
            </View>
            <Pressable onPress={onClose} style={styles.closeBtn}>
              <Feather name="x" size={18} color={COLORS.textPrimary} />
            </Pressable>
          </View>

          <Text style={styles.intro}>{t('batteryGuideIntro')}</Text>

          <ScrollView style={styles.list} showsVerticalScrollIndicator={false}>
            {steps.map((step) => {
              const checked = Boolean(checkedSteps[step.id]);
              return (
                <Pressable
                  key={step.id}
                  onPress={() => toggleStep(step.id)}
                  style={[styles.card, checked && styles.cardChecked]}
                >
                  <View style={styles.cardHeader}>
                    <View style={styles.iconCircle}>
                      <Feather name={step.icon} size={15} color={COLORS.gold} />
                    </View>
                    <Text style={styles.stepTitle}>{step.title}</Text>
                    <Ionicons
                      name={checked ? 'checkmark-circle' : 'ellipse-outline'}
                      size={20}
                      color={checked ? COLORS.sage : COLORS.textMuted}
                    />
                  </View>
                  <Text style={styles.stepBody}>{step.body}</Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <Pressable onPress={onClose} style={styles.doneButton}>
            <Text style={styles.doneText}>{t('done')}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.78)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 20,
    maxHeight: '88%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    paddingRight: 8,
  },
  title: {
    color: COLORS.textPrimary,
    fontSize: 17,
    fontWeight: '700',
    flexShrink: 1,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  intro: {
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 14,
  },
  list: {
    marginBottom: 14,
  },
  card: {
    backgroundColor: COLORS.surfaceElevated,
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardChecked: {
    borderColor: COLORS.sage,
    backgroundColor: 'rgba(140, 179, 105, 0.09)',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 6,
  },
  iconCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: COLORS.goldMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepTitle: {
    color: COLORS.textPrimary,
    fontSize: 14,
    fontWeight: '700',
    flex: 1,
  },
  stepBody: {
    color: COLORS.textSecondary,
    fontSize: 12.5,
    lineHeight: 18,
    paddingLeft: 38,
  },
  doneButton: {
    backgroundColor: COLORS.gold,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  doneText: {
    color: COLORS.textOnGold,
    fontWeight: '700',
    fontSize: 15,
  },
});
