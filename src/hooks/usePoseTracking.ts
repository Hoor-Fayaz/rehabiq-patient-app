import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CaptureQualityStatus,
  DetectedPersonCandidate,
  ExerciseWithAssignment,
  LiveSessionState,
  NormalizedPoseFrame,
  PoseSourceType,
  RepetitionMetric,
  SessionAssessmentReport,
  SupportedLanguage,
  TemporalInferenceResult,
} from '../types';
import { findTappedPersonCandidate } from '../utils/geometry';
import { temporalModelService } from '../services/inference/temporalModelService';
import {
  getMobiPhysioExerciseByAppId,
  MOBIPHYSIO_QUALITY_MODEL_CONFIG,
  MobiPhysioExerciseKey,
} from '../services/ai/mobiphysioModelConfig';
import {
  getMobiPhysioV2ExerciseByAppId,
  MOBIPHYSIO_V2_MODEL_CONFIG,
  MobiPhysioEaaqItemKey,
  MobiPhysioPaperExerciseCode,
} from '../services/ai/mobiphysioV2ModelConfig';
import {
  mobiphysioV2InferenceService,
  MobiPhysioV2InferenceService,
} from '../services/ai/mobiphysioV2InferenceService';
import {
  getRehab246ExerciseByAppId,
  REHAB246_MODEL_CONFIG,
  Rehab246ExerciseKey,
  Rehab246PaperExerciseCode,
} from '../services/ai/rehab246ModelConfig';
import {
  rehab246InferenceService,
  Rehab246InferenceService,
} from '../services/ai/rehab246InferenceService';
import {
  getStage1ExerciseByAppId,
  STAGE1_MODEL_CONFIG,
  Stage1ExerciseKey,
} from '../services/ai/stage1ExerciseModelConfig';
import {
  stage1ExerciseInferenceService,
  Stage1ExerciseInferenceService,
  Stage1StabilityTracker,
} from '../services/ai/stage1ExerciseInferenceService';
import { PoseSequenceBuffer } from '../services/ai/poseSequenceBuffer';
import {
  rehabiqOnnxService,
  RehabIQQualityOnnxService,
} from '../services/ai/rehabiqOnnxService';
import { ExerciseProtocol } from '../data/exerciseProtocols';
import { exerciseProtocolService } from '../services/protocols/protocolService';
import {
  analyzeSupportedExerciseFrame,
  MovementAnalysisResult,
} from '../services/exerciseAnalysis';
import {
  DiscomfortSafetyGuidance,
  GuidanceEngine,
  GuidanceEvaluationResult,
} from '../services/exerciseAnalysis/guidanceEngine';
import {
  liveCoachAdapter,
  LiveCoachGuidanceAdapter,
} from '../services/rag/liveCoachAdapter';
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

export type LiveOnnxQualityStatus =
  | 'unsupported'
  | 'initializing'
  | 'buffering'
  | 'ready'
  | 'error';

export interface LiveOnnxQualityState {
  status: LiveOnnxQualityStatus;
  isSupportedExercise: boolean;
  onnxExerciseId: 0 | 1 | 2 | 3 | 4 | null;
  bufferedFrames: number;
  requiredFrames: number;
  /** Raw un-clamped float32 score from predicted_quality_score (preserved for logging/evaluation). */
  rawPredictedScore: number | null;
  /** True while an asynchronous ONNX inference call is in flight; last valid score stays visible. */
  isInferring: boolean;
  lastLatencyMs: number | null;
  lastUpdatedAtMs: number | null;
  errorMessage: string | null;
  modelName: string;
}

export type LiveRehab246Status =
  | 'unsupported'
  | 'buffering'
  | 'ready'
  | 'error';

export interface LiveRehab246State {
  status: LiveRehab246Status;
  isSupportedExercise: boolean;
  exerciseKey: Rehab246ExerciseKey | null;
  paperExerciseCode: Rehab246PaperExerciseCode | null;
  paperExerciseName: string | null;
  bufferedFrames: number;
  minRequiredFrames: number;
  correctnessProbability: number | null;
  correctnessPercent: number | null;
  prediction: 'correct' | 'incorrect' | null;
  lastLatencyMs: number | null;
  lastUpdatedAtMs: number | null;
  errorMessage: string | null;
  modelName: string;
  modelVersion: string;
}

export type LiveMobiPhysioV2Status =
  | 'unsupported'
  | 'buffering'
  | 'ready'
  | 'error';

export interface LiveMobiPhysioV2State {
  status: LiveMobiPhysioV2Status;
  isSupportedExercise: boolean;
  exerciseKey: MobiPhysioExerciseKey | null;
  paperExerciseCode: MobiPhysioPaperExerciseCode | null;
  paperExerciseName: string | null;
  bufferedFrames: number;
  minRequiredFrames: number;
  /** Unified Correct / Incorrect form classification matching REHAB24-6 */
  prediction: 'correct' | 'incorrect' | null;
  correctnessProbability: number | null;
  correctnessPercent: number | null;
  classificationCutoffEaaq: number | null;
  /** Companion MobiPhysio EAAQ 0-100 continuous score + 7-item breakdown */
  predictedEaaqScore: number | null;
  eaaqSubscores: Record<MobiPhysioEaaqItemKey, number> | null;
  primaryFactorsAvgPct: number | null;
  controlFactorsAvgPct: number | null;
  lastLatencyMs: number | null;
  lastUpdatedAtMs: number | null;
  errorMessage: string | null;
  modelName: string;
  modelVersion: string;
}

export type LiveStage1GuardStatus =
  | 'unsupported'
  | 'buffering'
  | 'scanning'
  | 'verified'
  | 'mismatch'
  | 'error';

export interface LiveStage1GuardState {
  status: LiveStage1GuardStatus;
  isSupportedExercise: boolean;
  bufferedFrames: number;
  minRequiredFrames: number;
  detectedExerciseKey: Stage1ExerciseKey | null;
  detectedAppExerciseId: number | null;
  detectedDisplayNameEn: string | null;
  detectedDisplayNameUr: string | null;
  confidence: number | null;
  consecutiveMatches: number;
  requiredConsecutive: number;
  isMismatchActive: boolean;
  lastLatencyMs: number | null;
  lastUpdatedAtMs: number | null;
  errorMessage: string | null;
  modelName: string;
  modelVersion: string;
}

export interface UsePoseTrackingOptions {
  exercise: ExerciseWithAssignment;
  poseSource: PoseSourceType;
  language: SupportedLanguage;
  sessionId: string;
  initialLockedPersonId?: string | null;
  /** Optional ONNX service instance (defaults to app-lifecycle singleton rehabiqOnnxService). */
  onnxService?: RehabIQQualityOnnxService;
  /** Optional MobiPhysio v2 inference service instance (defaults to singleton mobiphysioV2InferenceService). */
  mobiphysioV2Service?: MobiPhysioV2InferenceService;
  /** Optional REHAB24-6 inference service instance (defaults to singleton rehab246InferenceService). */
  rehab246Service?: Rehab246InferenceService;
  /** Optional Stage 1 Exercise Recognition service instance (defaults to singleton stage1ExerciseInferenceService). */
  stage1Service?: Stage1ExerciseInferenceService;
  /** Minimum interval between live ONNX/REHAB24-6 inference calls in milliseconds (default: 2000ms). */
  onnxInferenceIntervalMs?: number;
  /** Optional protocol override (e.g. therapist-approved protocol version). */
  protocolOverride?: ExerciseProtocol | null;
  /** Optional live coach speech adapter override. */
  coachAdapter?: LiveCoachGuidanceAdapter;
}

