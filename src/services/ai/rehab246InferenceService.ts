import { NormalizedPoseFrame } from '../../types';
import {
  extractBiomechSequence,
  extractTabularKinematicSummary,
  prepareRehab246SequenceFromFrames,
} from './rehab246Biomechanics';
import {
  getRehab246ExerciseByAppId,
  getRehab246ExerciseByKey,
  REHAB246_MODEL_CONFIG,
  Rehab246ExerciseKey,
  Rehab246PaperExerciseCode,
} from './rehab246ModelConfig';

export interface Rehab246LogRegJsonModel {
  exercise: Rehab246ExerciseKey;
  model_type: 'StandardScaler+LogisticRegression';
  feature_dim: number;
  threshold: number;
  scaler_mean: number[];
  scaler_scale: number[];
  weights: number[];
  bias: number;
}

export type Rehab246InferenceErrorCode =
  | 'UNSUPPORTED_EXERCISE'
  | 'INSUFFICIENT_FRAMES'
  | 'INVALID_INPUT_SHAPE'
  | 'INVALID_INPUT_DATA'
  | 'MODEL_LOAD_ERROR'
  | 'INVALID_OUTPUT';

export interface Rehab246PredictionResult {
  success: boolean;
  exerciseKey: Rehab246ExerciseKey | 'unsupported';
  appExerciseId: number | null;
  paperExerciseCode: Rehab246PaperExerciseCode | null;
  /** Raw sigmoid correctness probability in [0, 1] (null on failure). */
  correctnessProbability: number | null;
  /** Convenience percentage [0..100] derived directly from correctnessProbability * 100. */
  correctnessPercent: number | null;
  /** Binary REHAB24-6 prediction using exact threshold 0.5. */
  prediction: 'correct' | 'incorrect' | null;
  threshold: number;
  validFrameCount: number;
  featureDim: number;
  latencyMs: number | null;
  modelVersion: string;
  errorCode?: Rehab246InferenceErrorCode;
  errorMessage?: string;
}

export interface Rehab246ServiceStatus {
  isReady: boolean;
  modelName: string;
  modelVersion: string;
  loadedExercises: Rehab246ExerciseKey[];
  lastError: string | null;
}

export interface Rehab246InferenceServiceOptions {
  /** Optional injected JSON models map (used in unit tests or custom model loading). */
  modelsByKey?: Partial<Record<Rehab246ExerciseKey, Rehab246LogRegJsonModel>>;
}

function validateModelJson(
  key: Rehab246ExerciseKey,
  raw: unknown,
): Rehab246LogRegJsonModel {
  const m = raw as Partial<Rehab246LogRegJsonModel>;
  const expectedDim = REHAB246_MODEL_CONFIG.TABULAR_SUMMARY_DIM;
  if (
    !m ||
    m.exercise !== key ||
    m.feature_dim !== expectedDim ||
    !Array.isArray(m.scaler_mean) ||
    !Array.isArray(m.scaler_scale) ||
    !Array.isArray(m.weights) ||
    m.scaler_mean.length !== expectedDim ||
    m.scaler_scale.length !== expectedDim ||
    m.weights.length !== expectedDim ||
    typeof m.bias !== 'number' ||
    !Number.isFinite(m.bias)
  ) {
    throw new Error(
      `Invalid REHAB24-6 JSON model artifact for '${key}': expected ${expectedDim} features.`,
    );
  }
  return m as Rehab246LogRegJsonModel;
}

function loadBundledRehab246Models(): Record<
  Rehab246ExerciseKey,
  Rehab246LogRegJsonModel
> {
  const forwardLunge = require('../../assets/models/rehab24_6/Forward_Lunge_biomech_logreg.json');
  const legAbduction = require('../../assets/models/rehab24_6/Leg_Abduction_biomech_logreg.json');
  const squat = require('../../assets/models/rehab24_6/Squat_biomech_logreg.json');

  return {
    Forward_Lunge: validateModelJson('Forward_Lunge', forwardLunge),
    Leg_Abduction: validateModelJson('Leg_Abduction', legAbduction),
    Squat: validateModelJson('Squat', squat),
  };
}

/**
 * Pure on-device REHAB24-6 Biomechanical Correctness Classifier Service (v1).
 *
 * Design guarantees:
 * - Zero native bridge dependency: runs exact StandardScaler + LogisticRegression
 *   inference on bundled JSON weights (`<= 1.3e-8` max parity diff vs Python sklearn).
 * - Strictly enforces the 3 REHAB24-6 exercises (`Leg_Abduction` #6/Ex4, `Squat` #7/Ex6,
 *   `Forward_Lunge` #9/Ex5) and cleanly rejects unsupported exercises.
 * - Never fabricates predictions when frames are missing, degenerate, or non-finite.
 * - Preserves raw probability output at exact threshold 0.5 (research estimate, non-diagnostic).
 */
