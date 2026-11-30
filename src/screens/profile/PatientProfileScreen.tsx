import React, { useEffect, useRef, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { BilingualHeader } from '../../components/common/BilingualHeader';
import { SIX_TEMPORAL_MODELS } from '../../constants/pose';
import { useAppContext } from '../../context/AppContext';
import { TEMPORAL_MODEL_ONNX_FILENAMES } from '../../services/inference/temporalModelService';
import { azureSpeechService } from '../../services/speech/azureSpeechService';
import { RehabIQTheme } from '../../theme';

export interface PatientProfileScreenProps {
  onBack: () => void;
  scrollOffsetY?: number;
}

export const PatientProfileScreen: React.FC<PatientProfileScreenProps> = ({
  onBack,
  scrollOffsetY,
}) => {
  const scrollRef = useRef<ScrollView | null>(null);

  useEffect(() => {
    if (typeof scrollOffsetY === 'number') {
      const timer = setTimeout(() => {
        scrollRef.current?.scrollTo({ y: scrollOffsetY, animated: false });
      }, 120);
      return () => clearTimeout(timer);
    }
  }, [scrollOffsetY]);
  const {
    patient,
    language,
    setLanguage,
    isRTL,
    strings,
    poseSource,
    setPoseSource,
    selectedTemporalModel,
    setSelectedTemporalModel,
    voiceGuidanceEnabled,
    setVoiceGuidanceEnabled,
    logout,
  } = useAppContext();

  const isUr = language === 'ur';
  const [azureKey, setAzureKey] = useState<string>('');
  const [azureRegion, setAzureRegion] = useState<string>('eastus');

  const handleSaveAzureConfig = () => {
    azureSpeechService.configure({
      subscriptionKey: azureKey,
      region: azureRegion,
      enabled: voiceGuidanceEnabled,
    });
  };

  return (
    <View style={styles.safeArea}>
      <BilingualHeader
        titleEn={strings.profile.screenTitle}
        titleUr="مریض پروفائل اور ترتیبات"
        onBack={onBack}
      />

      <ScrollView
        ref={scrollRef}
        style={styles.scrollView}
        contentContainerStyle={[
          styles.container,
          isRTL && styles.rtlContainer,
        ]}
        scrollEnabled={true}
        bounces={true}
        alwaysBounceVertical={true}
        showsVerticalScrollIndicator={true}
        nestedScrollEnabled={true}
        directionalLockEnabled={true}
        keyboardShouldPersistTaps="handled">
        {/* Patient Account Info */}
        <View style={styles.card}>
          <Text style={[styles.sectionTitle, isUr && styles.textRight]}>
            {strings.profile.patientAccountTitle}
          </Text>
          <Text style={[styles.valuePrimary, isUr && styles.textRight]}>
            {isUr
              ? (patient?.full_name_ur ?? 'عائشہ ملک')
              : (patient?.full_name ?? 'Ayesha Malik')}
          </Text>
          <Text style={[styles.valueSub, isUr && styles.textRight]}>
            {patient?.email ?? 'ayesha.malik@rehabiq.pk'}
          </Text>
          {patient?.therapist ? (
            <Text style={[styles.valueMeta, isUr && styles.textRight]}>
              {strings.profile.assignedTherapistLabel}:{' '}
              {patient.therapist.full_name} ({patient.therapist.organization})
            </Text>
          ) : null}
        </View>

        {/* Language Selection (English LTR vs Urdu RTL) */}
        <View style={styles.card}>
          <Text style={[styles.sectionTitle, isUr && styles.textRight]}>
            {strings.profile.languageSectionTitle}
          </Text>
          <View
            style={[
              styles.optionRow,
              isRTL ? styles.rowReverse : styles.rowNormal,
            ]}>
            <TouchableOpacity
              style={[
                styles.langOptionBtn,
                language === 'en' && styles.langOptionBtnActive,
              ]}
              onPress={() => void setLanguage('en')}>
              <Text
                style={[
                  styles.langOptionText,
                  language === 'en' && styles.langOptionTextActive,
                ]}>
                {strings.profile.englishOption}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.langOptionBtn,
                language === 'ur' && styles.langOptionBtnActive,
              ]}
              onPress={() => void setLanguage('ur')}>
              <Text
                style={[
                  styles.langOptionText,
                  language === 'ur' && styles.langOptionTextActive,
                ]}>
                {strings.profile.urduOption}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Azure AI Speech Voice Guidance Settings */}
        <View style={styles.card}>
          <Text style={[styles.sectionTitle, isUr && styles.textRight]}>
            {strings.profile.voiceSettingsTitle}
          </Text>
          <View
            style={[
              styles.switchRow,
              isRTL ? styles.rowReverse : styles.rowNormal,
            ]}>
            <Text style={[styles.switchLabel, isUr && styles.textRight]}>
              {strings.profile.voiceEnabledLabel}
            </Text>
            <Switch
              value={voiceGuidanceEnabled}
              onValueChange={setVoiceGuidanceEnabled}
              trackColor={{
                false: '#D1D5DB',
                true: RehabIQTheme.colors.primary,
              }}
            />
          </View>
          <Text style={[styles.metaHint, isUr && styles.textRight]}>
            Active Voice:{' '}
            {azureSpeechService.getVoiceNameForLanguage(language)}
          </Text>
          <TextInput
            style={styles.input}
            value={azureKey}
            onChangeText={setAzureKey}
            placeholder="Optional Azure Speech Subscription Key"
            placeholderTextColor={RehabIQTheme.colors.textMuted}
            secureTextEntry
          />
          <View
            style={[
              styles.inlineRow,
              isRTL ? styles.rowReverse : styles.rowNormal,
            ]}>
            <TextInput
              style={[styles.input, styles.flexOne]}
              value={azureRegion}
              onChangeText={setAzureRegion}
              placeholder="Azure Region (e.g. eastus)"
            />
            <TouchableOpacity
              style={styles.applyBtn}
              onPress={handleSaveAzureConfig}>
              <Text style={styles.applyBtnText}>
                {strings.profile.saveButton}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Pose Estimation & Six Temporal Models Configuration */}
        <View style={styles.card}>
          <Text style={[styles.sectionTitle, isUr && styles.textRight]}>
            {strings.profile.poseSettingsTitle}
          </Text>
          <Text style={[styles.subLabel, isUr && styles.textRight]}>
            Pose Estimation Source (Common 17-Joint Mapping)
          </Text>
          <View style={styles.optionRow}>
            <TouchableOpacity
              style={[
                styles.langOptionBtn,
                poseSource === 'MediaPipe' && styles.langOptionBtnActive,
              ]}
              onPress={() => setPoseSource('MediaPipe')}>
              <Text
                style={[
                  styles.langOptionText,
                  poseSource === 'MediaPipe' && styles.langOptionTextActive,
                ]}>
                MediaPipe (Primary)
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.langOptionBtn,
                poseSource === 'YOLO26n-Pose' && styles.langOptionBtnActive,
              ]}
              onPress={() => setPoseSource('YOLO26n-Pose')}>
              <Text
                style={[
                  styles.langOptionText,
                  poseSource === 'YOLO26n-Pose' && styles.langOptionTextActive,
                ]}>
                YOLO26n-Pose (Fallback)
              </Text>
            </TouchableOpacity>
          </View>

          <Text
            style={[
              styles.subLabel,
              styles.marginTopMd,
              isUr && styles.textRight,
            ]}>
            Candidate Temporal Sequence Model (OBJ-02 / FR-02)
          </Text>
          <View style={styles.modelsGrid}>
            {SIX_TEMPORAL_MODELS.map(modelName => {
              const isSelected = selectedTemporalModel === modelName;
              return (
                <TouchableOpacity
                  key={modelName}
                  style={[
                    styles.modelChip,
                    isSelected && styles.modelChipActive,
                  ]}
                  onPress={() => setSelectedTemporalModel(modelName)}>
                  <Text
                    style={[
                      styles.modelChipText,
                      isSelected && styles.modelChipTextActive,
                    ]}>
                    {modelName}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Text style={styles.metaHint}>
            Expected ONNX Weight File:{' '}
            {TEMPORAL_MODEL_ONNX_FILENAMES[selectedTemporalModel]}
          </Text>
        </View>

        <TouchableOpacity style={styles.signOutBtn} onPress={logout}>
          <Text style={styles.signOutText}>
            {strings.profile.signOutButton}
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    minHeight: 0,
    backgroundColor: RehabIQTheme.colors.background,
  },
  scrollView: {
    flex: 1,
  },
  container: {
    flexGrow: 1,
    paddingHorizontal: RehabIQTheme.spacing.xl,
    paddingBottom: 48,
  },
  rtlContainer: {},
  rowNormal: {
    flexDirection: 'row',
  },
  rowReverse: {
    flexDirection: 'row-reverse',
  },
  textRight: {
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  card: {
    backgroundColor: RehabIQTheme.colors.surface,
    borderRadius: RehabIQTheme.borderRadius.xl,
    padding: RehabIQTheme.spacing.lg,
    marginBottom: RehabIQTheme.spacing.md,
    borderWidth: 1,
    borderColor: RehabIQTheme.colors.borderSubtle,
    ...RehabIQTheme.shadows.card,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: RehabIQTheme.colors.textPrimary,
    marginBottom: RehabIQTheme.spacing.sm,
  },
  valuePrimary: {
    fontSize: 18,
    fontWeight: '700',
    color: RehabIQTheme.colors.textPrimary,
  },
  valueSub: {
    fontSize: 13,
    color: RehabIQTheme.colors.textSecondary,
    marginTop: 2,
  },
  valueMeta: {
    fontSize: 12,
    color: RehabIQTheme.colors.primary,
    marginTop: 6,
    fontWeight: '600',
  },
  optionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  langOptionBtn: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: RehabIQTheme.borderRadius.md,
    backgroundColor: RehabIQTheme.colors.background,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: RehabIQTheme.colors.border,
  },
  langOptionBtnActive: {
    backgroundColor: RehabIQTheme.colors.primary,
    borderColor: RehabIQTheme.colors.primary,
  },
  langOptionText: {
    fontSize: 13,
    fontWeight: '600',
    color: RehabIQTheme.colors.textPrimary,
  },
  langOptionTextActive: {
    color: '#FFFFFF',
  },
  switchRow: {
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  switchLabel: {
    fontSize: 13,
    color: RehabIQTheme.colors.textPrimary,
    fontWeight: '600',
    flex: 1,
  },
  metaHint: {
    fontSize: 11,
    color: RehabIQTheme.colors.textMuted,
    marginTop: 6,
    marginBottom: 8,
  },
  input: {
    backgroundColor: RehabIQTheme.colors.background,
    borderRadius: RehabIQTheme.borderRadius.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 12,
    color: RehabIQTheme.colors.textPrimary,
    borderWidth: 1,
    borderColor: RehabIQTheme.colors.border,
    marginTop: 6,
  },
  inlineRow: {
    alignItems: 'center',
    gap: 8,
  },
  flexOne: {
    flex: 1,
  },
  applyBtn: {
    backgroundColor: RehabIQTheme.colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: RehabIQTheme.borderRadius.sm,
    marginTop: 6,
  },
  applyBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  subLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: RehabIQTheme.colors.textSecondary,
  },
  marginTopMd: {
    marginTop: RehabIQTheme.spacing.md,
  },
  modelsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  modelChip: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: RehabIQTheme.borderRadius.pill,
    backgroundColor: RehabIQTheme.colors.background,
    borderWidth: 1,
    borderColor: RehabIQTheme.colors.border,
  },
  modelChipActive: {
    backgroundColor: RehabIQTheme.colors.primary,
    borderColor: RehabIQTheme.colors.primary,
  },
  modelChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: RehabIQTheme.colors.textPrimary,
  },
  modelChipTextActive: {
    color: '#FFFFFF',
  },
  signOutBtn: {
    backgroundColor: RehabIQTheme.colors.dangerBg,
    borderRadius: RehabIQTheme.borderRadius.lg,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: RehabIQTheme.spacing.sm,
  },
  signOutText: {
    color: RehabIQTheme.colors.danger,
    fontSize: 14,
    fontWeight: '700',
  },
});
