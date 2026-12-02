import {
  REHAB246_EXERCISES_BY_KEY,
  REHAB246_MODEL_CONFIG,
  Rehab246ExerciseKey,
  Rehab246PaperExerciseCode,
} from './rehab246ModelConfig';
import {
  rehab246InferenceService,
  Rehab246InferenceService,
} from './rehab246InferenceService';

export interface Rehab246VerificationExerciseResult {
  exerciseKey: Rehab246ExerciseKey;
  paperExerciseCode: Rehab246PaperExerciseCode;
  appExerciseId: number;
  correctnessProbability: number | null;
  prediction: 'correct' | 'incorrect' | null;
  expectedProbability?: number;
  absDiff?: number;
  passedParity?: boolean;
  latencyMs: number | null;
  success: boolean;
  errorMessage?: string;
}

export interface Rehab246VerificationReport {
  timestamp: string;
  modelName: string;
  modelVersion: string;
  allFinite: boolean;
  allSucceeded: boolean;
  results: Rehab246VerificationExerciseResult[];
}

/**
 * Generates a deterministic, biomechanically realistic hip-centered COCO-17 sequence
 * of length 144 (with L valid frames) for on-device self-verification of REHAB24-6 models.
 */
export function buildDeterministicRehab246TestSequence(
  exerciseKey: Rehab246ExerciseKey,
  validLength: number = 75,
): { poseSeqFlat: Float32Array; validMask: boolean[] } {
  const T = REHAB246_MODEL_CONFIG.SEQUENCE_LENGTH;
  const flat = new Float32Array(T * 68);
  const mask: boolean[] = new Array(T).fill(false);

  // Standing hip-centered, torso-normalized COCO-17 skeleton (+y downward)
  const basePose: Array<[number, number, number]> = [
    [0.0, -1.25, 0.0], // 0 nose
    [0.04, -1.3, 0.0], // 1 left_eye
    [-0.04, -1.3, 0.0], // 2 right_eye
    [0.09, -1.26, 0.0], // 3 left_ear
    [-0.09, -1.26, 0.0], // 4 right_ear
    [0.24, -1.0, 0.0], // 5 left_shoulder
    [-0.24, -1.0, 0.0], // 6 right_shoulder
    [0.32, -0.52, 0.0], // 7 left_elbow
    [-0.32, -0.52, 0.0], // 8 right_elbow
    [0.34, -0.08, 0.0], // 9 left_wrist
    [-0.34, -0.08, 0.0], // 10 right_wrist
    [0.16, 0.0, 0.0], // 11 left_hip
    [-0.16, 0.0, 0.0], // 12 right_hip
    [0.18, 0.72, 0.0], // 13 left_knee
    [-0.18, 0.72, 0.0], // 14 right_knee
    [0.19, 1.42, 0.0], // 15 left_ankle
    [-0.19, 1.42, 0.0], // 16 right_ankle
  ];

  const L = Math.min(T, Math.max(10, validLength));
  for (let t = 0; t < L; t++) {
    mask[t] = true;
    const phase = Math.sin((Math.PI * t) / (L - 1)); // 0 -> 1 -> 0 smooth repetition
    const fb = t * 68;

    for (let j = 0; j < 17; j++) {
      let [x, y, z] = basePose[j];
      if (exerciseKey === 'Leg_Abduction') {
        // Ex4: sideway raising of straightened left leg to ~40 deg
        const rad = (40 * Math.PI * phase) / 180;
        if (j === 13) {
          x = 0.16 + 0.72 * Math.sin(rad);
          y = 0.72 * Math.cos(rad);
        } else if (j === 15) {
          x = 0.16 + 1.42 * Math.sin(rad);
          y = 1.42 * Math.cos(rad);
        }
      } else if (exerciseKey === 'Squat') {
        // Ex6: bilateral knee/hip flexion with upright trunk
        if (j === 13 || j === 14) {
          y = 0.72 - 0.32 * phase;
          z = -0.35 * phase;
        } else if (j === 15 || j === 16) {
          y = 1.42 - 0.52 * phase;
        } else if (j === 5 || j === 6) {
          z = -0.14 * phase;
        }
      } else if (exerciseKey === 'Forward_Lunge') {
        // Ex5: front knee ~90 deg, back knee lowered toward floor
        if (j === 13) {
          x = 0.24 + 0.12 * phase;
          y = 0.72 - 0.22 * phase;
          z = -0.45 * phase;
        } else if (j === 15) {
          x = 0.26 + 0.14 * phase;
          y = 1.42 - 0.35 * phase;
          z = -0.55 * phase;
        } else if (j === 14) {
          x = -0.22 - 0.08 * phase;
          y = 0.72 + 0.12 * phase;
          z = 0.42 * phase;
        } else if (j === 16) {
          x = -0.22 - 0.08 * phase;
          y = 1.42 - 0.18 * phase;
          z = 0.72 * phase;
        }
      }

      const jb = fb + j * 4;
      flat[jb] = x;
      flat[jb + 1] = y;
      flat[jb + 2] = z;
      flat[jb + 3] = 0.95;
    }
  }

  return { poseSeqFlat: flat, validMask: mask };
}

