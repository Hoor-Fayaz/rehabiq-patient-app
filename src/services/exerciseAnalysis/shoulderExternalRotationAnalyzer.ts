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
  const otherSh = frame.joints[side === 'left' ? 'right_shoulder' : 'left_shoulder'];
  const forearmLen = Math.max(1e-4, computeJointDistance(el, wr));
  const upperArmLen = computeJointDistance(sh, el);
  // In a real 2D frontal camera, a 90°-flexed forearm pointing forward toward the camera is
  // foreshortened (small 2D forearmLen). Floor the denominator by expected forearm length (~0.78 * upperArm)
  // so small horizontal noise at rest does not produce a false 90° reading.
  const effectiveForearmLen = Math.max(forearmLen, upperArmLen * 0.78, 0.08);
  // Determine outward lateral direction from torso midline through active shoulder
  // so both mirrored (front camera) and unmirrored frontal views evaluate outward rotation accurately.
  let outwardSign = side === 'left' ? 1 : -1;
  if (otherSh && !otherSh.isMissing) {
    const midShoulderX = (sh.x + otherSh.x) / 2;
    if (Math.abs(sh.x - midShoulderX) > 0.01) {
      outwardSign = sh.x > midShoulderX ? 1 : -1;
    }
  }
  const outwardDx = (wr.x - el.x) * outwardSign;
  const clamped = Math.max(-1, Math.min(1, outwardDx / effectiveForearmLen));
  const deg = Math.round((Math.asin(clamped) * 180) / Math.PI);
  return Number.isFinite(deg) ? Math.max(0, deg) : 0;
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
  const { protocol, recentFrames = [], previousResult, workingSide } = context;
  const timestampMs = frame?.timestampMs ?? Date.now();
  const requiredJoints: Joint17Name[] = [
    'left_shoulder',
    'right_shoulder',
    'left_elbow',
    'right_elbow',
    'left_wrist',
    'right_wrist',
  ];

  const reliability = evaluateLandmarkReliability(frame, requiredJoints, protocol);
  if (!reliability.isReliable || !frame) {
    return buildUnreliableAnalysisResult(protocol, timestampMs, reliability);
  }

  const joints = frame.joints;
  const leftRot = computeForearmOutwardAngleDeg(frame, 'left');
  const rightRot = computeForearmOutwardAngleDeg(frame, 'right');

  let activeSide: 'left' | 'right' | 'bilateral' = workingSide ?? 'left';
  let primaryAngleDeg = leftRot;
  if (workingSide === 'bilateral') {
    activeSide = 'bilateral';
    primaryAngleDeg = Math.round((leftRot + rightRot) / 2);
  } else if (workingSide === 'right') {
    activeSide = 'right';
    primaryAngleDeg = rightRot;
  } else if (workingSide === 'left') {
    activeSide = 'left';
    primaryAngleDeg = leftRot;
  } else if (rightRot > leftRot + 6) {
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
  const shoulderWidth = Math.max(
    0.1,
    computeJointDistance(joints.left_shoulder, joints.right_shoulder),
  );
  const hasHip = Boolean(hip && !hip.isMissing);
  const torsoLen = hasHip
    ? Math.max(0.05, computeJointDistance(sh, hip))
    : Math.max(0.14, shoulderWidth * 1.45);
  // Lateral drift of elbow away from the shoulder-hip trunk line (normalized by torso length)
  const trunkLineX = hasHip ? (sh.x + hip.x) / 2 : sh.x;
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

  const effectiveTargetDeg =
    typeof context.targetAngleDeg === 'number' && context.targetAngleDeg > 0
      ? context.targetAngleDeg
      : protocol.approved_movement_parameters.target_range_deg ?? 60;
  const displayAngles = [
    {
      key: 'external_rotation',
      labelEn: 'Rotation',
      labelUr: 'بیرونی گردش',
      shortLabelEn: 'ROT',
      valueDeg: primaryAngleDeg,
      targetDeg: effectiveTargetDeg,
      targetMinDeg: Math.min(effectiveTargetDeg, Math.round(effectiveTargetDeg * 0.60)),
      targetMaxDeg: Math.min(110, effectiveTargetDeg + 20),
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