export class Rehab246InferenceService {
  private models: Partial<Record<Rehab246ExerciseKey, Rehab246LogRegJsonModel>> = {};
  private isLoaded = false;
  private lastError: string | null = null;
  private readonly injectedModels?: Partial<
    Record<Rehab246ExerciseKey, Rehab246LogRegJsonModel>
  >;

  constructor(options: Rehab246InferenceServiceOptions = {}) {
    this.injectedModels = options.modelsByKey;
  }

  public initialize(): { success: boolean; loadedExercises: Rehab246ExerciseKey[]; errorMessage?: string } {
    if (this.isLoaded) {
      return {
        success: true,
        loadedExercises: Object.keys(this.models) as Rehab246ExerciseKey[],
      };
    }

    try {
      if (this.injectedModels) {
        const validated: Partial<Record<Rehab246ExerciseKey, Rehab246LogRegJsonModel>> = {};
        for (const key of ['Forward_Lunge', 'Leg_Abduction', 'Squat'] as const) {
          if (this.injectedModels[key]) {
            validated[key] = validateModelJson(key, this.injectedModels[key]);
          }
        }
        this.models = validated;
      } else {
        this.models = loadBundledRehab246Models();
      }
      this.isLoaded = true;
      this.lastError = null;
      return {
        success: true,
        loadedExercises: Object.keys(this.models) as Rehab246ExerciseKey[],
      };
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Failed to load REHAB24-6 JSON model weights.';
      this.isLoaded = false;
      this.lastError = msg;
      return {
        success: false,
        loadedExercises: [],
        errorMessage: msg,
      };
    }
  }

  public getStatus(): Rehab246ServiceStatus {
    return {
      isReady: this.isLoaded,
      modelName: REHAB246_MODEL_CONFIG.MODEL_NAME,
      modelVersion: REHAB246_MODEL_CONFIG.MODEL_VERSION,
      loadedExercises: Object.keys(this.models) as Rehab246ExerciseKey[],
      lastError: this.lastError,
    };
  }

