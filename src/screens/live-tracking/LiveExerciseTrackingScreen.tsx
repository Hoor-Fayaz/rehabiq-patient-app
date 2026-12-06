import React, { useMemo, useRef, useState } from 'react';
import {
  GestureResponderEvent,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Camera,
  useCameraDevice,
  useCameraFormat,
  useFrameProcessor,
} from 'react-native-vision-camera';
import { useRunOnJS } from 'react-native-worklets-core';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LiveSkeletonOverlay } from '../../components/camera/LiveSkeletonOverlay';
import { useAppContext } from '../../context/AppContext';
import { usePoseTracking } from '../../hooks/usePoseTracking';
import { sessionService } from '../../services/sessions/sessionService';
import { azureSpeechService } from '../../services/speech/azureSpeechService';
import { getExerciseCoachingGuide } from '../../constants/exerciseCoaching';
import {
  getMobiPhysioV2ExerciseByAppId,
  MobiPhysioPhysioGuidelineStep,
} from '../../services/ai/mobiphysioV2ModelConfig';
import { RehabIQTheme } from '../../theme';
import {
  DetectedPersonCandidate,
  ExerciseSessionRecord,
  ExerciseWithAssignment,
} from '../../types';
import { COMMON_17_JOINTS } from '../../constants/pose';
import {
  convertNativeDetectionsToCandidates,
  getNativePosePlugin,
  RawDetectedPerson,
} from '../../services/pose/nativePosePlugin';
import { mapScreenToVideo } from '../../utils/coordinateMapper';

export interface LiveExerciseTrackingScreenProps {
  exercise: ExerciseWithAssignment;
  initialLockedPersonId?: string | null;
  onCompleteSession: (session: ExerciseSessionRecord, localVideoUri?: string) => void;
  onCancel?: () => void;
}

