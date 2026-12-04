import { NormalizedPoseFrame } from '../../types';
import { MobiPhysioExerciseKey } from './mobiphysioModelConfig';
import {
  getMobiPhysioV2ExerciseByAppId,
  MOBIPHYSIO_V2_MODEL_CONFIG,
  MobiPhysioEaaqItemKey,
  MobiPhysioPaperExerciseCode,
} from './mobiphysioV2ModelConfig';
import {
  buildDomainAndManifoldVector,
  ExpertManifoldParams,
  extractMobiPhysioV2TabularFeatures,
  packLiveFramesForMobiPhysioV2,
} from './mobiphysioV2Biomechanics';

export interface MobiPhysioV2ClassifierArtifact {
  version: string;
  exercise: MobiPhysioExerciseKey;
  exercise_code: MobiPhysioPaperExerciseCode;
  paper_name: string;
  app_exercise_id: number;
  classification_cutoff_eaaq: number;
  threshold: number;
  base_feature_dim: number;
  domain_feature_indices: number[];
  input_dim: number;
  expert_manifold: ExpertManifoldParams | null;
  scaler_mean: number[];
  scaler_scale: number[];
  model_type: 'StandardScaler+LogisticRegression' | 'StandardScaler+RBF_SVC';
  weights?: number[];
  bias?: number;
  gamma?: number;
  intercept?: number;
  dual_coef?: number[];
  support_vectors?: number[][];
  platt_a?: number;
  platt_b?: number;
}

export interface MobiPhysioV2RegressorArtifact {
  version: string;
  exercise: MobiPhysioExerciseKey;
  exercise_code: MobiPhysioPaperExerciseCode;
  app_exercise_id: number;
  score_scale: string;
  base_feature_dim: number;
  domain_feature_indices: number[];
  selected_feature_indices: number[] | null;
  input_dim: number;
  expert_manifold: ExpertManifoldParams | null;
  scaler_mean: number[];
  scaler_scale: number[];
  model_type: 'StandardScaler+Ridge' | 'StandardScaler+RBF_SVR';
  weights?: number[];
  bias?: number;
  gamma?: number;
  intercept?: number;
  dual_coef?: number[];
  support_vectors?: number[][];
}

export interface MobiPhysioV2Eaaq7Artifact {
  version: string;
  exercise: MobiPhysioExerciseKey;
  exercise_code: MobiPhysioPaperExerciseCode;
  domain_feature_indices: number[];
  expert_manifold: ExpertManifoldParams | null;
  scaler_mean: number[];
  scaler_scale: number[];
  item_heads: Record<
    MobiPhysioEaaqItemKey,
    {
      constant: number | null;
      weights: number[] | null;
      bias: number;
    }
  >;
}

export interface MobiPhysioV2PredictionResult {
  success: boolean;
  appExerciseId: number;
  exerciseKey: MobiPhysioExerciseKey | 'unsupported';
  paperExerciseCode: MobiPhysioPaperExerciseCode | null;
  /** Unified Correct / Incorrect form classification (matching REHAB24-6) */
  prediction: 'correct' | 'incorrect' | null;
  correctnessProbability: number | null;
  correctnessPercent: number | null;
  classificationCutoffEaaq: number | null;
  /** Companion continuous MobiPhysio EAAQ 0-100 score */
  predictedEaaqScore: number | null;
  /** 7-item MobiPhysio EAAQ breakdown (PF1-PF4, CF1-CF3 in [0, 1]) */
  eaaqSubscores: Record<MobiPhysioEaaqItemKey, number> | null;
  primaryFactorsAvgPct: number | null;
  controlFactorsAvgPct: number | null;
  validFrameCount: number;
  latencyMs: number | null;
  modelVersion: string;
  errorMessage?: string;
}

