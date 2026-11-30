import { Joint17Name } from '../../types';
import {
  RehabIQModelExerciseMapping,
  SupportedExerciseKey,
} from './rehabIQInferenceTypes';

export const EXPERIMENT_3_CONFIG = {
  MODEL_NAME: 'RehabIQ_Experiment3_Reconstruction',
  ONNX_FILENAME: 'RehabIQ_Experiment3_Reconstruction.onnx',
  INFERENCE_CONFIG_FILENAME: 'RehabIQ_Inference_Config.json',
  PARITY_REPORT_FILENAME: 'ONNX_Parity_Report.json',

  // Architecture parameters
  INPUT_FEATURES: 68,
  SEQUENCE_LENGTH: 144,
  NUM_JOINTS: 17,
  FEATURES_PER_JOINT: 4,
  EXERCISE_EMBEDDING_DIM: 8,
  ENCODER_LAYERS: 2,
  ENCODER_HIDDEN_SIZE: 128,
  LATENT_DIM: 64,
  DECODER_LAYERS: 2,
  DECODER_HIDDEN_SIZE: 128,

  // Input & Output Tensor Names
  INPUT_POSE_NAME: 'pose_sequence',
  INPUT_EXERCISE_ID_NAME: 'exercise_id',
  OUTPUT_RECONSTRUCTION_NAME: 'reconstruction',

  // Expected Shapes
  EXPECTED_INPUT_SHAPE: [1, 144, 68] as [number, number, number],
  EXPECTED_EXERCISE_ID_SHAPE: [1] as [number],
  EXPECTED_OUTPUT_SHAPE: [1, 144, 68] as [number, number, number],
} as const;

/**
 * Standardized 17-joint ordering matching Section 5:
 * 0 nose, 1 left_eye, 2 right_eye, 3 left_ear, 4 right_ear,
 * 5 left_shoulder, 6 right_shoulder, 7 left_elbow, 8 right_elbow,
 * 9 left_wrist, 10 right_wrist, 11 left_hip, 12 right_hip,
 * 13 left_knee, 14 right_knee, 15 left_ankle, 16 right_ankle
 */
export const MODEL_17_JOINT_ORDER: Joint17Name[] = [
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
];

/**
 * Supported exercises and their exact ONNX integer IDs (Section 1 & 6).
 * Must match:
 * 0 = Hip_Flexion
 * 1 = Lumbar_Flexion
 * 2 = Shoulder_Abduction
 * 3 = Shoulder_Circumduction
 * 4 = Shoulder_External_Rotation
 */
export const SUPPORTED_EXERCISES_BY_ONNX_ID: Record<
  number,
  RehabIQModelExerciseMapping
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

export const SUPPORTED_EXERCISES_BY_APP_ID: Record<
  number,
  RehabIQModelExerciseMapping
> = {
  5: SUPPORTED_EXERCISES_BY_ONNX_ID[0],
  10: SUPPORTED_EXERCISES_BY_ONNX_ID[1],
  1: SUPPORTED_EXERCISES_BY_ONNX_ID[2],
  3: SUPPORTED_EXERCISES_BY_ONNX_ID[3],
  2: SUPPORTED_EXERCISES_BY_ONNX_ID[4],
};

export function getOnnxExerciseIdFromAppId(appExerciseId: number): number | null {
  const mapping = SUPPORTED_EXERCISES_BY_APP_ID[appExerciseId];
  return mapping ? mapping.onnxExerciseId : null;
}

export function isExerciseSupportedByExperiment3(appExerciseId: number): boolean {
  return appExerciseId in SUPPORTED_EXERCISES_BY_APP_ID;
}
