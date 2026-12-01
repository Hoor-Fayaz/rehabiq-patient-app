import { Joint17Name } from '../../types';

export type MobiPhysioExerciseKey =
  | 'Hip_Flexion'
  | 'Lumbar_Flexion'
  | 'Shoulder_Abduction'
  | 'Shoulder_Circumduction'
  | 'Shoulder_External_Rotation';

export interface MobiPhysioExerciseMapping {
  /** Exact integer exercise_id expected by rehabiq_mobiphysio_quality_v1.onnx (0..4) */
  onnxExerciseId: 0 | 1 | 2 | 3 | 4;
  /** Canonical MobiPhysio dataset key */
  exerciseKey: MobiPhysioExerciseKey;
  /** Corresponding exercise_id in FIXED_12_EXERCISES */
  appExerciseId: number;
  /** Human-readable English display name */
  displayName: string;
}

/**
 * Authoritative configuration for the RehabIQ MobiPhysio Quality Regressor ONNX artifact.
 * Derived directly from model/onnx/model_metadata.json and model/onnx/onnx_parity_report.json.
 *
 * IMPORTANT:
 * - Pose flattening ([B, 144, 17, 4] -> [B, 144, 68]) is performed inside the ONNX graph.
 * - Score denormalization to the 0-100 original scale is performed inside the ONNX graph.
 * - Feature-wise Z-score normalization MUST NOT be applied.
 * - Model outputs MUST NOT be clamped in the inference service.
 */
export const MOBIPHYSIO_QUALITY_MODEL_CONFIG = {
  MODEL_NAME: 'RehabIQ MobiPhysio Quality Regressor',
  MODEL_VERSION: '1.0.0',
  MODEL_TYPE: 'LSTM regression',
  DATASET: 'MobiPhysio',
  ONNX_FILENAME: 'rehabiq_mobiphysio_quality_v1.onnx',
  ONNX_BASENAME: 'rehabiq_mobiphysio_quality_v1',
  METADATA_FILENAME: 'model_metadata.json',
  PARITY_REPORT_FILENAME: 'onnx_parity_report.json',
  EXPECTED_SIZE_BYTES: 1001076,
  EXPECTED_SHA256:
    '68359d74bd4c9eca2c04f6ec96ac33944d460c2eb7ba02f53aa22f790b7d404f',
  ONNX_OPSET: 17,

  // Tensor specification
  BATCH_SIZE: 1,
  SEQUENCE_LENGTH: 144,
  NUM_JOINTS: 17,
  CHANNELS_PER_JOINT: 4,
  CHANNELS: ['x', 'y', 'z', 'confidence'] as const,
  TOTAL_POSE_ELEMENTS: 1 * 144 * 17 * 4, // 9792

  // Exact ONNX graph tensor names
  INPUT_POSE_NAME: 'pose_sequence',
  INPUT_EXERCISE_ID_NAME: 'exercise_id',
  OUTPUT_SCORE_NAME: 'predicted_quality_score',

  // Exact single-sample tensor shapes
  INPUT_POSE_SHAPE: [1, 144, 17, 4] as readonly [number, number, number, number],
  INPUT_EXERCISE_ID_SHAPE: [1] as readonly [number],
  OUTPUT_SCORE_SHAPE: [1] as readonly [number],

  // Metadata parity & scale info (for diagnostics only; never re-applied in JS)
  SCORE_MEAN: 84.13540649414062,
  SCORE_STD: 14.371061325073242,
  FEATUREWISE_NORMALIZATION: false,
  OUTPUT_CLAMPING: false,
  CLINICAL_CERTIFICATION: false,
  VERIFIED_MAX_PARITY_DIFF: 7.62939453125e-6,
  RECOMMENDED_PROVIDER: 'cpu' as const,
} as const;

/**
 * Exact 17-joint COCO/MobiPhysio ordering required by the ONNX model.
 * Must match indices 0..16 in the [1, 144, 17, 4] input tensor.
 */
export const MOBIPHYSIO_17_JOINT_ORDER: readonly Joint17Name[] = [
  'nose', // 0
  'left_eye', // 1
  'right_eye', // 2
  'left_ear', // 3
  'right_ear', // 4
  'left_shoulder', // 5
  'right_shoulder', // 6
  'left_elbow', // 7
  'right_elbow', // 8
  'left_wrist', // 9
  'right_wrist', // 10
  'left_hip', // 11
  'right_hip', // 12
  'left_knee', // 13
  'right_knee', // 14
  'left_ankle', // 15
  'right_ankle', // 16
] as const;