  /**
   * Runs exact REHAB24-6 inference directly on a pre-normalized hip-centered COCO-17
   * pose sequence `(144, 68)` + boolean mask `(144,)`.
   * Mirrors `Rehab246Predictor.predict(exercise, pose_seq, valid_mask)` in Python.
   */
  public predictFromPreNormalizedSequence(params: {
    exerciseKey: Rehab246ExerciseKey;
    poseSeqFlat: Float32Array;
    validMask: readonly boolean[];
  }): Rehab246PredictionResult {
    const startMs = Date.now();
    const mapping = getRehab246ExerciseByKey(params.exerciseKey);
    if (!mapping) {
      return {
        success: false,
        exerciseKey: 'unsupported',
        appExerciseId: null,
        paperExerciseCode: null,
        correctnessProbability: null,
        correctnessPercent: null,
        prediction: null,
        threshold: REHAB246_MODEL_CONFIG.CLASSIFICATION_THRESHOLD,
        validFrameCount: 0,
        featureDim: REHAB246_MODEL_CONFIG.TABULAR_SUMMARY_DIM,
        latencyMs: null,
        modelVersion: REHAB246_MODEL_CONFIG.MODEL_VERSION,
        errorCode: 'UNSUPPORTED_EXERCISE',
        errorMessage: `Unknown REHAB24-6 exercise key '${params.exerciseKey}'.`,
      };
    }

    if (!this.isLoaded) {
      const init = this.initialize();
      if (!init.success) {
        return {
          success: false,
          exerciseKey: mapping.exerciseKey,
          appExerciseId: mapping.appExerciseId,
          paperExerciseCode: mapping.paperAnnotation.paperExerciseCode,
          correctnessProbability: null,
          correctnessPercent: null,
          prediction: null,
          threshold: REHAB246_MODEL_CONFIG.CLASSIFICATION_THRESHOLD,
          validFrameCount: 0,
          featureDim: REHAB246_MODEL_CONFIG.TABULAR_SUMMARY_DIM,
          latencyMs: Date.now() - startMs,
          modelVersion: REHAB246_MODEL_CONFIG.MODEL_VERSION,
          errorCode: 'MODEL_LOAD_ERROR',
          errorMessage: init.errorMessage ?? 'REHAB24-6 models failed to load.',
        };
      }
    }

    const model = this.models[mapping.exerciseKey];
    if (!model) {
      return {
        success: false,
        exerciseKey: mapping.exerciseKey,
        appExerciseId: mapping.appExerciseId,
        paperExerciseCode: mapping.paperAnnotation.paperExerciseCode,
        correctnessProbability: null,
        correctnessPercent: null,
        prediction: null,
        threshold: REHAB246_MODEL_CONFIG.CLASSIFICATION_THRESHOLD,
        validFrameCount: 0,
        featureDim: REHAB246_MODEL_CONFIG.TABULAR_SUMMARY_DIM,
        latencyMs: Date.now() - startMs,
        modelVersion: REHAB246_MODEL_CONFIG.MODEL_VERSION,
        errorCode: 'MODEL_LOAD_ERROR',
        errorMessage: `Model weights not loaded for '${mapping.exerciseKey}'.`,
      };
    }

    const expectedLen =
      REHAB246_MODEL_CONFIG.SEQUENCE_LENGTH *
      REHAB246_MODEL_CONFIG.NUM_JOINTS *
      REHAB246_MODEL_CONFIG.CHANNELS_PER_JOINT;

    if (
      !(params.poseSeqFlat instanceof Float32Array) ||
      params.poseSeqFlat.length !== expectedLen ||
      params.validMask.length !== REHAB246_MODEL_CONFIG.SEQUENCE_LENGTH
    ) {
      return {
        success: false,
        exerciseKey: mapping.exerciseKey,
        appExerciseId: mapping.appExerciseId,
        paperExerciseCode: mapping.paperAnnotation.paperExerciseCode,
        correctnessProbability: null,
        correctnessPercent: null,
        prediction: null,
        threshold: model.threshold,
        validFrameCount: 0,
        featureDim: model.feature_dim,
        latencyMs: Date.now() - startMs,
        modelVersion: REHAB246_MODEL_CONFIG.MODEL_VERSION,
        errorCode: 'INVALID_INPUT_SHAPE',
        errorMessage: `Expected poseSeqFlat length ${expectedLen} (144x68) and validMask length 144.`,
      };
    }

    for (let i = 0; i < params.poseSeqFlat.length; i++) {
      if (!Number.isFinite(params.poseSeqFlat[i])) {
        return {
          success: false,
          exerciseKey: mapping.exerciseKey,
          appExerciseId: mapping.appExerciseId,
          paperExerciseCode: mapping.paperAnnotation.paperExerciseCode,
          correctnessProbability: null,
          correctnessPercent: null,
          prediction: null,
          threshold: model.threshold,
          validFrameCount: 0,
          featureDim: model.feature_dim,
          latencyMs: Date.now() - startMs,
          modelVersion: REHAB246_MODEL_CONFIG.MODEL_VERSION,
          errorCode: 'INVALID_INPUT_DATA',
          errorMessage: `Non-finite pose value at flat index ${i}.`,
        };
      }
    }

    const validFrameCount = params.validMask.reduce((acc, v) => acc + (v ? 1 : 0), 0);
    if (validFrameCount === 0) {
      return {
        success: false,
        exerciseKey: mapping.exerciseKey,
        appExerciseId: mapping.appExerciseId,
        paperExerciseCode: mapping.paperAnnotation.paperExerciseCode,
        correctnessProbability: null,
        correctnessPercent: null,
        prediction: null,
        threshold: model.threshold,
        validFrameCount: 0,
        featureDim: model.feature_dim,
        latencyMs: Date.now() - startMs,
        modelVersion: REHAB246_MODEL_CONFIG.MODEL_VERSION,
        errorCode: 'INSUFFICIENT_FRAMES',
        errorMessage: 'At least 1 valid pose frame is required for REHAB24-6 inference.',
      };
    }

    const biomechSeq = extractBiomechSequence(params.poseSeqFlat, params.validMask);
    const feat = extractTabularKinematicSummary(biomechSeq, params.validMask);

    // StandardScaler + LogisticRegression exact dot product
    let z = model.bias;
    for (let k = 0; k < model.feature_dim; k++) {
      const scale = model.scaler_scale[k];
      if (scale === 0 || !Number.isFinite(scale)) {
        continue;
      }
      const normVal = (feat[k] - model.scaler_mean[k]) / scale;
      z += normVal * model.weights[k];
    }

    // Numerically stable sigmoid
    const prob =
      z >= 0
        ? 1.0 / (1.0 + Math.exp(-z))
        : Math.exp(z) / (1.0 + Math.exp(z));
    const latencyMs = Date.now() - startMs;

    if (!Number.isFinite(prob)) {
      return {
        success: false,
        exerciseKey: mapping.exerciseKey,
        appExerciseId: mapping.appExerciseId,
        paperExerciseCode: mapping.paperAnnotation.paperExerciseCode,
        correctnessProbability: null,
        correctnessPercent: null,
        prediction: null,
        threshold: model.threshold,
        validFrameCount,
        featureDim: model.feature_dim,
        latencyMs,
        modelVersion: REHAB246_MODEL_CONFIG.MODEL_VERSION,
        errorCode: 'INVALID_OUTPUT',
        errorMessage: 'REHAB24-6 model produced a non-finite probability.',
      };
    }

    return {
      success: true,
      exerciseKey: mapping.exerciseKey,
      appExerciseId: mapping.appExerciseId,
      paperExerciseCode: mapping.paperAnnotation.paperExerciseCode,
      correctnessProbability: prob,
      correctnessPercent: Number((prob * 100).toFixed(1)),
      prediction: prob >= model.threshold ? 'correct' : 'incorrect',
      threshold: model.threshold,
      validFrameCount,
      featureDim: model.feature_dim,
      latencyMs,
      modelVersion: REHAB246_MODEL_CONFIG.MODEL_VERSION,
    };
  }