interface LoadedExerciseBundle {
  classifier: MobiPhysioV2ClassifierArtifact;
  regressor: MobiPhysioV2RegressorArtifact;
  eaaq7: MobiPhysioV2Eaaq7Artifact;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function evalClassifierFromFeatures(
  raw486: Float32Array,
  clf: MobiPhysioV2ClassifierArtifact,
): number {
  const xIn = buildDomainAndManifoldVector(
    raw486,
    clf.domain_feature_indices,
    clf.expert_manifold,
  );
  const D = xIn.length;
  const xs = new Float64Array(D);
  for (let i = 0; i < D; i++) {
    const sc = clf.scaler_scale[i] || 1;
    xs[i] = (xIn[i] - clf.scaler_mean[i]) / sc;
  }

  if (clf.model_type === 'StandardScaler+LogisticRegression') {
    const w = clf.weights ?? [];
    let z = clf.bias ?? 0;
    for (let i = 0; i < D; i++) z += xs[i] * w[i];
    return 1.0 / (1.0 + Math.exp(-clamp(z, -60, 60)));
  }

  // StandardScaler+RBF_SVC with exact Platt sigmoid calibration
  const sv = clf.support_vectors ?? [];
  const dc = clf.dual_coef ?? [];
  const gamma = clf.gamma ?? 1 / D;
  let dec = clf.intercept ?? 0;
  for (let s = 0; s < sv.length; s++) {
    const row = sv[s];
    let sqDist = 0;
    for (let i = 0; i < D; i++) {
      const diff = xs[i] - row[i];
      sqDist += diff * diff;
    }
    dec += Math.exp(-gamma * sqDist) * dc[s];
  }
  const plattZ = (clf.platt_a ?? 1) * dec + (clf.platt_b ?? 0);
  return 1.0 / (1.0 + Math.exp(-clamp(plattZ, -60, 60)));
}

function evalRegressorFromFeatures(
  raw486: Float32Array,
  reg: MobiPhysioV2RegressorArtifact,
): number {
  const xIn = buildDomainAndManifoldVector(
    raw486,
    reg.domain_feature_indices,
    reg.expert_manifold,
  );
  const D = xIn.length;
  const xsFull = new Float64Array(D);
  for (let i = 0; i < D; i++) {
    const sc = reg.scaler_scale[i] || 1;
    xsFull[i] = (xIn[i] - reg.scaler_mean[i]) / sc;
  }

  let xs: Float64Array;
  if (reg.selected_feature_indices && reg.selected_feature_indices.length > 0) {
    xs = new Float64Array(reg.selected_feature_indices.length);
    for (let i = 0; i < reg.selected_feature_indices.length; i++) {
      xs[i] = xsFull[reg.selected_feature_indices[i]];
    }
  } else {
    xs = xsFull;
  }

  if (reg.model_type === 'StandardScaler+Ridge') {
    const w = reg.weights ?? [];
    let y = reg.bias ?? 0;
    for (let i = 0; i < xs.length; i++) y += xs[i] * w[i];
    return y;
  }

  const sv = reg.support_vectors ?? [];
  const dc = reg.dual_coef ?? [];
  const gamma = reg.gamma ?? 1 / xs.length;
  let y = reg.intercept ?? 0;
  for (let s = 0; s < sv.length; s++) {
    const row = sv[s];
    let sqDist = 0;
    for (let i = 0; i < xs.length; i++) {
      const diff = xs[i] - row[i];
      sqDist += diff * diff;
    }
    y += Math.exp(-gamma * sqDist) * dc[s];
  }
  return y;
}

function evalEaaq7FromFeatures(
  raw486: Float32Array,
  eaaq7: MobiPhysioV2Eaaq7Artifact,
): Record<MobiPhysioEaaqItemKey, number> {
  const xIn = buildDomainAndManifoldVector(
    raw486,
    eaaq7.domain_feature_indices,
    eaaq7.expert_manifold,
  );
  const D = xIn.length;
  const xs = new Float64Array(D);
  for (let i = 0; i < D; i++) {
    const sc = eaaq7.scaler_scale[i] || 1;
    xs[i] = (xIn[i] - eaaq7.scaler_mean[i]) / sc;
  }

  const keys: MobiPhysioEaaqItemKey[] = [
    'PF1',
    'PF2',
    'PF3',
    'PF4',
    'CF1',
    'CF2',
    'CF3',
  ];
  const out = {} as Record<MobiPhysioEaaqItemKey, number>;
  for (const k of keys) {
    const head = eaaq7.item_heads[k];
    let val: number;
    if (head.constant !== null && head.constant !== undefined) {
      val = head.constant;
    } else {
      const w = head.weights ?? [];
      val = head.bias;
      for (let i = 0; i < D; i++) val += xs[i] * w[i];
    }
    out[k] = Number(clamp(val, 0, 1).toFixed(3));
  }
  return out;
}

/**
 * Zero-dependency on-device inference engine for RehabIQ MobiPhysio v2 models
 * (E01 Shoulder Abduction, E03 Shoulder External Rotation, E05 Shoulder Circumduction,
 *  E07 Hip Flexion, E08 Lumbar Flexion).
 */
export class MobiPhysioV2InferenceService {
  private bundles: Partial<Record<MobiPhysioExerciseKey, LoadedExerciseBundle>> = {};
  private initialized: boolean = false;
  private lastError: string | null = null;