export const LiveExerciseTrackingScreen: React.FC<LiveExerciseTrackingScreenProps> = ({
  exercise,
  initialLockedPersonId,
  onCompleteSession,
  onCancel,
}) => {
  const insets = useSafeAreaInsets();
  const {
    poseSource,
    strings,
    language,
    isRTL,
    recordCompletedSession,
  } = useAppContext();

  const isUr = language === 'ur';
  const [debugMode, setDebugMode] = useState<boolean>(false);
  const [showPhysioGuide, setShowPhysioGuide] = useState<boolean>(false);
  const sessionId = useMemo(() => `sess-${Date.now()}`, []);
  const startedAtRef = useRef<string>(new Date().toISOString());

  const {
    currentFrame,
    qualityStatus,
    ruleState,
    repetitionMetrics,
    onnxQualityState,
    mobiphysioV2State,
    rehab246State,
    stage1GuardState,
    activeProtocol,
    sessionState,
    latestAnalysis,
    latestGuidance,
    discomfortBanner,
    reportDiscomfort,
    markSessionCompleted,
    buildSessionAssessmentReport,
    lockedPersonId,
    trackedPeople,
    focusStatus,
    lockTrack,
    unlockTrack,
    selectPatientByTap,
    isPausedByUser,
    setIsPausedByUser,
    ingestCameraPoseCandidates,
  } = usePoseTracking({
    exercise,
    poseSource,
    language,
    sessionId,
    initialLockedPersonId,
  });

  const [candidates, setCandidates] = useState<DetectedPersonCandidate[]>([]);
  const candidatesRef = useRef<DetectedPersonCandidate[]>([]);
  const [viewportDims, setViewportDims] = useState<{ width: number; height: number }>({
    width: 390,
    height: 844,
  });

  const [currentSet] = useState<number>(1);
  const totalSets = exercise.assignment?.prescribed_sets ?? 3;
  const targetRepsPerSet = exercise.assignment?.prescribed_reps ?? 12;
  const targetRangeDeg =
    exercise.assignment?.target_range ?? exercise.default_target_range;

  const coachingGuide = useMemo(
    () => getExerciseCoachingGuide(exercise.exercise_id),
    [exercise.exercise_id],
  );
  const mobiphysioV2Mapping = useMemo(
    () => getMobiPhysioV2ExerciseByAppId(exercise.exercise_id),
    [exercise.exercise_id],
  );
  const prevRepCountRef = useRef<number>(0);
  const prevRejectedCountRef = useRef<number>(0);
  const hasSpokenIntroRef = useRef<boolean>(false);
  const lastStage1MismatchSpeechMsRef = useRef<number>(0);

  // 1. Preparation intro speech from RehabIQ Coach on tracking start
  React.useEffect(() => {
    if (!hasSpokenIntroRef.current) {
      hasSpokenIntroRef.current = true;
      const timer = setTimeout(() => {
        void azureSpeechService.speakCue(
          coachingGuide.preparation.introSpeechEn,
          coachingGuide.preparation.introSpeechUr,
          language,
          Date.now(),
          true,
        );
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [coachingGuide, language]);

  // 2. Stop speech when component unmounts
  React.useEffect(() => {
    return () => {
      azureSpeechService.stopSpeech();
    };
  }, []);

  // 3. Spoken feedback on repetition completion (accepted reps only)
  React.useEffect(() => {
    if (ruleState.repCount > prevRepCountRef.current) {
      prevRepCountRef.current = ruleState.repCount;
      if (ruleState.repCount >= targetRepsPerSet) {
        void azureSpeechService.speakCue(
          coachingGuide.completion.congratulationsEn,
          coachingGuide.completion.congratulationsUr,
          language,
          Date.now(),
          true,
        );
      } else {
        void azureSpeechService.speakCue(
          `Repetition ${ruleState.repCount} complete. Keep going!`,
          `ریپیٹیشن ${ruleState.repCount} مکمل۔ جاری رکھیں!`,
          language,
          Date.now(),
        );
      }
    }
  }, [ruleState.repCount, targetRepsPerSet, coachingGuide, language]);

  // 4. Spoken corrective guidance when repetition attempt is rejected due to form error
  React.useEffect(() => {
    if ((ruleState.rejectedCount || 0) > prevRejectedCountRef.current) {
      prevRejectedCountRef.current = ruleState.rejectedCount || 0;
      const lastViolation =
        ruleState.allViolations[ruleState.allViolations.length - 1];
      const cueEn =
        lastViolation?.cue_en ||
        'Form error detected. Please correct your posture and try again.';
      const cueUr =
        lastViolation?.cue_ur ||
        'فارم کی خرابی۔ براہ کرم پوزیشن درست کر کے دوبارہ کوشش کریں۔';

      void azureSpeechService.speakCue(
        cueEn,
        cueUr,
        language,
        Date.now(),
        true,
      );
    }
  }, [ruleState.rejectedCount, ruleState.allViolations, language]);

  // 5. Throttled Stage 1 wrong-exercise voice reminder when patient performs a different exercise
  React.useEffect(() => {
    if (stage1GuardState.status !== 'mismatch') {
      return;
    }
    const now = Date.now();
    if (now - lastStage1MismatchSpeechMsRef.current < 8000) {
      return;
    }
    lastStage1MismatchSpeechMsRef.current = now;
    const detectedEn = stage1GuardState.detectedDisplayNameEn ?? 'another exercise';
    const detectedUr = stage1GuardState.detectedDisplayNameUr ?? 'مختلف ورزش';
    const assignedEn = exercise.clinical_alias ?? exercise.name;
    const assignedUr = exercise.name_ur;
    void azureSpeechService.speakCue(
      `Detected ${detectedEn}. Please perform your assigned exercise, ${assignedEn}.`,
      `${detectedUr} کی شناخت ہوئی ہے۔ براہ کرم اپنی تفویض شدہ ورزش ${assignedUr} کریں۔`,
      language,
      now,
      true,
    );
  }, [
    stage1GuardState.status,
    stage1GuardState.detectedDisplayNameEn,
    stage1GuardState.detectedDisplayNameUr,
    exercise.clinical_alias,
    exercise.name,
    exercise.name_ur,
    language,
  ]);

  const [cameraPosition, setCameraPosition] = useState<'front' | 'back'>('front');
  const device = useCameraDevice(cameraPosition);

  const format = useCameraFormat(device, [
    { videoResolution: { width: 1280, height: 720 } },
    { fps: 30 },
  ]);

  const posePlugin = useMemo(() => getNativePosePlugin(), []);
  const [diagInfo, setDiagInfo] = useState({
    fps: 0,
    peopleCount: 0,
    jointsCount: 0,
    avgConf: 0,
  });
  const frameCountRef = useRef(0);
  const lastFpsTimestampRef = useRef(Date.now());

  // Bridge raw native detections safely from Worklets C++ thread to JavaScript thread
  const onRawDetections = useRunOnJS(
    (rawDetections: RawDetectedPerson[]) => {
      const now = Date.now();
      frameCountRef.current += 1;
      if (now - lastFpsTimestampRef.current >= 800) {
        const elapsed = (now - lastFpsTimestampRef.current) / 1000;
        const currentFps = Math.round(frameCountRef.current / elapsed);
        frameCountRef.current = 0;
        lastFpsTimestampRef.current = now;

        let jCount = 0;
        let cSum = 0;
        if (rawDetections && rawDetections[0]) {
          const first = rawDetections[0];
          const list = first.jointsList;
          if (Array.isArray(list) && list.length > 0) {
            jCount = list.length;
            cSum = list.reduce((acc, j) => acc + (j.confidence || 0), 0);
          } else if (first.joints) {
            for (const key of COMMON_17_JOINTS) {
              const pt = first.joints[key];
              if (pt && typeof pt.x === 'number') {
                jCount++;
                cSum += (pt.confidence || 0);
              }
            }
          }
        }
        setDiagInfo({
          fps: currentFps,
          peopleCount: rawDetections ? rawDetections.length : 0,
          jointsCount: jCount,
          avgConf: jCount > 0 ? cSum / jCount : 0,
        });
      }

      if (!rawDetections || rawDetections.length === 0) {
        candidatesRef.current = [];
        setCandidates([]);
        void ingestCameraPoseCandidates([], 0.78, 0.85, now);
        return;
      }

      const isFront = cameraPosition === 'front';
      const detectedCandidates = convertNativeDetectionsToCandidates(
        rawDetections,
        isFront,
        poseSource,
      );
      candidatesRef.current = detectedCandidates;
      setCandidates(detectedCandidates);
      void ingestCameraPoseCandidates(detectedCandidates, 0.85, 0.90, now);
    },
    [cameraPosition, poseSource, ingestCameraPoseCandidates],
  );

  const frameProcessor = useFrameProcessor(
    (frame) => {
      'worklet';
      const plugin = posePlugin;
      if (plugin == null) {
        return;
      }
      try {
        const raw = plugin.call(frame) as unknown as RawDetectedPerson[];
        onRawDetections(raw || []);
      } catch (e) {
        // Drop unreadable frame
      }
    },
    [posePlugin, onRawDetections],
  );

  const handlePreviewTap = (event: GestureResponderEvent) => {
    const { locationX, locationY } = event.nativeEvent;
    const w = viewportDims.width || 390;
    const h = viewportDims.height || 844;
    const { normX, normY } = mapScreenToVideo(locationX, locationY, w, h);
    selectPatientByTap(
      trackedPeople.length > 0 ? trackedPeople : candidatesRef.current,
      normX,
      normY,
    );
  };

  const latestFormScore = useMemo(() => {
    if (!qualityStatus.isReady || ruleState.isPausedByQualityGate) {
      return null;
    }
    if (repetitionMetrics.length > 0) {
      const valid = repetitionMetrics
        .map(m => m.form_score)
        .filter((s): s is number => typeof s === 'number');
      if (valid.length > 0) {
        return Math.round(valid.reduce((a, b) => a + b, 0) / valid.length);
      }
    }
    return null;
  }, [qualityStatus.isReady, repetitionMetrics, ruleState.isPausedByQualityGate]);

  const handleFinishSession = async () => {
    markSessionCompleted();
    azureSpeechService.stopSpeech();
    const completedAt = new Date().toISOString();
    const assessmentReport = buildSessionAssessmentReport(2);

    const summary = sessionService.buildLocalSessionSummary({
      sessionId,
      exercise,
      startedAt: startedAtRef.current,
      completedAt,
      setsCompleted: currentSet,
      postSessionPain: 2,
      repetitionMetrics,
      detectedViolations: ruleState.allViolations,
      assessmentReport,
    });

    const persisted = await recordCompletedSession(summary);
    const localVideoUri = `file:///storage/rehabiq/sessions/${sessionId}.mp4`;
    onCompleteSession(persisted, localVideoUri);
  };

  const displayExerciseTitle = isUr
    ? exercise.name_ur
    : (exercise.clinical_alias ?? exercise.name);
  const activeFeedbackCue = discomfortBanner
    ? isUr
      ? discomfortBanner.textUr
      : discomfortBanner.textEn
    : latestGuidance?.localizedCorrectionText
      ? latestGuidance.localizedCorrectionText
      : isUr
        ? ruleState.activeCueUr
        : ruleState.activeCueEn;

  const sessionStateLabel =
    strings.liveTracking.sessionStates?.[sessionState] ?? sessionState;
  const activePhaseLabel = latestAnalysis?.movementPhase ?? ruleState.phase;

  // Match active movement phase to the corresponding MobiPhysio physiotherapist step
  const activePhysioGuidelineStep = useMemo<MobiPhysioPhysioGuidelineStep | null>(() => {
    if (!mobiphysioV2Mapping) {
      return null;
    }
    const steps = mobiphysioV2Mapping.paperAnnotation.physiotherapistGuidelines;
    if (!steps || steps.length === 0) {
      return null;
    }
    const phaseUpper = String(activePhaseLabel).toUpperCase();
    let targetPhase: MobiPhysioPhysioGuidelineStep['phase'] = 'SETUP';
    if (phaseUpper === 'READY' || phaseUpper === 'REST') {
      targetPhase = ruleState.repCount === 0 ? 'SETUP' : 'START';
    } else if (
      phaseUpper === 'RAISING' ||
      phaseUpper === 'CONCENTRIC' ||
      phaseUpper === 'HOLD' ||
      phaseUpper === 'ROTATING' ||
      phaseUpper === 'CIRCLING' ||
      phaseUpper === 'FLEXING'
    ) {
      targetPhase = 'PEAK';
    } else if (phaseUpper === 'LOWERING' || phaseUpper === 'ECCENTRIC') {
      targetPhase = 'RETURN';
    }
    return steps.find(s => s.phase === targetPhase) ?? steps[0];
  }, [activePhaseLabel, mobiphysioV2Mapping, ruleState.repCount]);

  return (
    <View style={styles.safeArea}>
      <TouchableOpacity
        activeOpacity={0.99}
        style={styles.cameraContainer}
        onLayout={e => {
          const { width, height } = e.nativeEvent.layout;
          if (width > 0 && height > 0) {
            setViewportDims({ width, height });
          }
        }}
        onPress={handlePreviewTap}>
        {/* Real Live Camera Preview */}
        {device != null ? (
          <Camera
            style={StyleSheet.absoluteFill}
            device={device}
            isActive={!isPausedByUser}
            format={format}
            frameProcessor={frameProcessor}
          />
        ) : (
          <View style={[StyleSheet.absoluteFill, styles.cameraPlaceholder]}>
            <Text style={styles.cameraPlaceholderText}>
              📷 {strings.cameraSetup?.title ?? 'Camera active'}
            </Text>
          </View>
        )}

        {/* Real 17-Joint Anatomical Pose Tracking Overlay Directly Over User with White/Red Highlighting & Live Target Angles */}
        <LiveSkeletonOverlay
          frame={currentFrame}
          candidates={trackedPeople.length > 0 ? trackedPeople : candidates}
          lockedPersonId={lockedPersonId}
          debugMode={debugMode}
          bypassFilter={debugMode}
          containerWidth={viewportDims.width}
          containerHeight={viewportDims.height}
          activeViolations={ruleState.activeViolations}
          liveAngles={latestAnalysis?.isReliable ? latestAnalysis.displayAngles : undefined}
        />

        {/* Minimal Translucent Top HUD Bar (Clear Dynamic Island) */}
        <View
          style={[
            styles.topHeader,
            isRTL ? styles.rowReverse : styles.rowNormal,
            { paddingTop: Math.max(insets.top, 14) },
          ]}>
          <View
            style={[
              styles.topTitlePill,
              isRTL ? styles.alignRight : styles.alignLeft,
            ]}>
            <Text style={[styles.exerciseTitle, isUr && styles.textRight]}>
              {displayExerciseTitle}
            </Text>
            {isUr ? (
              <Text style={styles.hiddenA11y}>
                {exercise.clinical_alias ?? exercise.name}
              </Text>
            ) : null}
            <Text style={styles.setSubtitle}>
              {strings.liveTracking.setPrefix} {currentSet}{' '}
              {strings.liveTracking.ofLabel} {totalSets} •{' '}
              {strings.liveTracking.targetPrefix} {targetRangeDeg}° (
              {ruleState.lastMeasuredAngleDeg}°)
              {rehab246State.isSupportedExercise && rehab246State.paperExerciseCode
                ? ` • REHAB24-6 ${rehab246State.paperExerciseCode}`
                : mobiphysioV2State.isSupportedExercise &&
                    mobiphysioV2State.paperExerciseCode
                  ? ` • MobiPhysio ${mobiphysioV2State.paperExerciseCode}`
                  : ''}
            </Text>
          </View>

          <View style={styles.headerRightActions}>
            {mobiphysioV2Mapping ? (
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={strings.liveTracking.physioGuideButton}
                testID="physio-guide-toggle-btn"
                style={[
                  styles.flipCameraBtn,
                  showPhysioGuide && styles.guideBtnActive,
                ]}
                onPress={() => setShowPhysioGuide(prev => !prev)}>
                <Text style={styles.flipCameraIcon}>🩺</Text>
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Toggle debug mode"
              style={[styles.flipCameraBtn, debugMode && styles.debugBtnActive]}
              onPress={() => setDebugMode(prev => !prev)}>
              <Text style={styles.debugIconText}>{debugMode ? '⚡ RAW' : '🔍'}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Flip camera"
              style={styles.flipCameraBtn}
              onPress={() => setCameraPosition(prev => (prev === 'front' ? 'back' : 'front'))}>
              <Text style={styles.flipCameraIcon}>🔄</Text>
            </TouchableOpacity>

            <View style={styles.liveBadge}>
              <View style={styles.liveDot} />
              <Text style={styles.liveText}>
                {strings.liveTracking.liveBadge}
              </Text>
              {isUr ? <Text style={styles.hiddenA11y}>LIVE</Text> : null}
            </View>
          </View>
        </View>

        {/* Minimal REP Counter & FORM Pill */}
        <View
          style={[
            styles.hudRow,
            isRTL ? styles.rowReverse : styles.rowNormal,
          ]}>
          <View style={styles.repCard}>
            <Text style={styles.repLabel}>{strings.liveTracking.repLabel}</Text>
            {isUr ? <Text style={styles.hiddenA11y}>REP</Text> : null}
            <View style={styles.repValueRow}>
              <Text style={styles.repCurrent}>
                {String(ruleState.repCount).padStart(2, '0')}
              </Text>
              <Text style={styles.repTotal}>/{targetRepsPerSet}</Text>
            </View>
            {(ruleState.rejectedCount || 0) > 0 && (
              <Text style={styles.retryBadge}>
                {isUr
                  ? `${ruleState.rejectedCount} مسترد`
                  : `${ruleState.rejectedCount} Retried`}
              </Text>
            )}
          </View>

          <View style={styles.formCircle}>
            <Text style={styles.formScoreValue}>
              {latestFormScore !== null ? latestFormScore : '—'}
            </Text>
            <Text style={styles.formScoreLabel}>
              {strings.liveTracking.formLabel}
            </Text>
            {isUr ? <Text style={styles.hiddenA11y}>FORM</Text> : null}
          </View>
        </View>

        {/* Stage 1 Exercise Recognition Verification Guard Pill */}
        {stage1GuardState.isSupportedExercise ? (
          <View style={styles.stage1GuardRow}>
            {stage1GuardState.status === 'verified' ? (
              <View
                testID="stage1-guard-verified"
                style={[styles.stage1Pill, styles.stage1VerifiedPill]}>
                <Text style={styles.stage1VerifiedText}>
                  {`✓ ${strings.liveTracking.stage1Label} • ${strings.liveTracking.stage1VerifiedPrefix}: ${
                    isUr
                      ? (stage1GuardState.detectedDisplayNameUr ?? exercise.name_ur)
                      : (stage1GuardState.detectedDisplayNameEn ?? exercise.name)
                  }${
                    stage1GuardState.confidence !== null
                      ? ` (${Math.round(stage1GuardState.confidence * 100)}%)`
                      : ''
                  }`}
                </Text>
              </View>
            ) : stage1GuardState.status === 'mismatch' ? (
              <View
                testID="stage1-guard-mismatch"
                style={[styles.stage1Pill, styles.stage1MismatchPill]}>
                <Text style={[styles.stage1MismatchTitle, isUr && styles.textRight]}>
                  {`⚠ ${strings.liveTracking.stage1MismatchPrefix}: ${
                    isUr
                      ? (stage1GuardState.detectedDisplayNameUr ??
                        stage1GuardState.detectedExerciseKey)
                      : (stage1GuardState.detectedDisplayNameEn ??
                        stage1GuardState.detectedExerciseKey)
                  }${
                    stage1GuardState.confidence !== null
                      ? ` (${Math.round(stage1GuardState.confidence * 100)}%)`
                      : ''
                  }`}
                </Text>
                <Text style={[styles.stage1MismatchSub, isUr && styles.textRight]}>
                  {`${strings.liveTracking.stage1MismatchInstruction}: ${
                    isUr
                      ? exercise.name_ur
                      : (exercise.clinical_alias ?? exercise.name)
                  } • ${strings.liveTracking.stage1PausedStage2Note}`}
                </Text>
              </View>
            ) : (
              <View
                testID="stage1-guard-buffering"
                style={[styles.stage1Pill, styles.stage1ScanningPill]}>
                <Text style={styles.stage1ScanningText}>
                  {stage1GuardState.bufferedFrames < stage1GuardState.minRequiredFrames
                    ? `${strings.liveTracking.stage1Label} • ${strings.liveTracking.stage1BufferingPrefix}: ${stage1GuardState.bufferedFrames}/${stage1GuardState.minRequiredFrames}`
                    : `${strings.liveTracking.stage1Label} • ${strings.liveTracking.stage1Scanning}`}
                </Text>
              </View>
            )}
          </View>
        ) : null}

        {/* On-Device AI Quality / Correctness Pill (MobiPhysio 5-Ex ONNX OR REHAB24-6 3-Ex Biomechanical Model) */}
        <View style={styles.aiQualityRow}>
          {rehab246State.isSupportedExercise ? (
            rehab246State.status === 'error' &&
            rehab246State.correctnessProbability === null ? (
              <View
                testID="rehab246-quality-error"
                style={[styles.aiQualityPill, styles.aiQualityErrorPill]}>
                <Text style={[styles.aiQualityErrorText, isUr && styles.textRight]}>
                  {strings.liveTracking.aiErrorPrefix}
                  {rehab246State.errorMessage
                    ? `: ${rehab246State.errorMessage}`
                    : ''}
                </Text>
              </View>
            ) : rehab246State.correctnessProbability !== null &&
              rehab246State.prediction !== null ? (
              <View
                testID="rehab246-quality-score"
                style={[
                  styles.aiQualityPill,
                  rehab246State.prediction === 'correct'
                    ? styles.rehab246CorrectPill
                    : styles.rehab246IncorrectPill,
                ]}>
                <View style={styles.aiQualityHeaderRow}>
                  <Text style={styles.rehab246BadgeLabel}>
                    {strings.liveTracking.rehab246Label} {rehab246State.paperExerciseCode}
                  </Text>
                  <Text
                    style={[
                      styles.rehab246VerdictText,
                      rehab246State.prediction === 'correct'
                        ? styles.rehab246CorrectText
                        : styles.rehab246IncorrectText,
                    ]}>
                    {rehab246State.prediction === 'correct'
                      ? strings.liveTracking.rehab246Correct
                      : strings.liveTracking.rehab246Incorrect}
                  </Text>
                  <Text style={styles.aiQualityScoreValue}>
                    {rehab246State.correctnessPercent !== null
                      ? `${rehab246State.correctnessPercent.toFixed(0)}%`
                      : `${(rehab246State.correctnessProbability * 100).toFixed(0)}%`}
                  </Text>
                </View>
                <Text style={[styles.aiQualitySubText, isUr && styles.textRight]}>
                  {`${strings.liveTracking.aiResearchNote}${
                    rehab246State.lastLatencyMs !== null
                      ? ` • ${rehab246State.lastLatencyMs} ms`
                      : ''
                  }`}
                </Text>
              </View>
            ) : (
              <View
                testID="rehab246-quality-loading"
                style={[styles.aiQualityPill, styles.aiQualityLoadingPill]}>
                <Text style={[styles.aiQualitySubText, isUr && styles.textRight]}>
                  {`${strings.liveTracking.rehab246Label} ${rehab246State.paperExerciseCode ?? ''} • ${strings.liveTracking.rehab246BufferingPrefix}: ${rehab246State.bufferedFrames}/${rehab246State.minRequiredFrames}`}
                </Text>
              </View>
            )
          ) : mobiphysioV2State.isSupportedExercise ? (
            mobiphysioV2State.status === 'error' &&
            mobiphysioV2State.prediction === null ? (
              <View
                testID="mobiphysio-v2-quality-error"
                style={[styles.aiQualityPill, styles.aiQualityErrorPill]}>
                <Text style={[styles.aiQualityErrorText, isUr && styles.textRight]}>
                  {strings.liveTracking.aiErrorPrefix}
                  {mobiphysioV2State.errorMessage
                    ? `: ${mobiphysioV2State.errorMessage}`
                    : ''}
                </Text>
              </View>
            ) : mobiphysioV2State.prediction !== null &&
              mobiphysioV2State.correctnessProbability !== null ? (
              <View
                testID="mobiphysio-v2-quality-score"
                style={[
                  styles.aiQualityPill,
                  mobiphysioV2State.prediction === 'correct'
                    ? styles.rehab246CorrectPill
                    : styles.rehab246IncorrectPill,
                ]}>
                <View style={styles.aiQualityHeaderRow}>
                  <Text style={styles.rehab246BadgeLabel}>
                    {strings.liveTracking.mobiphysioV2Label}{' '}
                    {mobiphysioV2State.paperExerciseCode}
                  </Text>
                  <Text
                    style={[
                      styles.rehab246VerdictText,
                      mobiphysioV2State.prediction === 'correct'
                        ? styles.rehab246CorrectText
                        : styles.rehab246IncorrectText,
                    ]}>
                    {mobiphysioV2State.prediction === 'correct'
                      ? strings.liveTracking.mobiphysioV2Correct
                      : strings.liveTracking.mobiphysioV2Incorrect}
                  </Text>
                  <Text style={styles.aiQualityScoreValue}>
                    {mobiphysioV2State.correctnessPercent !== null
                      ? `${mobiphysioV2State.correctnessPercent.toFixed(0)}%`
                      : `${(mobiphysioV2State.correctnessProbability * 100).toFixed(0)}%`}
                  </Text>
                </View>
                <Text style={[styles.aiQualitySubText, isUr && styles.textRight]}>
                  {`EAAQ ${
                    mobiphysioV2State.predictedEaaqScore !== null
                      ? mobiphysioV2State.predictedEaaqScore.toFixed(0)
                      : '--'
                  }/100${
                    mobiphysioV2State.primaryFactorsAvgPct !== null &&
                    mobiphysioV2State.controlFactorsAvgPct !== null
                      ? ` • PF ${mobiphysioV2State.primaryFactorsAvgPct.toFixed(0)}% • CF ${mobiphysioV2State.controlFactorsAvgPct.toFixed(0)}%`
                      : ''
                  }${
                    mobiphysioV2State.lastLatencyMs !== null
                      ? ` • ${mobiphysioV2State.lastLatencyMs} ms`
                      : ''
                  }`}
                </Text>
              </View>
            ) : (
              <View
                testID="mobiphysio-v2-quality-loading"
                style={[styles.aiQualityPill, styles.aiQualityLoadingPill]}>
                <Text style={[styles.aiQualitySubText, isUr && styles.textRight]}>
                  {`${strings.liveTracking.mobiphysioV2Label} ${mobiphysioV2State.paperExerciseCode ?? ''} • ${strings.liveTracking.mobiphysioV2BufferingPrefix}: ${mobiphysioV2State.bufferedFrames}/${mobiphysioV2State.minRequiredFrames}`}
                </Text>
              </View>
            )
          ) : !onnxQualityState.isSupportedExercise ? (
            <View
              testID="onnx-quality-unsupported"
              style={[styles.aiQualityPill, styles.aiQualityUnsupportedPill]}>
              <Text style={[styles.aiQualitySubText, isUr && styles.textRight]}>
                {strings.liveTracking.aiUnsupportedNote}
              </Text>
            </View>
          ) : onnxQualityState.status === 'error' &&
            onnxQualityState.rawPredictedScore === null ? (
            <View
              testID="onnx-quality-error"
              style={[styles.aiQualityPill, styles.aiQualityErrorPill]}>
              <Text style={[styles.aiQualityErrorText, isUr && styles.textRight]}>
                {strings.liveTracking.aiErrorPrefix}
                {onnxQualityState.errorMessage
                  ? `: ${onnxQualityState.errorMessage}`
                  : ''}
              </Text>
            </View>
          ) : onnxQualityState.rawPredictedScore !== null ? (
            <View
              testID="onnx-quality-score"
              style={[styles.aiQualityPill, styles.aiQualityReadyPill]}>
              <View style={styles.aiQualityHeaderRow}>
                <Text style={styles.aiQualityLabel}>
                  {strings.liveTracking.aiQualityLabel}
                </Text>
                <Text style={styles.aiQualityScoreValue}>
                  {onnxQualityState.rawPredictedScore.toFixed(1)}
                  {onnxQualityState.isInferring ? ' …' : ''}
                </Text>
              </View>
              <Text style={[styles.aiQualitySubText, isUr && styles.textRight]}>
                {onnxQualityState.status === 'error' && onnxQualityState.errorMessage
                  ? `${strings.liveTracking.aiErrorPrefix}`
                  : `${strings.liveTracking.aiResearchNote}${
                      onnxQualityState.lastLatencyMs !== null
                        ? ` • ${onnxQualityState.lastLatencyMs} ms`
                        : ''
                    }`}
              </Text>
            </View>
          ) : (
            <View
              testID="onnx-quality-loading"
              style={[styles.aiQualityPill, styles.aiQualityLoadingPill]}>
              <Text style={[styles.aiQualitySubText, isUr && styles.textRight]}>
                {onnxQualityState.status === 'initializing'
                  ? strings.liveTracking.aiLoadingModel
                  : `${strings.liveTracking.aiBufferingPrefix}: ${onnxQualityState.bufferedFrames}/${onnxQualityState.requiredFrames}`}
              </Text>
            </View>
          )}
        </View>

        {/* Live Biomechanical Joint Angles Strip (REHAB24-6 Ex4/Ex5/Ex6 & Supported Exercises) */}
        {latestAnalysis?.isReliable &&
        latestAnalysis.displayAngles &&
        latestAnalysis.displayAngles.length > 0 ? (
          <View testID="live-angles-strip" style={styles.anglesStripRow}>
            {latestAnalysis.displayAngles.map(angleMetric => (
              <View key={angleMetric.key} style={styles.angleChip}>
                <Text style={styles.angleChipLabel}>
                  {isUr ? angleMetric.labelUr : angleMetric.labelEn}
                </Text>
                <Text style={styles.angleChipValue}>
                  {Math.round(angleMetric.valueDeg)}°
                  {angleMetric.targetDeg !== undefined && angleMetric.targetDeg > 0
                    ? ` / ${Math.round(angleMetric.targetDeg)}°`
                    : ''}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {/* Session State, Movement Phase & Protocol Governance Strip */}
        <View style={styles.sessionMetaRow}>
          <View testID="live-session-state-pill" style={styles.sessionStatePill}>
            <Text style={styles.sessionStateText}>
              {sessionStateLabel} • {activePhaseLabel}
            </Text>
          </View>
          {activeProtocol ? (
            <View
              testID="protocol-approval-pill"
              style={[
                styles.protocolStatusPill,
                activeProtocol.approval_status === 'approved'
                  ? styles.protocolApprovedPill
                  : styles.protocolPendingPill,
              ]}>
              <Text style={styles.protocolStatusText}>
                {activeProtocol.approval_status === 'approved'
                  ? strings.liveTracking.protocolApprovedBadge
                  : strings.liveTracking.protocolPendingBadge}
              </Text>
            </View>
          ) : null}
        </View>

        {/* Starting Position Brief Instruction when in Ready state */}
        {activeProtocol && sessionState === 'ready' ? (
          <View style={styles.startingPositionBar}>
            <Text
              style={[styles.startingPositionText, isUr && styles.textRight]}
              numberOfLines={2}>
              {isUr
                ? activeProtocol.starting_position_ur
                : activeProtocol.starting_position_en}
            </Text>
          </View>
        ) : null}

        {/* Discomfort / Safety Pause Alert Banner */}
        {discomfortBanner ? (
          <View testID="discomfort-safety-banner" style={styles.discomfortBanner}>
            <Text style={[styles.discomfortBannerText, isUr && styles.textRight]}>
              {isUr ? discomfortBanner.textUr : discomfortBanner.textEn}
            </Text>
          </View>
        ) : null}

        {/* Real-time Diagnostic HUD with Real-time Wrist Coordinates */}
        <View style={styles.diagHudContainer}>
          <Text style={styles.diagHudText}>
            {`📸 ${cameraPosition.toUpperCase()} | 👤 ${diagInfo.peopleCount} | 🦴 ${diagInfo.jointsCount}/17 | ⭐ ${(diagInfo.avgConf * 100).toFixed(0)}% | ${diagInfo.fps} FPS` +
              (currentFrame?.joints['left_wrist'] && !currentFrame.joints['left_wrist'].isMissing
                ? `\nLW: y=${currentFrame.joints['left_wrist'].y.toFixed(2)} | RW: y=${currentFrame.joints['right_wrist']?.y.toFixed(2) ?? '--'} | LA: y=${currentFrame.joints['left_ankle']?.y.toFixed(2) ?? '--'}`
                : '')}
          </Text>
        </View>

        {/* Multi-Person Patient Focus Lock Banner & Controls */}
        {focusStatus === 'explicit_locked' && (
          <View style={styles.focusLockBar}>
            <View style={styles.focusLockPill}>
              <Text style={styles.focusLockText}>
                {isUr ? '🔒 مریض منتخب ہے' : '🔒 Patient Locked'}
              </Text>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Unlock patient"
                onPress={unlockTrack}
                style={styles.focusUnlockBtn}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Text style={styles.focusUnlockText}>{isUr ? 'تبدیل کریں' : 'Unlock'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {focusStatus === 'multiple_need_selection' && (
          <View style={styles.focusLockBar}>
            <View style={[styles.focusLockPill, styles.focusSelectPromptPill]}>
              <Text style={styles.focusLockText}>
                {isUr
                  ? '👥 ایک سے زیادہ افراد — مریض کو منتخب کرنے کے لیے ٹیپ کریں'
                  : '👥 Multiple people — Tap patient to lock focus'}
              </Text>
            </View>
          </View>
        )}

        {focusStatus === 'lost' && (
          <View style={styles.focusLockBar}>
            <View style={[styles.focusLockPill, styles.focusLostPill]}>
              <Text style={styles.focusLostText}>
                {isUr
                  ? '⚠️ مریض کا پتہ نہیں چل سکا — براہ کرم کیمرے کے سامنے آئیں'
                  : '⚠️ Patient not detected — return to frame'}
              </Text>
            </View>
          </View>
        )}

        <View style={styles.spacer} />

        {/* Quality Gate / Occlusion Alert Banner when critical joints disappear or multiple people detected */}
        {(!qualityStatus.isReady || ruleState.isPausedByQualityGate) && (
          <View style={styles.pausedBanner}>
            <Text style={[styles.pausedBannerText, isUr && styles.textRight]}>
              ⚠{' '}
              {isUr
                ? qualityStatus.guidanceMessageUr
                : qualityStatus.guidanceMessageEn}
            </Text>
          </View>
        )}

        {/* Continuous Phase-Aware Physiotherapist Exercise Guidelines Strip (MobiPhysio E01/E03/E05/E07/E08) */}
        {activePhysioGuidelineStep && mobiphysioV2Mapping && !showPhysioGuide ? (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={strings.liveTracking.physioGuideTitle}
            testID="physio-live-phase-guide"
            activeOpacity={0.88}
            style={styles.physioPhaseStrip}
            onPress={() => setShowPhysioGuide(true)}>
            <View
              style={[
                styles.physioPhaseHeaderRow,
                isRTL ? styles.rowReverse : styles.rowNormal,
              ]}>
              <Text style={styles.physioPhaseBadge}>
                🩺 {mobiphysioV2Mapping.paperExerciseCode} •{' '}
                {isUr
                  ? activePhysioGuidelineStep.titleUr
                  : activePhysioGuidelineStep.titleEn}
              </Text>
              <Text style={styles.physioPhaseTapHint}>
                {isUr ? 'مکمل گائیڈ ▾' : 'Full Guide ▾'}
              </Text>
            </View>
            <Text
              style={[styles.physioPhaseText, isUr && styles.textRight]}
              numberOfLines={2}>
              {isUr
                ? activePhysioGuidelineStep.instructionUr
                : activePhysioGuidelineStep.instructionEn}
            </Text>
          </TouchableOpacity>
        ) : null}

        {/* Full Physiotherapist Guidelines & MobiPhysio EAAQ Overlay Panel */}
        {showPhysioGuide && mobiphysioV2Mapping ? (
          <View testID="physio-guide-modal" style={styles.physioGuideOverlay}>
            <View style={styles.physioGuideCard}>
              <View
                style={[
                  styles.physioGuideHeader,
                  isRTL ? styles.rowReverse : styles.rowNormal,
                ]}>
                <View style={styles.physioGuideTitleWrap}>
                  <Text style={[styles.physioGuideTitle, isUr && styles.textRight]}>
                    🩺 {strings.liveTracking.physioGuideTitle}
                  </Text>
                  <Text style={[styles.physioGuideSubtitle, isUr && styles.textRight]}>
                    {`${mobiphysioV2Mapping.paperExerciseCode} • ${
                      isUr
                        ? mobiphysioV2Mapping.displayNameUr
                        : mobiphysioV2Mapping.paperAnnotation.paperExerciseName
                    }`}
                  </Text>
                </View>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Close physiotherapist guide"
                  testID="physio-guide-close-btn"
                  style={styles.physioGuideCloseBtn}
                  onPress={() => setShowPhysioGuide(false)}>
                  <Text style={styles.physioGuideCloseText}>✕</Text>
                </TouchableOpacity>
              </View>

              <ScrollView
                style={styles.physioGuideScroll}
                showsVerticalScrollIndicator={false}>
                {/* Camera & Posture Setup */}
                <View style={styles.physioGuideSection}>
                  <Text style={[styles.physioSectionLabel, isUr && styles.textRight]}>
                    {isUr ? 'کیمرہ اور پوزیشن سیٹ اپ' : 'CAMERA & POSTURE SETUP'}
                  </Text>
                  <Text style={[styles.physioSectionBody, isUr && styles.textRight]}>
                    {isUr
                      ? mobiphysioV2Mapping.paperAnnotation.recommendedCameraViewUr
                      : mobiphysioV2Mapping.paperAnnotation.recommendedCameraViewEn}
                  </Text>
                </View>

                {/* Step-by-step Physiotherapist Guidelines */}
                <View style={styles.physioGuideSection}>
                  <Text style={[styles.physioSectionLabel, isUr && styles.textRight]}>
                    {isUr ? 'مرحلہ وار فزیو تھراپی ہدایات' : 'STEP-BY-STEP MOVEMENT PROTOCOL'}
                  </Text>
                  {mobiphysioV2Mapping.paperAnnotation.physiotherapistGuidelines.map(
                    step => (
                      <View key={step.phase} style={styles.physioStepRow}>
                        <Text style={[styles.physioStepTitle, isUr && styles.textRight]}>
                          {isUr ? step.titleUr : step.titleEn}
                        </Text>
                        <Text style={[styles.physioStepBody, isUr && styles.textRight]}>
                          {isUr ? step.instructionUr : step.instructionEn}
                        </Text>
                      </View>
                    ),
                  )}
                </View>

                {/* Original MobiPhysio EAAQ Primary & Control Factors */}
                <View style={styles.physioGuideSection}>
                  <Text style={[styles.physioSectionLabel, isUr && styles.textRight]}>
                    {`${strings.liveTracking.eaaqPrimaryLabel}${
                      mobiphysioV2State.primaryFactorsAvgPct !== null
                        ? ` • ${mobiphysioV2State.primaryFactorsAvgPct.toFixed(0)}%`
                        : ''
                    }`}
                  </Text>
                  {(isUr
                    ? mobiphysioV2Mapping.paperAnnotation.eaaqPrimaryFactorsUr
                    : mobiphysioV2Mapping.paperAnnotation.eaaqPrimaryFactorsEn
                  ).map((item, idx) => (
                    <Text
                      key={`pf-${idx}`}
                      style={[styles.physioBulletText, isUr && styles.textRight]}>
                      • {item}
                    </Text>
                  ))}
                </View>

                <View style={styles.physioGuideSection}>
                  <Text style={[styles.physioSectionLabel, isUr && styles.textRight]}>
                    {`${strings.liveTracking.eaaqControlLabel}${
                      mobiphysioV2State.controlFactorsAvgPct !== null
                        ? ` • ${mobiphysioV2State.controlFactorsAvgPct.toFixed(0)}%`
                        : ''
                    }`}
                  </Text>
                  {(isUr
                    ? mobiphysioV2Mapping.paperAnnotation.eaaqControlFactorsUr
                    : mobiphysioV2Mapping.paperAnnotation.eaaqControlFactorsEn
                  ).map((item, idx) => (
                    <Text
                      key={`cf-${idx}`}
                      style={[styles.physioBulletText, isUr && styles.textRight]}>
                      • {item}
                    </Text>
                  ))}
                </View>

                {/* Clinical Safety Note */}
                <View style={[styles.physioGuideSection, styles.physioSafetyBox]}>
                  <Text style={[styles.physioSafetyLabel, isUr && styles.textRight]}>
                    {isUr ? 'حفاظتی ہدایت' : 'CLINICAL SAFETY NOTE'}
                  </Text>
                  <Text style={[styles.physioSafetyText, isUr && styles.textRight]}>
                    {isUr
                      ? mobiphysioV2Mapping.paperAnnotation.safetyNoteUr
                      : mobiphysioV2Mapping.paperAnnotation.safetyNoteEn}
                  </Text>
                </View>
              </ScrollView>
            </View>
          </View>
        ) : null}

        {/* Bottom Patient-Friendly Feedback Banner + Controls (Clear Home Indicator) */}
        <View
          style={[
            styles.bottomArea,
            { paddingBottom: Math.max(insets.bottom, 14) + 8 },
          ]}>
          <View
            style={[
              styles.feedbackRow,
              isRTL ? styles.rowReverse : styles.rowNormal,
            ]}>
            <View
              style={[
                styles.cueCard,
                isRTL ? styles.rowReverse : styles.rowNormal,
              ]}>
              <View style={styles.cueIconCircle}>
                <Text style={styles.cueIconText}>✦</Text>
              </View>
              <View style={styles.cueTextContent}>
                <Text
                  style={[styles.cueTextPrimary, isUr && styles.textRight]}>
                  {activeFeedbackCue}
                </Text>
              </View>
            </View>

            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={strings.liveTracking.discomfortButton}
              testID="report-discomfort-btn"
              style={styles.discomfortCircleBtn}
              onPress={() => void reportDiscomfort('Patient reported discomfort during session')}>
              <Text style={styles.discomfortIconText}>!</Text>
            </TouchableOpacity>

            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={
                isPausedByUser
                  ? strings.liveTracking.resumeButton
                  : strings.liveTracking.pauseButton
              }
              style={styles.pauseCircleBtn}
              onPress={() => setIsPausedByUser(prev => !prev)}>
              <Text style={styles.pauseIconText}>
                {isPausedByUser ? '▷' : '||'}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Complete Session Control */}
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Complete session"
            style={styles.completeSessionBtn}
            onPress={() => void handleFinishSession()}>
            <Text style={styles.completeSessionText}>
              ✓ {strings.liveTracking.completeSessionButton}
            </Text>
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    minHeight: 0,
    backgroundColor: '#2B3137',
  },
  cameraContainer: {
    flex: 1,
    backgroundColor: '#1E2429',
    justifyContent: 'space-between',
  },
  cameraPlaceholder: {
    backgroundColor: '#1E2429',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraPlaceholderText: {
    color: 'rgba(255, 255, 255, 0.75)',
    fontSize: 14,
    fontWeight: '600',
  },
  headerRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  flipCameraBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(20, 28, 24, 0.75)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
  },
  debugBtnActive: {
    backgroundColor: 'rgba(245, 158, 11, 0.35)',
    borderColor: '#F59E0B',
  },
  guideBtnActive: {
    backgroundColor: 'rgba(16, 185, 129, 0.35)',
    borderColor: '#10B981',
  },
  debugIconText: {
    color: '#F59E0B',
    fontSize: 10,
    fontWeight: '800',
  },
  flipCameraIcon: {
    fontSize: 15,
  },
  rowNormal: {
    flexDirection: 'row',
  },
  rowReverse: {
    flexDirection: 'row-reverse',
  },
  alignLeft: {
    alignItems: 'flex-start',
  },
  alignRight: {
    alignItems: 'flex-end',
  },
  textRight: {
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 8,
    zIndex: 20,
  },
  topTitlePill: {
    backgroundColor: 'rgba(20, 28, 24, 0.85)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    maxWidth: '70%',
  },
  exerciseTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  setSubtitle: {
    color: 'rgba(255, 255, 255, 0.75)',
    fontSize: 11,
    marginTop: 2,
    fontWeight: '500',
  },
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(239, 68, 68, 0.9)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#FFFFFF',
    marginRight: 5,
  },
  liveText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  hudRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginTop: 6,
    zIndex: 20,
  },
  repCard: {
    backgroundColor: 'rgba(20, 28, 24, 0.88)',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(110, 231, 183, 0.35)',
    alignItems: 'center',
    minWidth: 80,
  },
  repLabel: {
    color: '#10B981',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  repValueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginTop: 2,
  },
  repCurrent: {
    color: '#FFFFFF',
    fontSize: 26,
    fontWeight: '800',
  },
  repTotal: {
    color: 'rgba(255, 255, 255, 0.55)',
    fontSize: 14,
    fontWeight: '600',
    marginLeft: 2,
  },
  retryBadge: {
    color: '#EF4444',
    fontSize: 10,
    fontWeight: '700',
    marginTop: 2,
  },
  formCircle: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: 'rgba(20, 28, 24, 0.88)',
    borderWidth: 2.5,
    borderColor: '#10B981',
    alignItems: 'center',
    justifyContent: 'center',
  },
  formScoreValue: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '800',
  },
  formScoreLabel: {
    color: 'rgba(255, 255, 255, 0.72)',
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  aiQualityRow: {
    alignItems: 'center',
    paddingHorizontal: 16,
    marginTop: 6,
    zIndex: 20,
  },
  aiQualityPill: {
    backgroundColor: 'rgba(20, 28, 24, 0.88)',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    maxWidth: '92%',
    alignItems: 'center',
  },
  aiQualityReadyPill: {
    borderColor: 'rgba(56, 189, 248, 0.45)',
  },
  aiQualityLoadingPill: {
    borderColor: 'rgba(148, 163, 184, 0.35)',
  },
  aiQualityUnsupportedPill: {
    borderColor: 'rgba(148, 163, 184, 0.28)',
    backgroundColor: 'rgba(15, 23, 42, 0.76)',
  },
  aiQualityErrorPill: {
    borderColor: 'rgba(239, 68, 68, 0.55)',
    backgroundColor: 'rgba(127, 29, 29, 0.82)',
  },
  aiQualityHeaderRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  aiQualityLabel: {
    color: '#38BDF8',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  aiQualityScoreValue: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  aiQualitySubText: {
    color: 'rgba(255, 255, 255, 0.78)',
    fontSize: 10,
    fontWeight: '600',
    marginTop: 1,
    textAlign: 'center',
  },
  aiQualityErrorText: {
    color: '#FECACA',
    fontSize: 11,
    fontWeight: '700',
    textAlign: 'center',
  },
  rehab246CorrectPill: {
    borderColor: 'rgba(16, 185, 129, 0.65)',
    backgroundColor: 'rgba(6, 78, 59, 0.85)',
  },
  rehab246IncorrectPill: {
    borderColor: 'rgba(245, 158, 11, 0.7)',
    backgroundColor: 'rgba(120, 53, 15, 0.85)',
  },
  rehab246BadgeLabel: {
    color: '#A7F3D0',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  rehab246VerdictText: {
    fontSize: 12,
    fontWeight: '800',
  },
  rehab246CorrectText: {
    color: '#34D399',
  },
  rehab246IncorrectText: {
    color: '#FBBF24',
  },
  stage1GuardRow: {
    alignItems: 'center',
    paddingHorizontal: 16,
    marginTop: 4,
    marginBottom: 4,
    zIndex: 21,
  },
  stage1Pill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
    maxWidth: '94%',
  },
  stage1VerifiedPill: {
    backgroundColor: 'rgba(6, 78, 59, 0.88)',
    borderColor: 'rgba(52, 211, 153, 0.7)',
  },
  stage1VerifiedText: {
    color: '#A7F3D0',
    fontSize: 11,
    fontWeight: '800',
    textAlign: 'center',
  },
  stage1ScanningPill: {
    backgroundColor: 'rgba(15, 23, 42, 0.82)',
    borderColor: 'rgba(56, 189, 248, 0.45)',
  },
  stage1ScanningText: {
    color: '#BAE6FD',
    fontSize: 11,
    fontWeight: '700',
    textAlign: 'center',
  },
  stage1MismatchPill: {
    backgroundColor: 'rgba(127, 29, 29, 0.92)',
    borderColor: 'rgba(251, 191, 36, 0.85)',
    paddingVertical: 7,
  },
  stage1MismatchTitle: {
    color: '#FDE68A',
    fontSize: 12,
    fontWeight: '800',
    textAlign: 'center',
  },
  stage1MismatchSub: {
    color: '#FEE2E2',
    fontSize: 10,
    fontWeight: '600',
    marginTop: 2,
    textAlign: 'center',
  },
  anglesStripRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
    marginTop: 5,
    zIndex: 20,
  },
  angleChip: {
    backgroundColor: 'rgba(15, 23, 42, 0.86)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.35)',
    alignItems: 'center',
    minWidth: 58,
  },
  angleChipLabel: {
    color: 'rgba(226, 232, 240, 0.8)',
    fontSize: 9,
    fontWeight: '700',
  },
  angleChipValue: {
    color: '#38BDF8',
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  sessionMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    marginTop: 5,
    zIndex: 20,
  },
  sessionStatePill: {
    backgroundColor: 'rgba(15, 23, 42, 0.84)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.35)',
  },
  sessionStateText: {
    color: '#E2E8F0',
    fontSize: 10,
    fontWeight: '700',
  },
  protocolStatusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
  },
  protocolApprovedPill: {
    backgroundColor: 'rgba(16, 185, 129, 0.2)',
    borderColor: 'rgba(16, 185, 129, 0.5)',
  },
  protocolPendingPill: {
    backgroundColor: 'rgba(245, 158, 11, 0.2)',
    borderColor: 'rgba(245, 158, 11, 0.5)',
  },
  protocolStatusText: {
    color: '#F8FAFC',
    fontSize: 10,
    fontWeight: '700',
  },
  startingPositionBar: {
    backgroundColor: 'rgba(20, 28, 24, 0.82)',
    marginHorizontal: 18,
    marginTop: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    zIndex: 20,
  },
  startingPositionText: {
    color: 'rgba(255, 255, 255, 0.88)',
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
  },
  discomfortBanner: {
    backgroundColor: 'rgba(180, 83, 9, 0.92)',
    marginHorizontal: 16,
    marginTop: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(253, 224, 71, 0.45)',
    zIndex: 20,
  },
  discomfortBannerText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
  },
  discomfortCircleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(180, 83, 9, 0.88)',
    borderWidth: 1.5,
    borderColor: 'rgba(253, 224, 71, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  discomfortIconText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '900',
  },
  spacer: {
    flex: 1,
  },
  pausedBanner: {
    backgroundColor: 'rgba(220, 38, 38, 0.92)',
    marginHorizontal: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    marginBottom: 8,
    alignItems: 'center',
    zIndex: 20,
  },
  pausedBannerText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  bottomArea: {
    paddingHorizontal: 16,
    paddingTop: 8,
    zIndex: 20,
  },
  feedbackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  cueCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(20, 28, 24, 0.88)',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    gap: 10,
  },
  cueIconCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(16, 185, 129, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cueIconText: {
    color: '#10B981',
    fontSize: 14,
    fontWeight: '800',
  },
  cueTextContent: {
    flex: 1,
  },
  cueTextPrimary: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 18,
  },
  pauseCircleBtn: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: 'rgba(20, 28, 24, 0.88)',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pauseIconText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  completeSessionBtn: {
    backgroundColor: '#10B981',
    paddingVertical: 13,
    borderRadius: RehabIQTheme.borderRadius.pill,
    alignItems: 'center',
    shadowColor: '#10B981',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
  },
  completeSessionText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  hiddenA11y: {
    width: 0,
    height: 0,
    opacity: 0,
  },
  diagHudContainer: {
    alignSelf: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: RehabIQTheme.borderRadius.pill,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    marginTop: 6,
  },
  diagHudText: {
    color: '#38BDF8',
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    letterSpacing: 0.2,
  },
  focusLockBar: {
    alignItems: 'center',
    marginVertical: 4,
    zIndex: 10,
  },
  focusLockPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.88)',
    borderColor: RehabIQTheme.colors.poseLeftBlue,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 5,
    gap: 8,
  },
  focusSelectPromptPill: {
    borderColor: RehabIQTheme.colors.poseRightAmber,
  },
  focusLostPill: {
    borderColor: RehabIQTheme.colors.danger,
    backgroundColor: 'rgba(239, 68, 68, 0.20)',
  },
  focusLockText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  focusLostText: {
    color: '#FCA5A5',
    fontSize: 12,
    fontWeight: '600',
  },
  focusUnlockBtn: {
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  focusUnlockText: {
    color: RehabIQTheme.colors.poseLeftBlue,
    fontSize: 11,
    fontWeight: '700',
  },
  physioPhaseStrip: {
    backgroundColor: 'rgba(15, 23, 42, 0.88)',
    marginHorizontal: 16,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.4)',
    zIndex: 20,
  },
  physioPhaseHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  physioPhaseBadge: {
    color: '#38BDF8',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  physioPhaseTapHint: {
    color: 'rgba(226, 232, 240, 0.72)',
    fontSize: 10,
    fontWeight: '700',
  },
  physioPhaseText: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 16,
  },
  physioGuideOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(2, 6, 23, 0.78)',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 48,
    zIndex: 40,
  },
  physioGuideCard: {
    backgroundColor: '#0F172A',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.4)',
    padding: 16,
    maxHeight: '88%',
  },
  physioGuideHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  physioGuideTitleWrap: {
    flex: 1,
    paddingRight: 8,
  },
  physioGuideTitle: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '800',
  },
  physioGuideSubtitle: {
    color: '#38BDF8',
    fontSize: 12,
    fontWeight: '700',
    marginTop: 2,
  },
  physioGuideCloseBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(148, 163, 184, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  physioGuideCloseText: {
    color: '#F8FAFC',
    fontSize: 14,
    fontWeight: '800',
  },
  physioGuideScroll: {
    flexGrow: 0,
  },
  physioGuideSection: {
    backgroundColor: 'rgba(30, 41, 59, 0.75)',
    borderRadius: 12,
    padding: 10,
    marginBottom: 8,
  },
  physioSectionLabel: {
    color: '#34D399',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  physioSectionBody: {
    color: '#E2E8F0',
    fontSize: 12,
    lineHeight: 17,
  },
  physioStepRow: {
    marginBottom: 6,
  },
  physioStepTitle: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '700',
  },
  physioStepBody: {
    color: '#CBD5E1',
    fontSize: 11.5,
    lineHeight: 16,
  },
  physioBulletText: {
    color: '#E2E8F0',
    fontSize: 11.5,
    lineHeight: 16,
    marginBottom: 3,
  },
  physioSafetyBox: {
    backgroundColor: 'rgba(120, 53, 15, 0.45)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.5)',
  },
  physioSafetyLabel: {
    color: '#FBBF24',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginBottom: 3,
  },
  physioSafetyText: {
    color: '#FEF3C7',
    fontSize: 11.5,
    lineHeight: 16,
  },
});