  /**
   * High-level entry point for live/segmented RehabIQ `NormalizedPoseFrame[]` arrays
   * keyed by `FIXED_12_EXERCISES` `appExerciseId` (6 = Leg Abduction, 7 = Squat, 9 = Forward Lunge).
   */
  public predictForAppExerciseFrames(params: {
    appExerciseId: number;
    frames: readonly NormalizedPoseFrame[];
    minValidFrames?: number;
    alreadyHipCentered?: boolean;
  }): Rehab246PredictionResult {
    const mapping = getRehab246ExerciseByAppId(params.appExerciseId);
    if (!mapping) {
      return {
        success: false,
        exerciseKey: 'unsupported',
        appExerciseId: params.appExerciseId,
        paperExerciseCode: null,
        correctnessProbability: null,
        correctnessPercent: null,
        prediction: null,
        threshold: REHAB246_MODEL_CONFIG.CLASSIFICATION_THRESHOLD,
        validFrameCount: 0,
        featureDim: REHAB246_MODEL_CONFIG.TABULAR_SUMMARY_DIM,
        latencyMs: null,
        modelVersion: REHAB246_MODEL_CONFIG.MODEL_VERSION,
        errorCode: 'UNSUPPORTED_EXERCISE',
        errorMessage: `Exercise ID ${params.appExerciseId} is not supported by the 3-exercise REHAB24-6 model.`,
      };
    }

    const minFrames =
      params.minValidFrames ?? REHAB246_MODEL_CONFIG.MIN_VALID_FRAMES_FOR_INFERENCE;
    if (!Array.isArray(params.frames) || params.frames.length < minFrames) {
      return {
        success: false,
        exerciseKey: mapping.exerciseKey,
        appExerciseId: mapping.appExerciseId,
        paperExerciseCode: mapping.paperAnnotation.paperExerciseCode,
        correctnessProbability: null,
        correctnessPercent: null,
        prediction: null,
        threshold: REHAB246_MODEL_CONFIG.CLASSIFICATION_THRESHOLD,
        validFrameCount: Array.isArray(params.frames) ? params.frames.length : 0,
        featureDim: REHAB246_MODEL_CONFIG.TABULAR_SUMMARY_DIM,
        latencyMs: null,
        modelVersion: REHAB246_MODEL_CONFIG.MODEL_VERSION,
        errorCode: 'INSUFFICIENT_FRAMES',
        errorMessage: `Need at least ${minFrames} valid frames for REHAB24-6 inference (received ${Array.isArray(params.frames) ? params.frames.length : 0}).`,
      };
    }

    try {
      const prepared = prepareRehab246SequenceFromFrames(params.frames, {
        alreadyHipCentered: params.alreadyHipCentered,
      });
      return this.predictFromPreNormalizedSequence({
        exerciseKey: mapping.exerciseKey,
        poseSeqFlat: prepared.poseSeqFlat,
        validMask: prepared.validMask,
      });
    } catch (err) {
      return {
        success: false,
        exerciseKey: mapping.exerciseKey,
        appExerciseId: mapping.appExerciseId,
        paperExerciseCode: mapping.paperAnnotation.paperExerciseCode,
        correctnessProbability: null,
        correctnessPercent: null,
        prediction: null,
        threshold: REHAB246_MODEL_CONFIG.CLASSIFICATION_THRESHOLD,
        validFrameCount: params.frames.length,
        featureDim: REHAB246_MODEL_CONFIG.TABULAR_SUMMARY_DIM,
        latencyMs: null,
        modelVersion: REHAB246_MODEL_CONFIG.MODEL_VERSION,
        errorCode: 'INVALID_INPUT_DATA',
        errorMessage:
          err instanceof Error
            ? err.message
            : 'Failed to prepare REHAB24-6 pose sequence.',
      };
    }
  }
}

export const rehab246InferenceService = new Rehab246InferenceService();
