import { Joint17Name, NormalizedPoseFrame } from '../../types';
import {
  buildUnreliableAnalysisResult,
  calculateJointAngleDeg,
  calculateTrunkLeanDeg,
  computeAngularVelocityDegPerSec,
  computeJointDistance,
  computeMovementSmoothness,
  evaluateLandmarkReliability,
} from './analysisMath';
import {
  AnalysisMovementPhase,
  MovementAnalysisContext,
  MovementAnalysisResult,
} from './types';

function computeForearmOutwardAngleDeg(
  frame: NormalizedPoseFrame,
  side: 'left' | 'right',
): number {
  const el = frame.joints[`${side}_elbow`];
  const wr = frame.joints[`${side}_wrist`];
  const sh = frame.joints[`${side}_shoulder`];
  const forearmLen = Math.max(1e-4, computeJointDistance(el, wr));
  // Horizontal outward excursion of wrist relative to elbow in frontal/oblique view
  const outwardDx = side === 'left' ? wr.x - el.x : el.x - wr.x;
  const clamped = Math.max(-1, Math.min(1, outwardDx / forearmLen));
  const deg = Math.round((Math.asin(clamped) * 180) / Math.PI);
  // Ensure angle is non-negative excursion from midline when rotating outward
  const shoulderElAngle = calculateJointAngleDeg(sh, el, wr);
  return Number.isFinite(deg) ? Math.max(0, deg) : Math.max(0, 90 - Math.abs(90 - shoulderElAngle));
}

/**
 * Exercise-specific movement analyzer for Shoulder External Rotation (App ID 2, ONNX ID 4).
 * Measures outward forearm rotation angle, elbow flexion (90° tuck check),
 * elbow-to-trunk drift ratio, trunk lean, angular speed, smoothness, and movement phase.
 */
