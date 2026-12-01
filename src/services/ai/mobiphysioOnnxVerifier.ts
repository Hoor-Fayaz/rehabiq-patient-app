import {
  MOBIPHYSIO_EXERCISES_BY_ONNX_ID,
  MOBIPHYSIO_QUALITY_MODEL_CONFIG,
  MobiPhysioExerciseKey,
} from './mobiphysioModelConfig';
import {
  rehabiqOnnxService,
  RehabIQQualityOnnxService,
} from './rehabiqOnnxService';

export interface MobiPhysioDeviceExerciseResult {
  exerciseKey: MobiPhysioExerciseKey;
  onnxExerciseId: 0 | 1 | 2 | 3 | 4;
  inputShape: [1, 144, 17, 4];
  predictedQualityScore: number | null;
  expectedReferenceScore?: number;
  absDiffToReference?: number;
  passedReferenceParity?: boolean;
  latencyMs: number | null;
  success: boolean;
  errorMessage?: string;
}

export interface MobiPhysioDeviceVerificationReport {
  timestamp: string;
  modelName: string;
  modelVersion: string;
  modelPath: string | null;
  initializationMs: number;
  sessionReuseLatencyMs: number | null;
  allFinite: boolean;
  allSucceeded: boolean;
  results: MobiPhysioDeviceExerciseResult[];
}

/**
 * Executes real on-device ONNX Runtime CPU verification for all 5 MobiPhysio exercises
 * using the bundled `rehabiq_mobiphysio_quality_v1.onnx` artifact and pre-normalized
 * MobiPhysio held-out pose sequences (`[1, 144, 17, 4]`, float32).
 *
 * Call this on a physical iOS or Android device to measure true hardware inference latency
 * and verify numerical parity against host ONNX Runtime outputs.
 */
export async function runMobiPhysioOnDeviceVerification(options?: {
  service?: RehabIQQualityOnnxService;
  referenceScoresByKey?: Partial<Record<MobiPhysioExerciseKey, number>>;
  parityTolerance?: number;
}): Promise<MobiPhysioDeviceVerificationReport> {
  const service = options?.service ?? rehabiqOnnxService;
  const realTestFixtures = require('../../assets/models/Five_Exercise_Real_Test_Fixtures.json');
  const referenceBundle = require('../../assets/models/MobiPhysio_Quality_Reference_Fixtures.json');
  const defaultRefScores: Partial<Record<MobiPhysioExerciseKey, number>> = {
    Hip_Flexion: referenceBundle?.reference_predictions?.Hip_Flexion?.predicted_quality_score,
    Lumbar_Flexion: referenceBundle?.reference_predictions?.Lumbar_Flexion?.predicted_quality_score,
    Shoulder_Abduction: referenceBundle?.reference_predictions?.Shoulder_Abduction?.predicted_quality_score,
    Shoulder_Circumduction: referenceBundle?.reference_predictions?.Shoulder_Circumduction?.predicted_quality_score,
    Shoulder_External_Rotation: referenceBundle?.reference_predictions?.Shoulder_External_Rotation?.predicted_quality_score,
  };
  const referenceScores = options?.referenceScoresByKey ?? defaultRefScores;
  const parityTolerance = options?.parityTolerance ?? 1e-3;

  const initResult = await service.initialize();
  const status = service.getStatus();

  if (!initResult.success || !status.isInitialized) {
    return {
      timestamp: new Date().toISOString(),
      modelName: MOBIPHYSIO_QUALITY_MODEL_CONFIG.MODEL_NAME,
      modelVersion: MOBIPHYSIO_QUALITY_MODEL_CONFIG.MODEL_VERSION,
      modelPath: status.modelPath,
      initializationMs: initResult.initializationMs,
      sessionReuseLatencyMs: null,
      allFinite: false,
      allSucceeded: false,
      results: [],
    };
  }

  const results: MobiPhysioDeviceExerciseResult[] = [];
  let allSucceeded = true;
  let allFinite = true;

  for (let onnxId = 0; onnxId <= 4; onnxId++) {
    const mapping = MOBIPHYSIO_EXERCISES_BY_ONNX_ID[onnxId];
    const fixture = realTestFixtures[mapping.exerciseKey];
    if (!fixture || !Array.isArray(fixture.input)) {
      allSucceeded = false;
      allFinite = false;
      results.push({
        exerciseKey: mapping.exerciseKey,
        onnxExerciseId: mapping.onnxExerciseId,
        inputShape: [1, 144, 17, 4],
        predictedQualityScore: null,
        latencyMs: null,
        success: false,
        errorMessage: `Missing fixture input for ${mapping.exerciseKey}.`,
      });
      continue;
    }

    // Repack [144][68] (17 joints * 4 channels) into contiguous Float32Array for [1, 144, 17, 4]
    const poseSequence = new Float32Array(
      MOBIPHYSIO_QUALITY_MODEL_CONFIG.TOTAL_POSE_ELEMENTS,
    );
    let offset = 0;
    for (let t = 0; t < 144; t++) {
      const row = fixture.input[t];
      for (let k = 0; k < 68; k++) {
        poseSequence[offset++] = row[k];
      }
    }

    const pred = await service.predictQualityScore({
      poseSequence,
      dims: [1, 144, 17, 4],
      onnxExerciseId: mapping.onnxExerciseId,
    });

    const isFiniteScore =
      pred.success &&
      pred.predictedQualityScore !== null &&
      Number.isFinite(pred.predictedQualityScore);

    if (!pred.success) {
      allSucceeded = false;
    }
    if (!isFiniteScore) {
      allFinite = false;
    }

    const expectedRef = referenceScores[mapping.exerciseKey];
    const absDiff =
      expectedRef !== undefined && pred.predictedQualityScore !== null
        ? Math.abs(pred.predictedQualityScore - expectedRef)
        : undefined;

    results.push({
      exerciseKey: mapping.exerciseKey,
      onnxExerciseId: mapping.onnxExerciseId,
      inputShape: [1, 144, 17, 4],
      predictedQualityScore: pred.predictedQualityScore,
      expectedReferenceScore: expectedRef,
      absDiffToReference: absDiff,
      passedReferenceParity:
        absDiff !== undefined ? absDiff <= parityTolerance : undefined,
      latencyMs: pred.latencyMs,
      success: pred.success,
      errorMessage: pred.errorMessage,
    });
  }

  // Verify session reuse latency with Hip_Flexion (exercise_id = 0)
  let sessionReuseLatencyMs: number | null = null;
  const hipFixture = realTestFixtures.Hip_Flexion;
  if (hipFixture && Array.isArray(hipFixture.input)) {
    const pose0 = new Float32Array(
      MOBIPHYSIO_QUALITY_MODEL_CONFIG.TOTAL_POSE_ELEMENTS,
    );
    let idx = 0;
    for (let t = 0; t < 144; t++) {
      for (let k = 0; k < 68; k++) {
        pose0[idx++] = hipFixture.input[t][k];
      }
    }
    const reusePred = await service.predictQualityScore({
      poseSequence: pose0,
      dims: [1, 144, 17, 4],
      onnxExerciseId: 0,
    });
    sessionReuseLatencyMs = reusePred.latencyMs;
  }

  return {
    timestamp: new Date().toISOString(),
    modelName: MOBIPHYSIO_QUALITY_MODEL_CONFIG.MODEL_NAME,
    modelVersion: MOBIPHYSIO_QUALITY_MODEL_CONFIG.MODEL_VERSION,
    modelPath: status.modelPath,
    initializationMs: initResult.initializationMs,
    sessionReuseLatencyMs,
    allFinite,
    allSucceeded,
    results,
  };
}
