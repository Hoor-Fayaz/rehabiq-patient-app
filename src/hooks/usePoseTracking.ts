import { useCallback, useRef, useState } from 'react';
import {
  CaptureQualityStatus,
  DetectedPersonCandidate,
  ExerciseWithAssignment,
  NormalizedPoseFrame,
  PoseSourceType,
  RepetitionMetric,
  SupportedLanguage,
  TemporalInferenceResult,
} from '../types';
import { findTappedPersonCandidate } from '../utils/geometry';
import { temporalModelService } from '../services/inference/temporalModelService';
import {
  interpolateShortPoseGaps,
  normalizeToCommon17Joints,
} from '../services/pose/poseNormalizer';
import { evaluateCaptureQualityGate } from '../services/pose/qualityGate';
import {
  createInitialRuleEngineState,
  processFrameWithRuleEngine,
  RuleEngineState,
} from '../services/pose/ruleEngine';
import {
  PatientFocusStatus,
  PersonTracker,
  TrackedPerson,
} from '../services/pose/personTracker';
import { azureSpeechService } from '../services/speech/azureSpeechService';

export interface UsePoseTrackingOptions {
  exercise: ExerciseWithAssignment;
  poseSource: PoseSourceType;
  language: SupportedLanguage;
  sessionId: string;
  initialLockedPersonId?: string | null;
}