function createInitialRehab246State(appExerciseId: number): LiveRehab246State {
  const mapping = getRehab246ExerciseByAppId(appExerciseId);
  if (!mapping) {
    return {
      status: 'unsupported',
      isSupportedExercise: false,
      exerciseKey: null,
      paperExerciseCode: null,
      paperExerciseName: null,
      bufferedFrames: 0,
      minRequiredFrames: REHAB246_MODEL_CONFIG.MIN_VALID_FRAMES_FOR_INFERENCE,
      correctnessProbability: null,
      correctnessPercent: null,
      prediction: null,
      lastLatencyMs: null,
      lastUpdatedAtMs: null,
      errorMessage: null,
      modelName: REHAB246_MODEL_CONFIG.MODEL_NAME,
      modelVersion: REHAB246_MODEL_CONFIG.MODEL_VERSION,
    };
  }

  return {
    status: 'buffering',
    isSupportedExercise: true,
    exerciseKey: mapping.exerciseKey,
    paperExerciseCode: mapping.paperAnnotation.paperExerciseCode,
    paperExerciseName: mapping.paperAnnotation.paperExerciseName,
    bufferedFrames: 0,
    minRequiredFrames: REHAB246_MODEL_CONFIG.MIN_VALID_FRAMES_FOR_INFERENCE,
    correctnessProbability: null,
    correctnessPercent: null,
    prediction: null,
    lastLatencyMs: null,
    lastUpdatedAtMs: null,
    errorMessage: null,
    modelName: REHAB246_MODEL_CONFIG.MODEL_NAME,
    modelVersion: REHAB246_MODEL_CONFIG.MODEL_VERSION,
  };
}

function createInitialMobiPhysioV2State(
  appExerciseId: number,
): LiveMobiPhysioV2State {
  const mapping = getMobiPhysioV2ExerciseByAppId(appExerciseId);
  if (!mapping) {
    return {
      status: 'unsupported',
      isSupportedExercise: false,
      exerciseKey: null,
      paperExerciseCode: null,
      paperExerciseName: null,
      bufferedFrames: 0,
      minRequiredFrames:
        MOBIPHYSIO_V2_MODEL_CONFIG.MIN_VALID_FRAMES_FOR_INFERENCE,
      prediction: null,
      correctnessProbability: null,
      correctnessPercent: null,
      classificationCutoffEaaq: null,
      predictedEaaqScore: null,
      eaaqSubscores: null,
      primaryFactorsAvgPct: null,
      controlFactorsAvgPct: null,
      lastLatencyMs: null,
      lastUpdatedAtMs: null,
      errorMessage: null,
      modelName: MOBIPHYSIO_V2_MODEL_CONFIG.MODEL_NAME,
      modelVersion: MOBIPHYSIO_V2_MODEL_CONFIG.MODEL_VERSION,
    };
  }

  return {
    status: 'buffering',
    isSupportedExercise: true,
    exerciseKey: mapping.exerciseKey,
    paperExerciseCode: mapping.paperExerciseCode,
    paperExerciseName: mapping.paperAnnotation.paperExerciseName,
    bufferedFrames: 0,
    minRequiredFrames:
      MOBIPHYSIO_V2_MODEL_CONFIG.MIN_VALID_FRAMES_FOR_INFERENCE,
    prediction: null,
    correctnessProbability: null,
    correctnessPercent: null,
    classificationCutoffEaaq: mapping.classificationCutoffEaaq,
    predictedEaaqScore: null,
    eaaqSubscores: null,
    primaryFactorsAvgPct: null,
    controlFactorsAvgPct: null,
    lastLatencyMs: null,
    lastUpdatedAtMs: null,
    errorMessage: null,
    modelName: MOBIPHYSIO_V2_MODEL_CONFIG.MODEL_NAME,
    modelVersion: MOBIPHYSIO_V2_MODEL_CONFIG.MODEL_VERSION,
  };
}

function createInitialOnnxQualityState(
  appExerciseId: number,
  isAlreadyInitialized: boolean,
): LiveOnnxQualityState {
  const mapping = getMobiPhysioExerciseByAppId(appExerciseId);
  if (!mapping) {
    return {
      status: 'unsupported',
      isSupportedExercise: false,
      onnxExerciseId: null,
      bufferedFrames: 0,
      requiredFrames: MOBIPHYSIO_QUALITY_MODEL_CONFIG.SEQUENCE_LENGTH,
      rawPredictedScore: null,
      isInferring: false,
      lastLatencyMs: null,
      lastUpdatedAtMs: null,
      errorMessage: null,
      modelName: MOBIPHYSIO_QUALITY_MODEL_CONFIG.MODEL_NAME,
    };
  }

  return {
    status: isAlreadyInitialized ? 'buffering' : 'initializing',
    isSupportedExercise: true,
    onnxExerciseId: mapping.onnxExerciseId,
    bufferedFrames: 0,
    requiredFrames: MOBIPHYSIO_QUALITY_MODEL_CONFIG.SEQUENCE_LENGTH,
    rawPredictedScore: null,
    isInferring: false,
    lastLatencyMs: null,
    lastUpdatedAtMs: null,
    errorMessage: null,
    modelName: MOBIPHYSIO_QUALITY_MODEL_CONFIG.MODEL_NAME,
  };
}

function createInitialStage1GuardState(
  appExerciseId: number,
): LiveStage1GuardState {
  const mapping = getStage1ExerciseByAppId(appExerciseId);
  return {
    status: mapping ? 'buffering' : 'unsupported',
    isSupportedExercise: mapping !== null,
    bufferedFrames: 0,
    minRequiredFrames: STAGE1_MODEL_CONFIG.MIN_LIVE_FRAMES,
    detectedExerciseKey: null,
    detectedAppExerciseId: null,
    detectedDisplayNameEn: null,
    detectedDisplayNameUr: null,
    confidence: null,
    consecutiveMatches: 0,
    requiredConsecutive: STAGE1_MODEL_CONFIG.MIN_CONSECUTIVE_WINDOWS,
    isMismatchActive: false,
    lastLatencyMs: null,
    lastUpdatedAtMs: null,
    errorMessage: null,
    modelName: STAGE1_MODEL_CONFIG.MODEL_NAME,
    modelVersion: STAGE1_MODEL_CONFIG.MODEL_VERSION,
  };
}