  public isInitialized(): boolean {
    return this.initialized;
  }

  public getLastError(): string | null {
    return this.lastError;
  }

  public initialize(): { success: boolean; errorMessage?: string } {
    if (this.initialized) {
      return { success: true };
    }
    try {
      this.bundles = {
        Hip_Flexion: {
          classifier: require('../../assets/models/mobiphysio_v2/Hip_Flexion_biomech_classifier.json'),
          regressor: require('../../assets/models/mobiphysio_v2/Hip_Flexion_eaaq_regressor.json'),
          eaaq7: require('../../assets/models/mobiphysio_v2/Hip_Flexion_eaaq_7item_ridge.json'),
        },
        Lumbar_Flexion: {
          classifier: require('../../assets/models/mobiphysio_v2/Lumbar_Flexion_biomech_classifier.json'),
          regressor: require('../../assets/models/mobiphysio_v2/Lumbar_Flexion_eaaq_regressor.json'),
          eaaq7: require('../../assets/models/mobiphysio_v2/Lumbar_Flexion_eaaq_7item_ridge.json'),
        },
        Shoulder_Abduction: {
          classifier: require('../../assets/models/mobiphysio_v2/Shoulder_Abduction_biomech_classifier.json'),
          regressor: require('../../assets/models/mobiphysio_v2/Shoulder_Abduction_eaaq_regressor.json'),
          eaaq7: require('../../assets/models/mobiphysio_v2/Shoulder_Abduction_eaaq_7item_ridge.json'),
        },
        Shoulder_Circumduction: {
          classifier: require('../../assets/models/mobiphysio_v2/Shoulder_Circumduction_biomech_classifier.json'),
          regressor: require('../../assets/models/mobiphysio_v2/Shoulder_Circumduction_eaaq_regressor.json'),
          eaaq7: require('../../assets/models/mobiphysio_v2/Shoulder_Circumduction_eaaq_7item_ridge.json'),
        },
        Shoulder_External_Rotation: {
          classifier: require('../../assets/models/mobiphysio_v2/Shoulder_External_Rotation_biomech_classifier.json'),
          regressor: require('../../assets/models/mobiphysio_v2/Shoulder_External_Rotation_eaaq_regressor.json'),
          eaaq7: require('../../assets/models/mobiphysio_v2/Shoulder_External_Rotation_eaaq_7item_ridge.json'),
        },
      };
      this.initialized = true;
      this.lastError = null;
      return { success: true };
    } catch (err) {
      const msg =
        err instanceof Error
          ? `Failed to load MobiPhysio v2 mobile JSON models: ${err.message}`
          : 'Failed to load MobiPhysio v2 mobile JSON models.';
      this.lastError = msg;
      this.initialized = false;
      return { success: false, errorMessage: msg };
    }
  }

