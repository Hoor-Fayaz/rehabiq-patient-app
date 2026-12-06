import { Joint17Name, NormalizedPoseFrame } from '../../types';
import {
  buildUnreliableAnalysisResult,
  calculateHorizontalTiltDeg,
  calculateJointAngleDeg,
  calculateTrunkLeanDeg,
  computeAngularVelocityDegPerSec,
  computeMovementSmoothness,
  evaluateLandmarkReliability,
} from './analysisMath';
import {
  AnalysisMovementPhase,
  MovementAnalysisContext,
  MovementAnalysisResult,
} from './types';

function computeSideAbductionAngle(
  frame: NormalizedPoseFrame,
  side: 'left' | 'right',
): number {
  const hip = frame.joints[`${side}_hip`];
  const sh = frame.joints[`${side}_shoulder`];
  const el = frame.joints[`${side}_elbow`];
  return calculateJointAngleDeg(hip, sh, el);
}

/**
 * Exercise-specific movement analyzer for Shoulder Abduction (App ID 1, ONNX ID 2).
 * Measures active shoulder abduction angle, elbow extension, shoulder hiking tilt,
 * trunk lateral inclination, left/right asymmetry, velocity, smoothness, and phase.
 */
export function analyzeShoulderAbductionFrame(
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
  const leftAngle = computeSideAbductionAngle(frame, 'left');
  const rightAngle = computeSideAbductionAngle(frame, 'right');

  let activeSide: 'left' | 'right' | 'bilateral' = 'left';
  let primaryAngleDeg = leftAngle;
  if (rightAngle > leftAngle + 8) {
    activeSide = 'right';
    primaryAngleDeg = rightAngle;
  } else if (
    leftAngle >= 30 &&
    rightAngle >= 30 &&
    Math.abs(leftAngle - rightAngle) <= 15
  ) {
    activeSide = 'bilateral';
    primaryAngleDeg = Math.round((leftAngle + rightAngle) / 2);
  }

  const leftElbow = calculateJointAngleDeg(
    joints.left_shoulder,
    joints.left_elbow,
    joints.left_wrist,
  );
  const rightElbow = calculateJointAngleDeg(
    joints.right_shoulder,
    joints.right_elbow,
    joints.right_wrist,
  );
  const activeElbowExtensionDeg =
    activeSide === 'right'
      ? rightElbow
      : activeSide === 'bilateral'
        ? Math.min(leftElbow, rightElbow)
        : leftElbow;

  const shoulderTiltDeg = calculateHorizontalTiltDeg(
    joints.left_shoulder,
    joints.right_shoulder,
  );
  const trunkLean = calculateTrunkLeanDeg(joints);
  const leftRightAsymmetryDeg = Math.abs(leftAngle - rightAngle);

  const ear =
    activeSide === 'right'
      ? joints.right_ear.isMissing
        ? joints.nose
        : joints.right_ear
      : joints.left_ear.isMissing
        ? joints.nose
        : joints.left_ear;
  const activeShoulder =
    activeSide === 'right' ? joints.right_shoulder : joints.left_shoulder;
  const earShoulderGapNorm =
    ear && !ear.isMissing
      ? Number((activeShoulder.y - ear.y).toFixed(4))
      : null;

  const angularVelocity = computeAngularVelocityDegPerSec(
    primaryAngleDeg,
    timestampMs,
    previousResult,
  );

  const angleSeries = [...recentFrames.slice(-11), frame]
    .filter(
      f =>
        !f.joints.left_hip?.isMissing &&
        !f.joints.left_shoulder?.isMissing &&
        !f.joints.left_elbow?.isMissing &&
        !f.joints.right_hip?.isMissing &&
        !f.joints.right_shoulder?.isMissing &&
        !f.joints.right_elbow?.isMissing,
    )
    .map(f =>
      activeSide === 'right'
        ? computeSideAbductionAngle(f, 'right')
        : computeSideAbductionAngle(f, 'left'),
    );
  const smoothness = computeMovementSmoothness(angleSeries);

  const prevAngle = previousResult?.primaryAngleDeg ?? primaryAngleDeg;
  const delta = primaryAngleDeg - prevAngle;
  const restBaseline = protocol.approved_movement_parameters.rest_angle_deg ?? 25;

  let movementPhase: AnalysisMovementPhase = 'READY';
  if (primaryAngleDeg <= restBaseline) {
    movementPhase = 'READY';
  } else if (delta > 1.5) {
    movementPhase = 'RAISING';
  } else if (delta < -1.5) {
    movementPhase = 'LOWERING';
  } else {
    movementPhase = 'HOLD';
  }

  const activeSideSingle: 'left' | 'right' =
    activeSide === 'right' ? 'right' : 'left';
  const effectiveTargetDeg =
    typeof context.targetAngleDeg === 'number' && context.targetAngleDeg > 0
      ? context.targetAngleDeg
      : protocol.approved_movement_parameters.target_range_deg ?? 90;
  const displayAngles = [
    {
      key: 'shoulder_abduction',
      labelEn: 'Shoulder',
      labelUr: 'کندھا',
      shortLabelEn: 'SH',
      valueDeg: primaryAngleDeg,
      targetDeg: effectiveTargetDeg,
      targetMinDeg: Math.min(effectiveTargetDeg, Math.round(effectiveTargetDeg * 0.78)),
      targetMaxDeg: Math.min(175, Math.max(effectiveTargetDeg + 25, 165)),
      anchorJoint: `${activeSideSingle}_shoulder` as Joint17Name,
    },
    {
      key: 'elbow_extension',
      labelEn: 'Elbow',
      labelUr: 'کہنی',
      shortLabelEn: 'EL',
      valueDeg: activeElbowExtensionDeg,
      targetDeg: 175,
      targetMinDeg: 155,
      targetMaxDeg: 180,
      anchorJoint: `${activeSideSingle}_elbow` as Joint17Name,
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
    rangeOfMotionDeg: Math.max(0, primaryAngleDeg - 15),
    angularVelocityDegPerSec: angularVelocity,
    movementSmoothness: smoothness,
    trunkInclinationDeg: trunkLean.angleDeg,
    leftRightAsymmetryDeg,
    displayAngles,
    measurements: {
      shoulder_abduction_angle_deg: primaryAngleDeg,
      elbow_extension_angle_deg: activeElbowExtensionDeg,
      shoulder_hiking_tilt_deg: shoulderTiltDeg,
      trunk_inclination_deg: trunkLean.angleDeg,
      left_right_asymmetry_deg: leftRightAsymmetryDeg,
      ...(earShoulderGapNorm !== null
        ? { ear_shoulder_gap_norm: earShoulderGapNorm }
        : {}),
      ...(angularVelocity !== null
        ? { angular_velocity_deg_per_sec: angularVelocity }
        : {}),
      ...(smoothness !== null ? { movement_smoothness: smoothness } : {}),
    },
    compensationIndicators: {
      trunkLeanDeg: trunkLean.angleDeg,
      trunkLeanDirection: trunkLean.direction,
      shoulderTiltDeg,
      elbowExtensionDeg: activeElbowExtensionDeg,
    },
    notes: [],
  };
}
