import { CAPTURE_QUALITY_CONSTANTS } from '../../constants/pose';
import { ExerciseProtocol } from '../../data/exerciseProtocols/types';
import { Joint17Name, Joint17Point, NormalizedPoseFrame } from '../../types';
import {
  calculateHorizontalTiltDeg,
  calculateJointAngleDeg,
  calculateTrunkLeanDeg,
} from '../../utils/geometry';
import { AnalysisTrackingStatus, MovementAnalysisResult } from './types';

export {
  calculateHorizontalTiltDeg,
  calculateJointAngleDeg,
  calculateTrunkLeanDeg,
};

export interface LandmarkReliabilityReport {
  trackingStatus: AnalysisTrackingStatus;
  isReliable: boolean;
  averageConfidence: number;
  missingJoints: Joint17Name[];
  lowConfidenceJoints: Joint17Name[];
  minConfidenceUsed: number;
}

/**
 * Checks required joints for visibility, finiteness, and confidence threshold.
 * Uses therapist-approved min_landmark_confidence when present, falling back to
 * the validated capture-quality constant (CAPTURE_QUALITY_CONSTANTS.MIN_JOINT_CONFIDENCE).
 */
export function evaluateLandmarkReliability(
  frame: NormalizedPoseFrame | null | undefined,
  requiredJoints: Joint17Name[],
  protocol: ExerciseProtocol,
): LandmarkReliabilityReport {
  const minConfidence =
    protocol.approved_movement_parameters.min_landmark_confidence ??
    CAPTURE_QUALITY_CONSTANTS.MIN_JOINT_CONFIDENCE;

  if (!frame || !frame.joints) {
    return {
      trackingStatus: 'insufficient_landmarks',
      isReliable: false,
      averageConfidence: 0,
      missingJoints: [...requiredJoints],
      lowConfidenceJoints: [],
      minConfidenceUsed: minConfidence,
    };
  }

  const missingJoints: Joint17Name[] = [];
  const lowConfidenceJoints: Joint17Name[] = [];
  let confSum = 0;
  let counted = 0;

  for (const jointName of requiredJoints) {
    const pt = frame.joints[jointName];
    if (
      !pt ||
      pt.isMissing ||
      !Number.isFinite(pt.x) ||
      !Number.isFinite(pt.y) ||
      !Number.isFinite(pt.confidence)
    ) {
      missingJoints.push(jointName);
      continue;
    }
    confSum += pt.confidence;
    counted += 1;
    if (pt.confidence < minConfidence) {
      lowConfidenceJoints.push(jointName);
    }
  }

  const averageConfidence =
    counted > 0 ? Number((confSum / counted).toFixed(3)) : 0;

  if (missingJoints.length > 0) {
    return {
      trackingStatus: 'insufficient_landmarks',
      isReliable: false,
      averageConfidence,
      missingJoints,
      lowConfidenceJoints,
      minConfidenceUsed: minConfidence,
    };
  }

  if (lowConfidenceJoints.length > 0) {
    return {
      trackingStatus: 'low_confidence',
      isReliable: false,
      averageConfidence,
      missingJoints,
      lowConfidenceJoints,
      minConfidenceUsed: minConfidence,
    };
  }

  return {
    trackingStatus: 'sufficient',
    isReliable: true,
    averageConfidence,
    missingJoints: [],
    lowConfidenceJoints: [],
    minConfidenceUsed: minConfidence,
  };
}

/**
 * Helper to create a clean uncertain/unreliable analysis result when landmarks are missing or low-confidence.
 */
export function buildUnreliableAnalysisResult(
  protocol: ExerciseProtocol,
  timestampMs: number,
  reliability: LandmarkReliabilityReport,
): MovementAnalysisResult {
  return {
    exerciseId: protocol.exercise_id,
    onnxExerciseId: protocol.onnx_exercise_id,
    rehab246PaperCode: protocol.rehab246_paper_code ?? null,
    protocolVersion: protocol.protocol_version,
    timestampMs,
    trackingStatus: reliability.trackingStatus,
    isReliable: false,
    averageConfidence: reliability.averageConfidence,
    missingJoints: reliability.missingJoints,
    lowConfidenceJoints: reliability.lowConfidenceJoints,
    movementPhase: 'UNKNOWN',
    activeSide: 'axial',
    primaryAngleDeg: null,
    rangeOfMotionDeg: null,
    angularVelocityDegPerSec: null,
    movementSmoothness: null,
    trunkInclinationDeg: null,
    leftRightAsymmetryDeg: null,
    measurements: {},
    compensationIndicators: {},
    notes: [
      reliability.trackingStatus === 'insufficient_landmarks'
        ? `Required landmarks unavailable: ${reliability.missingJoints.join(', ')}`
        : `Low tracking confidence (< ${reliability.minConfidenceUsed}) on: ${reliability.lowConfidenceJoints.join(', ')}`,
    ],
  };
}

/**
 * Computes angular velocity in degrees per second between two consecutive measurements.
 */
export function computeAngularVelocityDegPerSec(
  currentAngleDeg: number,
  currentTimestampMs: number,
  previousResult?: MovementAnalysisResult | null,
): number | null {
  if (
    !previousResult ||
    !previousResult.isReliable ||
    previousResult.primaryAngleDeg === null
  ) {
    return null;
  }
  const dtSec = (currentTimestampMs - previousResult.timestampMs) / 1000;
  if (dtSec <= 0.005 || dtSec > 2.0) {
    return null;
  }
  return Number(
    (Math.abs(currentAngleDeg - previousResult.primaryAngleDeg) / dtSec).toFixed(1),
  );
}

/**
 * Computes normalized movement smoothness [0, 1] from a series of recent angle samples
 * based on second-difference acceleration energy. Returns null if fewer than 4 samples exist.
 */
export function computeMovementSmoothness(angleSeries: number[]): number | null {
  if (angleSeries.length < 4) {
    return null;
  }
  let accelSum = 0;
  let velSum = 0;
  for (let i = 1; i < angleSeries.length; i++) {
    velSum += Math.abs(angleSeries[i] - angleSeries[i - 1]);
  }
  for (let i = 1; i < angleSeries.length - 1; i++) {
    const accel = Math.abs(
      angleSeries[i + 1] - 2 * angleSeries[i] + angleSeries[i - 1],
    );
    accelSum += accel;
  }
  if (velSum < 1e-3) {
    return 1.0;
  }
  const normalizedJerk = accelSum / (velSum + 1e-3);
  return Number(Math.max(0, Math.min(1, 1 - normalizedJerk / 2)).toFixed(3));
}

/**
 * Computes segment inclination relative to vertical (0° = vertical upright, 90° = horizontal).
 */
export function computeVerticalInclinationDeg(
  topPoint: Pick<Joint17Point, 'x' | 'y'>,
  bottomPoint: Pick<Joint17Point, 'x' | 'y'>,
): number {
  const dx = Math.abs(topPoint.x - bottomPoint.x);
  const dy = Math.abs(bottomPoint.y - topPoint.y);
  if (dx < 1e-6 && dy < 1e-6) {
    return 0;
  }
  return Math.round((Math.atan2(dx, dy) * 180) / Math.PI);
}

/**
 * Computes Euclidean distance between two joints in normalized coordinates.
 */
export function computeJointDistance(
  a: Pick<Joint17Point, 'x' | 'y'>,
  b: Pick<Joint17Point, 'x' | 'y'>,
): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
