import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  GestureResponderEvent,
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
import { GhostPoseGuideOverlay } from '../../components/camera/GhostPoseGuideOverlay';
import { LiveSkeletonOverlay } from '../../components/camera/LiveSkeletonOverlay';
import { BilingualHeader } from '../../components/common/BilingualHeader';
import { COMMON_17_JOINTS } from '../../constants/pose';
import { useAppContext } from '../../context/AppContext';
import { usePoseTracking } from '../../hooks/usePoseTracking';
import {
  CameraHardwareStatus,
  requestAndVerifyCameraAccess,
} from '../../services/pose/cameraPermissionService';
import {
  CalibratedPoseReference,
  CalibrationStabilityTracker,
  CalibrationWorkflowState,
  createCalibratedReference,
  matchLivePoseToCalibration,
  PoseMatchResult,
} from '../../services/pose/calibrationService';
import { azureSpeechService } from '../../services/speech/azureSpeechService';
import { convertNativeDetectionsToCandidates, getNativePosePlugin, RawDetectedPerson } from '../../services/pose/nativePosePlugin';
import { mapScreenToVideo } from '../../utils/coordinateMapper';
import { RehabIQTheme } from '../../theme';
import { DetectedPersonCandidate, ExerciseWithAssignment } from '../../types';

export interface CameraSetupScreenProps {
  exercise: ExerciseWithAssignment;
  onBack: () => void;
  onStartLiveTracking: (lockedPersonId: string | null) => void;
}

