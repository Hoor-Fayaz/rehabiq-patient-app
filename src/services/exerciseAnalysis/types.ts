import {
  ExerciseProtocol,
  ProtocolMeasurementKey,
} from '../../data/exerciseProtocols/types';
import { Joint17Name, NormalizedPoseFrame } from '../../types';

export type AnalysisTrackingStatus =
  | 'sufficient'
  | 'insufficient_landmarks'
  | 'low_confidence';

export type AnalysisMovementPhase =
  | 'READY'
  | 'RAISING'
  | 'HOLD'
  | 'LOWERING'
  | 'FLEXING'
  | 'RETURNING'
  | 'CIRCLING'
  | 'ROTATING_OUT'
  | 'ROTATING_IN'
  | 'UNKNOWN';

export interface MovementAnalysisContext {
  protocol: ExerciseProtocol;
  recentFrames?: NormalizedPoseFrame[];
  previousResult?: MovementAnalysisResult | null;
}

export interface MovementAnalysisResult {
  exerciseId: number;
  onnxExerciseId: 0 | 1 | 2 | 3 | 4;
  protocolVersion: string;
  timestampMs: number;
  trackingStatus: AnalysisTrackingStatus;
  isReliable: boolean;
  averageConfidence: number;
  missingJoints: Joint17Name[];
  lowConfidenceJoints: Joint17Name[];
  movementPhase: AnalysisMovementPhase;
  activeSide: 'left' | 'right' | 'bilateral' | 'axial';
  primaryAngleDeg: number | null;
  rangeOfMotionDeg: number | null;
  angularVelocityDegPerSec: number | null;
  /** Smoothness score in [0, 1] (1 = smooth, lower = jerky velocity fluctuations). Null when insufficient history. */
  movementSmoothness: number | null;
  trunkInclinationDeg: number | null;
  leftRightAsymmetryDeg: number | null;
  /** Keyed measurements consumed by therapist-approved protocol rules. */
  measurements: Partial<Record<ProtocolMeasurementKey, number>>;
  compensationIndicators: Record<string, number | boolean | string>;
  notes: string[];
}