  /**
   * Direct inference on a pre-normalized (T, 17, 4) flat pose sequence + timestampsMs
   * (used for bit-exact Python-vs-TypeScript parity testing and offline verification).
   */
  public predictPreNormalizedSequence(params: {
    appExerciseId: number;
    poseFlat: Float32Array;
    T: number;
    timestampsMs: ArrayLike<number>;
    validRatio?: number;
  }): MobiPhysioV2PredictionResult {
    const startMs = Date.now();
    const mapping = getMobiPhysioV2ExerciseByAppId(params.appExerciseId);
    if (!mapping) {
      return {
        success: false,
        appExerciseId: params.appExerciseId,
        exerciseKey: 'unsupported',
        paperExerciseCode: null,
        prediction: null,
        correctnessProbability: null,
        correctnessPercent: null,
        classificationCutoffEaaq: null,
        predictedEaaqScore: null,
        eaaqSubscores: null,
        primaryFactorsAvgPct: null,
        controlFactorsAvgPct: null,
        validFrameCount: 0,
        latencyMs: null,
        modelVersion: MOBIPHYSIO_V2_MODEL_CONFIG.MODEL_VERSION,
        errorMessage: `Exercise ID ${params.appExerciseId} is not one of the 5 MobiPhysio v2 exercises.`,
      };
    }

    if (!this.initialized) {
      const initRes = this.initialize();
      if (!initRes.success) {
        return {
          success: false,
          appExerciseId: params.appExerciseId,
          exerciseKey: mapping.exerciseKey,
          paperExerciseCode: mapping.paperExerciseCode,
          prediction: null,
          correctnessProbability: null,
          correctnessPercent: null,
          classificationCutoffEaaq: mapping.classificationCutoffEaaq,
          predictedEaaqScore: null,
          eaaqSubscores: null,
          primaryFactorsAvgPct: null,
          controlFactorsAvgPct: null,
          validFrameCount: 0,
          latencyMs: null,
          modelVersion: MOBIPHYSIO_V2_MODEL_CONFIG.MODEL_VERSION,
          errorMessage: initRes.errorMessage,
        };
      }
    }

    const bundle = this.bundles[mapping.exerciseKey];
    if (!bundle) {
      return {
        success: false,
        appExerciseId: params.appExerciseId,
        exerciseKey: mapping.exerciseKey,
        paperExerciseCode: mapping.paperExerciseCode,
        prediction: null,
        correctnessProbability: null,
        correctnessPercent: null,
        classificationCutoffEaaq: mapping.classificationCutoffEaaq,
        predictedEaaqScore: null,
        eaaqSubscores: null,
        primaryFactorsAvgPct: null,
        controlFactorsAvgPct: null,
        validFrameCount: 0,
        latencyMs: null,
        modelVersion: MOBIPHYSIO_V2_MODEL_CONFIG.MODEL_VERSION,
        errorMessage: `Missing loaded model bundle for ${mapping.exerciseKey}.`,
      };
    }

    try {
      const raw486 = extractMobiPhysioV2TabularFeatures(
        params.poseFlat,
        params.T,
        params.timestampsMs,
        mapping.exerciseKey,
        params.validRatio ?? 1.0,
      );
      const prob = evalClassifierFromFeatures(raw486, bundle.classifier);
      const rawScore = evalRegressorFromFeatures(raw486, bundle.regressor);
      const score = Number(clamp(rawScore, 0, 100).toFixed(2));
      const subscores = evalEaaq7FromFeatures(raw486, bundle.eaaq7);
      const pfAvg = Math.round(
        ((subscores.PF1 + subscores.PF2 + subscores.PF3 + subscores.PF4) / 4) * 100,
      );
      const cfAvg = Math.round(
        ((subscores.CF1 + subscores.CF2 + subscores.CF3) / 3) * 100,
      );
      const prediction: 'correct' | 'incorrect' =
        prob >= bundle.classifier.threshold ? 'correct' : 'incorrect';

      return {
        success: true,
        appExerciseId: params.appExerciseId,
        exerciseKey: mapping.exerciseKey,
        paperExerciseCode: mapping.paperExerciseCode,
        prediction,
        correctnessProbability: Number(prob.toFixed(6)),
        correctnessPercent: Number((prob * 100).toFixed(1)),
        classificationCutoffEaaq: bundle.classifier.classification_cutoff_eaaq,
        predictedEaaqScore: score,
        eaaqSubscores: subscores,
        primaryFactorsAvgPct: pfAvg,
        controlFactorsAvgPct: cfAvg,
        validFrameCount: params.T,
        latencyMs: Math.max(1, Date.now() - startMs),
        modelVersion: MOBIPHYSIO_V2_MODEL_CONFIG.MODEL_VERSION,
      };
    } catch (err) {
      return {
        success: false,
        appExerciseId: params.appExerciseId,
        exerciseKey: mapping.exerciseKey,
        paperExerciseCode: mapping.paperExerciseCode,
        prediction: null,
        correctnessProbability: null,
        correctnessPercent: null,
        classificationCutoffEaaq: mapping.classificationCutoffEaaq,
        predictedEaaqScore: null,
        eaaqSubscores: null,
        primaryFactorsAvgPct: null,
        controlFactorsAvgPct: null,
        validFrameCount: params.T,
        latencyMs: Date.now() - startMs,
        modelVersion: MOBIPHYSIO_V2_MODEL_CONFIG.MODEL_VERSION,
        errorMessage:
          err instanceof Error
            ? err.message
            : 'MobiPhysio v2 inference failed.',
      };
    }
  }