export function analyzeShoulderExternalRotationFrame(
  frame: NormalizedPoseFrame | null | undefined,
  context: MovementAnalysisContext,
): MovementAnalysisResult {
  const { protocol, recentFrames = [], previousResult } = context;
  const timestampMs = frame?.timestampMs ?? Date.now();
  const requiredJoints: Joint17Name[] = [
    'left_shoulder',
    'right_shoulder',
    'left_elbow',
    'right_elbow',
    'left_wrist',
    'right_wrist',
    'left_hip',
    'right_hip',
  ];

  const reliability = evaluateLandmarkReliability(frame, requiredJoints, protocol);
  if (!reliability.isReliable || !frame) {
    return buildUnreliableAnalysisResult(protocol, timestampMs, reliability);
  }

  const joints = frame.joints;
  const leftRot = computeForearmOutwardAngleDeg(frame, 'left');
  const rightRot = computeForearmOutwardAngleDeg(frame, 'right');

  let activeSide: 'left' | 'right' | 'bilateral' = 'left';
  let primaryAngleDeg = leftRot;
  if (rightRot > leftRot + 6) {
    activeSide = 'right';
    primaryAngleDeg = rightRot;
  } else if (
    leftRot >= 15 &&
    rightRot >= 15 &&
    Math.abs(leftRot - rightRot) <= 12
  ) {
    activeSide = 'bilateral';
    primaryAngleDeg = Math.round((leftRot + rightRot) / 2);
  }

  const sideForMetrics: 'left' | 'right' =
    activeSide === 'right' ? 'right' : 'left';
  const sh = joints[`${sideForMetrics}_shoulder`];
  const el = joints[`${sideForMetrics}_elbow`];
  const wr = joints[`${sideForMetrics}_wrist`];
  const hip = joints[`${sideForMetrics}_hip`];

  const elbowFlexionAngleDeg = calculateJointAngleDeg(sh, el, wr);
  const torsoLen = Math.max(0.05, computeJointDistance(sh, hip));
  // Lateral drift of elbow away from the shoulder-hip trunk line (normalized by torso length)
  const trunkLineX = (sh.x + hip.x) / 2;
  const elbowTrunkDriftNorm = Number(
    (Math.abs(el.x - trunkLineX) / torsoLen).toFixed(3),
  );

  const trunkLean = calculateTrunkLeanDeg(joints);
  const angularVelocity = computeAngularVelocityDegPerSec(
    primaryAngleDeg,
    timestampMs,
    previousResult,
  );

  const angleSeries = [...recentFrames.slice(-11), frame]
    .filter(
      f =>
        !f.joints[`${sideForMetrics}_elbow`]?.isMissing &&
        !f.joints[`${sideForMetrics}_wrist`]?.isMissing,
    )
    .map(f => computeForearmOutwardAngleDeg(f, sideForMetrics));
  const smoothness = computeMovementSmoothness(angleSeries);

  const prevAngle = previousResult?.primaryAngleDeg ?? primaryAngleDeg;
  const delta = primaryAngleDeg - prevAngle;
  const restBaseline = protocol.approved_movement_parameters.rest_angle_deg ?? 12;

  let movementPhase: AnalysisMovementPhase = 'READY';
  if (primaryAngleDeg <= restBaseline) {
    movementPhase = 'READY';
  } else if (delta > 1.5) {
    movementPhase = 'ROTATING_OUT';
  } else if (delta < -1.5) {
    movementPhase = 'ROTATING_IN';
  } else {
    movementPhase = 'HOLD';
  }

  const displayAngles = [
    {
      key: 'external_rotation',
      labelEn: 'Rotation',
      labelUr: 'بیرونی گردش',
      shortLabelEn: 'ROT',
      valueDeg: primaryAngleDeg,
      targetDeg: protocol.approved_movement_parameters.target_range_deg ?? 55,
      targetMinDeg: 35,
      targetMaxDeg: 75,
      anchorJoint: `${sideForMetrics}_wrist` as Joint17Name,
    },
    {
      key: 'elbow_flexion',
      labelEn: 'Elbow 90°',
      labelUr: 'کہنی 90°',
      shortLabelEn: 'EL',
      valueDeg: elbowFlexionAngleDeg,
      targetDeg: 90,
      targetMinDeg: 75,
      targetMaxDeg: 110,
      anchorJoint: `${sideForMetrics}_elbow` as Joint17Name,
    },
    {
      key: 'trunk_lean',
      labelEn: 'Trunk',
      labelUr: 'دھڑ',
      shortLabelEn: 'TRK',
      valueDeg: trunkLean.angleDeg,
      targetDeg: 0,
      targetMinDeg: 0,
      targetMaxDeg: 12,
    },
  ];

  return {
    exerciseId: protocol.exercise_id,
    onnxExerciseId: protocol.onnx_exercise_id,
    protocolVersion: protocol.protocol_version,
    timestampMs,
    trackingStatus: 'sufficient',
    isReliable: true,
    averageConfidence: reliability.averageConfidence,
    missingJoints: [],
    lowConfidenceJoints: [],
    movementPhase,
    activeSide,
    primaryAngleDeg,
    rangeOfMotionDeg: primaryAngleDeg,
    angularVelocityDegPerSec: angularVelocity,
    movementSmoothness: smoothness,
    trunkInclinationDeg: trunkLean.angleDeg,
    leftRightAsymmetryDeg: Math.abs(leftRot - rightRot),
    displayAngles,
    measurements: {
      external_rotation_angle_deg: primaryAngleDeg,
      elbow_flexion_angle_deg: elbowFlexionAngleDeg,
      elbow_trunk_drift_norm: elbowTrunkDriftNorm,
      trunk_inclination_deg: trunkLean.angleDeg,
      left_right_asymmetry_deg: Math.abs(leftRot - rightRot),
      ...(angularVelocity !== null
        ? { angular_velocity_deg_per_sec: angularVelocity }
        : {}),
      ...(smoothness !== null ? { movement_smoothness: smoothness } : {}),
    },
    compensationIndicators: {
      elbowTrunkDriftNorm,
      elbowFlexionAngleDeg,
      trunkLeanDeg: trunkLean.angleDeg,
    },
    notes: [],
  };
}