export const CameraSetupScreen: React.FC<CameraSetupScreenProps> = ({
  exercise,
  onBack,
  onStartLiveTracking,
}) => {
  const insets = useSafeAreaInsets();
  const { poseSource, strings, language, isRTL } = useAppContext();
  const isUr = language === 'ur';

  const [debugMode, setDebugMode] = useState<boolean>(false);
  const [cameraHardware, setCameraHardware] =
    useState<CameraHardwareStatus | null>(null);
  const [cameraPosition, setCameraPosition] = useState<'front' | 'back'>('front');
  const device = useCameraDevice(cameraPosition);

  const format = useCameraFormat(device, [
    { videoResolution: { width: 1280, height: 720 } },
    { fps: 30 },
  ]);

  const [candidates, setCandidates] = useState<DetectedPersonCandidate[]>([]);
  const candidatesRef = useRef<DetectedPersonCandidate[]>([]);
  const [viewportDims, setViewportDims] = useState<{ width: number; height: number }>({
    width: 390,
    height: 844,
  });

  const posePlugin = useMemo(() => getNativePosePlugin(), []);
  const [diagInfo, setDiagInfo] = useState({
    fps: 0,
    peopleCount: 0,
    jointsCount: 0,
    avgConf: 0,
  });
  const frameCountRef = useRef(0);
  const lastFpsTimestampRef = useRef(Date.now());

  // Calibrated Starting Position with Ghost Body Guide
  const [workflowState, setWorkflowState] =
    useState<CalibrationWorkflowState>('SEARCHING_FOR_CORRECT_POSITION');
  const [calibratedReference, setCalibratedReference] =
    useState<CalibratedPoseReference | null>(null);
  const [pendingStart, setPendingStart] = useState<boolean>(false);
  const [matchProgress, setMatchProgress] = useState<number>(0);
  const [matchResult, setMatchResult] = useState<PoseMatchResult | null>(null);
  const setupStreakRef = useRef<number>(0);
  const isStartingRef = useRef<boolean>(false);
  const autoStartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stabilityTrackerRef = useRef<CalibrationStabilityTracker>(
    new CalibrationStabilityTracker(25),
  );
  const lastAbsenceStartRef = useRef<number | null>(null);

  useEffect(() => {
    void requestAndVerifyCameraAccess().then(setCameraHardware);
    return () => {
      if (autoStartTimerRef.current) {
        clearTimeout(autoStartTimerRef.current);
        autoStartTimerRef.current = null;
      }
    };
  }, []);

  const handleRecalibrate = useCallback(() => {
    if (autoStartTimerRef.current) {
      clearTimeout(autoStartTimerRef.current);
      autoStartTimerRef.current = null;
    }
    isStartingRef.current = false;
    setCalibratedReference(null);
    setWorkflowState('SEARCHING_FOR_CORRECT_POSITION');
    setPendingStart(false);
    setMatchProgress(0);
    setMatchResult(null);
    setupStreakRef.current = 0;
    stabilityTrackerRef.current.reset();
  }, []);

  // Safe reset when exercise changes
  useEffect(() => {
    handleRecalibrate();
    isStartingRef.current = false;
  }, [exercise.exercise_id, handleRecalibrate]);

  const {
    currentFrame,
    qualityStatus,
    lockedPersonId,
    trackedPeople,
    focusStatus,
    lockTrack,
    unlockTrack,
    selectPatientByTap,
    ingestCameraPoseCandidates,
  } = usePoseTracking({
    exercise,
    poseSource,
    language,
    sessionId: 'camera-setup',
  });

  // Bridge native Apple Vision pose detections to JS thread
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

      const p0 = rawDetections[0];
      const nose = p0.joints ? p0.joints['nose'] : undefined;
      console.log(
        `[Stage B-JS Bridge] Frame: received ${rawDetections.length} body(s). p0 nose=${nose ? `(x=${nose.x.toFixed(2)}, y=${nose.y.toFixed(2)}, conf=${nose.confidence.toFixed(2)})` : 'null'}`,
      );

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
    frame => {
      'worklet';
      const plugin = posePlugin;
      if (plugin == null) {
        return;
      }
      try {
        const raw = plugin.call(frame) as unknown as RawDetectedPerson[];
        if (raw && raw.length > 0 && Math.random() < 0.05) {
          const p0 = raw[0];
          const nose = p0.joints ? p0.joints['nose'] : undefined;
          console.log(
            `[Stage B-Worklet] Frame: people=${raw.length}, p0 nose=${nose ? `(x=${nose.x.toFixed(2)}, y=${nose.y.toFixed(2)})` : 'null'}`,
          );
        }
        onRawDetections(raw || []);
      } catch (e) {
        console.warn('[FrameProcessor] Error calling plugin:', e);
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

  const permissionDenied =
    cameraHardware?.permission === 'denied' ||
    cameraHardware?.permission === 'restricted';

  // 1. REHABIQ AUTOMATICALLY DECIDES THE CORRECT POSITION
  // Holds position for ~45 frames (~1.5s - 2.0s at 30fps) -> automatically approves and saves reference!
  useEffect(() => {
    if (calibratedReference != null) return;

    if (
      qualityStatus.requiredJointsVisible &&
      qualityStatus.distancePassed &&
      qualityStatus.framingPassed &&
      currentFrame != null
    ) {
      setupStreakRef.current += 1;

      if (setupStreakRef.current >= 15 && workflowState === 'SEARCHING_FOR_CORRECT_POSITION') {
        setWorkflowState('POSITION_STABLE');
      }

      if (
        setupStreakRef.current >= 45 &&
        focusStatus !== 'multiple_need_selection'
      ) {
        const ref = createCalibratedReference(
          currentFrame,
          exercise,
          cameraPosition,
          viewportDims.width,
          viewportDims.height,
        );
        if (ref) {
          setCalibratedReference(ref);
          setWorkflowState('POSITION_MATCHED');
          // Automatically arm session launch once calibrated position is stably held
          setPendingStart(true);
          stabilityTrackerRef.current.reset();
          void azureSpeechService.speakCue(
            'Starting position matched. Hold still to begin.',
            'ابتدائی پوزیشن درست ہے۔ شروع کرنے کے لیے ایک لمحہ ساکت رہیں۔',
            language,
            Date.now(),
            true,
          );
        }
      }
    } else {
      setupStreakRef.current = 0;
      if (workflowState === 'POSITION_STABLE') {
        setWorkflowState('SEARCHING_FOR_CORRECT_POSITION');
      }
    }
  }, [
    qualityStatus,
    currentFrame,
    calibratedReference,
    exercise,
    cameraPosition,
    viewportDims,
    language,
    workflowState,
  ]);

  // 2. Continuous Live Pose Matching Against Calibrated Reference & Guided Return
  useEffect(() => {
    if (!calibratedReference) {
      setMatchResult(null);
      setMatchProgress(0);
      stabilityTrackerRef.current.reset();
      return;
    }

    const isFront = cameraPosition === 'front';
    const match = matchLivePoseToCalibration(currentFrame, calibratedReference, exercise, isFront);
    setMatchResult(match);

    const trackerOut = stabilityTrackerRef.current.update(match.isMatched);
    setMatchProgress(trackerOut.matchProgress);

    // Automatically transition into the active exercise session once calibrated & stably matched
    // (works consistently across all 8 supported exercises, firing exactly once).
    if (
      (pendingStart || workflowState === 'POSITION_MATCHED' || workflowState === 'START_BUTTON_ENABLED') &&
      focusStatus !== 'multiple_need_selection'
    ) {
      if (!match.isMatched) {
        setWorkflowState('GUIDING_PATIENT');
        void azureSpeechService.speakCue(
          match.guidanceCueEn,
          match.guidanceCueUr,
          language,
          Date.now(),
        );
      } else {
        setWorkflowState('POSITION_MATCHED');
        if (trackerOut.isStable && !isStartingRef.current) {
          isStartingRef.current = true;
          setWorkflowState('EXERCISE_READY');
          void azureSpeechService.speakCue(
            "Position matched. Let's begin.",
            'پوزیشن درست ہے۔ آئیے شروع کرتے ہیں۔',
            language,
            Date.now(),
            true,
          );
          autoStartTimerRef.current = setTimeout(() => {
            autoStartTimerRef.current = null;
            setWorkflowState('EXERCISING');
            onStartLiveTracking(lockedPersonId);
          }, 350);
        }
      }
    }
  }, [
    currentFrame,
    calibratedReference,
    exercise,
    cameraPosition,
    pendingStart,
    workflowState,
    focusStatus,
    lockedPersonId,
    language,
    onStartLiveTracking,
  ]);

  // Safe reset: if the person has been absent for > 15 seconds, reset calibration
  useEffect(() => {
    const isPersonInView =
      currentFrame != null ||
      candidates.length > 0 ||
      trackedPeople.some(p => p.framesLost === 0);

    if (!isPersonInView) {
      if (lastAbsenceStartRef.current === null) {
        lastAbsenceStartRef.current = Date.now();
      } else if (Date.now() - lastAbsenceStartRef.current > 15000) {
        handleRecalibrate();
      }
    } else {
      lastAbsenceStartRef.current = null;
    }
  }, [currentFrame, candidates.length, trackedPeople, handleRecalibrate]);

  const isPersonPresent =
    currentFrame != null ||
    candidates.length > 0 ||
    trackedPeople.some(p => p.framesLost === 0);
  const isAmbiguous = focusStatus === 'multiple_need_selection';

  // Section 4: KEEP THE START EXERCISE BUTTON ACCESSIBLE
  // Approaching the phone, partial foot cropping, or changing distance does NOT disable the button!
  const canStartExercise =
    !permissionDenied &&
    exercise.isUnlocked &&
    calibratedReference != null;

  const handleStartExercise = () => {
    if (isStartingRef.current) return;
    if (permissionDenied || !exercise.isUnlocked || !calibratedReference) return;

    setWorkflowState('PATIENT_PRESSES_START');

    // Evaluate instantaneous match
    const isFront = cameraPosition === 'front';
    const match = matchResult ?? matchLivePoseToCalibration(currentFrame, calibratedReference, exercise, isFront);
    if (match.isMatched && matchProgress >= 0.75) {
      isStartingRef.current = true;
      setWorkflowState('POSITION_MATCHED');
      void azureSpeechService.speakCue(
        "Position matched. Let's begin.",
        'پوزیشن درست ہے۔ آئیے شروع کرتے ہیں۔',
        language,
        Date.now(),
        true,
      );
      setTimeout(() => {
        setWorkflowState('EXERCISING');
        onStartLiveTracking(lockedPersonId);
      }, 350);
    } else {
      // Patient approached phone or left spot: wait for them to return to the marked ghost position!
      setWorkflowState('WAITING_FOR_SAVED_POSITION');
      setPendingStart(true);
      void azureSpeechService.speakCue(
        'Please return to your marked starting position.',
        'اپنے نشان زدہ پوزیشن پر واپس آئیں۔',
        language,
        Date.now(),
        true,
      );
    }
  };

  const displayExerciseName = isUr
    ? exercise.name_ur
    : (exercise.clinical_alias ?? exercise.name);

  // Status text & indicator color across the state flow
  let statusBadgeText = isUr ? 'کیمرہ باڈی تلاش کر رہا ہے...' : 'Searching for body...';
  let isReadyState = false;

  if (permissionDenied) {
    statusBadgeText = isUr
      ? 'کیمرہ کی اجازت درکار ہے'
      : 'Camera permission required';
  } else if (focusStatus === 'multiple_need_selection') {
    statusBadgeText = isUr
      ? 'ایک سے زیادہ افراد — مریض منتخب کریں'
      : 'Multiple people — tap patient to select';
  } else if (!isPersonPresent) {
    statusBadgeText = isUr
      ? 'کیمرہ باڈی تلاش کر رہا ہے...'
      : 'Searching for body...';
  } else if (workflowState === 'EXERCISE_READY' || workflowState === 'EXERCISING') {
    statusBadgeText = isUr
      ? 'پوزیشن درست ہے — شروع ہو رہا ہے...'
      : 'Position matched — Starting...';
    isReadyState = true;
  } else if (workflowState === 'POSITION_MATCHED') {
    statusBadgeText = isUr
      ? 'پوزیشن درست ہے — براہ کرم ٹھہریں...'
      : 'Position matched — Hold still...';
    isReadyState = true;
  } else if (
    workflowState === 'WAITING_FOR_SAVED_POSITION' ||
    workflowState === 'GUIDING_PATIENT'
  ) {
    statusBadgeText = isUr
      ? (matchResult?.guidanceCueUr ?? 'اپنے نشان زدہ پوزیشن پر واپس آئیں')
      : (matchResult?.guidanceCueEn ?? 'Return to your marked position');
    isReadyState = false;
  } else if (
    workflowState === 'START_BUTTON_ENABLED' ||
    workflowState === 'POSITION_AUTOMATICALLY_SAVED' ||
    workflowState === 'GHOST_REFERENCE_DISPLAYED'
  ) {
    statusBadgeText = isUr
      ? 'پوزیشن محفوظ ہے — سٹارٹ دبائیں'
      : 'Position saved — Tap Start Exercise';
    isReadyState = true;
  } else if (workflowState === 'POSITION_STABLE') {
    statusBadgeText = isUr
      ? 'ساکت رہیں... پوزیشن محفوظ ہو رہی ہے'
      : 'Hold still... Saving position';
    isReadyState = true;
  } else if (qualityStatus.isReady) {
    statusBadgeText = isUr
      ? qualityStatus.guidanceMessageUr
      : qualityStatus.guidanceMessageEn;
    isReadyState = true;
  } else {
    statusBadgeText = isUr
      ? qualityStatus.guidanceMessageUr
      : qualityStatus.guidanceMessageEn;
  }

  return (
    <View style={styles.safeArea}>
      <TouchableOpacity
        activeOpacity={0.99}
        style={styles.cameraViewport}
        onLayout={e => {
          const { width, height } = e.nativeEvent.layout;
          if (width > 0 && height > 0) {
            setViewportDims({ width, height });
          }
        }}
        onPress={handlePreviewTap}>
        {/* Real Live Camera Preview in Camera Setup View */}
        {device != null ? (
          <Camera
            style={StyleSheet.absoluteFill}
            device={device}
            isActive={true}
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

        {/* Real 17-Joint Anatomical Pose Skeleton Overlaid Directly Over User */}
        <LiveSkeletonOverlay
          frame={currentFrame}
          candidates={trackedPeople.length > 0 ? trackedPeople : candidates}
          lockedPersonId={lockedPersonId}
          debugMode={debugMode}
          bypassFilter={debugMode}
          containerWidth={viewportDims.width}
          containerHeight={viewportDims.height}
          ghostReference={calibratedReference}
          isPositionMatched={Boolean(matchResult?.isMatched)}
        />

        {/* Subtle Corner Framing Brackets Only (No Fake Mannequins) */}
        <GhostPoseGuideOverlay
          exerciseId={exercise.exercise_id}
          isReady={qualityStatus.isReady}
        />

        {/* Top Header with Back Button and Flip Camera Action (Safely clear Dynamic Island) */}
        <View
          style={[
            styles.topHeaderBar,
            { paddingTop: Math.max(insets.top, 16) },
          ]}>
          <BilingualHeader
            titleEn={strings.cameraSetup.title}
            titleUr={strings.cameraSetup.titleUr}
            onBack={onBack}
            darkOverlay
          />
          <View style={styles.headerActionRow}>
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
              onPress={() => {
                handleRecalibrate();
                setCameraPosition(prev => (prev === 'front' ? 'back' : 'front'));
              }}>
              <Text style={styles.flipCameraIcon}>🔄</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Live Body Visibility Status Pill */}
        <View style={styles.topBadgeContainer}>
          <View
            style={[
              styles.visibilityPill,
              !isReadyState && styles.visibilityPillWarning,
            ]}>
            <View
              style={[
                styles.statusDot,
                !isReadyState && styles.statusDotWarn,
              ]}
            />
            <Text style={styles.visibilityPillText}>{statusBadgeText}</Text>
          </View>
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

        {/* Real-time Diagnostic HUD (Developer Mode only) */}
        {debugMode ? (
        <View style={styles.diagHudContainer}>
          <Text style={styles.diagHudText}>
            {`📸 ${cameraPosition.toUpperCase()} | 👤 ${diagInfo.peopleCount} | 🦴 ${diagInfo.jointsCount}/17 | ⭐ ${(diagInfo.avgConf * 100).toFixed(0)}% | ${diagInfo.fps} FPS` +
              (currentFrame?.joints['left_wrist'] && !currentFrame.joints['left_wrist'].isMissing
                ? `\nLW: y=${currentFrame.joints['left_wrist'].y.toFixed(2)} | RW: y=${currentFrame.joints['right_wrist']?.y.toFixed(2) ?? '--'} | LA: y=${currentFrame.joints['left_ankle']?.y.toFixed(2) ?? '--'}`
                : '')}
          </Text>
        </View>
        ) : null}

        <View style={styles.spacer} />

        {/* Bottom Patient Setup Card (Safely clear Home Indicator) */}
        <View
          style={[
            styles.bottomSheetOverlay,
            isRTL && styles.rtlContainer,
            { paddingBottom: Math.max(insets.bottom, 16) + 12 },
          ]}>
          <Text style={[styles.todaysExerciseTag, isUr && styles.textRight]}>
            {strings.cameraSetup.todaysExercisePrefix} •{' '}
            {String(exercise.exercise_id).padStart(2, '0')}
          </Text>

          <Text style={[styles.exerciseTitlePrimary, isUr && styles.textRight]}>
            {displayExerciseName}
          </Text>
          {!isUr ? (
            <Text style={styles.hiddenA11y}>{exercise.name_ur}</Text>
          ) : (
            <Text style={styles.hiddenA11y}>
              {exercise.clinical_alias ?? exercise.name}
            </Text>
          )}

          <Text style={[styles.setupInstructionText, isUr && styles.textRight]}>
            {isUr
              ? exercise.recommended_camera_setup_ur
              : exercise.recommended_camera_setup}
          </Text>

          {/* =============================================================== */}
          {/* Automatic Position Calibration & Ghost Guide Workflow */}
          {/* =============================================================== */}

          {calibratedReference == null && (
            <>
              {/* Accessibility link for screen readers and integration tests */}
              <Text style={styles.hiddenA11y}>{strings.cameraSetup.startExerciseButton}</Text>

              {/* Readiness Check Indicators (Joints, Distance, Lighting) */}
              <View
                style={[
                  styles.readinessRow,
                  isRTL ? styles.rowReverse : styles.rowNormal,
                ]}>
                <View
                  style={[
                    styles.readinessPill,
                    !qualityStatus.requiredJointsVisible && styles.readinessPillWarn,
                  ]}>
                  <Text style={styles.readinessCheck}>
                    {qualityStatus.requiredJointsVisible ? '✓' : '!'}
                  </Text>
                  <Text style={styles.readinessText}>
                    {qualityStatus.requiredJointsVisible
                      ? strings.cameraSetup?.fullBodyVisible ?? 'Joints visible'
                      : 'Required joints'}
                  </Text>
                </View>

                <View
                  style={[
                    styles.readinessPill,
                    (!qualityStatus.distancePassed || !qualityStatus.framingPassed) &&
                    styles.readinessPillWarn,
                  ]}>
                  <Text style={styles.readinessCheck}>
                    {qualityStatus.distancePassed && qualityStatus.framingPassed ? '✓' : '!'}
                  </Text>
                  <Text style={styles.readinessText}>
                    {strings.cameraSetup.distanceReady}
                  </Text>
                </View>

                <View
                  style={[
                    styles.readinessPill,
                    !qualityStatus.lightingPassed && styles.readinessPillWarn,
                  ]}>
                  <Text style={styles.readinessCheck}>
                    {qualityStatus.lightingPassed ? '✓' : '!'}
                  </Text>
                  <Text style={styles.readinessText}>
                    {strings.cameraSetup.lightingReady}
                  </Text>
                </View>
              </View>

              {/* Automatic Calibration Status Label */}
              <View style={styles.autoCalibPromptContainer}>
                <Text style={[styles.autoCalibPromptText, isUr && styles.textRight]}>
                  {workflowState === 'POSITION_STABLE'
                    ? (isUr
                        ? `ساکت رہیں... پوزیشن محفوظ ہو رہی ہے (${Math.min(100, Math.round((setupStreakRef.current / 45) * 100))}%)`
                        : `Hold still... saving position (${Math.min(100, Math.round((setupStreakRef.current / 45) * 100))}%)`)
                    : (isUr
                        ? 'شروع کرنے کی پوزیشن کے لیے 2 میٹر پیچھے کھڑے ہوں'
                        : 'Stand ~2m back in frame — RehabIQ saves position automatically')}
                </Text>
              </View>

              {/* Disabled CTA while waiting for automatic position calibration */}
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Starting position required"
                style={[styles.startBtn, styles.startBtnDisabled]}
                disabled={true}>
                <Text style={styles.startBtnText}>
                  {workflowState === 'POSITION_STABLE'
                    ? (isUr ? 'پوزیشن محفوظ ہو رہی ہے...' : 'Saving Starting Position...')
                    : (isUr ? 'درست پوزیشن پر کھڑے ہوں' : 'Reach Starting Position')}
                </Text>
              </TouchableOpacity>
            </>
          )}

          {calibratedReference != null && !pendingStart && (
            <>
              {/* Position Calibrated Info Card */}
              <View style={styles.calibrationInfoCard}>
                <View style={styles.calibrationHeaderRow}>
                  <Text style={styles.calibrationTitleText}>
                    {isUr ? '📍 شروع کرنے کی پوزیشن محفوظ ہو گئی' : '📍 Starting Position Saved'}
                  </Text>
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel="Recalibrate position"
                    onPress={handleRecalibrate}
                    style={styles.recalibrateBtn}>
                    <Text style={styles.recalibrateBtnText}>{isUr ? 'دوبارہ' : '↺ Reset'}</Text>
                  </TouchableOpacity>
                </View>
                <Text style={styles.calibrationSubtext}>
                  {isUr
                    ? 'گائیڈ نشان لگ چکا ہے۔ آپ فون کے پاس آ کر سٹارٹ دبا سکتے ہیں اور پھر نشان پر واپس جائیں۔'
                    : 'Ghost guide anchored. You can step towards your phone to press Start Exercise, then return to your marked position.'}
                </Text>
              </View>

              {/* Start Exercise CTA Button - ALWAYS ACCESSIBLE & ENABLED */}
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={strings.cameraSetup.startExerciseButton}
                style={styles.startBtn}
                onPress={handleStartExercise}>
                <Text style={styles.startBtnText}>
                  ▷ {strings.cameraSetup.startExerciseButton}
                </Text>
              </TouchableOpacity>
            </>
          )}

          {pendingStart && (
            <>
              {/* Waiting For Patient Return & Alignment Card */}
              <View style={[styles.calibrationInfoCard, matchResult?.isMatched && styles.calibrationCardMatched]}>
                <View style={styles.calibrationHeaderRow}>
                  <Text style={[styles.calibrationTitleText, matchResult?.isMatched && styles.calibrationTextMatched]}>
                    {matchResult?.isMatched
                      ? (isUr ? '✓ پوزیشن مماثل — تیار ہو رہے ہیں' : '✓ Starting Position Matched')
                      : (isUr ? '👥 نشان زدہ پوزیشن پر واپس آئیں' : '👥 Return to Marked Position')}
                  </Text>
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel="Cancel and recalibrate"
                    onPress={handleRecalibrate}
                    style={styles.recalibrateBtn}>
                    <Text style={styles.recalibrateBtnText}>{isUr ? 'منسوخ' : '↺ Cancel'}</Text>
                  </TouchableOpacity>
                </View>
                <Text style={styles.calibrationSubtext}>
                  {isUr
                    ? (matchResult?.guidanceCueUr ?? 'اپنے نشان پر واپس جائیں اور گھوسٹ گائیڈ کے ساتھ سیدھ میں آئیں')
                    : (matchResult?.guidanceCueEn ?? 'Step back into frame and align with the ghost body guide.')}
                </Text>

                {/* Progress bar showing position alignment stability */}
                <View style={styles.progressBarContainer}>
                  <View
                    style={[
                      styles.progressBarFill,
                      { width: `${Math.max(5, Math.round(matchProgress * 100))}%` },
                      matchResult?.isMatched && styles.progressBarFillActive,
                    ]}
                  />
                </View>
              </View>

              {/* Status CTA Button */}
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Starting exercise status"
                style={[
                  styles.startBtn,
                  matchResult?.isMatched ? styles.startBtnMatched : styles.startBtnWaiting,
                ]}
                onPress={handleStartExercise}>
                <Text style={styles.startBtnText}>
                  {workflowState === 'EXERCISE_READY' || workflowState === 'EXERCISING'
                    ? (isUr ? 'ورزش شروع ہو رہی ہے...' : 'Starting Exercise...')
                    : matchResult?.isMatched
                      ? (isUr ? `پوزیشن درست (${Math.round(matchProgress * 100)}%)` : `Position Matched (${Math.round(matchProgress * 100)}%)`)
                      : (isUr ? (matchResult?.guidanceCueUr ?? 'نشان زدہ پوزیشن پر واپس آئیں') : (matchResult?.guidanceCueEn ?? 'Return to Marked Position'))}
                </Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    minHeight: 0,
    backgroundColor: '#1E2429',
  },
  cameraViewport: {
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
  topHeaderBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingRight: 16,
    zIndex: 20,
  },
  flipCameraBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(20, 28, 24, 0.75)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
  },
  headerActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  debugBtnActive: {
    backgroundColor: 'rgba(245, 158, 11, 0.35)',
    borderColor: '#F59E0B',
  },
  debugIconText: {
    color: '#F59E0B',
    fontSize: 10,
    fontWeight: '800',
  },
  flipCameraIcon: {
    fontSize: 16,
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
  spacer: {
    flex: 1,
  },
  topBadgeContainer: {
    alignItems: 'center',
    marginTop: 6,
    paddingHorizontal: 20,
    zIndex: 10,
  },
  visibilityPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(24, 34, 29, 0.88)',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: RehabIQTheme.borderRadius.pill,
    borderWidth: 1,
    borderColor: 'rgba(110, 231, 183, 0.55)',
  },
  visibilityPillWarning: {
    backgroundColor: 'rgba(200, 138, 43, 0.94)',
    borderColor: 'rgba(253, 230, 138, 0.65)',
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#10B981',
    marginRight: 8,
  },
  statusDotWarn: {
    backgroundColor: '#FDE68A',
  },
  visibilityPillText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  bottomSheetOverlay: {
    paddingHorizontal: 20,
    paddingTop: 18,
    backgroundColor: 'rgba(20, 28, 24, 0.92)',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
  },
  todaysExerciseTag: {
    color: 'rgba(255, 255, 255, 0.72)',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  exerciseTitlePrimary: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '800',
    marginTop: 2,
  },
  setupInstructionText: {
    color: 'rgba(255, 255, 255, 0.84)',
    fontSize: 13,
    marginTop: 4,
    lineHeight: 18,
  },
  readinessRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
  },
  readinessPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    paddingVertical: 7,
    paddingHorizontal: 6,
    borderRadius: RehabIQTheme.borderRadius.pill,
    borderWidth: 1,
    borderColor: 'rgba(110, 231, 183, 0.4)',
  },
  readinessPillWarn: {
    borderColor: 'rgba(245, 158, 11, 0.6)',
    backgroundColor: 'rgba(245, 158, 11, 0.15)',
  },
  readinessCheck: {
    color: '#10B981',
    fontWeight: '800',
    marginRight: 6,
    fontSize: 12,
  },
  readinessText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '600',
  },
  startBtn: {
    backgroundColor: '#10B981',
    paddingVertical: 14,
    borderRadius: RehabIQTheme.borderRadius.pill,
    alignItems: 'center',
    marginTop: 14,
    shadowColor: '#10B981',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
  },
  startBtnDisabled: {
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    shadowOpacity: 0,
  },
  startBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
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
  startBtnMatched: {
    backgroundColor: '#059669',
  },
  startBtnWaiting: {
    backgroundColor: '#374151',
  },
  calibrationInfoCard: {
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    borderColor: 'rgba(52, 211, 153, 0.45)',
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    marginTop: 10,
  },
  calibrationCardMatched: {
    backgroundColor: 'rgba(5, 150, 105, 0.20)',
    borderColor: '#10B981',
  },
  calibrationHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  calibrationTitleText: {
    color: '#6EE7B7',
    fontSize: 13,
    fontWeight: '700',
  },
  calibrationTextMatched: {
    color: '#34D399',
  },
  recalibrateBtn: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    borderRadius: 8,
  },
  recalibrateBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '600',
  },
  calibrationSubtext: {
    color: 'rgba(255, 255, 255, 0.85)',
    fontSize: 12,
    marginTop: 4,
    lineHeight: 16,
  },
  progressBarContainer: {
    height: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    borderRadius: 3,
    overflow: 'hidden',
    marginTop: 10,
    width: '100%',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: '#6EE7B7',
    borderRadius: 3,
  },
  progressBarFillActive: {
    backgroundColor: '#10B981',
  },
  autoCalibPromptContainer: {
    marginTop: 10,
    paddingHorizontal: 4,
  },
  autoCalibPromptText: {
    color: 'rgba(255, 255, 255, 0.78)',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
});