  /**
   * Runs MobiPhysio v2 biomechanical classification & EAAQ scoring directly on live
   * NormalizedPoseFrame arrays from the camera stream (pure 2D, true timestamps).
   */
  public predictForAppExerciseFrames(params: {
    appExerciseId: number;
    frames: NormalizedPoseFrame[];
    minValidFrames?: number;
  }): MobiPhysioV2PredictionResult {
    const minNeeded =
      params.minValidFrames ?? MOBIPHYSIO_V2_MODEL_CONFIG.MIN_VALID_FRAMES_FOR_INFERENCE;
    const mapping = getMobiPhysioV2ExerciseByAppId(params.appExerciseId);
    if (!mapping) {
      return this.predictPreNormalizedSequence({
        appExerciseId: params.appExerciseId,
        poseFlat: new Float32Array(0),
        T: 0,
        timestampsMs: [],
      });
    }

    if (!params.frames || params.frames.length < minNeeded) {
      return {
        success: false,
        appExerciseId: params.appExerciseId,
        exerciseKey: mapping.exerciseKey,
        paperExerciseCode: mapping.paperExerciseCode,
        prediction: null,
        correctnessProbability: null,
        correctnessPercent: null,
        classificationCutoffEaaq: mapping.classificationCutoffEaaq,
        predictedEaaqScore: null,
        eaaqSubscores: null,
        primaryFactorsAvgPct: null,
        controlFactorsAvgPct: null,
        validFrameCount: params.frames?.length ?? 0,
        latencyMs: null,
        modelVersion: MOBIPHYSIO_V2_MODEL_CONFIG.MODEL_VERSION,
        errorMessage: `Insufficient frames (${params.frames?.length ?? 0}/${minNeeded}) for MobiPhysio v2 inference.`,
      };
    }

    const packed = packLiveFramesForMobiPhysioV2(params.frames);
    return this.predictPreNormalizedSequence({
      appExerciseId: params.appExerciseId,
      poseFlat: packed.poseFlat,
      T: packed.T,
      timestampsMs: packed.timestampsMs,
      validRatio: packed.validRatio,
    });
  }
}

export const mobiphysioV2InferenceService = new MobiPhysioV2InferenceService();
