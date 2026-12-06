import {
  ExerciseProtocol,
  ProtocolMeasurementKey,
} from '../../data/exerciseProtocols/types';
import { Rehab246PaperExerciseCode } from '../ai/rehab246ModelConfig';
import { Joint17Name, NormalizedPoseFrame } from '../../types';

export interface LiveDisplayAngleMetric {
  key: string;
  labelEn: string;
  labelUr: string;
  shortLabelEn?: string;
  valueDeg: number;
  targetDeg?: number;
  targetMinDeg?: number;
  targetMaxDeg?: number;
  /** Optional joint landmark where this live angle badge should be drawn on the SVG skeleton */
  anchorJoint?: Joint17Name;
}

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
  /** Patient-specific therapist-prescribed target angle in degrees (takes precedence over defaults). */
  targetAngleDeg?: number;
  /** Immutable anatomical limb selected for the current exercise block. */
  workingSide?: 'left' | 'right' | 'bilateral';
  recentFrames?: NormalizedPoseFrame[];
  previousResult?: MovementAnalysisResult | null;
}

export interface MovementAnalysisResult {
  exerciseId: number;
  onnxExerciseId: 0 | 1 | 2 | 3 | 4 | null;
  rehab246PaperCode?: Rehab246PaperExerciseCode | null;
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
  /** Structured live angles for direct display in the patient tracking HUD. */
  displayAngles?: LiveDisplayAngleMetric[];
  /** Keyed measurements consumed by therapist-approved protocol rules. */
  measurements: Partial<Record<ProtocolMeasurementKey, number>>;
  compensationIndicators: Record<string, number | boolean | string>;
  notes: string[];
}