/**
 * Runs on-device verification across all 3 REHAB24-6 exercises (`Leg_Abduction`, `Squat`, `Forward_Lunge`).
 */
export function runRehab246OnDeviceVerification(options?: {
  service?: Rehab246InferenceService;
  referenceProbabilitiesByKey?: Partial<Record<Rehab246ExerciseKey, number>>;
  parityTolerance?: number;
}): Rehab246VerificationReport {
  const service = options?.service ?? rehab246InferenceService;
  const parityTolerance = options?.parityTolerance ?? 1e-4;
  const init = service.initialize();

  if (!init.success) {
    return {
      timestamp: new Date().toISOString(),
      modelName: REHAB246_MODEL_CONFIG.MODEL_NAME,
      modelVersion: REHAB246_MODEL_CONFIG.MODEL_VERSION,
      allFinite: false,
      allSucceeded: false,
      results: [],
    };
  }

  const keys: Rehab246ExerciseKey[] = ['Leg_Abduction', 'Squat', 'Forward_Lunge'];
  const results: Rehab246VerificationExerciseResult[] = [];
  let allSucceeded = true;
  let allFinite = true;

  for (const key of keys) {
    const mapping = REHAB246_EXERCISES_BY_KEY[key];
    const { poseSeqFlat, validMask } = buildDeterministicRehab246TestSequence(key);
    const pred = service.predictFromPreNormalizedSequence({
      exerciseKey: key,
      poseSeqFlat,
      validMask,
    });

    const isFiniteProb =
      pred.success &&
      pred.correctnessProbability !== null &&
      Number.isFinite(pred.correctnessProbability);
    if (!pred.success) allSucceeded = false;
    if (!isFiniteProb) allFinite = false;

    const expected = options?.referenceProbabilitiesByKey?.[key];
    const absDiff =
      expected !== undefined && pred.correctnessProbability !== null
        ? Math.abs(pred.correctnessProbability - expected)
        : undefined;

    results.push({
      exerciseKey: key,
      paperExerciseCode: mapping.paperAnnotation.paperExerciseCode,
      appExerciseId: mapping.appExerciseId,
      correctnessProbability: pred.correctnessProbability,
      prediction: pred.prediction,
      expectedProbability: expected,
      absDiff,
      passedParity:
        absDiff !== undefined ? absDiff <= parityTolerance : undefined,
      latencyMs: pred.latencyMs,
      success: pred.success,
      errorMessage: pred.errorMessage,
    });
  }

  return {
    timestamp: new Date().toISOString(),
    modelName: REHAB246_MODEL_CONFIG.MODEL_NAME,
    modelVersion: REHAB246_MODEL_CONFIG.MODEL_VERSION,
    allFinite,
    allSucceeded,
    results,
  };
}
