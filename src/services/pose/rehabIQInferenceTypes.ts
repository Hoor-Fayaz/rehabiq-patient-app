import { Joint17Name, NormalizedPoseFrame } from '../../types';

export type SupportedExerciseKey =
  | 'Hip_Flexion'
  | 'Lumbar_Flexion'
  | 'Shoulder_Abduction'
  | 'Shoulder_Circumduction'
  | 'Shoulder_External_Rotation';

export interface RehabIQModelExerciseMapping {
  onnxExerciseId: number;
  exerciseKey: SupportedExerciseKey;
  appExerciseId: number;
  displayName: string;
}

export interface PreparedPoseSequence {
  /** Flat Float32Array of shape [batch, 144, 68] */
  data: Float32Array;
  dims: [number, number, number];
  exerciseId: number;
  frameCount: number;
  hasMissingJoints: boolean;
  missingFrameCount: number;
}

export interface ReconstructionMetrics {
  overallMse: number;
  perJointMse: Record<Joint17Name, number>;
  maxJointError: {
    joint: Joint17Name;
    mse: number;
  };
  /**
   * Strictly labeled as experimental reconstruction error.
   * NEVER presented as a clinical diagnosis or medical accuracy score.
   */
  experimentalReconstructionError: number;
}

export interface RehabIQInferenceOutput {
  isModelLoaded: boolean;
  inferenceAvailable: boolean;
  exerciseKey: SupportedExerciseKey | 'unsupported';
  onnxExerciseId: number | null;
  /** Reconstructed sequence tensor data of shape [1, 144, 68] */
  reconstructedSequence?: Float32Array;
  reconstructionDims?: [number, number, number];
  metrics?: ReconstructionMetrics;
  latencyMs?: number;
  statusMessage: string;
}

export interface OnnxSessionStatus {
  isLoaded: boolean;
  modelPath: string | null;
  inputNames: string[];
  outputNames: string[];
  error?: string;
}