/**
 * Exact five supported exercises indexed by ONNX exercise_id (0..4).
 *
 * Hip Flexion = 0
 * Lumbar Flexion = 1
 * Shoulder Abduction = 2
 * Shoulder Circumduction = 3
 * Shoulder External Rotation = 4
 */
export const MOBIPHYSIO_EXERCISES_BY_ONNX_ID: Readonly<
  Record<number, MobiPhysioExerciseMapping>
> = {
  0: {
    onnxExerciseId: 0,
    exerciseKey: 'Hip_Flexion',
    appExerciseId: 5,
    displayName: 'Hip Flexion',
  },
  1: {
    onnxExerciseId: 1,
    exerciseKey: 'Lumbar_Flexion',
    appExerciseId: 10,
    displayName: 'Lumbar Flexion',
  },
  2: {
    onnxExerciseId: 2,
    exerciseKey: 'Shoulder_Abduction',
    appExerciseId: 1,
    displayName: 'Shoulder Abduction',
  },
  3: {
    onnxExerciseId: 3,
    exerciseKey: 'Shoulder_Circumduction',
    appExerciseId: 3,
    displayName: 'Shoulder Circumduction',
  },
  4: {
    onnxExerciseId: 4,
    exerciseKey: 'Shoulder_External_Rotation',
    appExerciseId: 2,
    displayName: 'Shoulder External Rotation',
  },
};

/**
 * Exact mapping from RehabIQ FIXED_12_EXERCISES exercise_id to MobiPhysio ONNX exercise_id.
 * The remaining 7 RehabIQ exercises (IDs 4, 6, 7, 8, 9, 11, 12) are NOT supported by this model.
 */
export const MOBIPHYSIO_EXERCISES_BY_APP_ID: Readonly<
  Record<number, MobiPhysioExerciseMapping>
> = {
  5: MOBIPHYSIO_EXERCISES_BY_ONNX_ID[0], // Hip Flexion -> 0
  10: MOBIPHYSIO_EXERCISES_BY_ONNX_ID[1], // Lumbar Flexion -> 1
  1: MOBIPHYSIO_EXERCISES_BY_ONNX_ID[2], // Shoulder Abduction -> 2
  3: MOBIPHYSIO_EXERCISES_BY_ONNX_ID[3], // Shoulder Circumduction -> 3
  2: MOBIPHYSIO_EXERCISES_BY_ONNX_ID[4], // Shoulder External Rotation -> 4
};

/**
 * Strict lookup by RehabIQ application exercise_id (from FIXED_12_EXERCISES).
 * Returns null for the 7 unsupported exercises (including App ID 4 = Arm Raising).
 */
export function getMobiPhysioExerciseByAppId(
  appExerciseId: number,
): MobiPhysioExerciseMapping | null {
  if (!Number.isInteger(appExerciseId)) {
    return null;
  }
  return MOBIPHYSIO_EXERCISES_BY_APP_ID[appExerciseId] ?? null;
}

/**
 * Strict lookup by ONNX integer exercise_id (0..4).
 */
export function getMobiPhysioExerciseByOnnxId(
  onnxExerciseId: number,
): MobiPhysioExerciseMapping | null {
  if (!Number.isInteger(onnxExerciseId)) {
    return null;
  }
  return MOBIPHYSIO_EXERCISES_BY_ONNX_ID[onnxExerciseId] ?? null;
}

/**
 * Maps a RehabIQ application exercise_id to the exact ONNX integer exercise_id (0..4),
 * or null if the exercise is not one of the five supported MobiPhysio exercises.
 */
export function getMobiPhysioOnnxIdFromAppId(
  appExerciseId: number,
): 0 | 1 | 2 | 3 | 4 | null {
  const mapping = getMobiPhysioExerciseByAppId(appExerciseId);
  return mapping ? mapping.onnxExerciseId : null;
}

/**
 * Returns true if and only if the RehabIQ application exercise_id is supported
 * by the five-exercise MobiPhysio ONNX quality regression model.
 */
export function isExerciseSupportedByQualityModel(
  appExerciseId: number,
): boolean {
  return getMobiPhysioExerciseByAppId(appExerciseId) !== null;
}