export function usePoseTracking({
  exercise,
  poseSource,
  language,
  sessionId,
  initialLockedPersonId,
  onnxService = rehabiqOnnxService,
  mobiphysioV2Service = mobiphysioV2InferenceService,
  rehab246Service = rehab246InferenceService,
  stage1Service = stage1ExerciseInferenceService,
  onnxInferenceIntervalMs = 2000,
  protocolOverride,
  coachAdapter = liveCoachAdapter,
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
  const activeProtocol = useMemo<ExerciseProtocol | null>(
    () =>
      protocolOverride !== undefined
        ? protocolOverride
        : exerciseProtocolService.getProtocolForExercise(exercise.exercise_id),
    [exercise.exercise_id, protocolOverride],
  );

  const [isPausedByUser, setIsPausedByUserState] = useState<boolean>(false);
  const [sessionState, setSessionState] = useState<LiveSessionState>('ready');
  const [latestAnalysis, setLatestAnalysis] =
    useState<MovementAnalysisResult | null>(null);
  const [latestGuidance, setLatestGuidance] =
    useState<GuidanceEvaluationResult | null>(null);
  const [discomfortBanner, setDiscomfortBanner] =
    useState<DiscomfortSafetyGuidance | null>(null);
  const [onnxQualityState, setOnnxQualityState] = useState<LiveOnnxQualityState>(
    () =>
      createInitialOnnxQualityState(
        exercise.exercise_id,
        onnxService.isInitialized(),
      ),
  );
  const [rehab246State, setRehab246State] = useState<LiveRehab246State>(() =>
    createInitialRehab246State(exercise.exercise_id),
  );
  const [mobiphysioV2State, setMobiphysioV2State] =
    useState<LiveMobiPhysioV2State>(() =>
      createInitialMobiPhysioV2State(exercise.exercise_id),
    );
  const [stage1GuardState, setStage1GuardState] =
    useState<LiveStage1GuardState>(() =>
      createInitialStage1GuardState(exercise.exercise_id),
    );

  const trackerRef = useRef<PersonTracker>(new PersonTracker(45));
  const stage1BufferRef = useRef<NormalizedPoseFrame[]>([]);
  const stage1TrackerRef = useRef<Stage1StabilityTracker>(
    new Stage1StabilityTracker(STAGE1_MODEL_CONFIG.MIN_CONSECUTIVE_WINDOWS),
  );
  const stage1MismatchActiveRef = useRef<boolean>(false);
  const lastStage1InferenceMsRef = useRef<number>(0);
  const sequenceBufferRef = useRef<NormalizedPoseFrame[]>([]);
  const activeRepFramesRef = useRef<NormalizedPoseFrame[]>([]);
  const onnxSequenceBufferRef = useRef<PoseSequenceBuffer>(
    new PoseSequenceBuffer(),
  );
  const mobiphysioV2BufferRef = useRef<NormalizedPoseFrame[]>([]);
  const lastMobiphysioV2InferenceMsRef = useRef<number>(0);
  const mobiphysioV2PredictionsHistoryRef = useRef<
    Array<{
      probability: number;
      prediction: 'correct' | 'incorrect';
      eaaq_score: number;
      primary_factors_avg_pct: number | null;
      control_factors_avg_pct: number | null;
      eaaq_subscores: Record<MobiPhysioEaaqItemKey, number> | null;
      valid_frames: number;
      latency_ms: number | null;
      timestamp_ms: number;
    }>
  >([]);
  const rehab246BufferRef = useRef<NormalizedPoseFrame[]>([]);
  const lastRehab246InferenceMsRef = useRef<number>(0);
  const rehab246PredictionsHistoryRef = useRef<
    Array<{
      probability: number;
      prediction: 'correct' | 'incorrect';
      valid_frames: number;
      latency_ms: number | null;
      timestamp_ms: number;
    }>
  >([]);
  const guidanceEngineRef = useRef<GuidanceEngine>(new GuidanceEngine());
  const previousAnalysisRef = useRef<MovementAnalysisResult | null>(null);
  const sessionStartedMsRef = useRef<number>(Date.now());
  const pauseCountRef = useRef<number>(0);
  const discomfortReportsRef = useRef<Array<{ timestamp_ms: number; note?: string }>>([]);
  const onnxPredictionsHistoryRef = useRef<
    Array<{ score: number; latency_ms: number | null; timestamp_ms: number }>
  >([]);
  const trackingStatsRef = useRef<{
    totalFrames: number;
    reliableFrames: number;
    insufficientTrackingFrames: number;
    confidenceSum: number;
  }>({
    totalFrames: 0,
    reliableFrames: 0,
    insufficientTrackingFrames: 0,
    confidenceSum: 0,
  });
  const onnxGenerationRef = useRef<number>(0);
  const onnxInFlightRef = useRef<boolean>(false);
  const lastOnnxInferenceMsRef = useRef<number>(0);
  const lastReportedBufferCountRef = useRef<number>(0);
  const consecutiveMissingRef = useRef<number>(0);
  const frameCounterRef = useRef<number>(0);
  const ruleStateRef = useRef<RuleEngineState>(createInitialRuleEngineState(1));

  const setIsPausedByUser = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      setIsPausedByUserState(prev => {
        const resolved = typeof next === 'function' ? next(prev) : next;
        if (resolved && !prev) {
          pauseCountRef.current += 1;
          setSessionState('paused');
          coachAdapter.stop();
        } else if (!resolved && prev) {
          setDiscomfortBanner(null);
          setSessionState('tracking');
        }
        return resolved;
      });
    },
    [coachAdapter],
  );

  const reportDiscomfort = useCallback(
    (note?: string) => {
      const nowMs = Date.now();
      discomfortReportsRef.current.push({
        timestamp_ms: nowMs,
        ...(note ? { note } : {}),
      });
      const safetyCue = guidanceEngineRef.current.buildDiscomfortStopGuidance(nowMs);
      setDiscomfortBanner(safetyCue);
      setIsPausedByUser(true);
      void coachAdapter.deliverDiscomfortPauseCue(safetyCue, language);
      return safetyCue;
    },
    [coachAdapter, language, setIsPausedByUser],
  );

  const markSessionCompleted = useCallback(() => {
    coachAdapter.stop();
    setSessionState('completed');
  }, [coachAdapter]);

  const buildSessionAssessmentReport = useCallback(
    (postSessionPain: number): SessionAssessmentReport => {
      const nowMs = Date.now();
      const durationSeconds = Math.max(
        1,
        Math.round((nowMs - sessionStartedMsRef.current) / 1000),
      );
      const preds = [...onnxPredictionsHistoryRef.current];
      const meanPred =
        preds.length > 0
          ? Number(
              (
                preds.reduce((acc, p) => acc + p.score, 0) / preds.length
              ).toFixed(4),
            )
          : null;
      const latestPred = preds.length > 0 ? preds[preds.length - 1].score : null;
      const stats = trackingStatsRef.current;
      const avgConf =
        stats.totalFrames > 0
          ? Number((stats.confidenceSum / stats.totalFrames).toFixed(3))
          : 0;
      const mapping = getMobiPhysioExerciseByAppId(exercise.exercise_id);
      const mobiV2Mapping = getMobiPhysioV2ExerciseByAppId(exercise.exercise_id);
      const mobiV2Preds = [...mobiphysioV2PredictionsHistoryRef.current];
      const mobiV2MeanProb =
        mobiV2Preds.length > 0
          ? Number(
              (
                mobiV2Preds.reduce((acc, p) => acc + p.probability, 0) /
                mobiV2Preds.length
              ).toFixed(4),
            )
          : null;
      const mobiV2MeanEaaq =
        mobiV2Preds.length > 0
          ? Number(
              (
                mobiV2Preds.reduce((acc, p) => acc + p.eaaq_score, 0) /
                mobiV2Preds.length
              ).toFixed(2),
            )
          : null;
      const mobiV2Latest =
        mobiV2Preds.length > 0 ? mobiV2Preds[mobiV2Preds.length - 1] : null;
      const mobiV2CorrectCount = mobiV2Preds.filter(
        p => p.prediction === 'correct',
      ).length;
      const mobiV2IncorrectCount = mobiV2Preds.length - mobiV2CorrectCount;

      const rehab246Mapping = getRehab246ExerciseByAppId(exercise.exercise_id);
      const r246Preds = [...rehab246PredictionsHistoryRef.current];
      const r246MeanProb =
        r246Preds.length > 0
          ? Number(
              (
                r246Preds.reduce((acc, p) => acc + p.probability, 0) /
                r246Preds.length
              ).toFixed(4),
            )
          : null;
      const r246LatestPred =
        r246Preds.length > 0
          ? r246Preds[r246Preds.length - 1].prediction
          : null;
      const r246CorrectCount = r246Preds.filter(
        p => p.prediction === 'correct',
      ).length;
      const r246IncorrectCount = r246Preds.length - r246CorrectCount;

      return {
        session_id: sessionId,
        exercise_id: exercise.exercise_id,
        exercise_name: exercise.name,
        is_mobiphysio_model_supported: mapping !== null,
        onnx_exercise_id: mapping ? mapping.onnxExerciseId : null,
        is_rehab246_model_supported: rehab246Mapping !== null,
        rehab246_paper_exercise_code: rehab246Mapping
          ? rehab246Mapping.paperAnnotation.paperExerciseCode
          : null,
        mobiphysio_paper_exercise_code: mobiV2Mapping
          ? mobiV2Mapping.paperExerciseCode
          : null,
        protocol_version: activeProtocol?.protocol_version ?? null,
        protocol_approval_status: activeProtocol?.approval_status ?? 'not_applicable',
        approving_therapist_id: activeProtocol?.approving_therapist_id ?? null,
        duration_seconds: durationSeconds,
        pause_count: pauseCountRef.current,
        completed_reps: ruleStateRef.current.repCount,
        incomplete_reps: ruleStateRef.current.rejectedCount,
        model_assessment: {
          model_name: MOBIPHYSIO_QUALITY_MODEL_CONFIG.MODEL_NAME,
          is_clinically_validated: false,
          predictions: preds,
          mean_predicted_score: meanPred,
          latest_predicted_score: latestPred,
        },
        ...(rehab246Mapping
          ? {
              rehab246_assessment: {
                model_name: REHAB246_MODEL_CONFIG.MODEL_NAME,
                model_version: REHAB246_MODEL_CONFIG.MODEL_VERSION,
                paper_exercise_code:
                  rehab246Mapping.paperAnnotation.paperExerciseCode,
                is_clinically_validated: false as const,
                threshold: REHAB246_MODEL_CONFIG.CLASSIFICATION_THRESHOLD,
                predictions: r246Preds,
                mean_correctness_probability: r246MeanProb,
                latest_prediction: r246LatestPred,
                correct_count: r246CorrectCount,
                incorrect_count: r246IncorrectCount,
              },
            }
          : {}),
        ...(mobiV2Mapping
          ? {
              mobiphysio_v2_assessment: {
                model_name: MOBIPHYSIO_V2_MODEL_CONFIG.MODEL_NAME,
                model_version: MOBIPHYSIO_V2_MODEL_CONFIG.MODEL_VERSION,
                paper_exercise_code: mobiV2Mapping.paperExerciseCode,
                is_clinically_validated: false as const,
                threshold: MOBIPHYSIO_V2_MODEL_CONFIG.CLASSIFICATION_THRESHOLD,
                classification_cutoff_eaaq: mobiV2Mapping.classificationCutoffEaaq,
                predictions: mobiV2Preds.map(p => ({
                  probability: p.probability,
                  prediction: p.prediction,
                  eaaq_score: p.eaaq_score,
                  primary_factors_avg_pct: p.primary_factors_avg_pct,
                  control_factors_avg_pct: p.control_factors_avg_pct,
                  valid_frames: p.valid_frames,
                  latency_ms: p.latency_ms,
                  timestamp_ms: p.timestamp_ms,
                })),
                mean_correctness_probability: mobiV2MeanProb,
                mean_eaaq_score: mobiV2MeanEaaq,
                latest_prediction: mobiV2Latest?.prediction ?? null,
                latest_eaaq_score: mobiV2Latest?.eaaq_score ?? null,
                latest_eaaq_subscores: mobiV2Latest?.eaaq_subscores ?? null,
                correct_count: mobiV2CorrectCount,
                incorrect_count: mobiV2IncorrectCount,
              },
            }
          : {}),
        rule_observations: {
          approved_rule_violations: guidanceEngineRef.current
            .getViolationHistory()
            .map(v => ({
              rule_id: v.ruleId,
              rule_name: v.ruleName,
              severity: v.severity,
              measured_value: v.measuredValue,
              approved_threshold: v.approvedThreshold,
              units: v.units,
              movement_phase: v.movementPhase,
              requires_therapist_review: v.requiresTherapistReview,
              timestamp_ms: v.timestampMs,
            })),
          guidance_delivered: guidanceEngineRef.current
            .getGuidanceHistory()
            .map(g => ({
              rule_id: g.ruleId,
              severity: g.severity,
              text_en: g.textEn,
              text_ur: g.textUr,
              language: g.language,
              timestamp_ms: g.timestampMs,
            })),
        },
        tracking_quality: {
          total_frames: stats.totalFrames,
          reliable_frames: stats.reliableFrames,
          insufficient_tracking_frames: stats.insufficientTrackingFrames,
          average_confidence: avgConf,
        },
        patient_reported: {
          post_session_pain: postSessionPain,
          discomfort_reported: discomfortReportsRef.current.length > 0,
          discomfort_reports: [...discomfortReportsRef.current],
        },
      };
    },
    [activeProtocol, exercise.exercise_id, exercise.name, sessionId],
  );

  // Reset rolling 144-frame ONNX sequence buffer & guidance engine on exercise/session switch and initialize model once
  useEffect(() => {
    onnxGenerationRef.current += 1;
    const currentGen = onnxGenerationRef.current;
    onnxInFlightRef.current = false;
    lastOnnxInferenceMsRef.current = 0;
    lastReportedBufferCountRef.current = 0;
    onnxSequenceBufferRef.current.reset(exercise.exercise_id);
    mobiphysioV2BufferRef.current = [];
    lastMobiphysioV2InferenceMsRef.current = 0;
    mobiphysioV2PredictionsHistoryRef.current = [];
    rehab246BufferRef.current = [];
    lastRehab246InferenceMsRef.current = 0;
    rehab246PredictionsHistoryRef.current = [];
    guidanceEngineRef.current.reset();
    previousAnalysisRef.current = null;
    onnxPredictionsHistoryRef.current = [];
    sessionStartedMsRef.current = Date.now();
    pauseCountRef.current = 0;
    discomfortReportsRef.current = [];
    trackingStatsRef.current = {
      totalFrames: 0,
      reliableFrames: 0,
      insufficientTrackingFrames: 0,
      confidenceSum: 0,
    };
    setLatestAnalysis(null);
    setLatestGuidance(null);
    setDiscomfortBanner(null);
    setSessionState('ready');

    const r246Mapping = getRehab246ExerciseByAppId(exercise.exercise_id);
    if (r246Mapping) {
      const initR246 = rehab246Service.initialize();
      setRehab246State(
        initR246.success
          ? createInitialRehab246State(exercise.exercise_id)
          : {
              ...createInitialRehab246State(exercise.exercise_id),
              status: 'error',
              errorMessage:
                initR246.errorMessage ?? 'Unable to load REHAB24-6 model weights.',
            },
      );
    } else {
      setRehab246State(createInitialRehab246State(exercise.exercise_id));
    }

    const mobiV2Mapping = getMobiPhysioV2ExerciseByAppId(exercise.exercise_id);
    if (mobiV2Mapping) {
      const initV2 = mobiphysioV2Service.initialize();
      setMobiphysioV2State(
        initV2.success
          ? createInitialMobiPhysioV2State(exercise.exercise_id)
          : {
              ...createInitialMobiPhysioV2State(exercise.exercise_id),
              status: 'error',
              errorMessage:
                initV2.errorMessage ??
                'Unable to load MobiPhysio v2 biomechanical model weights.',
            },
      );
    } else {
      setMobiphysioV2State(createInitialMobiPhysioV2State(exercise.exercise_id));
    }

    stage1BufferRef.current = [];
    stage1TrackerRef.current.reset();
    stage1MismatchActiveRef.current = false;
    lastStage1InferenceMsRef.current = 0;
    const stage1Mapping = getStage1ExerciseByAppId(exercise.exercise_id);
    if (stage1Mapping) {
      const initStage1 = stage1Service.initialize();
      setStage1GuardState(
        initStage1.success
          ? createInitialStage1GuardState(exercise.exercise_id)
          : {
              ...createInitialStage1GuardState(exercise.exercise_id),
              status: 'error',
              errorMessage:
                initStage1.errorMessage ??
                'Unable to load Stage 1 exercise recognition model.',
            },
      );
    } else {
      setStage1GuardState(createInitialStage1GuardState(exercise.exercise_id));
    }

    const mapping = getMobiPhysioExerciseByAppId(exercise.exercise_id);
    if (!mapping) {
      setOnnxQualityState(createInitialOnnxQualityState(exercise.exercise_id, false));
      return;
    }

    if (onnxService.isInitialized()) {
      setOnnxQualityState(createInitialOnnxQualityState(exercise.exercise_id, true));
      return;
    }

    setOnnxQualityState(createInitialOnnxQualityState(exercise.exercise_id, false));
    void onnxService.initialize().then(initRes => {
      if (onnxGenerationRef.current !== currentGen) {
        return;
      }
      if (initRes.success) {
        setOnnxQualityState(prev => ({
          ...prev,
          status: prev.rawPredictedScore !== null ? 'ready' : 'buffering',
          errorMessage: null,
        }));
      } else {
        setOnnxQualityState(prev => ({
          ...prev,
          status: 'error',
          errorMessage:
            initRes.errorMessage ?? 'Unable to initialize ONNX quality model.',
        }));
      }
    });

    return () => {
      onnxGenerationRef.current += 1;
      onnxInFlightRef.current = false;
    };
  }, [exercise.exercise_id, sessionId, onnxService, mobiphysioV2Service, rehab246Service, stage1Service]);

  const resetOnnxQualitySequence = useCallback(() => {
    onnxSequenceBufferRef.current.reset(exercise.exercise_id);
    lastReportedBufferCountRef.current = 0;
    lastOnnxInferenceMsRef.current = 0;
    setOnnxQualityState(prev => ({
      ...prev,
      bufferedFrames: 0,
      status: prev.isSupportedExercise
        ? onnxService.isInitialized()
          ? prev.rawPredictedScore !== null
            ? 'ready'
            : 'buffering'
          : prev.status
        : 'unsupported',
    }));
  }, [exercise.exercise_id, onnxService]);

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
        if (onnxSequenceBufferRef.current.length > 0) {
          onnxSequenceBufferRef.current.markTrackingLost(); // Prevent stale landmarks across frame exits
          lastReportedBufferCountRef.current = 0;
          setOnnxQualityState(prev =>
            prev.isSupportedExercise
              ? { ...prev, bufferedFrames: 0 }
              : prev,
          );
        }
        if (rehab246BufferRef.current.length > 0) {
          rehab246BufferRef.current = [];
          setRehab246State(prev =>
            prev.isSupportedExercise ? { ...prev, bufferedFrames: 0 } : prev,
          );
        }
        if (mobiphysioV2BufferRef.current.length > 0) {
          mobiphysioV2BufferRef.current = [];
          setMobiphysioV2State(prev =>
            prev.isSupportedExercise ? { ...prev, bufferedFrames: 0 } : prev,
          );
        }
        if (stage1BufferRef.current.length > 0) {
          stage1BufferRef.current = [];
          stage1TrackerRef.current.reset();
          stage1MismatchActiveRef.current = false;
          setStage1GuardState(prev =>
            prev.isSupportedExercise
              ? {
                  ...prev,
                  status: 'buffering',
                  bufferedFrames: 0,
                  consecutiveMatches: 0,
                  isMismatchActive: false,
                }
              : prev,
          );
        }
        trackingStatsRef.current.totalFrames += 1;
        trackingStatsRef.current.insufficientTrackingFrames += 1;
        coachAdapter.stop();
        setSessionState('insufficient_tracking');
        setLatestAnalysis(null);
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

      // Accumulate validated frames in 144-frame rolling buffer for MobiPhysio ONNX quality regression
      // Runs asynchronously at a controlled cadence; never blocks camera or interferes with rep counting
      const mobiphysioMapping = getMobiPhysioExerciseByAppId(exercise.exercise_id);
      if (mobiphysioMapping) {
        const pushRes = onnxSequenceBufferRef.current.push(
          latestFrame,
          exercise.exercise_id,
        );

        const shouldUpdateCount =
          pushRes.didReset ||
          pushRes.bufferedFrames === 0 ||
          pushRes.bufferedFrames === pushRes.requiredFrames ||
          Math.abs(pushRes.bufferedFrames - lastReportedBufferCountRef.current) >= 6;

        if (shouldUpdateCount) {
          lastReportedBufferCountRef.current = pushRes.bufferedFrames;
          setOnnxQualityState(prev => ({
            ...prev,
            bufferedFrames: pushRes.bufferedFrames,
          }));
        }

        const cadenceElapsed =
          lastOnnxInferenceMsRef.current === 0 ||
          timestampMs - lastOnnxInferenceMsRef.current >= onnxInferenceIntervalMs;

        if (
          pushRes.isReady &&
          cadenceElapsed &&
          onnxService.isInitialized() &&
          !onnxService.isInferenceBusy() &&
          !onnxInFlightRef.current
        ) {
          let builtTensor = null;
          try {
            builtTensor = onnxSequenceBufferRef.current.buildTensor();
          } catch (prepErr) {
            const prepMsg =
              prepErr instanceof Error
                ? prepErr.message
                : 'Failed to prepare 144-frame pose tensor.';
            setOnnxQualityState(prev => ({
              ...prev,
              status: 'error',
              errorMessage: prepMsg,
            }));
          }

          if (builtTensor) {
            onnxInFlightRef.current = true;
            lastOnnxInferenceMsRef.current = timestampMs;
            const runGen = onnxGenerationRef.current;

            // Keep last valid score visible while running a fresh inference
            setOnnxQualityState(prev => ({
              ...prev,
              bufferedFrames: pushRes.bufferedFrames,
              isInferring: true,
            }));

            void onnxService
              .predictQualityScore({
                poseSequence: builtTensor.data,
                dims: builtTensor.dims,
                onnxExerciseId: builtTensor.onnxExerciseId,
              })
              .then(pred => {
                onnxInFlightRef.current = false;
                if (onnxGenerationRef.current !== runGen) {
                  return;
                }
                if (pred.success && pred.predictedQualityScore !== null) {
                  onnxPredictionsHistoryRef.current.push({
                    score: pred.predictedQualityScore,
                    latency_ms: pred.latencyMs,
                    timestamp_ms: Date.now(),
                  });
                  setOnnxQualityState(prev => ({
                    ...prev,
                    status: 'ready',
                    isInferring: false,
                    rawPredictedScore: pred.predictedQualityScore,
                    lastLatencyMs: pred.latencyMs,
                    lastUpdatedAtMs: Date.now(),
                    errorMessage: null,
                  }));
                } else if (pred.errorCode !== 'INFERENCE_IN_PROGRESS') {
                  setOnnxQualityState(prev => ({
                    ...prev,
                    status: 'error',
                    isInferring: false,
                    lastLatencyMs: pred.latencyMs,
                    errorMessage:
                      pred.errorMessage ?? 'ONNX quality inference failed.',
                  }));
                } else {
                  setOnnxQualityState(prev => ({
                    ...prev,
                    isInferring: false,
                  }));
                }
              })
              .catch(err => {
                onnxInFlightRef.current = false;
                if (onnxGenerationRef.current !== runGen) {
                  return;
                }
                setOnnxQualityState(prev => ({
                  ...prev,
                  status: 'error',
                  isInferring: false,
                  errorMessage:
                    err instanceof Error
                      ? err.message
                      : 'ONNX quality inference failed.',
                }));
              });
          }
        }
      }

      // Stage 1 Exercise Recognition Verification Guard (8 harmonized exercises, 2-window stability @ >= 0.75)
      const stage1Mapping = getStage1ExerciseByAppId(exercise.exercise_id);
      if (stage1Mapping) {
        const torsoPresent =
          !latestFrame.joints.left_shoulder?.isMissing &&
          !latestFrame.joints.right_shoulder?.isMissing &&
          !latestFrame.joints.left_hip?.isMissing &&
          !latestFrame.joints.right_hip?.isMissing;

        if (torsoPresent) {
          if (
            stage1BufferRef.current.length >=
            STAGE1_MODEL_CONFIG.MAX_BUFFER_FRAMES
          ) {
            stage1BufferRef.current.shift();
          }
          stage1BufferRef.current.push(latestFrame);
          const s1Len = stage1BufferRef.current.length;
          const s1Min = STAGE1_MODEL_CONFIG.MIN_LIVE_FRAMES;
          const s1IntervalMs = Math.min(onnxInferenceIntervalMs, 1500);
          const s1CadenceElapsed =
            lastStage1InferenceMsRef.current === 0 ||
            timestampMs - lastStage1InferenceMsRef.current >= s1IntervalMs;

          if (s1Len >= s1Min && s1CadenceElapsed) {
            lastStage1InferenceMsRef.current = timestampMs;
            const s1Pred = stage1Service.predictFromPoseFrames(
              stage1BufferRef.current,
              { confidenceThreshold: STAGE1_MODEL_CONFIG.CONFIDENCE_THRESHOLD },
            );
            const snap = stage1TrackerRef.current.evaluateForAssignedExercise(
              s1Pred,
              exercise.exercise_id,
            );
            const isMismatch = snap.verdict === 'mismatch';
            stage1MismatchActiveRef.current = isMismatch;

            setStage1GuardState(prev => ({
              ...prev,
              status:
                snap.verdict === 'verified'
                  ? 'verified'
                  : snap.verdict === 'mismatch'
                    ? 'mismatch'
                    : snap.verdict === 'error'
                      ? 'error'
                      : 'scanning',
              bufferedFrames: s1Len,
              detectedExerciseKey:
                snap.confirmedExerciseKey ?? s1Pred.topCandidateExercise,
              detectedAppExerciseId:
                snap.confirmedAppExerciseId ?? s1Pred.topCandidateAppExerciseId,
              detectedDisplayNameEn:
                snap.confirmedDisplayNameEn ?? s1Pred.displayNameEn,
              detectedDisplayNameUr:
                snap.confirmedDisplayNameUr ?? s1Pred.displayNameUr,
              confidence: snap.confirmedConfidence ?? s1Pred.confidence,
              consecutiveMatches: snap.consecutiveMatches,
              isMismatchActive: isMismatch,
              lastLatencyMs: s1Pred.latencyMs,
              lastUpdatedAtMs: Date.now(),
              errorMessage: s1Pred.success ? null : (s1Pred.errorMessage ?? null),
            }));
          } else if (s1Len === 1 || s1Len % 5 === 0 || s1Len === s1Min) {
            setStage1GuardState(prev => ({
              ...prev,
              bufferedFrames: s1Len,
            }));
          }
        }
      }

      // Accumulate validated frames for MobiPhysio v2 Correct/Incorrect + EAAQ biomechanical model (E01, E03, E05, E07, E08)
      const mobiV2Mapping = getMobiPhysioV2ExerciseByAppId(exercise.exercise_id);
      if (mobiV2Mapping && !stage1MismatchActiveRef.current) {
        const torsoReady =
          !latestFrame.joints.left_shoulder?.isMissing &&
          !latestFrame.joints.right_shoulder?.isMissing &&
          !latestFrame.joints.left_hip?.isMissing &&
          !latestFrame.joints.right_hip?.isMissing;

        if (torsoReady) {
          if (
            mobiphysioV2BufferRef.current.length >=
            MOBIPHYSIO_V2_MODEL_CONFIG.SEQUENCE_LENGTH
          ) {
            mobiphysioV2BufferRef.current.shift();
          }
          mobiphysioV2BufferRef.current.push(latestFrame);
          const bufLen = mobiphysioV2BufferRef.current.length;
          const minNeeded =
            MOBIPHYSIO_V2_MODEL_CONFIG.MIN_VALID_FRAMES_FOR_INFERENCE;
          const cadenceElapsed =
            lastMobiphysioV2InferenceMsRef.current === 0 ||
            timestampMs - lastMobiphysioV2InferenceMsRef.current >=
              onnxInferenceIntervalMs;

          if (bufLen >= minNeeded && cadenceElapsed) {
            lastMobiphysioV2InferenceMsRef.current = timestampMs;
            const pred = mobiphysioV2Service.predictForAppExerciseFrames({
              appExerciseId: exercise.exercise_id,
              frames: mobiphysioV2BufferRef.current,
              minValidFrames: minNeeded,
            });
            if (
              pred.success &&
              pred.prediction !== null &&
              pred.correctnessProbability !== null &&
              pred.predictedEaaqScore !== null
            ) {
              mobiphysioV2PredictionsHistoryRef.current.push({
                probability: pred.correctnessProbability,
                prediction: pred.prediction,
                eaaq_score: pred.predictedEaaqScore,
                primary_factors_avg_pct: pred.primaryFactorsAvgPct,
                control_factors_avg_pct: pred.controlFactorsAvgPct,
                eaaq_subscores: pred.eaaqSubscores,
                valid_frames: pred.validFrameCount,
                latency_ms: pred.latencyMs,
                timestamp_ms: Date.now(),
              });
              setMobiphysioV2State(prev => ({
                ...prev,
                status: 'ready',
                bufferedFrames: bufLen,
                prediction: pred.prediction,
                correctnessProbability: pred.correctnessProbability,
                correctnessPercent: pred.correctnessPercent,
                classificationCutoffEaaq: pred.classificationCutoffEaaq,
                predictedEaaqScore: pred.predictedEaaqScore,
                eaaqSubscores: pred.eaaqSubscores,
                primaryFactorsAvgPct: pred.primaryFactorsAvgPct,
                controlFactorsAvgPct: pred.controlFactorsAvgPct,
                lastLatencyMs: pred.latencyMs,
                lastUpdatedAtMs: Date.now(),
                errorMessage: null,
              }));
            } else {
              setMobiphysioV2State(prev => ({
                ...prev,
                status: 'error',
                bufferedFrames: bufLen,
                errorMessage:
                  pred.errorMessage ??
                  'MobiPhysio v2 biomechanical inference failed.',
              }));
            }
          } else if (bufLen === 1 || bufLen % 3 === 0 || bufLen === minNeeded) {
            setMobiphysioV2State(prev => ({
              ...prev,
              bufferedFrames: bufLen,
            }));
          }
        }
      }

      // Accumulate validated frames for REHAB24-6 biomechanical correctness model (Ex4 #6, Ex6 #7, Ex5 #9)
      const rehab246Mapping = getRehab246ExerciseByAppId(exercise.exercise_id);
      if (rehab246Mapping && !stage1MismatchActiveRef.current) {
        const lowerBodyReady =
          !latestFrame.joints.left_hip?.isMissing &&
          !latestFrame.joints.right_hip?.isMissing &&
          !latestFrame.joints.left_knee?.isMissing &&
          !latestFrame.joints.right_knee?.isMissing &&
          !latestFrame.joints.left_ankle?.isMissing &&
          !latestFrame.joints.right_ankle?.isMissing;

        if (lowerBodyReady) {
          if (rehab246BufferRef.current.length >= REHAB246_MODEL_CONFIG.SEQUENCE_LENGTH) {
            rehab246BufferRef.current.shift();
          }
          rehab246BufferRef.current.push(latestFrame);
          const bufLen = rehab246BufferRef.current.length;
          const minNeeded = REHAB246_MODEL_CONFIG.MIN_VALID_FRAMES_FOR_INFERENCE;
          const cadenceElapsed =
            lastRehab246InferenceMsRef.current === 0 ||
            timestampMs - lastRehab246InferenceMsRef.current >= onnxInferenceIntervalMs;

          if (bufLen >= minNeeded && cadenceElapsed) {
            lastRehab246InferenceMsRef.current = timestampMs;
            const pred = rehab246Service.predictForAppExerciseFrames({
              appExerciseId: exercise.exercise_id,
              frames: rehab246BufferRef.current,
              minValidFrames: minNeeded,
            });
            if (
              pred.success &&
              pred.correctnessProbability !== null &&
              pred.prediction !== null
            ) {
              rehab246PredictionsHistoryRef.current.push({
                probability: pred.correctnessProbability,
                prediction: pred.prediction,
                valid_frames: pred.validFrameCount,
                latency_ms: pred.latencyMs,
                timestamp_ms: Date.now(),
              });
              setRehab246State(prev => ({
                ...prev,
                status: 'ready',
                bufferedFrames: bufLen,
                correctnessProbability: pred.correctnessProbability,
                correctnessPercent: pred.correctnessPercent,
                prediction: pred.prediction,
                lastLatencyMs: pred.latencyMs,
                lastUpdatedAtMs: Date.now(),
                errorMessage: null,
              }));
            } else {
              setRehab246State(prev => ({
                ...prev,
                status: 'error',
                bufferedFrames: bufLen,
                errorMessage:
                  pred.errorMessage ?? 'REHAB24-6 biomechanical inference failed.',
              }));
            }
          } else if (bufLen === 1 || bufLen % 3 === 0 || bufLen === minNeeded) {
            setRehab246State(prev => ({
              ...prev,
              bufferedFrames: bufLen,
            }));
          }
        }
      }

      // Run exercise-specific movement analyzer & therapist-approved guidance engine (5 MobiPhysio + 3 REHAB24-6)
      trackingStatsRef.current.totalFrames += 1;
      const frameJointsArr = Object.values(latestFrame.joints);
      const frameAvgConf =
        frameJointsArr.length > 0
          ? frameJointsArr.reduce((acc, j) => acc + j.confidence, 0) /
            frameJointsArr.length
          : 0;
      trackingStatsRef.current.confidenceSum += frameAvgConf;

      let approvedGuidanceEmitted = false;
      if (activeProtocol) {
        const analysis = analyzeSupportedExerciseFrame({
          frame: latestFrame,
          appExerciseId: exercise.exercise_id,
          protocolOverride: activeProtocol,
          recentFrames: sequenceBufferRef.current,
          previousResult: previousAnalysisRef.current,
        });

        if (analysis) {
          previousAnalysisRef.current = analysis;
          setLatestAnalysis(analysis);

          if (!analysis.isReliable) {
            trackingStatsRef.current.insufficientTrackingFrames += 1;
            coachAdapter.stop();
            setSessionState('insufficient_tracking');
          } else {
            trackingStatsRef.current.reliableFrames += 1;
          }

          const guidanceOut = guidanceEngineRef.current.evaluate({
            analysis,
            protocol: activeProtocol,
            language,
          });
          setLatestGuidance(guidanceOut);

          if (guidanceOut.requiresSessionPause) {
            setIsPausedByUser(true);
            setSessionState('paused');
          } else if (guidanceOut.activeCorrection && analysis.isReliable) {
            setSessionState('guidance_required');
          } else if (analysis.isReliable) {
            setSessionState(
              analysis.movementPhase === 'READY' ? 'tracking' : 'exercise_active',
            );
          }

          if (guidanceOut.shouldNotify && guidanceOut.activeCorrection) {
            approvedGuidanceEmitted = true;
            void coachAdapter.deliverApprovedGuidance({
              exerciseNameEn: activeProtocol.exercise_name_en,
              exerciseNameUr: activeProtocol.exercise_name_ur,
              movementPhase: analysis.movementPhase,
              violation: guidanceOut.activeCorrection,
              language,
              isTrackingReliable: analysis.isReliable,
              isSessionPaused: isPausedByUser,
            });
          }
        }
      } else {
        if (!gate.isReady) {
          trackingStatsRef.current.insufficientTrackingFrames += 1;
          setSessionState('insufficient_tracking');
        } else {
          trackingStatsRef.current.reliableFrames += 1;
          setSessionState(
            ruleStateRef.current.phase === 'REST' ? 'tracking' : 'exercise_active',
          );
        }
      }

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

      // Trigger continuous bilingual voice guidance when quality gate passes and no higher-priority approved correction just fired
      if (gate.isReady && !approvedGuidanceEmitted) {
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

        const r246Mapping = getRehab246ExerciseByAppId(exercise.exercise_id);
        const mobiV2RepMapping = getMobiPhysioV2ExerciseByAppId(
          exercise.exercise_id,
        );
        if (r246Mapping && repFramesSnapshot.length >= 3) {
          // Run segmented repetition-level REHAB24-6 biomechanical correctness classification
          // strictly separate from deterministic ruleFormScore
          const repPred = rehab246Service.predictForAppExerciseFrames({
            appExerciseId: exercise.exercise_id,
            frames: repFramesSnapshot,
            minValidFrames: 3,
          });
          if (
            repPred.success &&
            repPred.correctnessProbability !== null &&
            repPred.prediction !== null
          ) {
            rehab246PredictionsHistoryRef.current.push({
              probability: repPred.correctnessProbability,
              prediction: repPred.prediction,
              valid_frames: repPred.validFrameCount,
              latency_ms: repPred.latencyMs,
              timestamp_ms: Date.now(),
            });
            setRehab246State(prev => ({
              ...prev,
              status: 'ready',
              bufferedFrames: repFramesSnapshot.length,
              correctnessProbability: repPred.correctnessProbability,
              correctnessPercent: repPred.correctnessPercent,
              prediction: repPred.prediction,
              lastLatencyMs: repPred.latencyMs,
              lastUpdatedAtMs: Date.now(),
              errorMessage: null,
            }));
          }

          const newMetric: RepetitionMetric = {
            metric_id: `${sessionId}-rep-${repData.repNo}`,
            session_id: sessionId,
            rep_no: repData.repNo,
            set_no: repData.setNo,
            form_score: repData.ruleFormScore,
            peak_angle_deg: repData.peakAngleDeg,
            target_angle_deg: repData.targetAngleDeg,
            violation_flags: repData.violations.map(v => v.title_en),
            temporal_classification:
              repPred.success && repPred.prediction
                ? repPred.prediction
                : 'unavailable',
            temporal_model_used: 'BiGRU',
            rehab246_correctness_probability: repPred.correctnessProbability,
            rehab246_paper_code: r246Mapping.paperAnnotation.paperExerciseCode,
            timestamp_ms: timestampMs,
          };
          setRepetitionMetrics(prev => [...prev, newMetric]);
        } else if (mobiV2RepMapping && (repFramesSnapshot.length >= 6 || mobiphysioV2BufferRef.current.length >= 6)) {
          // Run repetition-level MobiPhysio v2 Correct/Incorrect + EAAQ biomechanical assessment
          const framesForInference =
            repFramesSnapshot.length >= 12
              ? repFramesSnapshot
              : mobiphysioV2BufferRef.current.length >= repFramesSnapshot.length
                ? mobiphysioV2BufferRef.current
                : repFramesSnapshot;
          const repPred = mobiphysioV2Service.predictForAppExerciseFrames({
            appExerciseId: exercise.exercise_id,
            frames: framesForInference,
            minValidFrames: 6,
          });
          if (
            repPred.success &&
            repPred.prediction !== null &&
            repPred.correctnessProbability !== null &&
            repPred.predictedEaaqScore !== null
          ) {
            mobiphysioV2PredictionsHistoryRef.current.push({
              probability: repPred.correctnessProbability,
              prediction: repPred.prediction,
              eaaq_score: repPred.predictedEaaqScore,
              primary_factors_avg_pct: repPred.primaryFactorsAvgPct,
              control_factors_avg_pct: repPred.controlFactorsAvgPct,
              eaaq_subscores: repPred.eaaqSubscores,
              valid_frames: repPred.validFrameCount,
              latency_ms: repPred.latencyMs,
              timestamp_ms: Date.now(),
            });
            setMobiphysioV2State(prev => ({
              ...prev,
              status: 'ready',
              bufferedFrames: framesForInference.length,
              prediction: repPred.prediction,
              correctnessProbability: repPred.correctnessProbability,
              correctnessPercent: repPred.correctnessPercent,
              classificationCutoffEaaq: repPred.classificationCutoffEaaq,
              predictedEaaqScore: repPred.predictedEaaqScore,
              eaaqSubscores: repPred.eaaqSubscores,
              primaryFactorsAvgPct: repPred.primaryFactorsAvgPct,
              controlFactorsAvgPct: repPred.controlFactorsAvgPct,
              lastLatencyMs: repPred.latencyMs,
              lastUpdatedAtMs: Date.now(),
              errorMessage: null,
            }));
          }

          const newMetric: RepetitionMetric = {
            metric_id: `${sessionId}-rep-${repData.repNo}`,
            session_id: sessionId,
            rep_no: repData.repNo,
            set_no: repData.setNo,
            form_score: repData.ruleFormScore,
            peak_angle_deg: repData.peakAngleDeg,
            target_angle_deg: repData.targetAngleDeg,
            violation_flags: repData.violations.map(v => v.title_en),
            temporal_classification:
              repPred.success && repPred.prediction
                ? repPred.prediction
                : 'unavailable',
            temporal_model_used: 'BiGRU',
            mobiphysio_v2_correctness_probability:
              repPred.correctnessProbability,
            mobiphysio_v2_eaaq_score: repPred.predictedEaaqScore,
            mobiphysio_v2_paper_code: mobiV2RepMapping.paperExerciseCode,
            timestamp_ms: timestampMs,
          };
          setRepetitionMetrics(prev => [...prev, newMetric]);
        } else {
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
      }
    },
    [
      activeProtocol,
      coachAdapter,
      exercise,
      isPausedByUser,
      language,
      lockedPersonId,
      mobiphysioV2Service,
      onnxInferenceIntervalMs,
      onnxService,
      poseSource,
      rehab246Service,
      sessionId,
      setIsPausedByUser,
      stage1Service,
      targetRangeDeg,
    ],
  );

  return {
    currentFrame,
    qualityStatus,
    ruleState,
    repetitionMetrics,
    lastTemporalResult,
    onnxQualityState,
    mobiphysioV2State,
    rehab246State,
    stage1GuardState,
    resetOnnxQualitySequence,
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
    isPausedByUser,
    setIsPausedByUser,
    selectPatientByTap,
    ingestCameraPoseCandidates,
  };
}