export function usePoseTracking({
  exercise,
  poseSource,
  language,
  sessionId,
  initialLockedPersonId,
}: UsePoseTrackingOptions) {
  const targetRangeDeg =
    exercise.assignment?.target_range ?? exercise.default_target_range;

  const [currentFrame, setCurrentFrame] = useState<NormalizedPoseFrame | null>(
    null,
  );
  const [qualityStatus, setQualityStatus] = useState<CaptureQualityStatus>(() =>
    evaluateCaptureQualityGate(null, exercise, {
      brightness: 0.72,
      sharpness: 0.8,
      detectedPeopleCount: 1,
      patientSelected: true,
      selectedPersonId: initialLockedPersonId ?? null,
      consecutiveMissingRequiredFrames: 0,
    }),
  );
  const [ruleState, setRuleState] = useState<RuleEngineState>(() =>
    createInitialRuleEngineState(1),
  );
  const [repetitionMetrics, setRepetitionMetrics] = useState<
    RepetitionMetric[]
  >([]);
  const [lastTemporalResult, setLastTemporalResult] =
    useState<TemporalInferenceResult | null>(null);
  const [lockedPersonId, setLockedPersonId] = useState<string | null>(
    initialLockedPersonId ?? null,
  );
  const [trackedPeople, setTrackedPeople] = useState<TrackedPerson[]>([]);
  const [focusStatus, setFocusStatus] = useState<PatientFocusStatus>(
    initialLockedPersonId ? 'explicit_locked' : 'unlocked',
  );
  const [isPausedByUser, setIsPausedByUser] = useState<boolean>(false);

  const trackerRef = useRef<PersonTracker>(new PersonTracker(45));
  const sequenceBufferRef = useRef<NormalizedPoseFrame[]>([]);
  const activeRepFramesRef = useRef<NormalizedPoseFrame[]>([]);
  const consecutiveMissingRef = useRef<number>(0);
  const frameCounterRef = useRef<number>(0);
  const ruleStateRef = useRef<RuleEngineState>(createInitialRuleEngineState(1));

  // Initialize tracker with initialLockedPersonId if provided
  if (initialLockedPersonId && trackerRef.current.getLockedTrackId() !== initialLockedPersonId) {
    trackerRef.current.lockTrack(initialLockedPersonId);
  }

  /**
   * Explicitly locks tracking to a specific tracked person.
   */
  const lockTrack = useCallback((trackId: string) => {
    trackerRef.current.lockTrack(trackId);
    setLockedPersonId(trackId);
    setFocusStatus('explicit_locked');
  }, []);

  /**
   * Unlocks tracking so any single person can be auto-tracked or re-selected.
   */
  const unlockTrack = useCallback(() => {
    trackerRef.current.unlock();
    setLockedPersonId(null);
    setFocusStatus('unlocked');
  }, []);

  /**
   * Allows the patient to tap their body on the live camera preview when multiple people are visible (Section 10.2).
   */
  const selectPatientByTap = useCallback(
    (candidates: DetectedPersonCandidate[], tapX: number, tapY: number) => {
      const activeCandidates = trackedPeople.length > 0 ? trackedPeople : candidates;
      const selected = findTappedPersonCandidate(activeCandidates, tapX, tapY);
      if (selected) {
        trackerRef.current.lockTrack(selected.personId);
        setLockedPersonId(selected.personId);
        setFocusStatus('explicit_locked');
        return selected.personId;
      }
      return null;
    },
    [trackedPeople],
  );

  /**
   * Ingests a camera frame's detected person candidates from MediaPipe Pose Landmarker or native Apple Vision.
   */
  const ingestCameraPoseCandidates = useCallback(
    async (
      candidates: DetectedPersonCandidate[],
      brightness: number = 0.72,
      sharpness: number = 0.8,
      timestampMs: number = Date.now(),
    ) => {
      if (isPausedByUser) {
        return;
      }

      frameCounterRef.current += 1;
      const frameIdx = frameCounterRef.current;

      // Update multi-person persistent tracker
      const trackerResult = trackerRef.current.update(candidates, timestampMs);
      setTrackedPeople(trackerResult.trackedPeople);
      setFocusStatus(trackerResult.focusStatus);

      const locked = trackerResult.lockedPerson;

      if (!candidates || candidates.length === 0 || !locked || trackerResult.focusStatus === 'lost') {
        consecutiveMissingRef.current += 1;
        setCurrentFrame(null);
        sequenceBufferRef.current = []; // Clear sequence buffer: no stale frames interpolated across absences
        activeRepFramesRef.current = []; // Clear rep buffer: no repetitions generated from disconnected frames
        const gate = evaluateCaptureQualityGate(null, exercise, {
          brightness,
          sharpness,
          detectedPeopleCount: candidates ? candidates.length : 0,
          patientSelected: trackerResult.focusStatus === 'lost' || Boolean(lockedPersonId),
          selectedPersonId: lockedPersonId,
          consecutiveMissingRequiredFrames: consecutiveMissingRef.current,
        });
        setQualityStatus(gate);
        if (ruleStateRef.current.activeViolations && ruleStateRef.current.activeViolations.length > 0) {
          const clearedState = { ...ruleStateRef.current, activeViolations: [] };
          ruleStateRef.current = clearedState;
          setRuleState(clearedState);
        }
        return;
      }

      setLockedPersonId(locked.trackId);

      const frameId = locked.frameIndex || frameIdx;

      const rawNormalized = normalizeToCommon17Joints(
        locked.rawLandmarks,
        poseSource,
        frameId,
        timestampMs,
        locked.trackId,
        0.10,
        undefined,
        locked.namedJoints,
      );

      // Append to rolling buffer and run bounded short-gap interpolation (<= 4 frames)
      const nextBuffer = [...sequenceBufferRef.current.slice(-29), rawNormalized];
      const interpolatedBuffer = interpolateShortPoseGaps(nextBuffer);
      sequenceBufferRef.current = interpolatedBuffer;
      const latestFrame = interpolatedBuffer[interpolatedBuffer.length - 1];
      setCurrentFrame(latestFrame);

      // Check if any required joint is still missing after bounded short-gap interpolation
      const anyRequiredMissing = exercise.required_joints.some(
        j => latestFrame.joints[j]?.isMissing,
      );
      if (anyRequiredMissing) {
        consecutiveMissingRef.current += 1;
      } else {
        consecutiveMissingRef.current = 0;
      }

      const gate = evaluateCaptureQualityGate(latestFrame, exercise, {
        brightness,
        sharpness,
        detectedPeopleCount: candidates.length,
        patientSelected: true,
        selectedPersonId: locked.trackId,
        consecutiveMissingRequiredFrames: consecutiveMissingRef.current,
      });
      setQualityStatus(gate);

      const validCount = Object.values(latestFrame.joints).filter(j => !j.isMissing).length;
      if (frameIdx % 30 === 0) {
        console.log(
          `[Stage D-Tracking] Frame #${frameIdx}: matched=${locked.trackId}, validJoints=${validCount}/17, qualityGateReady=${gate.isReady}, focus=${trackerResult.focusStatus}`,
        );
      }

      // Accumulate frames for the current repetition sequence
      activeRepFramesRef.current.push(latestFrame);

      // Run separate joint-angle / state-based rule engine (FR-03)
      const targetReps =
        exercise.assignment?.prescribed_reps ?? exercise.default_reps ?? 12;
      const stepOut = processFrameWithRuleEngine(
        ruleStateRef.current,
        latestFrame,
        exercise,
        targetRangeDeg,
        gate,
        targetReps,
      );
      ruleStateRef.current = stepOut.state;
      setRuleState(stepOut.state);

      // Trigger continuous bilingual voice guidance when quality gate passes
      if (gate.isReady) {
        void azureSpeechService.speakCue(
          stepOut.state.activeCueEn,
          stepOut.state.activeCueUr,
          language,
          timestampMs,
        );
      }

      if (stepOut.completedRepetition) {
        const repData = stepOut.completedRepetition;
        const repFramesSnapshot = [...activeRepFramesRef.current];
        activeRepFramesRef.current = [];

        // Run separate temporal sequence model classification (FR-02) without combining into rule score
        void temporalModelService
          .classifyRepetitionSequence(repFramesSnapshot)
          .then(temporalRes => {
            setLastTemporalResult(temporalRes);
            const newMetric: RepetitionMetric = {
              metric_id: `${sessionId}-rep-${repData.repNo}`,
              session_id: sessionId,
              rep_no: repData.repNo,
              set_no: repData.setNo,
              form_score: repData.ruleFormScore,
              peak_angle_deg: repData.peakAngleDeg,
              target_angle_deg: repData.targetAngleDeg,
              violation_flags: repData.violations.map(v => v.title_en),
              temporal_classification: temporalRes.predictionAvailable
                ? temporalRes.isCorrectRepetition
                  ? 'correct'
                  : 'incorrect'
                : 'unavailable',
              temporal_model_used: temporalRes.modelName,
              timestamp_ms: timestampMs,
            };
            setRepetitionMetrics(prev => [...prev, newMetric]);
          });
      }
    },
    [exercise, isPausedByUser, language, lockedPersonId, poseSource, sessionId, targetRangeDeg],
  );

  return {
    currentFrame,
    qualityStatus,
    ruleState,
    repetitionMetrics,
    lastTemporalResult,
    lockedPersonId,
    trackedPeople,
    focusStatus,
    lockTrack,
    unlockTrack,
    isPausedByUser,
    setIsPausedByUser,
    selectPatientByTap,
    ingestCameraPoseCandidates,
  };
}
